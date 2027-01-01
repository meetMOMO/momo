import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { connect, processJob, sql, takeJob, finishJob, verifyCleanup } from '@meetmomo/momo-database';
import { prepareDraft } from '@meetmomo/momo-llm';
import { fixture } from './fixture.ts';

async function setup(t: TestContext) {
  const { a, engine, provider } = await fixture(t, { reviewUser: 'local:' + randomUUID().replaceAll('-', '') });
  const worker = connect(process.env.TEST_WORKER_URL);
  t.after(() => worker.$client.end());
  const clock = new Date('2026-01-01T00:00:00+08:00');
  engine.clock = () => new Date(clock);
  let promptText = '';
  provider.localModel = 'test';
  provider.generate = async prompt => {
    promptText = JSON.stringify(prompt);
    return prepareDraft(prompt, '普通回复');
  };
  await a.query(sql`update accounts set timezone='Asia/Shanghai'`);
  const memory = async (enabled: boolean) => assert.equal((await a.request('/memory', 'PUT', { enabled })).status, 204);
  await memory(true);
  const send = async (text: string, id = a.id) => {
    assert.equal((await a.send(text, randomUUID(), id)).status, 202);
    const turn = await a.run();
    const [pending] = await a.query(sql`select id from outbox where reference=${turn.id} and operation='memory'`);
    if (pending) assert.ok(await processJob(worker, await takeJob(worker, 15000, pending.id), clock, async () => ''));
    const visible = (await a.history(id)).replies.at(-1);
    assert.equal(visible.kind, 'normal');
    return visible.reply as string;
  };
  return { a, worker, memory, clock, send, prompt: () => promptText };
}

test('105.5 · 日期只取授权区间内的找房或求职近况，撤权与删除后不回流', async t => {
  const { a, clock, send, memory, prompt } = await setup(t);
  await send('我在找房');
  await send('我正在找工作');
  clock.setTime(+clock + 30 * 86400000);
  const id = await a.create();
  const ask = (text: string) => send(text, id);
  assert.match(await ask('昨天我还在找房吗？'), /2026-01-30.*正在找房/);
  assert.match(await ask('我现在还在找房吗？'), /没有可以确认/);
  assert.doesNotMatch(prompt(), /正在找房/);
  assert.match(await ask('1 月 31 日我还在找房吗？'), /没有可以确认/);
  assert.match(await ask('我1月12号在找工作吗？'), /2026-01-12.*正在求职/);
  assert.match(await ask('1月12号我在求职吗，给个建议吧？'), /普通回复/);
  await a.query(sql`update accounts set timezone=null`);
  assert.match(await ask('昨天我在求职吗？'), /哪个时区/);
  await a.query(sql`update accounts set timezone='Asia/Shanghai'`);
  await memory(false);
  await ask('昨天我还在找房吗？');
  assert.doesNotMatch(prompt(), /正在找房/);
  await memory(true);
  const body = { key: 'housing' };
  const { revision } = await (await a.request('/deletions/preview', 'POST', body)).json();
  assert.equal((await a.request('/deletions', 'POST', { ...body, revision })).status, 201);
  assert.match(await ask('昨天我还在找房吗？'), /没有可以确认/);
  assert.doesNotMatch(prompt(), /正在找房/);
  assert.match(await ask('昨天我在求职吗？'), /正在求职/);
});

test('105.4 · 连续纠正同一个住址，原始误报也不能经历史问答返回', async t => {
  const { send, prompt } = await setup(t);
  await send('我住在三亚');
  assert.match(await send('我目前住哪？'), /三亚/);
  await send('我说错了，不是三亚，是海口');
  await send('我说错了，不是海口，是琼海');
  assert.match(await send('我现在住哪儿？'), /琼海/);
  assert.doesNotMatch(prompt(), /三亚|海口/);
  await send('我们接着聊。');
  assert.match(prompt(), /琼海/);
  assert.doesNotMatch(prompt(), /三亚|海口/);
});

