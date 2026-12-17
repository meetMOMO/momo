// Ephemeral signers and synthetic profiles exist in this process only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { sql, connect, processJob, takeJob } from '@meetmomo/momo-database';
import { roles, authorizedScope, blankDossier, signedData } from '@meetmomo/momo-admission';
import { fixture } from './fixture.ts';
import { version } from '@meetmomo/momo-core';
import { Refused } from '@meetmomo/momo-llm';

async function candidate(t?) {
  const f = await fixture(t);
  const { a, engine, config } = f;
  const current = {
    build: 'integration-fixture',
    environment: 'isolated',
    model: version.model,
    policy: version.safety,
    config: 'beta-off',
    region: config.users.get(a.user).region,
    cohort: 'synthetic',
    minimumAge: 18,
    invitation: 'fixture',
    channel: 'text' as const,
    receivers: ['test-provider']
  };
  const profile = { cohort: current.cohort, region: current.region, channel: 'text' as const, age: 18, invited: true };
  const dossier = blankDossier(structuredClone(current));
  dossier.decision = 'eligible';
  for (const row of dossier.evidence)
    Object.assign(row, { result: 'pass', owner: 'synthetic', reference: `test/${row.key}`, retest: 'test' });
  const trust = {};
  for (const role of roles) {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    trust[role] = publicKey;
    dossier.signatures[role] = sign(null, signedData(dossier), privateKey).toString('base64');
  }
  // Profiles come from the server, never from a login form or cookie supplied by a client.
  engine.admit = user =>
    user === a.user &&
    !engine.channels.greeting &&
    !engine.channels.speech &&
    authorizedScope(current, dossier, trust, profile);
  const login = (account?) =>
    account.request('/login', 'POST', { user: account.user, password: config.users.get(account.user).password }, '');
  return { ...f, current, profile, dossier, login };
}

test('206.2 · approved fixture admits only its invited text cohort, existing cookies cannot widen it', async t => {
  const { a, b, profile, login, engine, calls } = await candidate(t);
  assert.equal((await login(a)).status, 200);
  assert.equal((await login(b)).status, 401);
  assert.equal((await b.request('/conversations')).status, 401);
  assert.deepEqual((await (await a.request('/channels')).json()).available, { greeting: false, speech: false });
  for (const path of ['/speech', '/greeting'])
    assert.equal((await a.request(path, 'PUT', { enabled: true })).status, 404);
  for (const change of [
    { age: 17 },
    { invited: false },
    { region: 'other' },
    { cohort: 'other' },
    { channel: 'speech' },
    { channel: 'greeting' }
  ]) {
    const original = { ...profile };
    Object.assign(profile, change);
    assert.equal((await login(a)).status, 401);
    assert.equal((await a.send('合成测试')).status, 401);
    Object.assign(profile, original);
  }
  assert.deepEqual(calls, []);
  assert.equal((await a.send('合成测试')).status, 202);
  await a.run();
  assert.deepEqual(calls, ['generate', 'review']);
  assert.equal((await a.history()).replies.length, 1);
  engine.channels.speech = true;
  assert.equal((await a.request('/channels')).status, 401);
});

test('206.1 · changed build, receiver, evidence, decision or signature stops login, history and queued dispatch', async t => {
  const { a, login, current, dossier, calls } = await candidate(t);
  await a.send('合成请求');
  const turn = await a.next();
  for (const change of [
    () => (current.build = 'changed'),
    () => current.receivers.push('new'),
    () => dossier.evidence.pop(),
    () => (dossier.evidence[0].reference = 'changed'),
    () => (dossier.decision = 'hold'),
    () => (dossier.signatures.privacy = dossier.signatures.engineering)
  ]) {
    const saved = structuredClone({ current, dossier });
    change();
    assert.equal((await login(a)).status, 401);
    assert.equal((await a.request(`/conversations/${a.id}/turns`)).status, 401);
    await a.run(turn);
    assert.deepEqual(calls, []);
    Object.assign(current, saved.current);
    Object.assign(dossier, saved.dossier);
  }
  assert.deepEqual(await a.query(sql`select id from call_attempts`), []);
});

test('206.2 · scope withdrawal closes an open subscription and blocks reconnect', async t => {
  const { a, profile } = await candidate(t);
  const path = `/conversations/${a.id}/events`;
  const stream = await a.request(path);
  const reader = stream.body.getReader();
  t.after(() => reader.cancel());
  assert.match(Buffer.from((await reader.read()).value).toString(), /event: change/);
  profile.invited = false;
  assert.match(Buffer.from((await reader.read()).value).toString(), /event: unavailable/);
  assert.equal((await reader.read()).done, true);
  assert.equal((await a.request(path)).status, 401);
});

for (const phase of ['generation', 'retry', 'review', 'commit'])
  test(`206.2 · withdraw before ${phase} stops new dispatch and delivery`, async t => {
    const { a, engine, profile, provider, calls } = await candidate(t);
    await a.send('合成输入');
    engine.beforeDispatch = async purpose => {
      if (purpose === phase) profile.invited = false;
    };
    if (phase === 'retry')
      provider.generate = async () => {
        calls.push('generate');
        profile.invited = false;
        throw new Refused();
      };
    if (phase === 'commit')
      provider.review = async () => {
        calls.push('review');
        profile.invited = false;
        return true;
      };
    await a.run();
    assert.deepEqual(calls, phase === 'generation' ? [] : phase === 'commit' ? ['generate', 'review'] : ['generate']);
    assert.deepEqual(await a.query(sql`select id from turns where reply is not null`), []);
  });

test('206.2 · in-flight provider aborted on evidence change, late response cannot commit', async t => {
  const { a, provider, dossier } = await candidate(t);
  const started = Promise.withResolvers<AbortSignal>(),
    resume = Promise.withResolvers<string>();
  provider.generate = async (_prompt, _id, signal) => {
    started.resolve(signal);
    return resume.promise;
  };
  await a.send('合成输入');
  const running = a.run();
  const signal = await started.promise;
  dossier.decision = 'hold';
  await running;
  assert.equal(signal.aborted, true);
  resume.resolve('迟到的合成结果');
  assert.deepEqual(await a.query(sql`select id from turns where reply is not null`), []);
  assert.deepEqual(await a.query(sql`select purpose,outcome from call_attempts`), [
    { purpose: 'generation', outcome: 'unknown' }
  ]);
});

test('206.2 · withdrawn invitation stops queued memory extraction before any outbound attempt', async t => {
  const { a, engine, profile } = await candidate(t);
  const worker = connect(process.env.TEST_WORKER_URL);
  t.after(() => worker.$client.end());
  assert.equal((await a.request('/memory', 'PUT', { enabled: true })).status, 204);
  await a.send('我住在昆明');
  const turn = await a.run();
  const [event] = await a.query(sql`select id from outbox where reference=${turn.id}`);
  const job = await takeJob(worker, 5000, event.id);
  let sent = 0;
  assert.equal(
    await processJob(worker, job, new Date(), async () => '', {
      admit: engine.admit,
      beforeDispatch: async () => {
        profile.invited = false;
      },
      extract: async () => {
        sent++;
        return [];
      }
    }),
    false
  );
  assert.equal(sent, 0);
  assert.deepEqual(await a.query(sql`select id from call_attempts where purpose='memory'`), []);
});
