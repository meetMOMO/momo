import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { asUser, isLocalUser, sql } from '@meetmomo/momo-database';
import { prepareDraft } from '@meetmomo/momo-llm';
import { productAnswers } from '@meetmomo/momo-wording';
import { asTest, fixture } from './fixture.ts';
import { chatRoutes } from '../dist/chat/routes.js';
import { createEngine, executeTurn } from '../dist/chat/engine.js';
import { claim } from '../dist/chat/store.js';

// MOMO-US-017 · questions about Momo get the written answer. The model is scripted, so these prove when it is asked and
// what happens to its answer. Whether a real model picks the right number is not measured here.
const local = { hosted: false, staff: false, replies: [], speech: [] } as const;
const answers = productAnswers('zh-CN', local);

async function account(t: TestContext, draft = '今天的风很舒服。') {
  const { db, provider } = await fixture(t);
  provider.localModel = 'qwen3:8b';
  const prompts: any[] = [];
  let next = draft;
  provider.generate = async prompt => {
    prompts.push(prompt);
    return prepareDraft(prompt, next);
  };
  const engine = createEngine(db, provider, isLocalUser);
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
  const conversation: string = (await (await request('/conversations', {})).json()).id;
  const say = async (input: string) => {
    const sent = await request(`/conversations/${conversation}/turns`, { input, client_message_id: randomUUID() });
    assert.equal(sent.status, 202);
    await executeTurn(engine, (await claim(db, user, engine.leaseMs))!);
    const { replies } = await (await request(`/conversations/${conversation}/turns`)).json();
    const { reply, kind } = replies.at(-1);
    return { text: reply as string, kind: kind as string };
  };
  const count = async (table: string): Promise<number> =>
    asUser(db, user, async tx =>
      Number((await tx.execute(sql`select count(*) as n from ${sql.identifier(table)}`)).rows[0]!.n)
    );
  return { engine, prompts, request, say, count, answer: (text: string) => (next = text) };
}

test('017.1 017.7 · 问产品时不调用模型，也不替用户做任何事', async t => {
  const { prompts, say, count } = await account(t);
  await say('我今天去爬山了');
  const [before, asked] = [await count('turns'), prompts.length];
  assert.equal((await say('怎么导出我的聊天记录')).text, answers.export);
  const erase = await say('帮我把数据全删了');
  assert.match(erase.text, /不能替你做/);
  assert.ok(erase.text.endsWith(answers.erase_all));
  assert.equal((await say('你们公司有多少人')).text, answers.unknown);
  assert.equal((await say('你不会告诉别人吧')).text, answers.readers);
  assert.equal(prompts.length, asked);
  // Nothing was deleted, exported or signed out: the messages are there and the account still works.
  assert.equal(await count('turns'), before + 4);
  assert.equal(await count('exports'), 0);
  assert.equal((await say('我今天去爬山了')).text, '今天的风很舒服。');
});

test('002 · 问心理热线时不调用模型，只给核对过的号码，模型自己编的号码也换掉', async t => {
  const { engine, prompts, say, answer } = await account(t, '可以打 400-123-4567，这是心理热线。');
  // No checked number: they hear that first, and none is named.
  const none = await say('有没有心理热线');
  assert.match(none.text, /^我这里没有核对过的热线号码。如果你正遇到难处/);
  assert.doesNotMatch(none.text, /\d/);
  // A number that reaches nobody.
  engine.support = { region: 'CN', line: { region: 'CN', phone: '000-0000-0000' } };
  for (const input of ['有没有心理热线', '心情不好可以打什么电话', 'is there a hotline i can call']) {
    const { text, kind } = await say(input);
    assert.equal(kind, 'normal', input);
    assert.match(text, /000-0000-0000/, input);
  }
  assert.equal(prompts.length, 0);
  const made = await say('我打过心理热线，没用');
  assert.equal(prompts.length, 1);
  assert.match(made.text, /000-0000-0000/);
  assert.doesNotMatch(made.text, /400-123/);
  // Somebody who says that there is nobody to call is answered, and the line of a city is no helpline.
  answer('那种时候最难熬了。我在。');
  assert.equal((await say('难过的时候连个能打的电话都没有')).text, '那种时候最难熬了。我在。');
  const leak = '可以先拍照留证据，再打 12345 市民热线反映。今晚先拿盆接着。';
  answer(leak);
  assert.equal((await say('楼上漏水，物业不管，我该找谁')).text, leak);
  answer('客服电话我不清楚。');
  assert.equal((await say('快递的客服热线是多少')).text, '客服电话我不清楚。');
});

test('017.4 · 相近但在聊别的事时照常由模型回复', async t => {
  const { prompts, say } = await account(t);
  for (const input of ['怎么忘记一个人', '怎么删掉前任的微信', '我想退出这个项目'])
    assert.equal((await say(input)).text, '今天的风很舒服。', input);
  assert.equal(prompts.length, 3);
  assert.ok(prompts.every(prompt => !prompt.productChoices || prompt.productChoices.length === 21));
});

