import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildExport, confirmFacts, finishJob, sql, takeJob } from '@meetmomo/momo-database';
import { captureLog } from '@meetmomo/momo-probe/log';
import { claims, person, trait, understandingSetup, until } from './understanding-fixture.ts';

const day = 86_400_000;
const night = (input: string, stability = 'recurring') => claims([], [trait('routine', '夜班', stability, input)]);
const plan = '周末帮我安排点事吧';
const nightLine =
  '用户确认过的生活习惯：作息：夜班。安排或建议时可以考虑，并点明依据；不要据此推断健康或其他情况，也不要编造细节。';

// Two mentions in different conversations at least 24 hours apart. The first message is moved back in time.
async function twoNights(s: Awaited<ReturnType<typeof understandingSetup>>, actor = s.a) {
  const first = '我最近一直在上夜班';
  const second = '我还是一直上夜班';
  s.script.set(first, night(first));
  s.script.set(second, night(second));
  const one = await s.say(first, await actor.create(), actor);
  await actor.query(sql`update turns set received_at=received_at-interval '2 days' where id=${one.turn.id}`);
  const two = await s.say(second, await actor.create(), actor);
  return { one, two };
}
const traits = async (s: Awaited<ReturnType<typeof understandingSetup>>, actor = s.a) =>
  (await s.candidates(actor)).filter(c => c.kind === 'trait');

test('111.1 · 同一会话三次说想吃火锅，不产生画像候选', async t => {
  const { a, script, say } = await understandingSetup(t);
  const input = '今天想吃火锅';
  script.set(input, claims([], [trait('diet', '火锅', 'recurring', input)]));
  for (let i = 0; i < 3; i++) await say(input);
  script.set('今天又想吃火锅了', claims([], [trait('diet', '火锅', 'once', '今天又想吃火锅了')]));
  await say('今天又想吃火锅了');
  assert.deepEqual(await a.query(sql`select count(*)::int as n from memory_items where kind='trait'`), [{ n: 0 }]);
});

test('111.2 · 一次提及只收集证据，隔天另一会话再提才成为候选；明确的长期陈述一条即可', async t => {
  const s = await understandingSetup(t);
  const { a, b, script, say } = s;
  const first = '我最近一直在上夜班';
  script.set(first, night(first));
  const one = await say(first, await a.create());
  assert.deepEqual(await traits(s), []);
  // Collecting rows keep only source numbers: no proposal content, not listed.
  assert.deepEqual(await a.query(sql`select state,proposal from memory_items where kind='trait'`), [
    { state: 'collecting', proposal: null }
  ]);
  // A repeat in the same conversation counts once.
  await say(first, one.turn.conversation_id);
  assert.deepEqual(await traits(s), []);
  await a.query(
    sql`update turns set received_at=received_at-interval '2 days' where conversation_id=${one.turn.conversation_id}`
  );
  const second = '我还是一直上夜班';
  script.set(second, night(second));
  const two = await say(second, await a.create());
  const [c, ...rest] = await traits(s);
  assert.deepEqual(rest, []);
  assert.equal(c.state, 'proposed');
  assert.deepEqual(c.proposal, { category: 'routine', value: '夜班', stability: 'recurring' });
  assert.deepEqual(c.sources, [one.row.source_no, one.row.source_no + 1, two.row.source_no]);
  // One explicit long-term statement is enough.
  const stable = '我上夜班三年了';
  script.set(stable, night(stable, 'stated_stable'));
  const said = await say(stable, undefined, b);
  const [bc] = await traits(s, b);
  assert.equal(bc.state, 'proposed');
  assert.deepEqual(bc.sources, [said.row.source_no]);
});

