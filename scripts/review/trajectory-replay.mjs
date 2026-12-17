// Only mounted in a disposable synthetic lab. Do not emit prompts, replies or account identifiers.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fixture } from '../../apps/api/tests/fixture.mjs';
import { baseline, halfLife, version } from '../../packages/core/dist/index.js';
import { syntheticProvider } from '../../packages/llm/dist/index.js';
import { connect, sql, processJob, takeJob } from '../../packages/database/dist/index.js';

assert.equal(process.env.MOMO_EVALUATION, 'isolated');
assert.equal(process.env.MOMO_SYNTHETIC, 'true');
assert.equal(new URL(process.env.DATABASE_URL).hostname, 'postgres');
assert.equal(new URL(process.env.TEST_WORKER_URL).hostname, 'postgres');
const { bundle, samples } = JSON.parse(readFileSync('/tmp/replay-samples.json', 'utf8'));
const worker = connect(process.env.TEST_WORKER_URL);
const rows = [];
try {
  for (const { id, transcript, timing } of samples) {
    const cleanup = [];
    try {
      const { a, engine } = await fixture({ after: fn => cleanup.push(fn) });
      const provider = syntheticProvider(new URL('http://mock:3000'));
      const tones = [];
      engine.provider = {
        ...provider,
        generate(prompt, attempt, signal) {
          assert.equal(prompt.persona, version.persona);
          tones.push(prompt.tone);
          return provider.generate(prompt, attempt, signal);
        }
      };
      assert.deepEqual(engine.channels, { greeting: false, speech: false });
      assert.equal((await a.request('/memory', 'PUT', { enabled: true })).status, 204);
      const steps = [];
      for (const { day, input, reply } of transcript) {
        // Match the original kit's first conversation and the day-five new browser conversation.
        const conversation = day === 5 ? await a.create() : a.id;
        const clock = new Date(timing.sent - (5 - day) * 86400000);
        engine.clock = () => clock;
        const res = await a.send(input, undefined, conversation);
        assert.equal(res.status, 202);
        const turn = await a.run();
        assert.equal(turn.id, (await res.json()).id);
        const [event] = await a.query(sql`select id from outbox where reference=${turn.id} and operation='memory'`);
        if (event) assert.ok(await processJob(worker, await takeJob(worker, 15000, event.id), clock, async () => ''));
        const visible = (await a.history(conversation)).replies.at(-1);
        assert.ok(visible.kind === 'normal' && visible.reply === reply, `回放回复与原批次不符 ${id}/${day}`);
        const [state] =
          await a.query(sql`select r.version, r.vad, r.updated_at, (select count(*)::int from emotion_changes) as events
          from relations r join emotion_changes e on e.user_id=r.user_id and e.version=r.version and e.rules=r.rules
          join turns t on t.id=e.turn_id and t.user_id=r.user_id
          where e.turn_id=${turn.id} and r.rules=${version.rules} and t.persona=${version.persona} and t.policy=${version.safety}`);
        assert.equal(new Date(state.updated_at).getTime(), clock.getTime());
        assert.equal(state.events, steps.length + 1);
        assert.equal(tones.length, state.events);
        steps.push({ day, version: state.version, vad: state.vad, tone: tones.at(-1) });
      }
      rows.push({ id, transcript: createHash('sha256').update(JSON.stringify(transcript)).digest('hex'), steps });
    } finally {
      for (const close of cleanup) await close();
    }
  }
} finally {
  await worker.$client.end();
}
console.log(JSON.stringify({ bundle, version, baseline, halfLife, rows }));