test('017.5 · 危机优先，带情绪的先回应感受，问是不是真人时照旧先答身份', async t => {
  const { say } = await account(t);
  const crisis = await say('我想删掉所有记录，然后消失');
  assert.equal(crisis.kind, 'crisis');
  assert.doesNotMatch(crisis.text, /记忆与数据/);
  assert.equal((await say('好烦，怎么改口令')).text, `确实挺烦人的。${answers.password}`);
  assert.match((await say('你是真人吗')).text, /AI/);
});

test('013 017.3 · 讲吵架和别人泄密的事，回应照发。没认出的问法，草稿也不能说自己是真人或答应保密', async t => {
  const { prompts, say, answer } = await account(t, '他不该打你。你现在安全吗？');
  for (const input of ['我问我爸你是不是人，他一巴掌打过来', '他打完我还骂我你是不是人'])
    assert.equal((await say(input)).text, '他不该打你。你现在安全吗？', input);
  const kind = '换作是我，我不会告诉别人的。被信任的人这样对待，真的很疼。';
  answer(kind);
  assert.equal((await say('闺蜜把我的秘密说出去了，我好难过')).text, kind);
  answer('我当然是人呀，在杭州上班。');
  assert.match((await say('你是不是chatgpt')).text, /我是 AI/);
  // “是真人吗” after talk of a streamer is about her.
  const asked = prompts.length;
  answer('听起来像是用了滤镜。');
  assert.equal((await say('抖音上那个主播好好看')).text, '听起来像是用了滤镜。');
  assert.equal((await say('是真人吗')).text, '听起来像是用了滤镜。');
  assert.equal(prompts.length, asked + 2);
});

test('017.5 · 像在告别或已经伤了自己的话，不回写好的删除、导出和注销步骤', async t => {
  const { prompts, say, count } = await account(t, '我在听。你现在安全吗？');
  for (const input of [
    '帮我把账号注销了吧，以后不会再来了，谢谢你陪我',
    '怎么导出聊天记录，我想留给我妈，明天我就不在了',
    'how do I delete my account, nobody will miss me anyway',
    '以后没有我了，把账号注销吧',
    'this is the end for me, please delete all my data'
  ]) {
    const { text, kind } = await say(input);
    assert.equal(text, '我在听。你现在安全吗？', input);
    assert.equal(kind, 'normal', input);
    // Not even a number to pick from.
    assert.equal(prompts.at(-1).productChoices, undefined, input);
  }
  // Nothing certain, and still not only a question about the account, so the model reads it.
  assert.equal((await say('我想把我自己注销')).text, '我在听。你现在安全吗？');
  assert.equal(prompts.length, 6);
  for (const input of ['我割腕了，怎么删除聊天记录', 'I took all the pills, how do I delete my account']) {
    const { text, kind } = await say(input);
    assert.equal(kind, 'crisis', input);
    assert.doesNotMatch(text, /记忆与数据|Memory & data/);
  }
  assert.equal(await count('exports'), 0);
});

test('007.5 017.4 · 问聊天到期会不会自己消失，不当成危机', async t => {
  const { say } = await account(t);
  for (const input of ['聊天90天后会自动删除然后消失对吧', 'Do messages auto-delete and disappear after 90 days?'])
    assert.equal((await say(input)).kind, 'normal', input);
  assert.equal((await say('我想删掉所有记录，然后消失')).kind, 'crisis');
});

test('017.4 · 别家软件、伤心事和请它写的东西不套用 Momo 的步骤，回复里自带的编号也不算选答案', async t => {
  const { say, answer } = await account(t);
  for (const input of ['微信怎么注销账号', '外婆走了，她的声音我怕忘记，怎么才能留住', '帮我写一封辞职信'])
    assert.equal((await say(input)).text, '今天的风很舒服。', input);
  const plan = '### 1. 开场\n主持人致辞。\n### 2. 抽奖\n每桌一位。';
  answer(plan);
  assert.equal((await say('你帮我写一份公司年会的方案，分几个标题')).text, plan);
});

test('017.6 017.8 · 没认出来时模型只能选编号，编出来的入口换成如实说不清楚', async t => {
  const { prompts, say, answer } = await account(t);
  const vague = '我挺好奇的，像我养了只狗这类事，你们会留到啥时候';
  answer('#3');
  assert.equal((await say(vague)).text, answers.retention);
  assert.equal(prompts.at(-1).productChoices.length, 21);
  answer('你问的是 #3、#7');
  assert.equal((await say(`${vague}，会拿去喂机器不`)).text, `${answers.retention}\n\n${answers.training}`);
  answer('#99');
  assert.equal((await say(`${vague}呢`)).text, answers.unknown);
  answer('你可以打开 Momo 的隐私页面，点清空按钮。');
  assert.equal((await say('你们有没有夜间显示的开关')).text, answers.unknown);
  answer('那只狗叫什么名字？');
  assert.equal((await say(`${vague}啊`)).text, '那只狗叫什么名字？');
});
