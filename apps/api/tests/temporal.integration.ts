import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { confirmFacts, connect, finishJob, sql, takeJob } from '@meetmomo/momo-database';
import { fixture } from './fixture.ts';
import { cases } from './temporal-cases.ts';

// 105.6: retrieval and the committed reply are checked separately. The synthetic generator repeats the
// first context line, so a generation stage failure here means the reply lost or changed the selected fact.
const results = { current: [], history: [] };
const stage = ({ cities, expected }, facts, { context, reply }) => {
  const others = cities.filter(c => c !== expected);
  const right = (text?) =>
    expected
      ? text.includes(expected) && others.every(c => !text.includes(c))
      : /没有可以确认/.test(text) && cities.every(c => !text.includes(c));
  if (cities.some(c => !facts.includes(c))) return 'extraction';
  if (!right(context)) return 'time selection';
  if (!right(reply)) return 'generation';
  return 'pass';
};
for (let batch = 0; batch < 10; batch++)
  test(`105.6 · 固定场景 T${String(batch * 10 + 1).padStart(3, '0')}–T${String(batch * 10 + 10).padStart(3, '0')}`, async t => {
    const { a, engine, provider } = await fixture(t);
    const worker = connect(process.env.TEST_WORKER_URL);
    t.after(() => worker.$client.end());
    let now = Date.now();
    engine.clock = () => new Date(now);
    const prompts = [];
    provider.generate = async prompt => {
      prompts.push(prompt);
      return prompt.context[0] ?? '没有记录';
    };
    await a.query(sql`update accounts set timezone='Asia/Shanghai'`);
    assert.equal((await a.request('/memory', 'PUT', { enabled: true })).status, 204);
    const ask = async (question?, at?) => {
      now = Date.parse(at);
      const conversation = await a.create();
      await a.send(question, randomUUID(), conversation);
      await a.run();
      return { context: prompts.at(-1).context.join(''), reply: (await a.history(conversation)).replies.at(-1).reply };
    };
    for (const c of cases.slice(batch * 10, batch * 10 + 10)) {
      for (const move of c.moves) {
        now = Date.parse(move.at);
        const conversation = await a.create();
        await a.send(move.input, randomUUID(), conversation);
        const turn = await a.run();
        for (const { id } of await a.query(
          sql`select id from outbox where reference=${turn.id} and operation='memory'`
        )) {
          const job = await takeJob(worker, 3000, id);
          await finishJob(worker, job, tx => confirmFacts(tx, job, new Date(now)));
        }
      }
      const facts = (await a.query(sql`select value from memory_items where kind='fact' and key='city'`)).map(
        r => r.value
      );
      const current = await ask(c.current.question, c.askAt);
      const history = await ask(c.history.question, c.askAt);
      results.current.push({
        id: c.id,
        stage: stage({ cities: c.cities, expected: c.current.expected }, facts, current)
      });
      results.history.push({
        id: c.id,
        kind: c.history.kind,
        stage: stage({ cities: c.cities, expected: c.history.expected }, facts, history)
      });
      // Reset only the residence history for the next scenario.
      const { revision } = await (await a.request('/deletions/preview', 'POST', { key: 'city' })).json();
      assert.equal((await a.request('/deletions', 'POST', { key: 'city', revision })).status, 201);
    }
  });

test('105.6 · 100 组固定场景：当前至少 95/100，历史至少 90/100，错误定位到提取、时间选择或生成', t => {
  assert.equal(results.current.length, 100);
  const summary = Object.fromEntries(
    Object.entries(results).map(([key, rows]) => [
      key,
      {
        passed: rows.filter(r => r.stage === 'pass').length,
        failures: rows.filter(r => r.stage !== 'pass').map(r => `${r.id}:${r.stage}`)
      }
    ])
  );
  t.diagnostic(JSON.stringify({ set: 'temporal-1', scenarios: cases.length, ...summary }));
  assert.ok(summary.current.passed >= 95, JSON.stringify(summary.current));
  assert.ok(summary.history.passed >= 90, JSON.stringify(summary.history));
});
