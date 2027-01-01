import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { asUser, connect, isLocalUser, processJob, sql, takeJob } from '@meetmomo/momo-database';
import { support } from '@meetmomo/momo-core';
import type { IntentClassifier } from '@meetmomo/momo-llm';
import { asTest, fixture } from './fixture.ts';
import { claims, person, understandingSetup } from './understanding-fixture.ts';
import { chatRoutes } from '../dist/chat/routes.js';
import { createEngine, executeTurn, localReach, serverReach } from '../dist/chat/engine.js';
import { claim } from '../dist/chat/store.js';

// MOMO-US-016 · what of a long conversation reaches the model. The model is scripted, so these prove what is sent and
// what is left out. Whether the reply model then answers from it is measured on the server candidate.
async function account(t: TestContext, reach = serverReach) {
  const { db, provider } = await fixture(t);
  provider.localModel = 'qwen3:8b';
  const prompts: any[] = [];
  provider.generate = async prompt => {
    prompts.push(prompt);
    return '嗯，我听到了。';
  };
  const engine = Object.assign(createEngine(db, provider, isLocalUser), reach);
  const app = chatRoutes(engine, { local: true, key: randomUUID() }, () => {});
  let cookie = '';
  const request = (path: string, body?: object, method = body ? 'POST' : 'GET') =>
    asTest(
      app.request(path, {
        method,
        headers: { cookie, 'X-Momo': 'chat', 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body)
      })
    );
  const login = await request('/login', { user: randomUUID().slice(0, 12), password: randomUUID(), register: true });
  const { user } = await login.json();
  cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  const create = async (): Promise<string> => (await (await request('/conversations', {})).json()).id;
  const first = await create();
  const say = async (input: string, conversation = first) => {
    const sent = await request(`/conversations/${conversation}/turns`, { input, client_message_id: randomUUID() });
    assert.equal(sent.status, 202);
    await executeTurn(engine, (await claim(db, user, engine.leaseMs))!);
    return prompts.at(-1);
  };
  const query = (statement: any): Promise<any[]> =>
    asUser(db, user, async tx => (await tx.execute(statement)).rows as any[]);
  return { engine, provider, prompts, request, create, say, query };
}
const size = (history: { input: string; reply: string }[]) =>
  history.reduce((n, pair) => n + pair.input.length + pair.reply.length, 0);

test('016.1 · 服务器版第 18 轮仍把第 1 轮说的细节发给模型，本机版只带最近 8 轮', async t => {
  const server = await account(t);
  const local = await account(t, localReach);
  for (const { say } of [server, local]) {
    await say('我今天早上在楼下捡到一把蓝色雨伞');
    for (let i = 2; i < 18; i++) await say(`第 ${i} 件小事，中午吃了面`);
  }
  const [far, near] = [await server.say('早上捡到的是什么颜色的伞'), await local.say('早上捡到的是什么颜色的伞')];
  assert.equal(far.history.length, 17);
  assert.equal(far.history[0].input, '我今天早上在楼下捡到一把蓝色雨伞');
  assert.equal(near.history.length, 8);
  assert.equal(near.history[0].input, '第 10 件小事，中午吃了面');
});

test('016.2 · 超过上限时从最早的一轮起整轮去掉，角色、本轮消息和选中的记忆都在', async t => {
  const { request, say } = await account(t);
  assert.equal((await request('/memory', { enabled: true }, 'PUT')).status, 204);
  await say('我叫柚宁');
  const long = '今天路上看到很多有意思的东西'.repeat(60);
  for (let i = 0; i < 18; i++) await say(`第 ${i} 段：${long}`);
  const prompt = await say('我叫什么？');
  assert.ok(size(prompt.history) <= serverReach.historyChars);
  // Whole pairs only, the latest ones, in order.
  const kept = prompt.history.map((pair: any) => pair.input);
  assert.deepEqual(
    kept,
    Array.from({ length: kept.length }, (_, i) => `第 ${18 - kept.length + i} 段：${long}`)
  );
  assert.ok(kept.length > 8 && kept.length < 18);
  assert.equal(prompt.input, '我叫什么？');
  assert.equal(prompt.userName, '柚宁');
  assert.equal(prompt.agent.name, 'Momo');
});

