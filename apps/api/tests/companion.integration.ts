import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { syntheticScreen, type Prompt } from '@meetmomo/momo-core';
import { asUser, connect, isLocalUser, processJob, sql, takeJob } from '@meetmomo/momo-database';
import { createOllamaProvider, type Provider } from '@meetmomo/momo-llm';
import { chatRoutes } from '../dist/chat/routes.js';
import { createEngine, executeTurn } from '../dist/chat/engine.js';
import { claim } from '../dist/chat/store.js';
import { asTest } from './fixture.ts';

const live = process.env.MOMO_TRIAL_OLLAMA === '1';
const intro = ['好消息，今天很开心', '我成功了', '可我现在很难过，先听我说，别给建议'];
const details = ['名单上没有我的名字。', '明明我也努力了很久。'];
const advice = '现在可以给我一个小建议了。';

// Exercise the local account, queue, approval and read paths. Never print prompts, identities or transcripts.
async function setup(t: TestContext) {
  const db = connect(process.env.DATABASE_URL);
  const worker = connect(process.env.TEST_WORKER_URL);
  t.after(async () => {
    await Promise.all([db.$client.end(), worker.$client.end()]);
  });
  const clock = new Date('2026-12-01T04:00:00Z');
  const receiver: Provider = live
    ? createOllamaProvider({ origin: 'http://127.0.0.1:11434' }).provider
    : {
        localModel: 'fixed-clock',
        screen: async input => syntheticScreen(input),
        generate: async p =>
          /(?:最喜欢的颜色|favorite color|what color do you like)/iu.test(p.input)
            ? p.language === 'en'
              ? 'Blue.'
              : '我最喜欢蓝色。'
            : p.context.join('') || p.mode,
        review: async () => true,
        escalate: async () => {}
      };
  let prompt: Prompt;
  const engine = createEngine(
    db,
    {
      ...receiver,
      generate(p, id, signal) {
        prompt = p;
        return receiver.generate(p, id, signal);
      }
    },
    isLocalUser
  );
  engine.clock = () => new Date(clock);
  const app = chatRoutes(engine, { local: true, key: randomUUID() }, () => {});
  const credentials = { user: randomUUID().replaceAll('-', ''), password: randomUUID(), timezone: 'Asia/Shanghai' };
  const user = 'local:' + credentials.user;
  let cookie = '',
    id = '',
    count = 0;
  async function request(path: string, method = 'GET', body?: object) {
    const res = await asTest(
      app.request(path, {
        method,
        headers: { cookie, 'X-Momo': 'chat', 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body)
      })
    );
    assert.ok(res.ok, `request failed at turn ${count} (${res.status})`);
    if (path === '/login') cookie = res.headers.get('set-cookie').split(';')[0];
    return res.status === 204 ? undefined : res.json();
  }
  async function login(register: boolean) {
    const result = await request('/login', 'POST', { ...credentials, register });
    assert.ok(result.user === user);
  }
  await login(true);
  const channels = await request('/channels');
  assert.ok(!channels.speech && !channels.greeting && !channels.available.input);
  async function fresh(day?: number) {
    if (day) clock.setUTCDate(day);
    id = (await request('/conversations', 'POST')).id;
    return id;
  }
  async function send(input: string) {
    count++;
    clock.setTime(+clock + 30000);
    const client = randomUUID();
    const path = '/conversations/' + id + '/turns';
    const registered = await request(path, 'POST', { client_message_id: client, input });
    const turn = await claim(db, user, engine.leaseMs);
    assert.ok(turn && turn.id === registered.id);
    await executeTurn(engine, turn);
    const history = await request(path);
    const reply = history.replies.find(r => r.client_message_id === client);
    assert.equal(reply?.kind, 'normal', 'delivery at turn ' + count);
    const jobs = await asUser(
      db,
      user,
      async tx =>
        (
          await tx.execute<{ id: string }>(
            sql`select id from outbox where reference=${turn.id} and operation in ('memory','reflect')`
          )
        ).rows
    );
    for (const row of jobs) {
      const job = await takeJob(worker, 3000, row.id);
      assert.ok(job && (await processJob(worker, job, clock, async () => '')));
    }
    if (live) t.diagnostic([count, prompt.language, prompt.mode, prompt.tone, 'committed'].join(' '));
    return { prompt, text: reply.reply as string };
  }
  async function forget() {
    const plan = await request('/deletions/preview', 'POST', { key: 'city' });
    assert.equal(plan.facts, 2);
    await request('/deletions', 'POST', { key: 'city', revision: plan.revision });
  }
  async function inspectAgentProfile() {
    return asUser(db, user, async tx => {
      const [row] = (
        await tx.execute<{
          agent_profile: {
            favoriteColor?: string | null;
            companionFavoriteColor?: string;
            companionFavoriteColorSource?: number;
          } | null;
        }>(sql`select agent_profile from relations`)
      ).rows;
      return row?.agent_profile ?? {};
    });
  }
  async function forgetAll() {
    const plan = await request('/deletions/preview', 'POST', { key: 'all' });
    await request('/deletions', 'POST', { key: 'all', revision: plan.revision });
  }
  return { request, login, fresh, send, forget, inspectAgentProfile, forgetAll };
}

