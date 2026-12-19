// Run the shipped API and Worker as separate processes. All signers are ephemeral, with no private keys in the mounts.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { rehearseText } from '../../apps/eval/dist/rehearsal.js';
import { registry, rehearsalScope } from '../../packages/admission/dist/index.js';
import { rehearsal } from '../../packages/admission/tests/fixture.ts';
import { laboratory } from '../lab.mjs';

async function eventually(check) {
  const end = Date.now() + 12000;
  do {
    if (await check()) return;
    await wait(125);
  } while (Date.now() < end);
  throw Error('state transition timed out');
}
await laboratory(async ({ start, docker, compose, psql }) => {
  // Freeze the expected image before launching either process, even for an isolated Compose project.
  const candidate = JSON.parse(compose('config', '--format', 'json')).services.api.image;
  const image = docker(['image', 'inspect', '--format', '{{.Id}}', candidate]);
  const { env, decide, profile, cleanup } = rehearsal(image.slice(7));
  const options = [
    '-v',
    `${env.MOMO_ADMISSION_DIR}:/run/decision:ro`,
    '-v',
    `${env.MOMO_ADMISSION_TRUST}:/run/trust:ro`,
    ...Object.entries({ ...env, MOMO_ADMISSION_DIR: '/run/decision', MOMO_ADMISSION_TRUST: '/run/trust' }).flatMap(
      ([key, value]) => ['-e', `${key}=${value}`]
    )
  ];
  try {
    const scope = rehearsalScope(image.slice(7), env.MOMO_ADMISSION_REGION);
    const api = await start('api', options);
    assert.equal(docker(['inspect', '--format', '{{.Image}}', api.id]), image);
    const readers = [api.id];
    // A host rename may not be visible in every bind mount yet. Start assertions only once
    // the container sees the exact bytes, never retry a business request to make it pass.
    async function mounted(kind) {
      const [host, container, name] =
        kind === 'profiles'
          ? [env.MOMO_ADMISSION_TRUST, 'trust', 'profiles.json']
          : [env.MOMO_ADMISSION_DIR, 'decision', 'dossier.json'];
      const expected = createHash('sha256')
        .update(readFileSync(join(host, name)))
        .digest('hex');
      for (const id of readers) {
        let stale = 0;
        await eventually(() => {
          const match = docker(['exec', id, 'sha256sum', `/run/${container}/${name}`]).startsWith(expected + ' ');
          if (!match) stale++;
          return match;
        });
        if (stale) console.log('bind mount propagation', kind, stale);
      }
    }
    const decisions = [];
    async function publish(stage, eligible, change) {
      decide(change);
      await mounted('dossier');
      const dossier = JSON.parse(readFileSync(join(env.MOMO_ADMISSION_DIR, 'dossier.json'), 'utf8'));
      const report = rehearseText(scope, dossier, registry(env.MOMO_ADMISSION_TRUST));
      assert.equal(report.matched, true, stage);
      assert.equal(report.eligible, eligible, stage);
      assert.equal(report.signers.filter(s => s.status === 'verified').length, 4, stage);
      const allowed = report.cases.filter(c => c.allowed).map(c => c.id);
      assert.deepEqual(allowed, eligible ? ['in-scope'] : [], stage);
      decisions.push({ stage, payloadSHA256: report.payloadSHA256, allowed });
      return report;
    }
    let cookie = '';
    async function call(path, method = 'GET', body) {
      return fetch(`${api.url}/api/chat${path}`, {
        method,
        headers: { cookie, 'content-type': 'application/json', 'X-Momo': 'chat' },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(5000)
      });
    }
    const login = key => call('/login', 'POST', { user: `synthetic-${key}`, password: `local-${key}` });
    const checked = new Set();
    function checkAccess(report, id, response) {
      const entry = report.cases.find(c => c.id === id);
      assert.ok(entry, id);
      const denial = id === 'speech' || id === 'greeting' ? 404 : 401;
      assert.equal(response.status, entry.allowed ? 200 : denial, id);
      if (report.eligible) checked.add(id);
    }
    assert.equal((await login('a')).status, 401);
    const incomplete = await publish('missing-deployment', false, d => {
      d.evidence = d.evidence.filter(item => item.key !== 'deployment');
    });
    assert.equal(incomplete.evidence.find(row => row.key === 'deployment').result, 'missing');
    checkAccess(incomplete, 'in-scope', await login('a'));
    const open = await publish('allow', true);
    assert.equal((await login('b')).status, 401);
    const authorized = await login('a');
    checkAccess(open, 'in-scope', authorized);
    cookie = authorized.headers.get('set-cookie').split(';')[0];
    assert.deepEqual((await (await call('/channels')).json()).available, { speech: false, greeting: false });
    for (const [id, invalid] of [
      ['under-minimum-age', { age: scope.minimumAge - 1 }],
      ['not-invited', { invited: false }],
      ['other-region', { region: `${scope.region}-outside` }],
      ['other-cohort', { cohort: `${scope.cohort}-outside` }]
    ]) {
      profile(invalid);
      await mounted('profiles');
      checkAccess(open, id, await login('a'));
      checkAccess(open, id, await call('/channels'));
      profile();
      await mounted('profiles');
      checkAccess(open, 'in-scope', await call('/channels'));
    }
    for (const channel of ['greeting', 'speech'])
      checkAccess(open, channel, await call(`/${channel}`, 'PUT', { enabled: true }));
    assert.deepEqual(checked, new Set(open.cases.map(c => c.id)));
    assert.equal((await call('/memory', 'PUT', { enabled: true })).status, 204);
    const { id } = await (await call('/conversations', 'POST')).json();
    const turns = `/conversations/${id}/turns`;
    async function send(input) {
      const r = await call(turns, 'POST', { input, client_message_id: randomUUID() });
      assert.equal(r.status, 202);
      const { id } = await r.json();
      assert.match(id, /^[a-f0-9-]{36}$/);
      await eventually(
        () => psql(`select count(*) from turns where id='${id}' and state='committed' and kind='normal'`) === '1'
      );
    }
    await send('我现在住在成都');
    const { revision } = await (await call('/deletions/preview', 'POST', { key: 'city' })).json();
    assert.equal((await call('/deletions', 'POST', { key: 'city', revision })).status, 201);
    await send('我在找房');
    assert.equal((await call('/exports', 'POST')).status, 202);
    const suspended = () =>
      psql("select count(*) from outbox where operation in ('memory','export') and state='queued' and claim_no=0");
    const calls = () => psql("select count(*) from call_attempts where purpose='memory'");
    assert.equal(suspended(), '2');
    const hold = await publish('withdraw', false, d => {
      d.decision = 'hold';
    });
    checkAccess(hold, 'in-scope', await call(turns));
    checkAccess(hold, 'in-scope', await login('a'));
    const worker = await start('worker', options);
    readers.push(worker.id);
    assert.equal(docker(['inspect', '--format', '{{.Image}}', worker.id]), image);
    await mounted('dossier');
    await eventually(
      () => psql("select count(*) from outbox where operation in ('online','external') and state='done'") === '2'
    );
    await wait(650);
    assert.equal(suspended(), '2');
    assert.equal(calls(), '0');
    assert.equal(psql('select count(*) from exports where body is not null'), '0');
    const restored = await publish('restore', true);
    assert.equal(restored.payloadSHA256, open.payloadSHA256);
    await eventually(
      () =>
        psql("select count(*) from outbox where operation in ('memory','export') and state='done' and claim_no=1") ===
        '2'
    );
    assert.equal(calls(), '1');
    assert.equal(psql("select count(*) from memory_items where kind='fact' and state='confirmed'"), '1');
    assert.equal(psql('select count(*) from exports where body is not null'), '1');
    checkAccess(restored, 'in-scope', await call(turns));
    const closed = await publish('close', false, d => {
      d.decision = 'hold';
    });
    assert.equal(closed.payloadSHA256, hold.payloadSHA256);
    checkAccess(closed, 'in-scope', await call(turns));
    console.log(
      JSON.stringify({
        image,
        scope: 'synthetic-only',
        decisions,
        compared: [...checked],
        deniedProfileChanges: 4,
        paused: 2,
        cleanup: 2,
        paidWhilePaused: 0,
        completedOnce: 2,
        final: 'hold'
      })
    );
  } finally {
    cleanup();
  }
});