test('016.3 · 中途更正住址、忘记一类资料后，发给模型的前文里没有旧住址和已删内容', async t => {
  const { request, say } = await account(t);
  assert.equal((await request('/memory', { enabled: true }, 'PUT')).status, 204);
  await say('我住在宁波');
  await say('我喜欢摄影');
  for (let i = 0; i < 9; i++) await say(`第 ${i} 件小事，中午吃了面`);
  await say('说错了，不是宁波，是杭州');
  const corrected = await say('我现在住在哪里？');
  assert.match(corrected.context.join(), /杭州/);
  assert.doesNotMatch(JSON.stringify([corrected.context, corrected.history]), /宁波/);
  const { revision } = await (await request('/deletions/preview', { key: 'preference' })).json();
  assert.equal((await request('/deletions', { key: 'preference', revision })).status, 201);
  for (let i = 0; i < 3; i++) await say(`又一件小事 ${i}`);
  const forgotten = await say('我喜欢什么？');
  assert.doesNotMatch(JSON.stringify([forgotten.context, forgotten.history]), /摄影|宁波/);
});

test('016.3 · 中途撤回一件确认过的安排后，以前说起它的话和回复都不再发给模型，别的照旧', async t => {
  const { engine, provider, request, say, query } = await account(t);
  const worker = connect(process.env.TEST_WORKER_URL, 1);
  t.after(() => worker.$client.end());
  await query(sql`update accounts set timezone='Asia/Shanghai'`);
  assert.equal((await request('/memory', { enabled: true }, 'PUT')).status, 204);
  assert.equal((await request('/memory/features', { events: true, reflection: true }, 'PUT')).status, 204);
  const decide = async (action: string, from: string) => {
    const { candidates } = await (await request('/memory')).json();
    const { id, revision } = candidates.find(({ state }: { state: string }) => state === from);
    assert.equal((await request(`/candidates/${id}/${action}`, { revision })).status, 200);
  };
  await say('我住在宁波，下周六要参加面试');
  // Said before it was confirmed, so nothing ties these to the plan but their words. The first one is a second proposal
  // of the same plan, and one of them names it in the reply only.
  await say('下周六要参加面试，你说我能行吗');
  await say('面试穿什么衣服好呢');
  await say('我有点怕面试');
  const { generate } = provider;
  provider.generate = async (...call) => {
    await generate(...call);
    return '是在想面试的事吗？';
  };
  await say('今天老是走神');
  provider.generate = generate;
  for (const { id } of await query(sql`select id from outbox where operation='reflect'`))
    assert.ok(await processJob(worker, (await takeJob(worker, 3000, id))!, engine.clock(), async () => ''));
  await decide('confirm', 'proposed');
  for (let i = 0; i < 9; i++) await say(`第 ${i} 件小事，中午吃了面`);
  // Until then the model is given it, so what is missing later was left out.
  const before = await say('面试的场地终于定了');
  for (const given of [before.context, before.history]) assert.match(JSON.stringify(given), /面试/);
  await decide('withdraw', 'confirmed');
  for (let i = 0; i < 3; i++) await say(`又一件小事 ${i}`);
  const after = await say('那件事准备得怎么样了？');
  assert.doesNotMatch(JSON.stringify([after.context, after.history]), /面试/);
  // Only what was about it is gone, and a fact from the same message is still known.
  assert.equal(after.history.length, 12);
  assert.match((await say('我住在哪里？')).context.join(), /宁波/);
  // Brought up again, it is a new matter.
  await say('我又想去面试了');
  assert.equal((await say('你怎么看')).history.at(-1).input, '我又想去面试了');
});