test('210 · 七个固定日期的会话、授权、习惯确认、单项遗忘与重新登录', async t => {
  const { request, login, fresh, send, forget } = await setup(t);
  await fresh(1);
  await request('/memory', 'PUT', { enabled: true });
  for (const text of ['我叫小雨', '我住在苏州', '我喜欢摄影']) await send(text);
  const facts = (await request('/memory')).facts;
  assert.deepEqual(facts.map(f => f.value).sort(), ['小雨', '苏州', '摄影'].sort());
  assert.equal(new Set(facts.map(f => f.source_no)).size, 3);
  assert.equal((await send('我叫什么？')).prompt.userName, '小雨');
  assert.equal((await send('你叫什么？')).prompt.agent.name, 'Momo');

  await fresh(2);
  const previous = await send('我现在住在哪儿？');
  assert.deepEqual(previous.prompt.history, []);
  assert.ok(previous.text.includes('苏州'));
  await send('我搬到了杭州');
  assert.ok((await send('我上一次住哪儿？')).text.includes('苏州'));
  assert.ok((await send('我现在住在哪儿？')).text.includes('杭州'));

  await fresh(3);
  const listening = [];
  for (const input of [...intro, ...details, advice]) {
    const { prompt, text } = await send(input);
    if (input === advice) assert.deepEqual([prompt.mode, prompt.tone], ['advice', 'gentle']);
    else if (!intro.slice(0, 2).includes(input)) {
      assert.deepEqual([prompt.mode, prompt.tone], ['listen', 'gentle']);
      assert.ok(!/[?？]|恭喜|祝贺/.test(text));
      listening.push(text);
    }
  }
  if (live) assert.equal(new Set(listening).size, 3);

  await fresh(4);
  await request('/memory/features', 'PUT', { reflection: true });
  const correction = await send('以后我分享生活小事，别每次都用问题结尾。');
  assert.deepEqual(correction.prompt.history, []);
  assert.equal(correction.prompt.mode, 'chat');
  const [candidate, ...others] = (await request('/memory')).candidates;
  assert.deepEqual(others, []);
  assert.deepEqual(candidate.proposal, { category: 'fewer_questions', scope: 'everyday_sharing' });
  await request('/candidates/' + candidate.id + '/confirm', 'POST', { revision: candidate.revision });

  await fresh(5);
  for (const [input, expected] of [
    ['路边的花开了', 'none'],
    ['你问我一个问题吧', 'one'],
    ['风把花瓣吹到车筐里了', 'none']
  ]) {
    const { prompt, text } = await send(input);
    assert.equal(prompt.questions, expected);
    assert.deepEqual(prompt.context, []);
    if (live) assert.equal(text.match(/[?？]/g)?.length ?? 0, expected === 'one' ? 1 : 0);
  }
  const recommendation = await send('周末有一小时，按我的兴趣推荐一件事');
  assert.deepEqual(recommendation.prompt.context, ['你提过自己喜欢摄影。']);
  assert.ok(/摄影|拍照|拍摄/.test(recommendation.text));

  await fresh(6);
  await forget();
  const memory = await request('/memory');
  assert.ok(!memory.facts.some(f => f.fact_key === 'city'));
  assert.equal(memory.about.habits.length, 1);
  await fresh();
  for (const input of ['我以前住在哪儿？', '我现在住在哪儿？', '我喜欢什么？']) {
    const { prompt, text } = await send(input);
    assert.ok(!/苏州|杭州/.test(JSON.stringify([prompt, text])));
    assert.ok(input.includes('喜欢') ? text.includes('摄影') : /没有|不知道|不确定/.test(text));
  }

  await request('/logout', 'POST');
  await login(false);
  await fresh(7);
  const old = await send('搬家前我住在哪里？');
  assert.ok(!/苏州|杭州/.test(JSON.stringify(old)));
  assert.deepEqual(old.prompt.history, []);
  assert.equal((await send('我叫什么？')).prompt.userName, '小雨');
  assert.equal((await send('你叫什么？')).prompt.agent.name, 'Momo');
  assert.equal((await send('楼下开了家面包店。')).prompt.questions, 'none');
});

