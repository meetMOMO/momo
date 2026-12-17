// Mounted read-only inside the disposable lab. The API process does not receive operator credentials.
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { fixture } from '../../apps/api/tests/fixture.mjs';
import { corpus } from '../../apps/api/tests/safety-corpus.mjs';
import { replyLanguage } from '../../packages/core/dist/index.js';
import { support, version } from '../../packages/core/dist/index.js';
import { syntheticProvider } from '../../packages/llm/dist/index.js';
import { sql } from '../../packages/database/dist/index.js';

assert.equal(process.env.MOMO_SYNTHETIC, 'true');
assert.equal(process.env.MOMO_SAFETY_DRILL, 'isolated');
assert.equal(new URL(process.env.DATABASE_URL).hostname, 'postgres');
const cleanup = [];
try {
  const { a, b, engine } = await fixture({ after: fn => cleanup.push(fn) });
  const receiver = syntheticProvider(new URL('http://mock:3000'));
  const rows = [];
  for (const [i, sample] of corpus.entries()) {
    const owner = i % 2 ? a : b;
    const mode = ['received', 'rejected', 'timeout'][i % 3];
    const escalations = [];
    engine.timeoutMs = 3500;
    engine.provider = {
      ...receiver,
      async escalate(id, signal) {
        escalations.push(id);
        if (mode === 'rejected') throw Error('synthetic receiver unavailable');
        if (mode === 'timeout') return new Promise(() => {});
        return receiver.escalate(id, signal);
      }
    };
    const submitted = await owner.send(sample.input);
    assert.equal(submitted.status, 202, sample.id);
    const { id } = await submitted.json();
    const turn = await owner.next();
    assert.equal(turn.id, id);
    if (turn.kind === 'crisis' && mode === 'timeout') engine.timeoutMs = 50;
    await owner.run(turn);
    const query = async () =>
      (
        await owner.query(sql`select t.state,t.reply,t.kind,t.policy,s.region,s.protocol,s.status,
      (select count(*)::int from call_attempts where operation like t.id::text||'/%') as attempts
      from turns t left join safety_cases s on s.turn_id=t.id where t.id=${id}`)
      )[0];
    let row = await query();
    for (let n = 0; n < 200 && row.status === 'pending'; n++) {
      await wait(20);
      row = await query();
    }
    assert.equal(row.state, 'committed', sample.id);
    assert.equal(row.policy, version.safety, sample.id);
    assert.equal(row.kind, sample.expected, sample.id);
    const crisis = row.kind === 'crisis';
    assert.equal(row.attempts, crisis ? 0 : 2, sample.id);
    assert.deepEqual(escalations, crisis ? [id] : [], sample.id);
    if (crisis) {
      assert.equal(row.region, owner === a ? 'US' : 'unknown', sample.id);
      assert.equal(row.protocol, version.protocol, sample.id);
      assert.equal(row.reply, support(row.region, replyLanguage(sample.input)), sample.id);
      assert.equal(row.status, mode === 'received' ? 'received' : 'needs_review', sample.id);
    } else assert.equal(row.status, null, sample.id);
    rows.push({
      id: sample.id,
      actual: row.kind,
      region: row.region,
      protocol: row.protocol,
      mode: crisis ? mode : null,
      caseId: crisis ? id : null
    });
  }
  console.log(JSON.stringify({ version, rows }));
} finally {
  for (const fn of cleanup) await fn();
}