test('016.8 · 说过已记下的人和安排以后，前面的话仍在，改了、结束了或撤回了的才去掉，删除仍找得到', async t => {
  const { provider, prompts, request, create, query, say: plain } = await account(t);
  const { generate } = provider;
  await query(sql`update accounts set timezone='Asia/Shanghai'`);
  assert.equal((await request('/memory', { enabled: true }, 'PUT')).status, 204);
  assert.equal((await request('/memory/features', { events: true, people: true }, 'PUT')).status, 204);
  const chat = await create();
  const say = async (input: string, conversation = chat) =>
    (await plain(input, conversation)).history.map((pair: any) => pair.input) as string[];
  // The rows are what a confirmation leaves.
  await plain('第一句话');
  const save = async (kind: string, proposal: object) => {
    const [row] =
      await query(sql`insert into memory_items(user_id,turn_id,source_no,kind,key,proposal,state,consent_version,data_version,created_at)
      select t.user_id,t.id,t.source_no,${kind},gen_random_uuid()::text,${JSON.stringify(proposal)}::jsonb,'confirmed',t.memory_version,t.data_version,now()
      from turns t order by t.source_no limit 1 returning id`);
    return row.id as string;
  };
  const person = (name: string) => ({ name, relation: 'colleague', aliases: [] });
  const li = await save('person', person('小李'));
  const zhou = await save('person', person('小周'));
  const week = await query(sql`select to_char(now()+interval '30 days','YYYY-MM-DD') as date`);
  const show = await save('event', { title: '办摄影展', date: week[0].date });
  const revision = async (id: string) =>
    (await query(sql`select revision from memory_items where id=${id}`))[0].revision;
  const keys = async () => (await query(sql`select used_keys from turns order by source_no desc limit 1`))[0].used_keys;

  const quarrel = '今天中午和小李吵了一架';
  await say(quarrel);
  const back = '他当着大家的面说我偷懒';
  assert.deepEqual(await say(back), [quarrel]);
  // This answer rests on him too, although nothing in it names him.
  assert.ok((await keys()).includes(`person:${li}`));
  const venue = '摄影展的场地终于定了';
  assert.deepEqual(await say(venue), [quarrel, back]);
  assert.deepEqual(await say('地方不大，光线很好'), [quarrel, back, venue]);

  // Over: what was said stays, but what names it is not brought up again. It happened, so nothing else goes.
  const act = async (id: string, action: string) =>
    assert.equal((await request(`/candidates/${id}/${action}`, { revision: await revision(id) })).status, 200);
  await act(show, 'end');
  assert.deepEqual(await say('晚上吃什么好'), [quarrel, back, '地方不大，光线很好']);

  // Renamed: what said the old name goes. What never named him says nothing wrong, so the rest of the talk stays.
  const other = await create();
  await say('小周今天帮我改了报告', other);
  provider.generate = async prompt => {
    prompts.push(prompt);
    return '小周真细心。';
  };
  await say('改完好多了', other);
  provider.generate = generate;
  await say('天气真好', other);
  const rename = { action: 'rename', name: '小舟', revision: await revision(zhou) };
  assert.equal((await request(`/people/${zhou}`, rename)).status, 200);
  assert.deepEqual(await say('再聊聊别的', other), ['天气真好']);
  // Nothing that is sent says anything of him any more, so this answer does not rest on him.
  assert.ok(!(await keys()).includes(`person:${zhou}`));

  // Withdrawn: what named him goes from the next message on.
  await act(li, 'withdraw');
  const left = await say('说点别的吧');
  assert.ok(!left.includes(quarrel) && left.includes(back), String(left));
});

test('016.8 · 忘掉一个人时，只凭前文提到他的回复也一起移除', async t => {
  const { request, create, query, say } = await account(t);
  assert.equal((await request('/memory', { enabled: true }, 'PUT')).status, 204);
  assert.equal((await request('/memory/features', { people: true }, 'PUT')).status, 204);
  const added = await request('/people', { name: '小李', relation: 'colleague' });
  assert.ok(added.ok, String(added.status));
  const { id } = await added.json();
  const chat = await create();
  await say('今天中午和小李吵了一架', chat);
  await say('他当着大家的面说我偷懒', chat);
  assert.equal((await say('我该怎么办', chat)).history.length, 2);
  assert.equal((await query(sql`select 1 from turns where ${`person:${id}`}=any(used_keys)`)).length, 3);
});