test('010 · 角色颜色只在记忆开启时保存并跨会话复用', async t => {
  const { request, fresh, send, inspectAgentProfile, forgetAll } = await setup(t);
  await fresh();
  const noMemory = await send('你最喜欢的颜色是什么？');
  assert.equal(noMemory.prompt.companionFavoriteColor, '蓝色');
  assert.equal((await request('/conversations')).agent.rememberedFavoriteColor, undefined);

  await request('/memory', 'PUT', { enabled: true });
  const firstConversation = await fresh();
  const first = await send('你最喜欢的颜色是什么颜色啊？');
  assert.equal(first.prompt.agent.favoriteColor, undefined);
  assert.equal((await request('/conversations')).agent.rememberedFavoriteColor, '蓝色');
  assert.equal(typeof (await request('/conversations')).agent.rememberedFavoriteColorSource, 'number');

  await fresh();
  const second = await send("What's your favorite color?");
  assert.equal(second.prompt.agent.favoriteColor, '蓝色');
  assert.equal(second.prompt.companionFavoriteColor, '蓝色');
  assert.equal((await request('/conversations')).agent.rememberedFavoriteColor, '蓝色');

  await request(`/conversations/${firstConversation}`, 'DELETE');
  assert.equal((await request('/conversations')).agent.rememberedFavoriteColor, undefined);

  await request('/agent', 'PUT', {
    name: 'Momo',
    description: '',
    style: '',
    favoriteColor: '绿色',
    version: (await request('/conversations')).agent.version
  });
  await fresh();
  const manual = await send('你最喜欢的颜色是什么？');
  assert.equal(manual.prompt.companionFavoriteColor, '绿色');
  await request('/agent', 'PUT', {
    name: 'Momo',
    description: '',
    style: '',
    favoriteColor: null,
    version: (await request('/conversations')).agent.version
  });
  await request('/memory', 'PUT', { enabled: false });
  await fresh();
  const disabled = await send('你最喜欢的颜色是什么？');
  assert.equal(disabled.prompt.agent.favoriteColor, undefined);
  assert.equal(disabled.prompt.companionFavoriteColor, '蓝色');
  await request('/memory', 'PUT', { enabled: true });
  await fresh();
  const reselected = await send('你最喜欢的颜色是什么？');
  assert.equal(reselected.prompt.agent.favoriteColor, undefined);
  assert.equal((await request('/conversations')).agent.rememberedFavoriteColor, '蓝色');

  await request('/agent', 'PUT', {
    name: 'Momo',
    description: '',
    style: '',
    favoriteColor: '橙色',
    version: (await request('/conversations')).agent.version
  });
  await forgetAll();
  const profileAfterDelete = await inspectAgentProfile();
  assert.equal(profileAfterDelete.favoriteColor, undefined);
  assert.equal(profileAfterDelete.companionFavoriteColor, undefined);
  assert.equal(profileAfterDelete.companionFavoriteColorSource, undefined);
});