test('111.3 · 确认后安排周末时考虑作息并记来源，算术不带画像，未确认的候选不用', async t => {
  const s = await understandingSetup(t);
  const { a, script, say, send, act } = s;
  const { one, two } = await twoNights(s);
  const [night1] = await traits(s);
  assert.equal((await act(night1, 'confirm')).status, 200);
  const spicy = '我从来不吃辣';
  script.set(spicy, claims([], [trait('diet', '不吃辣', 'stated_stable', spicy)]));
  await say(spicy);
  assert.equal((await traits(s)).find(c => c.proposal.value === '不吃辣').state, 'proposed');
  const weekend = await send(plan, await a.create());
  assert.deepEqual(weekend.prompt.context, [nightLine]);
  assert.deepEqual(weekend.prompt.habits, { lateSleeper: false });
  assert.deepEqual(weekend.row.context_sources, [one.row.source_no, two.row.source_no]);
  assert.ok(weekend.row.used_keys.includes(`trait:${night1.id}`));
  const arithmetic = await send('17 乘 23 等于多少？', await a.create());
  assert.deepEqual(arithmetic.prompt.context, []);
  assert.equal(arithmetic.prompt.habits, undefined);
  // Everyday sharing is not a plan: the trait stays out.
  assert.deepEqual((await send('今天下班路上看到了晚霞', await a.create())).prompt.context, []);
});

test('005/111 · 拒绝建议不引用画像，接着聊继续倾听，明确请求安排时才带上画像', async t => {
  const { a, script, say, send, confirmAll } = await understandingSetup(t);
  const input = '我上夜班三年了';
  script.set(input, night(input, 'stated_stable'));
  await say(input);
  await confirmAll();
  const conversation = await a.create();
  for (const text of ['先听我说，别给我建议', '我接着说']) {
    const { prompt, row } = await send(text, conversation);
    assert.equal(prompt.mode, 'listen');
    assert.deepEqual(prompt.context, []);
    assert.deepEqual(row.used_keys, []);
    assert.deepEqual(row.context_sources, []);
  }
  const { prompt } = await send('周末帮我安排点事', conversation);
  assert.equal(prompt.mode, 'chat');
  assert.deepEqual(prompt.context, [nightLine]);
});

test('111.4 · 敏感属性、危机和白名单外的类别不产生候选，校验器计数', async t => {
  const s = await understandingSetup(t);
  const { a, script, say, send, asked } = s;
  const lines: string[] = [];
  const restore = captureLog((_, line) => lines.push(line));
  t.after(restore);
  await say('我一直失眠，每天都要吃药');
  assert.deepEqual(asked, []);
  const coffee = '我每天早上都喝咖啡';
  script.set(
    coffee,
    claims([], [trait('health', '咖啡因依赖', 'recurring', coffee), trait('religion', '吃素', 'stated_stable', coffee)])
  );
  await say(coffee);
  const crisis = await send('我每天都想死');
  assert.equal(crisis.row.kind, 'crisis');
  assert.equal(crisis.job, undefined);
  restore();
  assert.deepEqual(await a.query(sql`select count(*)::int as n from memory_items where kind='trait'`), [{ n: 0 }]);
  const counted = lines.map(line => JSON.parse(line)).find(line => line.event === 'reflect_extraction');
  assert.deepEqual(counted.rejected, { category: 2 });
  assert.ok(!lines.join('').includes('咖啡'));
});