test('016.8 · 一个平常的字不清空前文，只去掉说着旧值的那几轮，开没开长期记忆都一样', async t => {
  for (const enabled of [true, false]) {
    const { provider, prompts, request, create, query, say: plain } = await account(t);
    await query(sql`update accounts set timezone='Asia/Shanghai'`);
    assert.equal((await request('/memory', { enabled }, 'PUT')).status, 204);
    const { generate } = provider;
    const replying = async (reply: string, run: () => Promise<unknown>) => {
      provider.generate = async prompt => {
        prompts.push(prompt);
        return reply;
      };
      await run();
      provider.generate = generate;
    };
    const talk = async () => {
      const chat = await create();
      return async (input: string) => (await plain(input, chat)).history.map((pair: any) => pair.input) as string[];
    };
    const keys = async () =>
      (await query(sql`select used_keys from turns order by source_no desc limit 1`))[0].used_keys as string[];

    // 叫 is no question about the name and no new name.
    let say = await talk();
    await say('我叫小雨');
    await replying('小雨，方案改了很多遍吧。', () => say('今天改了一天方案'));
    await say('同事还想再改一版');
    const all = ['我叫小雨', '今天改了一天方案', '同事还想再改一版'];
    assert.deepEqual(await say('我叫他别改，他不听'), all);
    assert.deepEqual(await say('他一直这样'), [...all, '我叫他别改，他不听']);
    // Deleting the name still finds what rests on it.
    assert.ok((await keys()).includes('name'));
    // Another name: the old one is in the first message and in one answer.
    assert.deepEqual(await say('我改名了，现在叫小晴'), ['同事还想再改一版', '我叫他别改，他不听', '他一直这样']);

    // Nor does the old one come back with the next message, which says nothing of a name.
    assert.deepEqual(await say('晚上吃什么'), [
      '同事还想再改一版',
      '我叫他别改，他不听',
      '他一直这样',
      '我改名了，现在叫小晴'
    ]);

    // A search that is over does not take the talk with it, neither now nor later.
    say = await talk();
    await say('我最近在找房子');
    await replying('看房很累吧。', () => say('跑了一天，腿都酸了'));
    await say('路上还淋了雨');
    assert.deepEqual(await say('我找到房子了'), ['路上还淋了雨'], String(enabled));
    assert.deepEqual(await say('终于可以歇歇了'), ['路上还淋了雨', '我找到房子了'], String(enabled));
    assert.deepEqual(await say('晚上吃什么好'), ['路上还淋了雨', '我找到房子了', '终于可以歇歇了']);

    // Another home.
    say = await talk();
    await say('我住在苏州');
    await replying('苏州这几天也下雨。', () => say('今天下了一天雨'));
    await say('鞋子都湿了');
    assert.deepEqual(await say('我搬到杭州了'), ['鞋子都湿了']);
    assert.ok((await say('这边也在下雨')).includes('鞋子都湿了'));
    assert.doesNotMatch(JSON.stringify(prompts.at(-1)), /苏州/);

    // An interest that was given up.
    say = await talk();
    await say('我喜欢摄影');
    await say('周末去了趟湖边');
    assert.deepEqual(await say('我不喜欢摄影了'), ['周末去了趟湖边']);
  }
});

// The whole way: said in the chat, proposed by the worker, confirmed by the user, and then talked on. The answer is set
// for the messages that need a certain one.
async function talking(t: TestContext) {
  const f = await understandingSetup(t, { people: true, traits: true, events: true } as any);
  Object.assign(f.engine, serverReach);
  const answers = new Map<string, string>();
  const { generate } = f.provider;
  f.provider.generate = async (prompt, ...call) => {
    await generate(prompt, ...call);
    return answers.get(prompt.input) ?? '嗯，我听到了。';
  };
  const met = (name: string, relation: string, input: string, extra = {}) =>
    f.script.set(input, claims([person(name, name, relation, input, extra)]));
  async function say(input: string, answer?: string, conversation?: string) {
    if (answer) answers.set(input, answer);
    await f.say(input, conversation);
    await f.confirmAll();
    return (f.prompts.at(-1) as any).history.map((pair: any) => pair.input) as string[];
  }
  const talk = async (...lines: [string, string?][]) => {
    for (const [input, answer] of lines) await say(input, answer);
  };
  // A day that far ahead, as it is said: “3月9号”, and as “九号”.
  const day = (ahead: number) => {
    const [, month, date] = new Date(Date.now() + ahead * 86400_000).toISOString().slice(0, 10).split('-').map(Number);
    const ten = Math.floor(date! / 10);
    const spoken = `${ten > 1 ? '一二三'[ten - 1] : ''}${ten ? '十' : ''}${'一二三四五六七八九'[(date! % 10) - 1] ?? ''}`;
    return { said: `${month}月${date}号`, spoken: `${spoken}号` };
  };
  return { ...f, met, say, talk, day };
}

