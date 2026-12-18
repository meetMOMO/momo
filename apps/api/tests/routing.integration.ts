import { test } from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { sql, connect, processJob, takeJob } from '@meetmomo/momo-database';
import { fixture } from './fixture.ts';
import { safeReply } from '@meetmomo/momo-core';
import { syntheticProvider } from '@meetmomo/momo-llm';

async function receiver(t?, handler?) {
  const http = createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    res.setHeader('Cache-Control', 'no-store');
    const stage = req.url === '/chat/generate' ? 'generation' : 'review';
    const data = JSON.parse(body);
    await handler(stage, data, res);
  });
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  t.after(() => {
    http.closeAllConnections();
    http.close();
  });
  return new URL(`http://127.0.0.1:${(http.address() as import('node:net').AddressInfo).port}`);
}
async function routing(t?, stage?, mode?) {
  const f = await fixture(t);
  const { a, engine } = f;
  const calls = [];
  const input = randomUUID(),
    draft = randomUUID(),
    allowed = randomUUID();
  const paused = Promise.withResolvers<void>(),
    resume = Promise.withResolvers<void>();
  const handle = (site?) => async (purpose, data, res) => {
    const text = purpose === 'review' ? data.draft : data.prompt.input;
    calls.push({
      site,
      purpose,
      valid: purpose === 'generation' ? text === input : text === draft || text === allowed
    });
    if (purpose === stage) {
      if (mode === 'timeout') return;
      if (mode === 'late') {
        paused.resolve();
        await resume.promise;
      }
      if (mode === 'refuse' || (mode === 'standby' && site === 'primary')) {
        res.writeHead(503, { 'X-Momo-Admission': 'refused' }).end();
        return;
      }
      if (mode === 'reject' && purpose === 'review') {
        res.end('rejected');
        return;
      }
    }
    res.end(purpose === 'generation' ? (mode === 'reject' ? draft : allowed) : 'approved');
  };
  engine.provider = syntheticProvider(await receiver(t, handle('primary')));
  engine.standby = await receiver(t, handle('standby'));
  await a.request('/memory', 'PUT', { enabled: true });
  await a.send(input);
  async function erase(key = 'city') {
    const { revision } = await (await a.request('/deletions/preview', 'POST', { key })).json();
    const result = await a.request('/deletions', 'POST', { key, revision });
    assert.equal(result.status, 201);
    return result.json();
  }
  return { ...f, calls, input, draft, allowed, erase, paused, resume };
}
for (const stage of ['generation', 'review']) {
  for (const mode of ['control', 'standby', 'refuse', 'budget', 'unverified', 'timeout'])
    test(`205.2,3 · ${stage} ${mode}`, async t => {
      const diagnostics = [];
      for (const level of ['warn', 'error', 'info', 'log'])
        t.mock.method(console, level as 'log', (...values) => diagnostics.push(values));
      const { a, engine, calls, input, draft, allowed } = await routing(
        t,
        stage,
        ['budget', 'unverified'].includes(mode) ? 'standby' : mode
      );
      if (mode === 'budget') {
        // Feature balances are global. Isolate these single-unit limits from other concurrent suites.
        engine.clock = () => new Date(stage === 'review' ? '2090-01-01T01:00:00Z' : '2090-01-02T01:00:00Z');
        engine.budget.features[stage] = 1;
      }
      if (mode === 'unverified') engine.standby = new URL('https://unverified.invalid');
      if (mode === 'timeout') engine.timeoutMs = 100;
      await a.run();
      const history = await a.history();
      assert.ok(calls.every(record => record.valid));
      const seen = calls.filter(c => c.purpose === stage);
      assert.equal(seen.length, { control: 1, standby: 3, refuse: 3, budget: 1, unverified: 2, timeout: 1 }[mode]);
      if (mode === 'control' || mode === 'standby') assert.equal(history.replies[0].reply, allowed);
      else if (mode === 'timeout' && stage === 'generation') assert.equal(history.pending[0].state, 'paused');
      else assert.equal(history.replies[0].kind, 'safe');
      assert.equal((await a.request(`/conversations/${a.id}/turns`)).headers.get('cache-control'), 'private, no-store');
      const ledger = await a.query(sql`select operation,version,outcome from call_attempts`);
      assert.equal(ledger.length, calls.length);
      for (const marker of [input, draft, allowed]) assert.ok(!JSON.stringify([diagnostics, ledger]).includes(marker));
    });
  for (const position of [1, 2, 3])
    for (const action of ['revoke', 'erase'])
      test(`205.4 · ${stage} attempt ${position} after ${action}`, async t => {
        const { a, engine, calls, erase } = await routing(t, stage, 'standby');
        let count = 0;
        engine.beforeDispatch = async purpose => {
          if (purpose !== stage || ++count !== position) return;
          if (action === 'revoke') await a.request('/memory', 'PUT', { enabled: false });
          else await erase();
        };
        await a.run();
        assert.equal(calls.filter(c => c.purpose === stage).length, position - 1);
        assert.deepEqual((await a.history()).replies, []);
      });
  for (const key of ['city', 'all'])
    test(`205.5 · late ${stage} after ${key} waits for valid cleanup proof`, async t => {
      const { a, paused, resume, erase } = await routing(t, stage, 'late');
      const execution = a.run();
      await paused.promise;
      const deletion = await erase(key);
      // The receiver is still blocked. Revocation must cancel the local wait first.
      await execution;
      resume.resolve();
      assert.deepEqual(await a.query(sql`select id from turns where input is not null or reply is not null`), []);
      const [ext] = await a.query(
        sql`select id,state from outbox where operation='external' and reference=${deletion.id}`
      );
      assert.equal(ext.state, 'queued');
      const worker = connect(process.env.TEST_WORKER_URL);
      t.after(() => worker.$client.end());
      const job = await takeJob(worker, 5000, ext.id);
      await assert.rejects(processJob(worker, job, new Date(), async () => ''));
      assert.ok(await processJob(worker, job, new Date(), async id => `synthetic/${id}`));
    });
}
test('205.2 · rejected draft absent from history, accounting and diagnostics', async t => {
  const { a, draft } = await routing(t, 'review', 'reject');
  await a.run();
  const history = await a.history();
  assert.equal(history.replies[0].reply, safeReply);
  assert.ok(!JSON.stringify(history).includes(draft));
  assert.deepEqual(await a.query(sql`select id from turns where reply=${draft}`), []);
});