for (const scope of ['conversation', 'extra'])
  test(`105.4 · 删除中间更正后移除其事实和派生回复，保留独立资料 ${scope}`, async t => {
    const { a, worker, send, prompt } = await setup(t);
    const middle = await a.create();
    const recall = await a.create();
    await send('我住在三亚，我喜欢摄影');
    await send('我在找房');
    await send('我说错了，不是三亚，是海口', middle);
    await send('我说错了，不是海口，是琼海', await a.create());
    assert.match(await send('我现在住哪儿？', recall), /琼海/);
    await send('接着说。', recall);
    assert.match(prompt(), /琼海/);
    const [revisionSource] = await a.query(sql`select source_no from turns where conversation_id=${middle}`);
    assert.deepEqual(await a.query(sql`select source_no from memory_sources`), [revisionSource]);
    if (scope === 'conversation') {
      assert.equal((await a.request('/conversations/' + middle, 'DELETE')).status, 204);
    } else {
      const body = { key: 'housing', extras: [revisionSource.source_no] };
      const preview = await (await a.request('/deletions/preview', 'POST', body)).json();
      assert.equal(preview.facts, 2);
      const derived = await a.query(sql`select source_no from turns where conversation_id=${recall}`);
      for (const row of derived) assert.ok(preview.fragments.some(f => f.source === row.source_no && f.required));
      const erased = await a.request('/deletions', 'POST', { ...body, revision: preview.revision });
      assert.equal(erased.status, 201);
      const { id } = await erased.json();
      const [check] = await a.query(sql`select id from outbox where reference=${id} and operation='online'`);
      const job = await takeJob(worker, 15000, check.id);
      assert.ok(await finishJob(worker, job, tx => verifyCleanup(tx, job)));
    }
    assert.deepEqual(await a.query(sql`select id from memory_items where key='city'`), []);
    assert.deepEqual(await a.query(sql`select source_no from memory_sources`), []);
    assert.equal((await a.history(recall)).replies.length, 0);
    assert.match(await send('我现在住哪儿？', recall), /没有可以确认/);
    assert.doesNotMatch(prompt(), /三亚|海口|琼海/);
    assert.match(await send('我喜欢什么？', await a.create()), /摄影/);
  });

test('105.9 · 说去年就查去年，一月里说的十二月是上个月，没说哪一天时不拿现在的住址回答', async t => {
  const { a, clock, send, prompt } = await setup(t);
  await send('我住在北京');
  clock.setTime(Date.parse('2027-02-10T12:00:00+08:00'));
  await send('我搬到杭州了');
  clock.setTime(Date.parse('2027-06-10T12:00:00+08:00'));
  const id = await a.create();
  const ask = (text: string) => send(text, id);
  assert.match(await ask('去年5月1日我住在哪？'), /2026-05-01.*北京/);
  assert.match(await ask('前年5月1日我住在哪？'), /2025-05-01 没有可以确认/);
  assert.match(await ask('5月1日我住在哪？'), /2027-05-01.*杭州/);
  assert.match(await ask('12月25日我住在哪？'), /2026-12-25.*北京/);
  for (const text of [
    '去年国庆我住在哪？',
    '我去年这时候住在哪？',
    '去年这时候，我住哪儿来着',
    '半年前我住在哪？',
    '前几天我住在哪？',
    '年前我住哪？',
    '春节我住在哪？',
    '国庆的时候，我住在哪？',
    '我结婚前住在哪？',
    '我上大学的时候住在哪？',
    '我当兵时住哪？'
  ]) {
    await ask(text);
    assert.match(prompt(), /不能确定你指的是哪一天/, text);
    assert.doesNotMatch(prompt(), /现居地是/, text);
  }
  // They tell of it and ask no home. The model goes by their own words.
  await ask('前年冬天我还在北京，后来才搬的家，你记得吗？');
  assert.doesNotMatch(prompt(), /现居地是/);
  for (const [text, line] of [
    ['去年5月1日那天我还没搬家吧？我那会儿住哪？', /2026-05-01 你住在北京/],
    ['小时候我住在哪？', /没有可以确认的你小时候的居住地记录/],
    ['我去年搬的家，你还记得我住哪吗？', /现居地是杭州/],
    ['我上个月生病了，你还记得我住哪吗？', /现居地是杭州/],
    ['我上周告诉过你我住哪吧？', /现居地是杭州/],
    ['快过年了，我现在住哪来着？', /现居地是杭州/],
    ['圣诞节我住在哪？', /2026-12-25 你住在北京/],
    ['元旦我住在哪？', /2027-01-01 你住在北京/]
  ] as const) {
    await ask(text);
    assert.match(prompt(), line, text);
  }

  clock.setTime(Date.parse('2028-01-03T12:00:00+08:00'));
  await send('我5月1日搬到苏州');
  assert.match(await ask('我现在住在哪？'), /现居地是杭州/);
  await send('我12月28日搬到南京了');
  assert.match(await ask('12月27日我住在哪？'), /2027-12-27.*杭州/);
  assert.match(await ask('12月28日我住在哪？'), /2027-12-28.*南京/);
  assert.match(await ask('我现在住在哪？'), /现居地是南京/);
});