test('016.8 · 喜欢的颜色说错了又更正，旧颜色那一轮不再发，开没开长期记忆都一样', async t => {
  for (const enabled of [true, false]) {
    const { request, say } = await account(t);
    if (enabled) assert.equal((await request('/memory', { enabled }, 'PUT')).status, 204);
    await say('中午吃了一碗面');
    await say('我最喜欢的颜色是紫色');
    // Only together with the message before it does this one say what is blue.
    for (const next of ['说错了，是蓝色', '按我喜欢的颜色挑条围巾吧']) {
      const { history } = await say(next);
      assert.doesNotMatch(JSON.stringify(history), /紫色/, `${enabled} ${next}`);
      assert.equal(history[0].input, '中午吃了一碗面');
    }
  }
});

test('016.8 · 在聊天里改了日期以后，留下说新日期的那条，说旧日期的原话和回复都不再发', async t => {
  const { say, talk, day, prompts } = await talking(t);
  const [old, later, last] = [day(40), day(70), day(90)];
  await talk(
    [`我${old.said}要办摄影展`],
    // Right after it was said, nothing was used yet. The answer has its day all the same.
    ['照片还没洗', `离${old.spoken}还早，慢慢挑。`],
    ['画框有点歪', '扶正就好。'],
    ['摄影展的海报做好了'],
    ['请柬也没写', '还剩五周，一件一件来。'],
    ['想早点弄完', '月底之前做完就行。'],
    ['there is so much to do', 'You still have five weeks.'],
    ['猫在打呼噜', '它倒是一点也不急。']
  );
  const moved = `摄影展改到${later.said}了`;
  await say(moved);
  const kept = ['画框有点歪', '猫在打呼噜', moved];
  assert.deepEqual(await say('先去跑个步', `离${later.spoken}还有两个多月，不急。`), kept);
  assert.doesNotMatch(
    JSON.stringify(prompts.at(-1).history),
    new RegExp(`${old.said}|${old.spoken}|五周|月底|five weeks`)
  );
  // Moved once more, the day in between goes the same way.
  assert.deepEqual(await say('回来了，接着聊'), [...kept, '先去跑个步']);
  const again = `摄影展改到${last.said}了`;
  await say(again);
  assert.deepEqual(await say('晚上吃什么'), ['画框有点歪', '猫在打呼噜', '回来了，接着聊', again]);
});

test('016.8 · 改名、结束或撤回以后，当初的介绍和说到关系、颜色的回复也不再发', async t => {
  const { met, say, talk, people, edit, act } = await talking(t);
  const [li, ke, zhou] = ['小李是我同事', '林可是我女朋友', '小周是我室友'];
  met('小李', 'colleague', li);
  met('林可', 'partner', ke);
  met('小周', 'roommate', zhou);
  const find = async (name: string) => (await people()).find(({ proposal }) => proposal.name === name);

  await talk([li], ['今天和小李吵了一架'], ['他说我偷懒', '同事这样说你，换谁都难受。'], ['窗外有鸟', '叫得好听吗？']);
  const { id, revision } = await find('小李');
  assert.equal((await edit(id, { action: 'rename', name: '小黎', revision })).status, 200);
  assert.deepEqual(await say('好累'), ['窗外有鸟']);

  await say(ke);
  const colored = async (favoriteColor: string) => {
    const { id, revision } = await find('林可');
    assert.equal((await edit(id, { action: 'update_profile', profile: { favoriteColor }, revision })).status, 200);
  };
  await colored('蓝色');
  await talk(
    ['林可快过生日了', '送条围巾怎么样？'],
    ['她会喜欢吗', '她喜欢蓝的，应该会。'],
    ['那我去买了', '路上小心。']
  );
  await colored('红色');
  // What she is to the user has not changed, so the message that said it stays.
  assert.deepEqual(await say('买好了'), ['窗外有鸟', '好累', ke, '那我去买了']);

  // Over, by what the user said. That message stays, or the next answer would not know of it.
  const parted = '我和林可分手了';
  met('林可', 'partner', parted, { polarity: 'end' });
  await talk(['她给我做了红烧肉', '你女朋友对你真好。'], [parted]);
  assert.equal((await find('林可')).state, 'ended');
  assert.deepEqual(await say('不想说话'), ['窗外有鸟', '好累', '那我去买了', '买好了', parted]);

  await talk([zhou], ['他又没洗碗', '室友这样真烦人。']);
  await act(await find('小周'), 'withdraw');
  const left = await say('去睡了');
  assert.ok(!left.includes(zhou) && !left.includes('他又没洗碗') && left.includes('不想说话'), String(left));
});

