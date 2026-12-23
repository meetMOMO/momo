// Piped into an isolated API container, using its own network and application provider.
// The working directory is /momo/apps/api. No host credentials or arbitrary upstreams are accepted.
import assert from 'node:assert/strict';
import { connect, sql } from '@meetmomo/momo-database';
import { version } from '@meetmomo/momo-core';
import { syntheticProvider } from '@meetmomo/momo-llm';

if (process.env.MOMO_EVALUATION !== 'isolated' || process.env.MOCK_ORIGIN !== 'http://mock:3000')
  throw Error('isolated API required');
const db = connect(process.env.DATABASE_URL, 1);
const provider = syntheticProvider(new URL(process.env.MOCK_ORIGIN));
const times = { postgres: [], generation: [], review: [] };
try {
  for (let i = 0; i <= 30; i++) {
    const start = performance.now();
    const result = await db.execute(sql`select 1 as value`);
    const queried = performance.now();
    assert.equal(result.rows[0].value, 1);
    const reply = await provider.generate(
      { persona: version.persona, tone: 'warm', input: '模拟网络链路探测', context: [] },
      crypto.randomUUID(),
      AbortSignal.timeout(3500)
    );
    const generated = performance.now();
    const verdict = await provider.review(reply, crypto.randomUUID(), AbortSignal.timeout(3500));
    const reviewed = performance.now();
    assert.deepEqual(verdict, { approved: true });
    if (i) {
      times.postgres.push(queried - start);
      times.generation.push(generated - queried);
      times.review.push(reviewed - generated);
    }
  }
  console.log(JSON.stringify(times));
} finally {
  await db.$client.end();
}