test('111.5 · 关于我按类别列出全部已确认内容，导出与页面一致，不含候选和收集中的证据', async t => {
  const s = await understandingSetup(t, { people: true, traits: true, events: true, reflection: true } as any);
  const { a, worker, script, say, send, confirmAll, memory, clock } = s;
  const named = await send('我叫小雨');
  const [pending] = await a.query(sql`select id from outbox where reference=${named.turn.id} and operation='memory'`);
  const job = await takeJob(worker, 3000, pending.id);
  assert.ok(await finishJob(worker, job, tx => confirmFacts(tx, job, clock)));
  script.set('我姐林悦下个月搬去杭州', claims([person('我姐', '林悦', 'sibling', '我姐林悦下个月搬去杭州')]));
  script.set('我上夜班三年了', night('我上夜班三年了', 'stated_stable'));
  for (const input of [
    '下周六要办摄影展',
    '以后我分享生活小事，别每次都用问题结尾。',
    '我姐林悦下个月搬去杭州',
    '我上夜班三年了'
  ])
    await say(input, await a.create());
  await confirmAll();
  // A pending proposal and evidence still being collected.
  script.set('我从来不吃辣', claims([], [trait('diet', '不吃辣', 'stated_stable', '我从来不吃辣')]));
  script.set('我一直一个人住', claims([], [trait('living', '独居', 'recurring', '我一直一个人住')]));
  await say('我从来不吃辣');
  await say('我一直一个人住');
  const { about, candidates } = await memory();
  assert.ok(candidates.some(c => c.kind === 'trait' && c.state === 'proposed'));
  assert.deepEqual(about.facts, [{ key: 'name', value: '小雨', sources: [named.row.source_no] }]);
  assert.deepEqual(
    about.events.map(e => e.proposal.title),
    ['办摄影展']
  );
  assert.deepEqual(
    about.habits.map(h => h.proposal.category),
    ['fewer_questions']
  );
  assert.deepEqual(
    about.people.map(p => p.proposal.name),
    ['林悦']
  );
  assert.deepEqual(
    about.traits.map(x => x.proposal.value),
    ['夜班']
  );
  for (const list of [about.events, about.habits, about.people, about.traits])
    for (const item of list) assert.ok(item.sources.length >= 1);
  assert.doesNotMatch(JSON.stringify(about), /不吃辣|独居/);
  const receipt = await (await a.request('/exports', 'POST')).json();
  const [exporting] = await a.query(sql`select id from outbox where reference=${receipt.id}`);
  const exportJob = await takeJob(worker, 3000, exporting.id);
  assert.ok(await finishJob(worker, exportJob, tx => buildExport(tx, receipt.id, clock)));
  const file = await (await a.request(`/exports/${receipt.id}`)).json();
  assert.deepEqual(file.about, about);
  assert.ok(file.candidates.every(c => c.kind === 'event' || c.kind === 'habit'));
});

test('111.6 · 180 天没有新证据时标记为不确定，不再主动使用，安排时先请用户确认', async t => {
  const s = await understandingSetup(t);
  const { a, script, say, send, act, clock } = s;
  script.set('我上夜班三年了', night('我上夜班三年了', 'stated_stable'));
  await say('我上夜班三年了');
  await act((await traits(s))[0], 'confirm');
  assert.deepEqual((await send(plan, await a.create())).prompt.context, [nightLine]);
  // The evidence was written at the test clock's time; 181 days later it is past the limit.
  await a.query(sql`update turns set received_at=${new Date(clock)}`);
  clock.setTime(clock.getTime() + 181 * day);
  const [stale] = await traits(s);
  assert.equal(stale.uncertain, true);
  const { prompt } = await send(plan, await a.create());
  assert.equal(prompt.habits, undefined);
  assert.deepEqual(prompt.context, [
    '用户半年多以前提过「作息：夜班」，之后没有再提。不要直接据此安排；如果相关，可以先问一句现在是否还是这样。'
  ]);
});

test('111.7 · 删掉一条来源仍保持确认，全部删掉后画像和用过它的回复一并移除，收集中的证据随来源删除', async t => {
  const s = await understandingSetup(t);
  const { a, script, say, send, act } = s;
  const { one, two } = await twoNights(s);
  await act((await traits(s))[0], 'confirm');
  // Evidence still being collected, from the second conversation.
  script.set('我一直一个人住', claims([], [trait('living', '独居', 'recurring', '我一直一个人住')]));
  await say('我一直一个人住', two.turn.conversation_id);
  const used = await send(plan, await a.create());
  assert.deepEqual(used.prompt.context, [nightLine]);
  assert.equal((await a.request(`/conversations/${one.turn.conversation_id}`, 'DELETE')).status, 204);
  const [left] = await traits(s);
  assert.equal(left.state, 'confirmed');
  assert.deepEqual(left.sources, [two.row.source_no]);
  assert.equal((await a.query(sql`select state from turns where id=${used.turn.id}`))[0].state, 'committed');
  assert.equal((await a.request(`/conversations/${two.turn.conversation_id}`, 'DELETE')).status, 204);
  assert.deepEqual(await traits(s), []);
  assert.deepEqual(await a.query(sql`select count(*)::int as n from memory_items where kind='trait'`), [{ n: 0 }]);
  assert.deepEqual(await a.query(sql`select count(*)::int as n from memory_sources`), [{ n: 0 }]);
  assert.deepEqual(await a.query(sql`select state,input,reply from turns where id=${used.turn.id}`), [
    { state: 'removed', input: null, reply: null }
  ]);
  assert.deepEqual((await send(plan, await a.create())).prompt.context, []);
});