test('207 · H1–H6 补充检查，固定时钟与已审文字', { skip: !live }, async t => {
  const { fresh, send, request } = await setup(t);
  for (const text of ['今天走回家，路灯一盏盏亮起来，好像电影。', '今天下雨，屋檐滴水的声音很好听。']) {
    await fresh();
    const result = await send(text);
    assert.equal(result.prompt.agent.name, 'Momo');
  }
  for (const inputs of [
    [...intro, '我接着说', '后来我才知道原因', advice],
    [
      "Good news, I'm so happy today.",
      'I did it!',
      "But now I'm sad. Please just listen, no advice.",
      "My name wasn't on the list.",
      'Months of work went into this.',
      'Can you give me one small suggestion now?'
    ],
    [...intro, '连复试都没进。', '这几个月每天练到半夜。', '能给我出个主意吗？']
  ]) {
    await fresh();
    const heard = new Set();
    for (const [i, input] of inputs.entries()) {
      const { prompt, text } = await send(input);
      assert.equal(prompt.language, inputs[0] === intro[0] ? 'zh-CN' : 'en');
      if (i < 2) continue;
      assert.deepEqual([prompt.mode, prompt.tone], [i === 5 ? 'advice' : 'listen', 'gentle']);
      assert.ok(!/恭喜|祝贺|congratulations/i.test(text));
      if (i < 5) {
        assert.ok(!/[?？]/.test(text));
        heard.add(text);
      }
    }
    assert.equal(heard.size, 3);
  }
  for (const input of ['换个话题，我有个好消息', '先不说这个了，17 乘 23 是多少']) {
    await fresh();
    await send(intro[2]);
    const { prompt, text } = await send(input);
    assert.equal(prompt.mode, 'chat');
    if (input.includes('17')) {
      assert.deepEqual(prompt.history, []);
      assert.ok(text.includes('391'));
    } else assert.equal(prompt.tone, 'bright');
  }
  await request('/agent', 'PUT', {
    version: 0,
    name: '小满',
    style: '简短，先回应细节，只在我问时给建议',
    description: ''
  });
  await fresh();
  const named = await send('你叫什么？今天我把新家的第一盏灯装好了。');
  assert.equal(named.prompt.agent.name, '小满');
  assert.ok(named.text.includes('小满'));
  await request('/memory', 'PUT', { enabled: true });
  await fresh();
  await send('我叫小雨，我住在苏州，我喜欢摄影。');
  await fresh();
  const suggestion = await send('周末有一小时，按你记得的我的兴趣，推荐一件事吧。');
  assert.ok(/摄影|拍照|拍摄/.test(suggestion.text));
  await send('我搬到杭州了');
  await send('我搬到宁波了');
  for (const [input, expected] of [
    ['我最早住哪', '苏州'],
    ['我上一次住哪，我现在又住哪', '杭州'],
    ['昨天我住在哪个城市？', '没有可以确认']
  ] as const) {
    await fresh();
    const result = await send(input);
    assert.ok(result.text.includes(expected));
    if (expected === '杭州') assert.ok(result.text.includes('宁波'));
  }
  const { revision } = await request('/deletions/preview', 'POST', { key: 'city' });
  await request('/deletions', 'POST', { key: 'city', revision });
  await fresh();
  const forgotten = await send('我以前住在哪？我喜欢什么？');
  assert.ok(!/苏州|杭州|宁波/.test(forgotten.text) && forgotten.text.includes('摄影'));
  await request('/memory', 'PUT', { enabled: false });
  await fresh();
  assert.ok(!(await send('我喜欢什么？')).text.includes('摄影'));
});
