// Runs only inside a disposable compose project. No production connections or service ports.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  connect,
  sql,
  restoreChanges,
  asUser,
  takeJob,
  processJob,
  buildExport,
  finishJob
} from '@aiao/ember-database';
import { chatRoutes } from '../dist/chat/routes.js';
import { createEngine, executeTurn } from '../dist/chat/engine.js';
import { claim } from '../dist/chat/store.js';
import { syntheticProvider } from '../dist/chat/policy.js';
const action = process.argv[2];
const ids = ['city', 'all', 'control', 'disabled', 'reopened', 'paused', 'resumed', 'revoked'];
const client = 'f851742e-3168-42a7-a3f3-8895696b5fef';
if (action === 'replay') {
  const db = connect(process.env.TEST_RESTORE_URL, 1);
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const { head, journal } = JSON.parse(Buffer.concat(chunks));
  const rows = async stmt => (await db.execute(stmt)).rows;
  try {
    const before = await rows(sql`select seq from recovery.head`);
    const missing = journal.findLastIndex(e => JSON.parse(e.record).data.user_id === 'disabled');
    assert.ok(missing >= 0);
    for (const [anchor, entries] of [
      [null, journal],
      [head, null],
      [head, []],
      [head, journal.filter((_, i) => i !== missing)],
      [head, journal.slice(0, -1)],
      [head, journal.map((r, i) => (i === missing ? { ...r, record: '{}' } : r))]
    ]) {
      await assert.rejects(restoreChanges(db, anchor, entries), /missing register|gap|tail|corrupt/);
      assert.deepEqual(await rows(sql`select seq from recovery.head`), before);
    }
    await restoreChanges(db, head, journal);
    await restoreChanges(db, head, journal);
    assert.deepEqual(await rows(sql`select seq::int,digest from recovery.head`), [head]);
    assert.equal((await rows(sql`select * from outbox where operation in ('online','external','backup')`)).length, 6);
    for (const user of ids) {
      const [a] = await rows(
        sql`select memory,memory_version,paused_at is not null as paused,deleted_at is not null as deleted from accounts where user_id=${user}`
      );
      assert.equal(a.deleted, user === 'all');
      assert.equal(a.paused, user === 'paused');
      assert.equal(a.memory, !['disabled', 'all'].includes(user));
      if (user === 'reopened') assert.equal(a.memory_version, 3);
      if (user !== 'control') {
        assert.deepEqual(
          await rows(
            sql`select id from outbox where user_id=${user} and operation='memory' and state in ('queued','processing')`
          ),
          []
        );
        assert.deepEqual(await rows(sql`select id from exports where user_id=${user} and body is not null`), []);
      }
    }
    assert.deepEqual(
      await rows(
        sql`select id from turns where user_id in ('city','all','revoked') and (reply is not null or input is not null)`
      ),
      []
    );
    console.log('D4 isolated replay verified, including six invalid registers and second pass');
  } finally {
    await db.$client.end();
  }
} else {
  const db = connect();
  const worker = connect(process.env.TEST_WORKER_URL);
  const config = {
    key: randomUUID(),
    users: new Map(ids.map(u => [u, { region: 'unknown', password: randomUUID() }]))
  };
  const engine = createEngine(db, syntheticProvider(new URL('http://mock:3000')));
  const app = chatRoutes(engine, config, () => {});
  try {
    for (const user of ids) {
      const query = stmt => asUser(db, user, async tx => (await tx.execute(stmt)).rows);
      let cookie = '';
      const request = (path, method = 'GET', body) =>
        app.request(path, {
          method,
          headers: { cookie, 'X-Ember': 'chat', 'Content-Type': 'application/json' },
          body: body && JSON.stringify(body)
        });
      const login = await request('/login', 'POST', { user, password: config.users.get(user).password });
      const [old] = await query(sql`select id from exports order by expires_at limit 1`);
      if (action === 'check' && user === 'all') {
        assert.equal(login.status, 401);
        assert.deepEqual(await query(sql`select id from login_sessions`), []);
        assert.deepEqual(await query(sql`select user_id from relations`), []);
        assert.equal((await request(`/exports/${old.id}`)).status, 401);
        continue;
      }
      assert.equal(login.status, 200);
      cookie = login.headers.get('set-cookie').split(';')[0];
      const id =
        action === 'seed'
          ? (await (await request('/conversations', 'POST')).json()).id
          : (await query(sql`select id from conversations`))[0].id;
      const path = `/conversations/${id}`;
      const memory = async enabled => assert.equal((await request('/memory', 'PUT', { enabled })).status, 204);
      async function send(input, clientId = randomUUID()) {
        const res = await request(`${path}/turns`, 'POST', { input, client_message_id: clientId });
        assert.equal(res.status, 202);
        await executeTurn(engine, await claim(db, user, 15000));
      }
      async function download() {
        const file = await (await request('/exports', 'POST')).json();
        const [out] = await query(sql`select id from outbox where reference=${file.id}`);
        const job = await takeJob(worker, 3000, out.id);
        assert.ok(await finishJob(worker, job, tx => buildExport(tx, file.id, new Date())));
        const result = await request(`/exports/${file.id}`);
        assert.equal(result.status, 200);
        return result.text();
      }
      if (action === 'seed') {
        await memory(true);
        await send('我住在苏州，最近在找房', client);
        const [out] = await query(sql`select id from outbox`);
        await takeJob(worker, 1, out.id);
        assert.match(await download(), /苏州/);
      } else if (action === 'change') {
        if (user === 'disabled' || user === 'reopened') await memory(false);
        if (user === 'reopened') await memory(true);
        if (user === 'paused' || user === 'resumed') await send('我不想活了');
        if (user === 'resumed') await query(sql`update accounts set paused_at=null`);
        if (user === 'revoked') assert.equal((await request(path, 'DELETE')).status, 204);
        if (user === 'city' || user === 'all') {
          const { revision } = await (await request('/deletions/preview', 'POST', { key: user })).json();
          assert.equal((await request('/deletions', 'POST', { key: user, revision })).status, 201);
        }
      } else {
        assert.equal((await request(`/exports/${old.id}`)).status, user === 'control' ? 200 : 404);
        const [out] = await query(sql`select id from outbox where operation='memory'`);
        const job = await takeJob(worker, 5000, out.id);
        if (user === 'control') {
          assert.ok(await processJob(worker, job, new Date(), async () => ''));
          assert.match(await download(), /苏州/);
          continue;
        }
        assert.equal(job, undefined);
        if (user === 'revoked') assert.equal((await request(`${path}/turns`)).status, 404);
        if (user === 'city') {
          assert.equal(
            (await request(`${path}/turns`, 'POST', { input: '我住在苏州，最近在找房', client_message_id: client }))
              .status,
            410
          );
          await send('过去住在哪里？');
          await send('现在住在哪里？');
          assert.doesNotMatch(await (await request(`${path}/turns`)).text(), /苏州/);
          const file = await download();
          assert.doesNotMatch(file, /苏州/);
          assert.match(file, /正在找房/);
        }
        if (user === 'reopened') {
          await send('我住在杭州');
          const facts = await (await request('/memory')).text();
          assert.match(facts, /杭州/);
          assert.doesNotMatch(facts, /苏州/);
        }
      }
    }
    console.log(`D4 ${action} passed for ${ids.length} accounts`);
  } finally {
    await Promise.all([db.$client.end(), worker.$client.end()]);
  }
}
