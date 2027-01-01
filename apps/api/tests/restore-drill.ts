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
} from '@meetmomo/momo-database';
import { chatRoutes } from '../dist/chat/routes.js';
import { createEngine, executeTurn } from '../dist/chat/engine.js';
import { speakFirst } from '../dist/chat/openings.js';
import { claim } from '../dist/chat/store.js';
import { syntheticProvider } from '@meetmomo/momo-llm';
import { asTest } from './fixture.ts';
const action = process.argv[2];
const ids = [
  'city',
  'color',
  'all',
  'control',
  'disabled',
  'reopened',
  'paused',
  'resumed',
  'revoked',
  'cleared',
  'noted',
  'mistaken'
];
const client = 'f851742e-3168-42a7-a3f3-8895696b5fef';
if (action === 'close') {
  const operator = connect(process.env.TEST_RESTORE_URL);
  const worker = connect(process.env.TEST_WORKER_URL);
  const chunks = [];
  for await (const part of process.stdin) chunks.push(part);
  const { head, digest, receipts } = JSON.parse(Buffer.concat(chunks).toString());
  const api = connect();
  const app = chatRoutes(
    createEngine(api, syntheticProvider(new URL('http://mock:3000')), () => false),
    // The receipt endpoint verifies the fixture's account scope even after full erasure.
    { key: randomUUID(), users: new Map(ids.map(user => [user, { region: 'unknown', password: randomUUID() }])) },
    () => {}
  );
  async function progress(id?) {
    const { proof, user } = receipts.find(row => row.id === id);
    const res = await app.request(`/deletions/${id}/status`, {
      method: 'POST',
      headers: { 'X-Momo': 'chat', 'Content-Type': 'application/json' },
      body: JSON.stringify({ user, proof })
    });
    assert.equal(res.status, 200);
    return (await res.json()) as any;
  }
  try {
    const tasks = (await operator.execute(sql`select id from deletions where user_id in ('all','city','color')`)).rows;
    assert.equal(tasks.length, 3);
    for (const { id } of tasks) {
      const finish = async (hash?) =>
        (await operator.execute(sql`select recovery.finish_archive(${id},${head.seq},${hash},${digest}) as result`))
          .rows[0].result;
      assert.equal((await progress(id)).complete, false);
      assert.equal(await finish(head.digest), false);
      await assert.rejects(
        worker.execute(sql`update outbox set state='done' where operation='backup' and reference=${id}`)
      );
      const jobs = (
        await operator.execute(sql`select id from outbox where reference=${id} and operation in ('online','external')`)
      ).rows;
      for (const task of jobs) {
        const job = await takeJob(worker, 5000, String(task.id));
        assert.ok(
          await processJob(worker, job, new Date(), async reference => {
            const res = await fetch('http://mock:3000/cleanup', { method: 'POST', body: reference, redirect: 'error' });
            assert.ok(res.ok);
            return res.text();
          })
        );
      }
      assert.equal(await finish('invalid'), false);
      const waiting = await progress(id);
      assert.equal(waiting.complete, false);
      assert.deepEqual(
        waiting.stages.filter(stage => stage.state !== 'done').map(s => s.operation),
        ['backup']
      );
      assert.equal(await finish(head.digest), true);
      assert.equal((await progress(id)).complete, true);
      assert.equal(await finish(head.digest), false);
      assert.equal(
        (await operator.execute(sql`select id from outbox where reference=${id} and state='done'`)).rowCount,
        3
      );
    }
    console.log('D4 archive inventory removed, three staged receipts verified exactly once');
  } finally {
    await Promise.all([operator.$client.end(), worker.$client.end(), api.$client.end()]);
  }
} else if (action === 'replay') {
  const db = connect(process.env.TEST_RESTORE_URL, 1);
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const { head, journal } = JSON.parse(Buffer.concat(chunks).toString());
  const rows = async (stmt?) => (await db.execute(stmt)).rows;
  try {
    const before = await rows(sql`select seq from recovery.head`);
    // 010: the pre-deletion archive must actually contain the manual and learned colors.
    const colors = () =>
      rows(sql`select user_id, agent_profile->>'favoriteColor' as manual,
      agent_profile->>'companionFavoriteColor' as learned, agent_profile->>'companionFavoriteColorSource' as source
      from relations where agent_profile ?| array['favoriteColor','companionFavoriteColor','companionFavoriteColorSource'] order by user_id`);
    const otherColor = { user_id: 'control', manual: null, learned: '紫色', source: '1' };
    assert.deepEqual(await colors(), [
      { user_id: 'all', manual: '橙色', learned: '绿色', source: '1' },
      { user_id: 'city', manual: null, learned: '绿色', source: '1' },
      { user_id: 'cleared', manual: '橙色', learned: '绿色', source: '1' },
      otherColor,
      { user_id: 'revoked', manual: null, learned: '绿色', source: '1' }
    ]);
    // 012: the snapshot predates every deletion, so it still holds the feedback of the five accounts that gave it.
    const feedback = () => rows(sql`select user_id,improvement from reply_feedback order by user_id`);
    assert.deepEqual(
      (await feedback()).map(r => r.user_id),
      ['all', 'city', 'color', 'control', 'revoked']
    );
    const missing = journal.findLastIndex(e => JSON.parse(e.record).data.user_id === 'disabled');
    const missingColorClear = journal.findLastIndex(e => {
      const record = JSON.parse(e.record);
      return (
        record.op === 'agent-color' &&
        record.data.user_id === 'cleared' &&
        Object.keys(record.data.profile).length === 0
      );
    });
    assert.ok(missingColorClear >= 0);
    assert.ok(missing >= 0);
    const erased = journal.findLastIndex(e => JSON.parse(e.record).op === 'erase');
    assert.ok(erased > 0);
    for (const [anchor, entries] of [
      [null, journal],
      [head, null],
      [head, []],
      [head, journal.filter((_, i) => i !== missing)],
      [head, journal.filter((_, i) => i !== missingColorClear)],
      [head, journal.slice(0, -1)],
      [head, journal.slice(0, erased)],
      [head, journal.filter(e => JSON.parse(e.record).op !== 'erase')],
      ...['reopened', 'paused', 'resumed'].map(user => [
        head,
        journal.filter((_, index) => index !== journal.findLastIndex(e => JSON.parse(e.record).data.user_id === user))
      ]),
      [head, journal.map((r, i) => (i === missing ? { ...r, record: '{}' } : r))]
    ]) {
      await assert.rejects(restoreChanges(db, anchor, entries), /missing register|gap|tail|corrupt/);
      assert.deepEqual(await rows(sql`select seq from recovery.head`), before);
    }
    await restoreChanges(db, head, journal);
    await restoreChanges(db, head, journal);
    assert.deepEqual(await rows(sql`select seq::int,digest from recovery.head`), [head]);
    assert.deepEqual(await colors(), [otherColor]);
    assert.equal((await rows(sql`select * from outbox where operation in ('online','external','backup')`)).length, 12);
    // 115 and 119: of the four things this account asked to have remembered, one was forgotten after the snapshot, one was
    // corrected and one was put on hold and dropped. The register does not have the new value, so the wrong one goes
    // instead of coming back as true. The last was put on hold too, and the user went on using it.
    assert.deepEqual(await rows(sql`select value,state from memory_items where kind='note' order by value`), [
      { value: '我周末常去河边跑步', state: 'kept' }
    ]);
    // The same for a fact. A move is no mistake: the control's city is the one of the snapshot.
    const city = (user: string) =>
      rows(
        sql`select value,state<>'ended' as valid from memory_items where kind='fact' and key='city' and user_id=${user}`
      );
    assert.deepEqual(await city('mistaken'), [{ value: null, valid: false }]);
    assert.deepEqual(await city('control'), [{ value: '苏州', valid: true }]);
    // Which things were changed is in the register, and nothing they say.
    for (const { record } of journal)
      if (JSON.parse(record).op === 'corrected') assert.doesNotMatch(record, /[^\x20-\x7e]/);
    assert.deepEqual(await rows(sql`select item_id from memory_sources where user_id='city'`), []);
    assert.deepEqual(await rows(sql`select key as fact_key from memory_items where kind='fact' and user_id='color'`), [
      { fact_key: 'city' }
    ]);
    for (const user of ids) {
      const [a] = await rows(
        sql`select memory,memory_version,paused_at is not null as paused,deleted_at is not null as deleted from accounts where user_id=${user}`
      );
      assert.equal(a.deleted, user === 'all');
      assert.equal(a.paused, user === 'paused');
      assert.equal(a.memory, !['disabled', 'all'].includes(user));
      if (user === 'reopened') assert.equal(a.memory_version, 3);
      if (user === 'cleared') {
        const [profile] = (
          await db.execute<{ agent_profile: Record<string, unknown> }>(
            sql`select agent_profile from relations where user_id=${user}`
          )
        ).rows;
        assert.equal(profile.agent_profile.name, 'Momo');
        assert.equal(profile.agent_profile.favoriteColor, undefined);
        assert.equal(profile.agent_profile.companionFavoriteColor, undefined);
        assert.equal(profile.agent_profile.companionFavoriteColorSource, undefined);
      }
      if (['disabled', 'reopened', 'control'].includes(user)) {
        assert.deepEqual(
          await rows(
            sql`select state,lease_until is null as released from outbox where user_id=${user} and operation='reflect'`
          ),
          // The control answered a question too, which is one more message to look at.
          Array(user === 'control' && process.env.DRILL_CHANNEL === 'greeting' ? 2 : 1).fill({
            state: user === 'control' ? 'queued' : 'cancelled',
            released: true
          })
        );
      }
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
    // 012: replaying the deletions removed the replies, and the trigger removed their feedback with them. The control's
    // reply was never deleted, so its feedback and its consenting note are as they were.
    assert.deepEqual(await feedback(), [{ user_id: 'control', improvement: '合成说明' }]);
    // 013: the receipt of a full deletion survives, the text does not. The control keeps both.
    assert.deepEqual(await rows(sql`select user_id,body from complaints order by user_id`), [
      { user_id: 'all', body: null },
      { user_id: 'control', body: '合成投诉' }
    ]);
    assert.deepEqual(
      await rows(
        sql`select id from turns where user_id in ('city','color','all','revoked')
          and (reply is not null or input is not null or message_at is not null or received_timezone is not null)`
      ),
      []
    );
    console.log(
      'D4 isolated replay verified, including color-clear log replay, twelve invalid registers and second pass'
    );
  } finally {
    await db.$client.end();
  }
} else {
  const db = connect();
  const worker = connect(process.env.TEST_WORKER_URL);
  // Credentials stay in this drill's pipes. The restored control must accept the original token.
  const chunks = [];
  if (action === 'check') for await (const chunk of process.stdin) chunks.push(chunk);
  const sessions =
    action === 'check' ? JSON.parse(Buffer.concat(chunks).toString()) : { key: randomUUID(), cookies: {} };
  const receipts = [];
  const config = {
    key: sessions.key,
    users: new Map(ids.map(u => [u, { region: 'unknown', password: randomUUID() }])),
    editableAgent: true
  };
  const engine = createEngine(db, syntheticProvider(new URL('http://mock:3000')), user => config.users.has(user));
  const channel = process.env.DRILL_CHANNEL;
  engine.channels = { greeting: channel === 'greeting', speech: channel === 'speech' };
  const app = chatRoutes(engine, config, () => {});
  try {
    for (const user of ids) {
      const query = (stmt?): Promise<any[]> => asUser(db, user, async tx => (await tx.execute(stmt)).rows);
      let cookie = '';
      const request = (path?, method = 'GET', body?) =>
        asTest(
          app.request(path, {
            method,
            headers: { cookie, 'X-Momo': 'chat', 'Content-Type': 'application/json' },
            body: body && JSON.stringify(body)
          })
        );
      if (action === 'check') {
        cookie = sessions.cookies[user];
        const [previous] = await query(sql`select id from conversations`);
        // Every login ends with a restore, also that of an account nothing else happened to (MOMO-US-601).
        const route = `/conversations/${previous.id}`;
        assert.equal((await request(`${route}/turns`)).status, 401);
        assert.equal((await request(`${route}/events`)).status, 401);
        assert.equal(
          (await request(`${route}/turns`, 'POST', { input: 'retry', client_message_id: client })).status,
          401
        );
        assert.equal((await request('/exports', 'POST')).status, 401);
      }
      const login = await request('/login', 'POST', { user, password: config.users.get(user).password });
      const [old] = await query(sql`select id from exports order by expires_at limit 1`);
      if (action === 'check' && user === 'all') {
        assert.equal(login.status, 401);
        assert.deepEqual(await query(sql`select id from audio_requests where revoked_at is null`), []);
        assert.deepEqual(await query(sql`select id from greetings where hidden_at is null`), []);
        assert.deepEqual(await query(sql`select id from login_sessions`), []);
        assert.deepEqual(await query(sql`select user_id from relations`), []);
        assert.deepEqual(await query(sql`select body from complaints`), [{ body: null }]);
        assert.deepEqual(await query(sql`select id from reply_feedback`), []);
        assert.equal((await request(`/exports/${old.id}`)).status, 401);
        continue;
      }
      assert.equal(login.status, 200);
      cookie = login.headers.get('set-cookie').split(';')[0];
      if (action === 'seed') sessions.cookies[user] = cookie;
      if (action === 'check') {
        const [previous] = await query(sql`select id from conversations`);
        const route = `/conversations/${previous.id}`;
        assert.equal((await request(`${route}/turns`)).status, user === 'revoked' ? 404 : 200);
        if (user === 'revoked') {
          assert.equal((await request(`${route}/events`)).status, 404);
          assert.equal(
            (await request(`${route}/turns`, 'POST', { input: 'retry', client_message_id: client })).status,
            404
          );
        }
      }
      const id =
        action === 'seed'
          ? (await (await request('/conversations', 'POST')).json()).id
          : (await query(sql`select id from conversations`))[0].id;
      const path = `/conversations/${id}`;
      const memory = async (enabled?) => assert.equal((await request('/memory', 'PUT', { enabled })).status, 204);
      async function send(input?, clientId = randomUUID(), extra = {}) {
        const res = await request(`${path}/turns`, 'POST', { input, client_message_id: clientId, ...extra });
        assert.equal(res.status, 202);
        await executeTurn(engine, await claim(db, user, 15000));
      }
      async function download() {
        const file = await (await request('/exports', 'POST')).json();
        const [out] = await query(sql`select id from outbox where reference=${file.id}`);
        const job = await takeJob(worker, 3000, String(out.id));
        assert.ok(await finishJob(worker, job, tx => buildExport(tx, file.id, new Date())));
        const result = await request(`/exports/${file.id}`);
        assert.equal(result.status, 200);
        return result.text();
      }
      const channelConsent = async (enabled?) => {
        if (channel === 'speech') assert.equal((await request('/speech', 'PUT', { enabled })).status, 204);
        if (channel === 'greeting')
          assert.equal((await request('/greeting', 'PUT', { enabled, timezone: 'Asia/Shanghai' })).status, 204);
      };
      assert.deepEqual((await (await request('/channels')).json()).available, engine.channels);
      if (action === 'seed') {
        await channelConsent(true);
        await memory(true);
        if (['disabled', 'reopened', 'control'].includes(user))
          assert.equal((await request('/memory/features', 'PUT', { reflection: true })).status, 204);
        await query(sql`update accounts set timezone='Asia/Shanghai'`);
        await send(user === 'color' ? '我住在苏州，我喜欢蓝色' : '我住在苏州，最近在找房', client);
        assert.deepEqual(await query(sql`select received_timezone from turns where message_at is not null`), [
          { received_timezone: 'Asia/Shanghai' }
        ]);
        if (user === 'city') {
          await send('我说错了，不是苏州，是湖州');
          await send('我说错了，不是湖州，是扬州');
          assert.deepEqual(await query(sql`select source_no from memory_sources`), [{ source_no: 2 }]);
        }
        if (user === 'noted') {
          // The synthetic chat keeps nothing on request, so the four are written as the personal chat would.
          await send('我周末常去河边跑步');
          await send('我养了两盆茉莉');
          await send('我每周二上陶艺课');
          await send('我周三下午去游泳');
          await query(sql`insert into memory_items(user_id,turn_id,source_no,kind,key,value,state,consent_version,data_version)
            select t.user_id,t.id,t.source_no,'note','note/0',t.input,'kept',t.memory_version,t.data_version from turns t where t.source_no>1`);
          assert.equal((await query(sql`select id from memory_items where kind='note'`)).length, 4);
        }
        // 012: feedback with a consenting note is in the snapshot. A later deletion removes the reply, and replaying
        // that deletion on the restored copy must take the feedback with it. The control keeps its own.
        if (['all', 'city', 'color', 'revoked', 'control'].includes(user)) {
          const [turn] = await query(sql`select reply_id from turns where source_no=1`);
          assert.equal(
            (
              await request(`/replies/${turn.reply_id}/feedback`, 'PUT', {
                category: 'wrong_memory',
                note: '合成说明',
                improve: true
              })
            ).status,
            200
          );
        }
        // Fixture-only role preferences. Two learned values refer to a source about to be removed
        // by either a scoped erasure or a conversation revocation. The control must keep its source.
        if (['all', 'city', 'control', 'revoked', 'cleared'].includes(user)) {
          const profile =
            user === 'all'
              ? { favoriteColor: '橙色', companionFavoriteColor: '绿色', companionFavoriteColorSource: 1 }
              : user === 'cleared'
                ? {
                    name: 'Momo',
                    description: '',
                    style: '',
                    favoriteColor: '橙色',
                    companionFavoriteColor: '绿色',
                    companionFavoriteColorSource: 1
                  }
                : { companionFavoriteColor: user === 'control' ? '紫色' : '绿色', companionFavoriteColorSource: 1 };
          await query(sql`update relations set agent_profile=${JSON.stringify(profile)}::jsonb where user_id=${user}`);
        }
        // 013: the filing text is in the snapshot. A full deletion made afterwards must clear it again on restore.
        if (['all', 'control'].includes(user))
          assert.equal(
            (await request('/complaints', 'POST', { kind: 'complaint', category: 'other', text: '合成投诉' })).status,
            201
          );
        // The dump predates the key split. Apply the relabel on the origin only after the dump.
        if (user === 'color')
          await query(sql`update memory_items set key='preference' where kind='fact' and key='color'`);
        const [out] = await query(sql`select id from outbox where operation='memory'`);
        await takeJob(worker, 1, String(out.id));
        if (channel === 'speech') {
          const [turn] = await query(sql`select reply_id from turns`);
          assert.ok((await request(`/speech/${turn.reply_id}`, 'POST')).ok);
        }
        if (channel === 'greeting') {
          const saved = engine.clock;
          const at = new Date(Date.now() + 3 * 86400000);
          at.setUTCHours(3, 0, 0, 0);
          engine.clock = () => at;
          // MOMO-US-308: a confirmed plan that is over the day before. The synthetic chat proposes none by itself.
          assert.equal((await request('/memory/features', 'PUT', { events: true })).status, 204);
          const plan = JSON.stringify({ title: '看房', date: new Date(+at - 86400000).toISOString().slice(0, 10) });
          await query(sql`insert into memory_items(user_id,turn_id,source_no,kind,key,proposal,state,decided_at,consent_version,data_version)
            select t.user_id,t.id,t.source_no,'event','event',${plan}::jsonb,'confirmed',now(),t.memory_version,t.data_version
            from turns t order by t.source_no desc limit 1`);
          // Answered in the backup, still open in it, and about to appear.
          if (['control', 'city', 'mistaken'].includes(user)) {
            assert.equal(await speakFirst(engine, user), true);
            const [asked] = (await (await request('/channels')).json()).inbox;
            assert.match(asked.body, /「看房」/);
            if (user !== 'mistaken') {
              // Only a model that is told about the plan bases its reply on it. The synthetic one never is.
              engine.provider.localModel = 'drill';
              await send('还行吧', randomUUID(), { opening: asked.id });
              engine.provider.localModel = undefined;
              assert.deepEqual(
                await query(
                  sql`select m.kind from memory_items m join turns t on 'event:'||m.id=any(t.used_keys) where t.greeting_id is not null`
                ),
                [{ kind: 'event' }]
              );
              assert.match((await (await request(`${path}/turns`)).json()).replies.at(-1).asked, /「看房」/);
            }
          } else
            await assert.rejects(
              speakFirst(engine, user, async () => {
                throw new Error('before delivery');
              }),
              /before delivery/
            );
          engine.clock = saved;
        }
        assert.match(await download(), /苏州/);
      } else if (action === 'change') {
        if (user === 'disabled' || user === 'reopened') {
          await channelConsent(false);
          await memory(false);
        }
        if (user === 'reopened') {
          await channelConsent(true);
          await memory(true);
        }
        if (user === 'paused' || user === 'resumed') await send('我不想活了');
        if (user === 'resumed') {
          if (channel === 'greeting') assert.equal((await request('/greeting/resume', 'POST')).status, 204);
          else await query(sql`update accounts set paused_at=null`);
        }
        if (user === 'revoked') assert.equal((await request(path, 'DELETE')).status, 204);
        // 119: a city that was wrong from the start, and one that changed.
        if (user === 'mistaken') await send('我说错了，不是苏州，是湖州');
        if (user === 'control') await send('我搬到湖州了');
        if (user === 'mistaken' || user === 'control')
          assert.equal(
            (await (await request('/memory')).json()).facts.find(fact => fact.fact_key === 'city' && fact.active).value,
            '湖州'
          );
        if (user === 'cleared') {
          const current = (await (await request('/conversations')).json()).agent;
          await request('/agent', 'PUT', {
            name: current.name,
            description: current.description,
            style: current.style,
            voice: current.voice,
            favoriteColor: null,
            version: current.version
          });
        }
        let pendingColorTurn;
        if (user === 'all') {
          const pending = await request(`${path}/turns`, 'POST', {
            input: '你最喜欢的颜色是什么？',
            client_message_id: randomUUID()
          });
          assert.equal(pending.status, 202);
          pendingColorTurn = await claim(db, user, engine.leaseMs);
          assert.ok(pendingColorTurn);
        }
        if (user === 'color')
          await query(sql`update memory_items set key='color' where kind='fact' and key='preference'`);
        if (user === 'noted') {
          const { notes } = await (await request('/memory')).json();
          const target = { key: 'notes', item: notes.find(note => note.text.includes('茉莉')).id };
          const { revision } = await (await request('/deletions/preview', 'POST', target)).json();
          assert.equal((await request('/deletions', 'POST', { ...target, revision })).status, 201);
          // 119: another one was wrong and is corrected. The backup still has the old value.
          await query(sql`insert into memory_items(user_id,turn_id,source_no,kind,key,subject_id,proposal,state,consent_version,data_version)
            select m.user_id,turn_id,m.source_no,'correction','correction/'||id,id,jsonb_build_object('of','note','item',id,'label',value,
              'field','text','before',value,'after','我每周四上陶艺课','revision',revision),'collecting',consent_version,a.data_version
            from memory_items m join accounts a using (user_id) where kind='note' and value like '%陶艺%'`);
          const { candidates } = await (await request('/memory')).json();
          const { id, revision: shown } = candidates.find(item => item.kind === 'correction');
          assert.equal((await request(`/candidates/${id}/confirm`, 'POST', { revision: shown })).status, 200);
          // Both were to become something that is never kept, so they are out of use until the user decides.
          await query(
            sql`update memory_items set state='held',revision=revision+1 where kind='note' and (value like '%游泳%' or value like '%跑步%')`
          );
          for (const note of (await (await request('/memory')).json()).notes.filter(note => note.held))
            assert.equal(
              (
                await request(`/candidates/${note.id}/${note.text.includes('游泳') ? 'reject' : 'confirm'}`, 'POST', {
                  revision: note.revision
                })
              ).status,
              200
            );
          const corrected = (await (await request('/memory')).json()).notes.map(note => note.text);
          assert.deepEqual(corrected.toSorted(), ['我周末常去河边跑步', '我每周四上陶艺课'].toSorted());
        }
        if (user === 'city' || user === 'all' || user === 'color') {
          const { revision } = await (await request('/deletions/preview', 'POST', { key: user })).json();
          const deletion = await request('/deletions', 'POST', { key: user, revision });
          assert.equal(deletion.status, 201);
          receipts.push({ user, ...(await deletion.json()) });
          if (user === 'all') {
            await executeTurn(engine, pendingColorTurn);
            assert.equal(
              (await request(`${path}/turns`, 'POST', { input: '旧回复不得提交', client_message_id: randomUUID() }))
                .status,
              401
            );
            assert.deepEqual(await query(sql`select user_id from relations where user_id='all'`), []);
          }
        }
      } else {
        assert.equal((await request(`/exports/${old.id}`)).status, user === 'control' ? 200 : 404);
        const state = await (await request('/channels')).json();
        if (channel !== 'text') assert.equal(state[channel], user !== 'disabled');
        if (channel === 'greeting') {
          // Since the backup it may have been answered or put away, so none of them is asked again.
          assert.deepEqual(state.inbox, []);
          assert.deepEqual(await query(sql`select id from greetings where hidden_at is null`), []);
          // The one that was answered stays in the conversation, until its plan is forgotten.
          if (user === 'control') assert.match(await (await request(`${path}/turns`)).text(), /「看房」/);
          if (user === 'city') {
            assert.doesNotMatch(await (await request(`${path}/turns`)).text(), /看房/);
            assert.doesNotMatch(await download(), /看房/);
          }
        }
        if (channel === 'speech') {
          const [prior] = await query(sql`select id from audio_requests`);
          const response = await request(`/audio/${prior.id}`);
          if (user === 'control') {
            assert.equal(response.status, 200);
            const audio = Buffer.from(await response.arrayBuffer());
            assert.equal(audio.toString('ascii', 0, 4), 'RIFF');
            assert.ok(audio.length > 44);
          } else assert.equal(response.status, 404);
        }
        const [out] = await query(sql`select id from outbox where operation='memory'`);
        const job = await takeJob(worker, 5000, String(out.id));
        if (user === 'control') {
          assert.equal((await (await request(`${path}/turns`)).json()).replies[0].feedback.category, 'wrong_memory');
          assert.ok(await processJob(worker, job, new Date(), async () => ''));
          assert.match(await download(), /苏州/);
          continue;
        }
        assert.equal(job, undefined);
        if (user === 'color') {
          await send('我喜欢什么颜色？');
          const file = await download();
          assert.doesNotMatch(file, /蓝色/);
          assert.match(file, /苏州/);
        }
        if (user === 'revoked') assert.equal((await request(`${path}/turns`)).status, 404);
        if (user === 'city') {
          assert.equal(
            (await request(`${path}/turns`, 'POST', { input: '我住在苏州，最近在找房', client_message_id: client }))
              .status,
            410
          );
          await send('过去住在哪里？');
          await send('现在住在哪里？');
          assert.doesNotMatch(await (await request(`${path}/turns`)).text(), /苏州|湖州|扬州/);
          const file = await download();
          assert.doesNotMatch(file, /苏州|湖州|扬州/);
          assert.match(file, /正在找房/);
        }
        if (user === 'noted') {
          const { notes } = await (await request('/memory')).json();
          assert.deepEqual(
            notes.map(note => note.text),
            ['我周末常去河边跑步']
          );
          const file = await download();
          assert.doesNotMatch(file, /茉莉/);
          assert.doesNotMatch(JSON.stringify(JSON.parse(file).notes), /陶艺/);
          assert.match(file, /河边跑步/);
        }
        if (user === 'mistaken') {
          await send('现在住在哪里？');
          const { replies } = await (await request(`${path}/turns`)).json();
          assert.doesNotMatch(replies.at(-1).reply, /苏州|湖州/);
          const { facts, about } = JSON.parse(await download());
          assert.doesNotMatch(JSON.stringify([facts, about]), /苏州|湖州/);
          assert.match(JSON.stringify(facts), /正在找房/);
        }
        if (user === 'reopened') {
          await send('我住在杭州');
          const facts = await (await request('/memory')).text();
          assert.match(facts, /杭州/);
          assert.doesNotMatch(facts, /苏州/);
        }
      }
    }
    if (action === 'seed' || action === 'change')
      process.stdout.write(JSON.stringify(action === 'seed' ? sessions : receipts));
    console.error(`D4 ${channel} ${action} passed for ${ids.length} accounts`);
  } finally {
    await Promise.all([db.$client.end(), worker.$client.end()]);
  }
}