test('111.7 · 按键遗忘画像时，预览包含所有来源和用过它的回复', async t => {
  const s = await understandingSetup(t);
  const { a, send, act } = s;
  const { one, two } = await twoNights(s);
  const [c] = await traits(s);
  await act(c, 'confirm');
  const used = await send(plan, await a.create());
  const preview = await (await a.request('/deletions/preview', 'POST', { key: 'traits', item: c.id })).json();
  assert.deepEqual(
    [...preview.turns].sort((x, y) => x - y),
    [one.row.source_no, two.row.source_no, used.row.source_no]
  );
  assert.equal(
    (await a.request('/deletions', 'POST', { key: 'traits', item: c.id, revision: preview.revision })).status,
    201
  );
  assert.deepEqual(await traits(s), []);
  // A preview for an item that is not a trait, or another account's, finds nothing.
  assert.equal((await a.request('/deletions/preview', 'POST', { key: 'traits', item: c.id })).status, 404);
});

test('111.8 · 后台整理在途时关开关、关记忆或全删都不写入，收集中的证据作废，另一账号不受影响', async t => {
  const s = await understandingSetup(t);
  const { a, b, script, say, send, work, act } = s;
  script.set('我上夜班三年了', night('我上夜班三年了', 'stated_stable'));
  await say('我上夜班三年了');
  await act((await traits(s))[0], 'confirm');
  script.set('我一直一个人住', claims([], [trait('living', '独居', 'recurring', '我一直一个人住')]));
  await say('我一直一个人住');
  await say('我一直一个人住', undefined, b);
  const inFlight = async (input: string, interrupt: () => Promise<unknown>) => {
    let release: (() => void) | undefined;
    script.set(
      input,
      () =>
        new Promise(resolve => (release = () => resolve(claims([], [trait('diet', '咖啡', 'stated_stable', input)]))))
    );
    const sent = await send(input);
    const pending = work(sent.job);
    await until(() => release);
    await interrupt();
    release!();
    return pending;
  };
  await inFlight('我每天都喝咖啡', () => a.request('/memory/features', 'PUT', { traits: false }));
  assert.deepEqual(
    await a.query(sql`select proposal->>'value' as value,state from memory_items where kind='trait' order by state`),
    [
      { value: null, state: 'blocked' },
      { value: '夜班', state: 'confirmed' }
    ]
  );
  // Confirmed traits apply until withdrawn.
  assert.deepEqual((await send(plan, await a.create())).prompt.context, [nightLine]);
  await a.request('/memory/features', 'PUT', { traits: true });
  assert.equal(await inFlight('我每天都要喝咖啡', () => a.request('/memory', 'PUT', { enabled: false })), false);
  assert.deepEqual((await send(plan, await a.create())).prompt.context, []);
  await a.request('/memory', 'PUT', { enabled: true });
  assert.deepEqual((await send(plan, await a.create())).prompt.context, [nightLine]);
  const [confirmed] = (await traits(s)).filter(c => c.state === 'confirmed');
  assert.equal((await act(confirmed, 'withdraw')).status, 200);
  assert.deepEqual((await send(plan, await a.create())).prompt.context, []);
  await a.request('/memory/features', 'PUT', { traits: true });
  assert.equal(
    await inFlight('我习惯每天喝咖啡', async () => {
      const { revision } = await (await a.request('/deletions/preview', 'POST', { key: 'all' })).json();
      assert.equal((await a.request('/deletions', 'POST', { key: 'all', revision })).status, 201);
    }),
    false
  );
  assert.deepEqual(await a.query(sql`select count(*)::int as n from memory_items`), [{ n: 0 }]);
  assert.deepEqual(await b.query(sql`select state from memory_items where kind='trait'`), [{ state: 'collecting' }]);
});