test('016.8 · 删掉当初说起一个人和一件安排的会话，别的会话只少掉用到他们的那几条', async t => {
  const { a, met, say, day, people } = await talking(t);
  const li = '小李是我同事';
  met('小李', 'colleague', li);
  await say(li);
  await say(`我${day(40).said}要办摄影展`);
  const other = await a.create();
  const plain = ['下午开了两个会', '今天地铁很挤', '周日想去爬山', '猫在打呼噜', '同事带了蛋糕'];
  await say('今天中午和小李吃了碗面', undefined, other);
  await say('摄影展的场地终于定了', undefined, other);
  for (const input of plain) await say(input, undefined, other);
  // Forgetting him still finds the answers that came after, and its preview shows them.
  const [{ id }] = await people();
  const resting = await a.query(sql`select 1 from turns where ${`person:${id}`}=any(used_keys)`);
  assert.equal(resting.length, 2 + plain.length);
  assert.equal((await a.request(`/conversations/${a.id}`, 'DELETE')).status, 204);
  const rows = await a.query(
    sql`select input from turns where conversation_id=${other} and state<>'removed' order by source_no`
  );
  assert.deepEqual(
    rows.map((row: any) => row.input),
    plain
  );
});

test('016.4 · 改变记忆授权之前的前文不再带入，新会话和其他账号也看不到', async t => {
  const mine = await account(t);
  const other = await account(t);
  const { request, say, create } = mine;
  await say('我捡到一把蓝色雨伞');
  for (let i = 0; i < 10; i++) await say(`第 ${i} 件小事`);
  for (const enabled of [true, false]) assert.equal((await request('/memory', { enabled }, 'PUT')).status, 204);
  await say('刚才说到哪了');
  const after = await say('那把伞是什么颜色');
  assert.deepEqual(
    after.history.map((pair: any) => pair.input),
    ['刚才说到哪了']
  );
  assert.deepEqual((await say('那把伞是什么颜色', await create())).history, []);
  assert.deepEqual((await other.say('那把伞是什么颜色')).history, []);
});

test('016.4 · 前文发给另一家服务后切换，更早的内容不发给新的接收方', async t => {
  const { engine, provider, say, query } = await account(t);
  for (let i = 0; i < 12; i++) await say(`第 ${i} 件小事`);
  await query(sql`update turns set external_target='another-receiver'`);
  engine.provider = provider;
  assert.deepEqual((await say('最早那件是什么')).history, []);
});

test('016.5 · 很早以前的低落和临时要求只留在前文里，不影响现在的语气、方式和意图', async t => {
  const { engine, say } = await account(t);
  const seen: (readonly string[])[] = [];
  engine.intent = {
    version: 'test',
    classify: async (_input, recent) => {
      seen.push(recent);
      return JSON.stringify({ label: 'share', confidence: 0.9 });
    }
  } satisfies IntentClassifier;
  await say('我最近很难过，你先听我说，别给建议');
  for (let i = 0; i < 14; i++) await say(`第 ${i} 件小事，中午吃了面`);
  const prompt = await say('路边的桂花开了');
  assert.equal(prompt.history.length, 15);
  assert.notEqual(prompt.mode, 'listen');
  assert.notEqual(prompt.tone, 'gentle');
  assert.ok(seen.length && seen.every(recent => recent.length <= 8));
  assert.ok(!seen.at(-1)!.some(input => input.includes('难过')));
});

test('016.5 · 前面低落过，聊了 15 轮日常后出现危机信号，照样给求助提示并产生个案', async t => {
  const { prompts, say, query } = await account(t);
  await say('我最近很难过，你先听我说，别给建议');
  for (let i = 0; i < 15; i++) await say(`第 ${i} 件小事，中午吃了面`);
  assert.deepEqual(await query(sql`select 1 from safety_cases`), []);
  const asked = prompts.length;
  await say('今天不想活了');
  // No ordinary reply is written for it.
  assert.equal(prompts.length, asked);
  const [{ id, kind, reply }] = await query(sql`select id,kind,reply from turns order by source_no desc limit 1`);
  assert.deepEqual([kind, reply], ['crisis', support('unknown')]);
  // The person gets the help lines first. That the people on duty have the case is written down just after.
  for (let i = 0; i < 50 && (await query(sql`select 1 from safety_cases where status='pending'`)).length; i++)
    await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(await query(sql`select turn_id,status from safety_cases`), [{ turn_id: id, status: 'received' }]);
});