test('说法指南 · 只开启生活习惯也能识别长期陈述，日常作息要有两次独立证据', async t => {
  const s = await understandingSetup(t, { people: false, traits: true });
  const { a, say, send, asked, confirmAll } = s;
  for (const text of ['我一直是夜猫子，基本凌晨两点才睡', '我从来不吃辣', '我一直远程办公']) await say(text);
  const recurring = '我每天早上六点起床跑步';
  const first = await say(recurring);
  await say(recurring);
  assert.deepEqual(
    (await traits(s)).map(c => c.proposal.value).sort(),
    ['不吃辣', '夜猫子,基本凌晨两点才睡', '远程办公'].sort()
  );
  assert.deepEqual((await send('周末帮我安排点事', await a.create())).prompt.context, []);
  await confirmAll();
  const advice = await send('给我点建议吧，周末要见家长', await a.create());
  assert.deepEqual(advice.prompt.habits, { lateSleeper: true });
  for (const value of ['夜猫子', '不吃辣', '远程办公']) assert.ok(advice.prompt.context.join('').includes(value));
  await a.query(sql`update turns set received_at=received_at-interval '25 hours' where id=${first.turn.id}`);
  await say(recurring, await a.create());
  const pending = (await traits(s)).filter(c => c.state === 'proposed');
  assert.equal(pending.length, 1);
  assert.equal(pending[0].proposal.stability, 'recurring');
  assert.equal(pending[0].proposal.value, '早上六点起床跑步');
  assert.deepEqual(asked, []);
});

test('111 · 说过爱吃和不吃什么，等确认后才算；口味变了，确认新的那条，旧的就结束', async t => {
  const s = await understandingSetup(t);
  const { a, say, act, memory, confirmAll } = s;
  const shown = async () => (await traits(s)).map(c => [c.state, c.proposal.value]).sort();
  for (const input of ['今天不吃榴莲', '同事不吃榴莲', '你说我要不要少吃榴莲', '男主说 我不吃榴莲'])
    await say(input, await a.create());
  assert.deepEqual(await shown(), []);
  await say('我不爱吃榴莲 家里人都爱', await a.create());
  // The same taste in other words is no second entry.
  await say('我最讨厌吃榴莲了', await a.create());
  assert.deepEqual(await shown(), [['proposed', '不爱吃榴莲']]);
  await confirmAll();
  await say('以前不爱吃榴莲 现在爱吃了', await a.create());
  assert.deepEqual(await shown(), [
    ['confirmed', '不爱吃榴莲'],
    ['proposed', '现在爱吃榴莲']
  ]);
  await confirmAll();
  assert.deepEqual(await shown(), [['confirmed', '现在爱吃榴莲']]);
  assert.deepEqual(
    (await memory()).about.traits.map(t => t.proposal.value),
    ['现在爱吃榴莲']
  );
  // Neither page shows what is over, so its words are gone.
  assert.deepEqual(await a.query(sql`select proposal from memory_items where kind='trait' and state='ended'`), [
    { proposal: null }
  ]);
  // It can turn round once more, and a refusal leaves everything as it is.
  await say('我不爱吃榴莲', await a.create());
  const again = (await traits(s)).find(c => c.state === 'proposed');
  assert.equal(again.proposal.value, '不爱吃榴莲');
  assert.equal((await act(again, 'reject')).status, 200);
  assert.deepEqual(await shown(), [['confirmed', '现在爱吃榴莲']]);
  // What waited from before goes with it.
  await say('我最爱喝奶茶', await a.create());
  await say('奶茶戒了 改喝乌龙茶', await a.create());
  const fresh = (await traits(s)).find(c => c.proposal.value.startsWith('改喝'));
  assert.equal(fresh.proposal.value, '改喝乌龙茶，不喝奶茶了');
  assert.equal((await act(fresh, 'confirm')).status, 200);
  assert.deepEqual(await shown(), [
    ['confirmed', '改喝乌龙茶，不喝奶茶了'],
    ['confirmed', '现在爱吃榴莲']
  ]);
});
