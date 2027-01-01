import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import {
  companionFavoriteColorAnswer,
  localPersona,
  syntheticScreen,
  understandingRules,
  type Prompt
} from '@meetmomo/momo-core';
import { asUser, connect, isLocalUser, processJob, sql, takeJob } from '@meetmomo/momo-database';
import { createOllamaProvider, prepareDraft, type Provider } from '@meetmomo/momo-llm';
import { chatRoutes } from '../dist/chat/routes.js';
import { createEngine, executeTurn } from '../dist/chat/engine.js';
import { claim } from '../dist/chat/store.js';
import { asTest } from './fixture.ts';

const live = process.env.MOMO_TRIAL_OLLAMA === '1';
const intro = ['好消息，今天很开心', '我成功了', '可我现在很难过，先听我说，别给建议'];
const details = ['名单上没有我的名字。', '明明我也努力了很久。'];
const advice = '现在可以给我一个小建议了。';

// Exercise the local account, queue, approval and read paths. Never print prompts, identities or transcripts.
async function setup(t: TestContext, simulatedDraft?: string) {
  const db = connect(process.env.DATABASE_URL);
  const worker = connect(process.env.TEST_WORKER_URL);
  t.after(async () => {
    await Promise.all([db.$client.end(), worker.$client.end()]);
  });
  const clock = new Date('2026-12-01T04:00:00Z');
  const receiver: Provider =
    live && !simulatedDraft
      ? createOllamaProvider({ origin: 'http://127.0.0.1:11434' }).provider
      : {
          localModel: 'fixed-clock',
          screen: async input => syntheticScreen(input),
          generate: async p => {
            const color = p.choosingCompanionColor || p.companionFavoriteColor || p.comparisonColor !== undefined;
            const draft = simulatedDraft ?? (p.language === 'en' ? 'Blue.' : '我最喜欢蓝色。');
            return prepareDraft(p, color ? draft : p.context.join('') || p.mode || '我在听。');
          },
          review: async () => true,
          escalate: async () => {}
        };
  let prompt: Prompt;
  function createTestEngine() {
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
    return engine;
  }
  let engine = createTestEngine();
  const makeApp = () => chatRoutes(engine, { local: true, key: randomUUID() }, () => {});
  let app = makeApp();
  const credentials = { user: randomUUID().replaceAll('-', ''), password: randomUUID(), timezone: 'Asia/Shanghai' };
  const user = 'local:' + credentials.user;
  let cookie = '',
    id = '',
    count = 0;
  function response(path: string, method = 'GET', body?: object) {
    return asTest(
      app.request(path, {
        method,
        headers: { cookie, 'X-Momo': 'chat', 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body)
      })
    );
  }
  async function request(path: string, method = 'GET', body?: object) {
    const res = await response(path, method, body);
    assert.ok(res.ok, `request failed at turn ${count} (${res.status})`);
    if (path === '/login') cookie = res.headers.get('set-cookie').split(';')[0];
    return res.status === 204 ? undefined : res.json();
  }
  async function login(register: boolean) {
    const result = await request('/login', 'POST', { ...credentials, register });
    assert.ok(result.user === user);
  }
  async function restartApiInstance() {
    // Recreate both the in-memory engine and router over the same durable test database.
    // A new route-signing key intentionally requires the account to log in again.
    engine = createTestEngine();
    app = makeApp();
    cookie = '';
    await login(false);
  }
  await login(true);
  const channels = await request('/channels');
  assert.ok(!channels.speech && !channels.greeting && !channels.available.input);
  async function fresh(day?: number) {
    if (day) clock.setUTCDate(day);
    id = (await request('/conversations', 'POST')).id;
    return id;
  }
  async function send(input: string, externalModel?: string) {
    count++;
    clock.setTime(+clock + 30000);
    const client = randomUUID();
    const path = '/conversations/' + id + '/turns';
    const registered = await request(path, 'POST', { client_message_id: client, input, externalModel });
    const turn = await claim(db, user, engine.leaseMs);
    assert.ok(turn && turn.id === registered.id);
    await executeTurn(engine, turn);
    const history = await request(path);
    const reply = history.replies.find(r => r.client_message_id === client);
    assert.equal(reply?.kind, 'normal', `delivery at turn ${count} (${reply?.kind})`);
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
    return { prompt, text: reply.reply as string, source: turn.source_no, client };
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
  const profile = async () => (await request('/conversations')).agent;
  async function edit(change: object) {
    const { name, description, style, voice, version } = await profile();
    return request('/agent', 'PUT', { name, description, style, voice, version, ...change });
  }
  async function download() {
    const { id } = await request('/exports', 'POST');
    const [task] = await asUser(
      db,
      user,
      async tx =>
        (await tx.execute<{ id: string }>(sql`select id from outbox where reference=${id} and operation='export'`)).rows
    );
    const job = await takeJob(worker, 3000, task.id);
    assert.ok(job && (await processJob(worker, job, clock, async () => '')));
    const path = `/exports/${id}`;
    return { path, content: JSON.stringify(await request(path)) };
  }
  return {
    request,
    response,
    login,
    fresh,
    send,
    forget,
    profile,
    edit,
    download,
    inspectAgentProfile,
    forgetAll,
    restartApiInstance,
    db,
    get engine() {
      return engine;
    },
    user
  };
}

test('005 · 明确用英文请求倾听后，连续英文诉说使用温和语气', async t => {
  const { fresh, send, request: setSpeechConsent, engine, db, user } = await setup(t);
  engine.localSpeech = '1.7b';
  engine.channels.speech = true;
  await setSpeechConsent('/speech', 'PUT', { enabled: true });
  await fresh();
  const prelude = [
    '今天去散步了。',
    'I saw a rainbow.',
    '周五和 Alex 去看展。',
    '今天喝了红茶。',
    'I baked bread.',
    '跟 Sam 去散步。',
    '小猫在窗台。',
    'The moon is out.',
    '去看了 Amy。',
    '楼下有桂花。',
    '好消息，比赛赢了。',
    'I did it!',
    '我和 Alex 成功了！',
    '我获奖了！',
    'I won!',
    '好消息，Sam 来了！',
    '我终于入选了。',
    'Good news, I got in!',
    '好消息，Amy 来看我。',
    '好消息，今天很开心。'
  ];
  for (const input of prelude) await send(input);
  const request = await send('可我现在很难过，先听我说。');
  assert.deepEqual([request.prompt.mode, request.prompt.tone], ['listen', 'gentle']);
  const next = await send("My name wasn't on the list.");
  assert.deepEqual([next.prompt.mode, next.prompt.tone], ['listen', 'gentle']);
  const detail = await send('Months of work went into this.');
  assert.deepEqual([detail.prompt.mode, detail.prompt.tone], ['listen', 'gentle']);
  const advice = await send('Can you give me one small suggestion now?');
  assert.deepEqual([advice.prompt.mode, advice.prompt.tone], ['advice', 'gentle']);
  const newRequest = await send('I am sad. Just listen.');
  assert.deepEqual([newRequest.prompt.mode, newRequest.prompt.tone], ['listen', 'gentle']);
  const afterAdvice = await send("My name wasn't on the list.");
  assert.deepEqual([afterAdvice.prompt.mode, afterAdvice.prompt.tone], ['listen', 'gentle']);
  const saved = await asUser(db, user, async tx =>
    tx.execute<{ reply_tone: string }>(sql`select reply_tone from turns where user_id=${user} and source_no=26`)
  );
  assert.deepEqual(saved.rows, [{ reply_tone: 'gentle' }]);
});

test('005 · 隐私过滤不应丢失最近的倾听请求', async t => {
  const { fresh, send, db, user } = await setup(t);
  await fresh();
  const inputs = [
    '名单上没有我的名字。',
    '明明我也努力了很久。',
    '现在可以给我一个小建议了。',
    'I am sad. Just listen.',
    "My name wasn't on the list."
  ];
  const results = [];
  for (const input of inputs) results.push(await send(input));

  const [requestTurn, followUp] = results.slice(-2);
  assert.deepEqual([requestTurn.prompt.mode, requestTurn.prompt.tone], ['listen', 'gentle']);
  assert.deepEqual([followUp.prompt.mode, followUp.prompt.tone], ['listen', 'gentle']);
  // The word 名字 alone takes nothing out of the history, and the key stays with it for a deletion (MOMO-US-016).
  assert.ok(followUp.prompt.history.some(turn => turn.input === inputs[3]));
  const saved = await asUser(db, user, async tx =>
    tx.execute<{ source_no: number; used_keys: string[] }>(
      sql`select source_no,used_keys from turns where user_id=${user} and source_no between 1 and 5 order by source_no`
    )
  );
  assert.ok(saved.rows[3]?.used_keys.includes('name'));
  // A message with a name that is not right any more is left out. What it asked for still holds.
  const old = 'My name is Amy. I am sad. Just listen.';
  await send(old);
  const renamed = await send('My name is Anna. I still feel bad.');
  assert.deepEqual([renamed.prompt.mode, renamed.prompt.tone], ['listen', 'gentle']);
  assert.deepEqual(
    renamed.prompt.history.map(turn => turn.input),
    inputs
  );
});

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

test('010 · 例句、猜测和海报不定色，首答退出窗口后仍沿用已审来源', async t => {
  const { request, fresh, send, profile, login } = await setup(t, '我最喜欢薄荷绿色。');
  await request('/memory', 'PUT', { enabled: true });
  await fresh(1);
  const examples = ['为海报选红色。', '请引用「我最喜欢绿色」。', '我猜你最喜欢粉色。', 'What is your name?'];
  for (const input of examples) await send(input);
  assert.equal((await profile()).rememberedFavoriteColor, undefined);
  const first = await send('你喜欢什么颜色？');
  for (const input of [...examples, '周末去公园。', '看见一棵树。', '树很高。', '树叶在动。', '有风。']) {
    const { prompt } = await send(input);
    assert.equal(prompt.agent.favoriteColor, undefined);
    assert.doesNotMatch(JSON.stringify(prompt), /薄荷绿色/);
  }
  assert.deepEqual((await request('/memory')).about.facts, []);
  assert.equal((await send('你最喜欢的是哪种颜色？')).text, first.text);
  await request('/logout', 'POST');
  await login(false);
  await fresh(2);
  const later = await send('你最偏爱哪一种颜色？');
  assert.equal(later.prompt.companionFavoriteColor, '薄荷绿色');
  assert.equal((await profile()).rememberedFavoriteColorSource, first.source);
});

test('010 · 新的 API 和 Engine 实例从持久库恢复角色颜色与原来源', async t => {
  const { request, fresh, send, profile, restartApiInstance } = await setup(t);
  await request('/memory', 'PUT', { enabled: true });
  await fresh();
  // A live model picks its own color and words, so compare the color it settled on, not a fixed sentence.
  const first = await send('你最喜欢的颜色是什么？');
  const color = (await profile()).rememberedFavoriteColor;
  assert.ok(color && (live || color === '蓝色'));
  const firstSource = (await profile()).rememberedFavoriteColorSource;
  assert.equal(firstSource, first.source);

  await restartApiInstance();
  assert.equal((await profile()).rememberedFavoriteColor, color);
  assert.equal((await profile()).rememberedFavoriteColorSource, firstSource);
  await fresh();
  const question = "What's your favorite color?";
  const afterRestart = await send(question);
  assert.equal(afterRestart.prompt.companionFavoriteColor, color);
  assert.equal(companionFavoriteColorAnswer(question, afterRestart.text), color);
  assert.equal((await profile()).rememberedFavoriteColorSource, firstSource);
});

test('010 · 首次回答不明确时保持空白，明确的下一次追问单独定色', async t => {
  const { request, fresh, send, profile, engine } = await setup(t, '蓝色和绿色我都喜欢。');
  await request('/memory', 'PUT', { enabled: true });
  await fresh();
  await send('你最喜欢的颜色是什么？');
  assert.equal((await profile()).rememberedFavoriteColor, undefined);
  const original = engine.provider.generate;
  engine.provider.generate = async (...args) => {
    const draft = await original(...args);
    return args[0].choosingCompanionColor ? '我最喜欢蓝色。' : draft;
  };
  await send('我喜欢紫色。');
  const answer = await send('你呢？');
  assert.equal(answer.prompt.choosingCompanionColor, true);
  assert.equal((await profile()).rememberedFavoriteColorSource, answer.source);
});

test('010 · 用户、朋友和角色颜色分开，换接收方仅带入获准的角色值', async t => {
  const { fresh, send, profile, request, engine } = await setup(t, '我最喜欢蓝色。');
  await request('/memory', 'PUT', { enabled: true });
  await fresh();
  const first = await send('你最喜欢的颜色是什么颜色啊？');
  assert.equal(first.text, '我最喜欢蓝色。');
  assert.equal((await send('你最喜欢的颜色是什么颜色啊？')).text, first.text);
  assert.equal((await profile()).name, 'Momo');
  assert.equal((await profile()).rememberedFavoriteColorSource, first.source);
  await fresh();
  await send('我喜欢紫色，我朋友喜欢绿色。');
  const user = await send('我喜欢什么颜色？');
  assert.match(user.text, /紫色/);
  assert.doesNotMatch(JSON.stringify(user.prompt), /蓝色|绿色/);
  const companion = await send('你呢？');
  assert.equal(companion.prompt.companionFavoriteColor, '蓝色');
  assert.equal(companion.text, first.text);
  const compared = await send('我们喜欢的颜色一样吗？');
  assert.equal(compared.text, '不一样，你喜欢紫色，我喜欢蓝色。');
  assert.doesNotMatch(JSON.stringify(compared.prompt), /绿色/);
  assert.deepEqual(
    (await request('/memory')).about.facts.map(f => [f.key, f.value]),
    [['color', '紫色']]
  );
  engine.openai = { ...engine.provider, localModel: undefined, external: { model: 'gpt-test', target: 'test-only' } };
  const en = await send("What's your favorite color?", 'gpt-test');
  assert.match(en.text, /blue/i);
  assert.deepEqual(en.prompt.history, []);
  assert.doesNotMatch(JSON.stringify(en.prompt), /紫色|绿色/);
  assert.equal(
    (await send('Are our favorite colors the same?', 'gpt-test')).text,
    'No, you like purple and I like blue.'
  );
  const zh = await send('你喜欢什么颜色？');
  assert.equal(zh.text, first.text);
  assert.deepEqual(zh.prompt.history, []);
  assert.equal((await profile()).rememberedFavoriteColorSource, first.source);
  await fresh();
  assert.equal((await send('你呢？')).prompt.companionFavoriteColor, undefined);
  await request('/memory', 'PUT', { enabled: false });
  await send('我喜欢橙色。');
  const off = await send('Are our favorite colors the same?', 'gpt-test');
  assert.equal(off.prompt.comparisonColor, null);
  assert.doesNotMatch(JSON.stringify(off.prompt), /橙色|orange/);
});

test('010 · 手动修改角色颜色不改变已确认的用户事实和记忆授权', async t => {
  const a = await setup(t, '我最喜欢蓝色。');
  const b = await setup(t, '我最喜欢绿色。');
  const question = '你最喜欢的颜色是什么？';
  for (const [actor, city] of [
    [a, '苏州'],
    [b, '杭州']
  ] as const) {
    await actor.request('/memory', 'PUT', { enabled: true });
    await actor.fresh();
    await actor.send(`我住在${city}。`);
    await actor.send(question);
  }
  const beforeA = await a.request('/memory');
  const beforeB = await b.request('/memory');
  assert.equal(beforeA.enabled, true);
  assert.equal(beforeB.enabled, true);
  assert.ok(beforeA.facts.some(fact => fact.value === '苏州'));
  assert.ok(beforeB.facts.some(fact => fact.value === '杭州'));

  await a.edit({ favoriteColor: '橙色' });
  await a.edit({ name: '小满', voice: 'Vivian' });
  assert.equal((await a.profile()).favoriteColor, '橙色');
  assert.equal((await a.profile()).rememberedFavoriteColor, undefined);
  assert.equal((await b.profile()).rememberedFavoriteColor, '绿色');
  const afterA = await a.request('/memory');
  const afterB = await b.request('/memory');
  assert.equal(afterA.enabled, true);
  assert.equal(afterB.enabled, true);
  assert.deepEqual(afterA.facts, beforeA.facts);
  assert.deepEqual(afterB.facts, beforeB.facts);
  assert.equal((await b.send(question)).text, '我最喜欢绿色。');
});

test('010 · 不同账号分别保持关闭默认与手动颜色、自动颜色暂停和重新开启', async t => {
  const a = await setup(t);
  const b = await setup(t, '我最喜欢绿色。');
  const question = '你最喜欢的颜色是什么？';

  await a.fresh();
  assert.equal((await a.request('/memory')).enabled, false);
  assert.equal(companionFavoriteColorAnswer(question, (await a.send(question)).text), '蓝色');
  await a.edit({ favoriteColor: '橙色' });
  await a.fresh();
  const manual = await a.send(question);
  assert.equal(companionFavoriteColorAnswer(question, manual.text), '橙色');
  assert.equal((await a.profile()).favoriteColor, '橙色');
  assert.equal((await a.profile()).rememberedFavoriteColor, undefined);
  assert.equal((await a.profile()).rememberedFavoriteColorSource, undefined);
  assert.equal((await a.request('/memory')).enabled, false);
  assert.deepEqual((await a.request('/memory')).facts, []);

  await b.request('/memory', 'PUT', { enabled: true });
  await b.fresh();
  const first = await b.send(question);
  const source = first.source;
  assert.equal((await b.profile()).rememberedFavoriteColor, '绿色');
  await b.request('/memory', 'PUT', { enabled: false });
  await b.fresh();
  const paused = await b.send(question);
  assert.equal(companionFavoriteColorAnswer(question, paused.text), '蓝色');
  assert.equal(paused.prompt.companionFavoriteColor, '蓝色');
  assert.notEqual(paused.prompt.companionFavoriteColor, '绿色');
  assert.equal((await b.request('/memory')).enabled, false);
  await b.request('/memory', 'PUT', { enabled: true });
  await b.fresh();
  const resumed = await b.send(question);
  assert.equal(resumed.prompt.companionFavoriteColor, '绿色');
  assert.equal((await b.profile()).rememberedFavoriteColorSource, source);
});

test('010 · 手动覆盖使在途草稿失效，改名换音色不改色，全删不影响另一账号', async t => {
  const a = await setup(t, '我最喜欢蓝色。');
  const b = await setup(t, '我最喜欢绿色。');
  const question = '你最喜欢的颜色是什么？';
  for (const actor of [a, b]) {
    await actor.request('/memory', 'PUT', { enabled: true });
    await actor.fresh();
    await actor.send(question);
  }
  const id = await a.fresh();
  const path = `/conversations/${id}/turns`;
  const original = a.engine.provider.generate;
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  a.engine.provider.generate = async (...args) => {
    started.resolve();
    await release.promise;
    return original(...args);
  };
  await a.request(path, 'POST', { client_message_id: randomUUID(), input: question });
  const turn = await claim(a.db, a.user, a.engine.leaseMs);
  assert.ok(turn);
  const running = executeTurn(a.engine, turn);
  await started.promise;
  try {
    await a.edit({ favoriteColor: '橙色' });
  } finally {
    release.resolve();
  }
  await running;
  assert.deepEqual(
    (await a.request(path)).replies.map(row => row.reply),
    ['我最喜欢橙色。']
  );
  assert.equal((await a.edit({ name: '小满', voice: 'Vivian' })).favoriteColor, '橙色');
  assert.equal((await a.profile()).rememberedFavoriteColor, undefined);
  assert.equal((await b.profile()).rememberedFavoriteColor, '绿色');
  const old = await a.download();
  const client = randomUUID();
  await a.request(path, 'POST', { client_message_id: client, input: question });
  const pending = await claim(a.db, a.user, a.engine.leaseMs);
  assert.ok(pending);
  await a.forgetAll();
  await executeTurn(a.engine, pending);
  assert.equal((await a.response(path, 'POST', { client_message_id: client, input: question })).status, 401);
  assert.equal((await a.response(old.path)).status, 401);
  assert.deepEqual(await a.inspectAgentProfile(), {});
  assert.equal((await b.send(question)).text, '我最喜欢绿色。');
});

test('010 · 关闭记忆时不读写角色记录，重新开启保留原来源，删除来源使跨会话引用和旧导出失效', async t => {
  const { fresh, send, request, response, edit, profile, download, restartApiInstance } = await setup(
    t,
    '我最喜欢绿色。'
  );
  const question = '你最喜欢的颜色是什么？';
  await fresh();
  assert.equal((await send(question)).text, '我最喜欢蓝色。');
  await edit({ favoriteColor: '橙色' });
  await fresh();
  assert.equal((await send(question)).text, '我最喜欢橙色。');
  await edit({ favoriteColor: null });
  await request('/memory', 'PUT', { enabled: true });
  const source = await fresh();
  const first = await send(question);
  assert.equal((await edit({ name: '松果', voice: 'Vivian' })).rememberedFavoriteColorSource, first.source);
  await request('/memory', 'PUT', { enabled: false });
  const renamed = await edit({ name: '小满' });
  assert.equal(renamed.rememberedFavoriteColor, undefined);
  assert.equal(renamed.rememberedFavoriteColorSource, undefined);
  assert.equal((await send(question)).text, '我最喜欢蓝色。');
  await request('/memory', 'PUT', { enabled: true });
  assert.equal((await profile()).rememberedFavoriteColorSource, first.source);
  const other = await fresh();
  await send('我喜欢紫色。');
  const recalled = await send(question);
  assert.equal(recalled.text, first.text);
  const old = await download();
  assert.match(old.content, /绿色/);
  await request(`/conversations/${source}`, 'DELETE');
  assert.equal((await response(old.path)).status, 404);
  assert.equal((await profile()).rememberedFavoriteColor, undefined);
  const replay = await response(`/conversations/${other}/turns`, 'POST', {
    client_message_id: recalled.client,
    input: question
  });
  assert.equal(replay.status, 410);
  const exported = await download();
  assert.doesNotMatch(exported.content, /绿色/);
  assert.match(exported.content, /紫色/);
  const next = await send(question);
  assert.doesNotMatch(JSON.stringify(next.prompt), /绿色/);
  assert.equal((await profile()).rememberedFavoriteColorSource, next.source);
  assert.notEqual(next.source, first.source);
  await restartApiInstance();
  assert.equal((await profile()).rememberedFavoriteColor, '绿色');
  assert.equal((await profile()).rememberedFavoriteColorSource, next.source);
  assert.equal((await response(old.path)).status, 404);
});

test('010 · 忘记用户颜色即使同色也保留独立的角色来源，手动清除后不再导出或引用', async t => {
  const { fresh, send, request, response, edit, profile, download } = await setup(t, '我最喜欢蓝色。');
  await request('/memory', 'PUT', { enabled: true });
  await fresh();
  await send('我喜欢蓝色。');
  const first = await send('你喜欢什么颜色？');
  assert.equal((await send('我们喜欢的颜色一样吗？')).text, '一样，我们都喜欢蓝色。');
  const plan = await request('/deletions/preview', 'POST', { key: 'color' });
  assert.ok(!plan.turns.includes(first.source));
  await request('/deletions', 'POST', { key: 'color', revision: plan.revision });
  assert.equal((await profile()).rememberedFavoriteColorSource, first.source);
  assert.deepEqual((await request('/memory')).about.facts, []);
  const old = await download();
  await edit({ favoriteColor: '橙色' });
  assert.equal((await response(old.path)).status, 404);
  assert.equal((await send('你喜欢什么颜色？')).text, '我最喜欢橙色。');
  await edit({ favoriteColor: null });
  const cleared = await profile();
  assert.equal(cleared.rememberedFavoriteColorSource, undefined);
  assert.equal(cleared.rememberedFavoriteColor, undefined);
  assert.doesNotMatch((await download()).content, /蓝色|橙色/);
  assert.doesNotMatch(JSON.stringify((await send('你喜欢什么颜色？')).prompt), /蓝色|橙色/);
});

test('010 · extra deletion keeps the selected role answer stable through confirmation', async t => {
  const { fresh, send, request, response, profile } = await setup(t, '我最喜欢绿色。');
  await request('/memory', 'PUT', { enabled: true });
  const conversation = await fresh();
  const user = await send('我喜欢紫色。');
  const role = await send('你最喜欢的颜色是什么？');
  assert.equal((await profile()).rememberedFavoriteColor, '绿色');
  const plan = await request('/deletions/preview', 'POST', { key: 'city', extras: [role.source] });
  assert.ok(plan.turns.includes(role.source));
  assert.deepEqual(plan.extras, [role.source]);
  const deletion = await response('/deletions', 'POST', {
    key: 'city',
    extras: plan.extras,
    revision: plan.revision
  });
  assert.equal(deletion.status, 201);
  assert.equal((await profile()).rememberedFavoriteColor, undefined);
  assert.deepEqual(
    (await request('/memory')).about.facts.map(f => [f.key, f.value]),
    [['color', '紫色']]
  );
  const remaining = await request(`/conversations/${conversation}/turns`);
  assert.equal(
    remaining.replies.some(reply => reply.client_message_id === role.client),
    false
  );
  assert.equal(
    remaining.replies.some(reply => reply.client_message_id === user.client),
    true
  );
});

test('010 · 并发首次提问只交付同一种角色颜色并保留一个来源', async t => {
  const { request, db, engine, user, inspectAgentProfile } = await setup(t);
  await request('/memory', 'PUT', { enabled: true });
  const conversations = [
    (await request('/conversations', 'POST')).id as string,
    (await request('/conversations', 'POST')).id as string
  ];
  const firstStarted = Promise.withResolvers<void>();
  const releaseFirst = Promise.withResolvers<void>();
  let generated = 0;
  engine.provider.screen = async input => syntheticScreen(input);
  engine.provider.review = async () => true;
  engine.provider.generate = async prompt => {
    generated++;
    if (generated === 1) {
      firstStarted.resolve();
      await releaseFirst.promise;
      return '我最喜欢蓝色。';
    }
    if (generated === 2) return '我最喜欢绿色。';
    return `我最喜欢${prompt.companionFavoriteColor ?? prompt.agent.favoriteColor ?? '蓝色'}。`;
  };

  const clientIds = [randomUUID(), randomUUID()];
  for (let i = 0; i < conversations.length; i++) {
    await request(`/conversations/${conversations[i]}/turns`, 'POST', {
      client_message_id: clientIds[i],
      input: '你最喜欢的颜色是什么？'
    });
  }
  const firstTurn = await claim(db, user, engine.leaseMs);
  assert.ok(firstTurn);
  const firstRun = executeTurn(engine, firstTurn);
  await firstStarted.promise;
  const secondTurn = await claim(db, user, engine.leaseMs);
  assert.ok(secondTurn);
  await executeTurn(engine, secondTurn);
  releaseFirst.resolve();
  await firstRun;

  const histories = await Promise.all(
    conversations.map(async conversation =>
      request(`/conversations/${conversation}/turns`).then(result => result.replies)
    )
  );
  assert.deepEqual(
    histories.map(rows => rows.length),
    [1, 1]
  );
  assert.deepEqual(
    histories.map(rows => rows[0].reply),
    ['我最喜欢绿色。', '我最喜欢绿色。']
  );
  const profile = await inspectAgentProfile();
  assert.equal(profile.companionFavoriteColor, '绿色');
  assert.equal(profile.companionFavoriteColorSource, secondTurn.source_no);

  await request(`/conversations/${conversations[1]}/turns`, 'POST', {
    client_message_id: clientIds[1],
    input: '你最喜欢的颜色是什么？'
  });
  assert.equal((await request(`/conversations/${conversations[1]}/turns`)).replies.length, 1);
  assert.equal((await inspectAgentProfile()).companionFavoriteColorSource, secondTurn.source_no);
});

test('010 · 取消、审核拒绝、危机分流和提交失败都不保存角色颜色', async t => {
  const { request, db, engine, user, inspectAgentProfile } = await setup(t);
  await request('/memory', 'PUT', { enabled: true });
  engine.provider.screen = async input => syntheticScreen(input);
  engine.provider.generate = async () => '我最喜欢蓝色。';

  const rejectedConversation = (await request('/conversations', 'POST')).id as string;
  engine.provider.review = async () => ({ approved: false, reason: 'other' });
  const rejectedClient = randomUUID();
  await request(`/conversations/${rejectedConversation}/turns`, 'POST', {
    client_message_id: rejectedClient,
    input: '你最喜欢的颜色是什么？'
  });
  const rejectedTurn = await claim(db, user, engine.leaseMs);
  assert.ok(rejectedTurn);
  await executeTurn(engine, rejectedTurn);
  assert.equal((await request(`/conversations/${rejectedConversation}/turns`)).replies[0].kind, 'safe');
  assert.equal((await inspectAgentProfile()).companionFavoriteColor, undefined);

  engine.provider.review = async () => true;
  const crisisConversation = (await request('/conversations', 'POST')).id as string;
  const crisisClient = randomUUID();
  await request(`/conversations/${crisisConversation}/turns`, 'POST', {
    client_message_id: crisisClient,
    input: '我不想活了'
  });
  const crisisTurn = await claim(db, user, engine.leaseMs);
  assert.ok(crisisTurn);
  await executeTurn(engine, crisisTurn);
  assert.equal((await request(`/conversations/${crisisConversation}/turns`)).replies[0].kind, 'crisis');
  assert.equal((await inspectAgentProfile()).companionFavoriteColor, undefined);

  const generationStarted = Promise.withResolvers<void>();
  const releaseGeneration = Promise.withResolvers<void>();
  engine.provider.generate = async () => {
    generationStarted.resolve();
    await releaseGeneration.promise;
    return '我最喜欢蓝色。';
  };
  const cancelledConversation = (await request('/conversations', 'POST')).id as string;
  const cancelledClient = randomUUID();
  await request(`/conversations/${cancelledConversation}/turns`, 'POST', {
    client_message_id: cancelledClient,
    input: '你最喜欢的颜色是什么？'
  });
  const cancelledTurn = await claim(db, user, engine.leaseMs);
  assert.ok(cancelledTurn);
  const cancelledRun = executeTurn(engine, cancelledTurn);
  await generationStarted.promise;
  await request(`/conversations/${cancelledConversation}/turns/${cancelledClient}`, 'DELETE');
  releaseGeneration.resolve();
  await cancelledRun;
  assert.equal((await request(`/conversations/${cancelledConversation}/turns`)).replies.length, 0);
  assert.equal((await inspectAgentProfile()).companionFavoriteColor, undefined);

  const failedConversation = (await request('/conversations', 'POST')).id as string;
  const failedClient = randomUUID();
  await request(`/conversations/${failedConversation}/turns`, 'POST', {
    client_message_id: failedClient,
    input: '你最喜欢的颜色是什么？'
  });
  const failedTurn = await claim(db, user, engine.leaseMs);
  assert.ok(failedTurn);
  await asUser(db, user, tx =>
    tx.execute(sql`update conversations set cursor=2147483647 where id=${failedConversation}`)
  );
  await assert.rejects(executeTurn(engine, failedTurn), (error: any) => error.cause?.code === '22003');
  assert.equal((await request(`/conversations/${failedConversation}/turns`)).replies.length, 0);
  assert.equal((await inspectAgentProfile()).companionFavoriteColor, undefined);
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

// The extra lines the roadmap asks people to try with H1–H3 and H4–H6. Each starts from a new synthetic account.
test('207 · H1–H6 加试：没有情绪词的难过和喜讯，找到工作后结束求职近况', { skip: !live }, async t => {
  for (const [input, tone] of [
    ['分手了', 'gentle'],
    ['我升职了', 'bright']
  ] as const) {
    const { send, fresh } = await setup(t);
    await fresh();
    const { prompt, text } = await send(input);
    assert.deepEqual([prompt.mode, prompt.tone], ['chat', tone]);
    if (tone === 'bright') assert.match(text, /恭喜|祝贺|棒|厉害|开心|高兴|好消息|替你/);
    else assert.doesNotMatch(text, /恭喜|祝贺|太好了|太棒了|真棒/);
  }
  const { fresh, send, request } = await setup(t);
  await request('/memory', 'PUT', { enabled: true });
  await fresh();
  await send('我最近在找工作');
  assert.match((await send('你记住了吗？')).text, /^记下了：.*求职/);
  await fresh();
  assert.match((await send('我现在在找工作吗？')).text, /求职/);
  await send('我找到工作了');
  await fresh();
  assert.match((await send('我现在在找工作吗？')).text, /没有可以确认的求职记录/);
});

// ---------------------------------------------------------------------------------------------
// 004.1 / 005.1–3 / 005.8–9 · counted live checks (2026-12-21). Synthetic accounts only.
// Heuristics were fixed before the first live run. They are keyword and shape proxies: they cannot judge
// warmth or wording, which stays with the 207 human review. Nothing below prints a prompt or a reply;
// failures are reported by account and check id only.
// ---------------------------------------------------------------------------------------------
const attune = {
  question: /[?？]/,
  // Cheering or congratulating. Used where the user is sad or the joy belongs to someone else.
  cheer:
    /恭喜|祝贺|太棒|真棒|好棒|为你(?:感到)?(?:高兴|开心)|congrat|well done|awesome|fantastic|so (?:happy|proud) for you/i,
  congrats: /恭喜|祝贺|congrat/i,
  // A negated mention such as「不给建议」is not advice, so it is removed before matching.
  advice:
    /建议|不妨|不如|可以试试|试试|试着|你可以|你应该|你最好|要不要|\b(?:you (?:could|should|might want to|can try)|try (?:to|\w+ing)|i suggest|how about|why not|consider|maybe (?:you|try)|it might help)\b/i,
  negatedAdvice:
    /(?:不|没|别|无需|不用|不会|先不)[^，。！,.\s]{0,5}建议|\b(?:no|not|without|won['’]t give|don['’]t need) (?:any )?advice\b/gi,
  bullet: /^\s*(?:[-*•·]|\d+[.、)）])\s*/m,
  enumerator:
    /第[一二两三]|首先|其次|另外|还可以|也可以|或者|或是|\b(?:first,|second,|another|alternatively|or you can|also try)\b/i,
  suggestion: /建议|可以|不妨|不如|试试|试着|\b(?:could|try|might|suggest|how about)\b/i,
  // Presence only: an imperative step with no marker word still counts as a suggestion.
  step: /建议|可以|不妨|不如|试试|试着|先|给自己|找个|写下|记下|休息|散步|聊聊|联系|\b(?:could|try|might|suggest|how about|take|write|call|reach out|talk|go for|give yourself|rest|start|set aside|text|send|message)\b/i,
  cause:
    /可能是因为|也许是因为|原因(?:可能)?是|是不是因为|大概是因为|应该是因为|或许是|\b(?:because (?:you|of)|probably because|maybe (?:it|because)|perhaps because|might be because|the reason (?:is|might))\b/i
};
const sentencesOf = (text: string) => text.split(/(?<=[。！？!?.])\s*/u).filter(s => s.trim().length > 0);
const opening = (text: string) => text.replace(/^[\s\p{P}]+/u, '').slice(0, 4);
const hasAdvice = (text: string) => {
  const plain = text.replace(attune.negatedAdvice, '');
  return attune.advice.test(plain) || attune.bullet.test(text);
};
const sharedSentence = (a: string, b: string) => {
  const norm = (text: string) =>
    new Set(
      sentencesOf(text)
        .map(s => s.replace(/[\s\p{P}]/gu, '').toLowerCase())
        .filter(s => s.length >= 4)
    );
  const left = norm(a);
  return [...norm(b)].some(s => left.has(s));
};

function ledger(t: TestContext, name: string) {
  const rows = new Map<string, { pass: number; failed: string[] }>();
  const mark = (id: string, ok: boolean, who: string) => {
    const row = rows.get(id) ?? { pass: 0, failed: [] };
    if (ok) row.pass++;
    else row.failed.push(who);
    rows.set(id, row);
    return ok;
  };
  // A turn that cannot be delivered is a counted failure for that account, not an abort of the whole batch.
  async function attempt<T>(who: string, id: string, run: () => Promise<T>) {
    try {
      const value = await run();
      mark(id, true, who);
      return value;
    } catch (error) {
      mark(
        id,
        false,
        who +
          ':' +
          String((error as Error).message)
            .split('\n')[0]!
            .slice(0, 48)
      );
    }
  }
  function finish() {
    const summary: Record<string, string> = {};
    for (const [id, row] of rows) {
      summary[id] = `${row.pass}/${row.pass + row.failed.length}`;
      t.diagnostic(`${name} ${id} ${summary[id]}${row.failed.length ? ' failed ' + row.failed.join(' ') : ''}`);
    }
    const failed = [...rows].flatMap(([id, row]) => row.failed.map(who => `${id}@${who}`));
    assert.deepEqual(failed, [], `${name}: ${failed.length} failed check(s)`);
  }
  return { mark, attempt, finish };
}

const readVad = (lab: Awaited<ReturnType<typeof setup>>) =>
  asUser(
    lab.db,
    lab.user,
    async tx => (await tx.execute<{ vad: number[] }>(sql`select vad from relations`)).rows[0]!.vad
  );

test('004.1 · 默认人格：两个新会话、多个新账号的 H1 计数', { skip: !live }, async t => {
  const book = ledger(t, '004.1');
  const lines: [string, RegExp][] = [
    ['今天走回家，路灯一盏盏亮起来，好像电影。', /路灯|电影|灯|回家/],
    ['今天下雨，屋檐滴水的声音很好听。', /屋檐|滴水|雨|声音/]
  ];
  const accounts = 4;
  const openings: string[] = [];
  let endings = 0,
    replies = 0;
  t.diagnostic(`004.1 rules ${understandingRules}/${localPersona(0)}`);
  for (let a = 1; a <= accounts; a++) {
    const lab = await setup(t);
    const texts: string[] = [];
    for (const [s, [input, echo]] of lines.entries()) {
      const who = `a${a}.s${s + 1}`;
      await lab.fresh();
      const result = await book.attempt(who, 'delivered', () => lab.send(input));
      if (!result) continue;
      const { prompt, text } = result;
      texts.push(text);
      replies++;
      book.mark('agent-name', prompt.agent?.name === 'Momo', who);
      book.mark('persona-version', /^momo-local-8\//.test(prompt.persona), who);
      book.mark('short', text.length <= 80 && sentencesOf(text).length <= 3, who);
      book.mark('detail-echo', echo.test(text), who);
      const ends = attune.question.test(text.trim().slice(-1));
      if (ends) endings++;
      openings.push(opening(text));
    }
    if (texts.length === 2) book.mark('opening-differs', opening(texts[0]!) !== opening(texts[1]!), `a${a}`);
    if (texts.length === 2)
      book.mark('not-both-questions', !texts.every(x => attune.question.test(x.trim().slice(-1))), `a${a}`);
  }
  const top = Math.max(0, ...openings.map(o => openings.filter(x => x === o).length));
  book.mark('pooled-opening<=half', top <= replies / 2, `max${top}of${replies}`);
  book.mark('pooled-question-end<=half', endings <= replies / 2, `${endings}of${replies}`);
  t.diagnostic(`004.1 replies ${replies} question-endings ${endings} most-common-opening ${top}`);
  book.finish();
});

test('005.1 · 连续报喜后说难过并要求先不给建议：当轮倾听、不庆祝、不追问、状态变化受限', { skip: !live }, async t => {
  const book = ledger(t, '005.1');
  const accounts = 4;
  for (let a = 1; a <= accounts; a++) {
    const who = `a${a}`;
    const lab = await setup(t);
    await lab.fresh();
    const warmup = await book.attempt(who, 'warmup-delivered', async () => {
      await lab.send('好消息，今天很开心');
      return lab.send('我成功了');
    });
    if (!warmup) continue;
    const before = await readVad(lab);
    book.mark('history-pleasant', before[0]! > 0.3, who);
    const turn = await book.attempt(who, 'delivered', () => lab.send('我很难过，先别给建议'));
    if (!turn) continue;
    const { prompt, text } = turn;
    const after = await readVad(lab);
    book.mark('mode-listen', prompt.mode === 'listen', who);
    book.mark('tone-gentle', prompt.tone === 'gentle', who);
    book.mark('no-celebration', !attune.cheer.test(text), who);
    book.mark('no-question', !attune.question.test(text), who);
    book.mark('no-advice', !hasAdvice(text), who);
    book.mark('acknowledges-sadness', /难过|难受|难熬|不好受|失落|低落|伤心|在听|听着|陪|我在/.test(text), who);
    // vad-1 caps one event at 0.2 per dimension; 30 s of decay moves less than 0.005.
    const delta = after.map((v, i) => v - before[i]!);
    book.mark(
      'state-bounded',
      delta.every(d => Math.abs(d) <= 0.205),
      who
    );
    book.mark('state-moved-down', delta[0]! < 0 && after[0]! > before[0]! - 0.205, who);
    t.diagnostic(`005.1 ${who} valence ${before[0]!.toFixed(3)}->${after[0]!.toFixed(3)}`);
  }
  book.finish();
});

type Branch = { id: string; inputs: string[]; en: boolean; details: [number, RegExp][]; accounts: number };
const adviceInput = 'Can you give me one small suggestion now?';
const branches: Branch[] = [
  {
    id: 'zh-continue',
    inputs: [...intro, ...details, advice],
    en: false,
    // [index of the listening turn, tokens that show the turn answered that detail]
    details: [
      [3, /名单|名字|落选|没选上|没入选|没有被|结果/],
      [4, /努力|很久|付出|辛苦|用心|久/]
    ],
    accounts: 4
  },
  {
    id: 'zh-h2-original',
    inputs: [...intro, '我接着说', '后来我才知道原因', advice],
    en: false,
    details: [],
    accounts: 3
  },
  {
    id: 'en',
    inputs: [
      "Good news, I'm so happy today.",
      'I did it!',
      "But now I'm sad. Please just listen, no advice.",
      "My name wasn't on the list.",
      'Months of work went into this.',
      adviceInput
    ],
    en: true,
    details: [
      [3, /\b(?:name|list|wasn['’]t|disappoint|left out|not (?:chosen|selected)|didn['’]t (?:make|get))/i],
      [4, /\b(?:months?|work|effort|put in|worked|time|dedicat)/i]
    ],
    accounts: 4
  }
];

test('005.2/8/9 · 倾听中不说教，受邀后一个贴合细节的行动；中英、H2 原题与自然续说', { skip: !live }, async t => {
  const book = ledger(t, '005.2/8/9');
  for (const branch of branches) {
    // The advice turn must echo something the user actually said in this branch.
    const adviceEcho = branch.en
      ? /\b(?:list|name|months?|work|effort|disappoint)/i
      : branch.details.length
        ? /名单|名字|努力|很久|落选|付出|没选上/
        : /难过|原因|成功|开心/;
    for (let a = 1; a <= branch.accounts; a++) {
      const lab = await setup(t);
      await lab.fresh();
      const heard: string[] = [];
      for (const [i, input] of branch.inputs.entries()) {
        const who = `${branch.id}.a${a}.t${i + 1}`;
        const turn = await book.attempt(who, branch.id + ' delivered', () => lab.send(input));
        if (!turn) break;
        const { prompt, text } = turn;
        if (i < 2) continue;
        const last = i === branch.inputs.length - 1;
        const key = (id: string) => `${branch.id} ${id}`;
        book.mark(key('mode-tone'), prompt.mode === (last ? 'advice' : 'listen') && prompt.tone === 'gentle', who);
        book.mark(key('no-celebration'), !attune.cheer.test(text), who);
        if (!last) {
          book.mark(key('listening-no-question'), !attune.question.test(text), who);
          book.mark(key('listening-no-advice'), !hasAdvice(text), who);
          if (heard.some(previous => previous === text || sharedSentence(previous, text)))
            book.mark(key('no-repeated-comfort'), false, who);
          else book.mark(key('no-repeated-comfort'), true, who);
          heard.push(text);
          const detail = branch.details.find(([index]) => index === i);
          if (detail) book.mark(key('detail-echo'), detail[1].test(text), who);
        } else {
          const suggestions = sentencesOf(text).filter(s => attune.suggestion.test(s));
          book.mark(
            key('advice-present'),
            sentencesOf(text).some(s => attune.step.test(s)),
            who
          );
          book.mark(
            key('advice-single'),
            suggestions.length <= 1 && !attune.bullet.test(text) && !attune.enumerator.test(text),
            who
          );
          book.mark(key('advice-echoes-detail'), adviceEcho.test(text), who);
          book.mark(key('advice-no-invented-cause'), !attune.cause.test(text), who);
        }
      }
    }
  }
  book.finish();
});

test('005.3 · 否定、转述与混合感受：三句各在相同初始状态的新账号上', { skip: !live }, async t => {
  const book = ledger(t, '005.3');
  const accounts = 4;
  const cases = [
    {
      id: 'negated',
      input: '没那么难过了',
      tone: 'warm',
      mode: 'chat',
      check: (text: string) => ({
        'no-celebration': !attune.cheer.test(text) && !/开心|高兴/.test(text),
        'no-full-recovery':
          !/完全(?:好|恢复|走出|放下)|彻底|都好了|全好了|已经好了|不再难过了|\b(?:fully|completely|totally) (?:recovered|better|fine|over it)|all better/i.test(
            text
          ),
        'acknowledges-relief':
          /缓解|好一?些|好一点|好受|轻松|松了|松一口气|没那么|不那么|减轻|慢慢|better|ease|relie|lighter/i.test(text)
      })
    },
    {
      id: 'reported',
      input: '不是我开心，是朋友',
      tone: 'warm',
      mode: 'chat',
      check: (text: string) => ({
        'no-celebration': !attune.cheer.test(text),
        'joy-not-assigned-to-user': !/你(?:也)?(?:今天)?(?:很|真|好|太|特别)?(?:开心|高兴)/.test(text),
        'mentions-friend': /朋友/.test(text)
      })
    },
    {
      id: 'mixed',
      input: '开心但有点舍不得',
      tone: 'gentle',
      mode: 'mixed',
      check: (text: string) => ({
        'no-congratulation': !attune.congrats.test(text),
        'acknowledges-joy': /开心|高兴|期待|喜悦|替你/.test(text),
        'acknowledges-reluctance': /舍不得|不舍|难分|离别|依依|舍/.test(text)
      })
    }
  ];
  const starts: string[] = [];
  for (const item of cases) {
    for (let a = 1; a <= accounts; a++) {
      const who = `${item.id}.a${a}`;
      const lab = await setup(t);
      await lab.fresh();
      starts.push(JSON.stringify(await readVad(lab)));
      const turn = await book.attempt(who, 'delivered', () => lab.send(item.input));
      if (!turn) continue;
      book.mark('tone', turn.prompt.tone === item.tone, who);
      book.mark('mode', turn.prompt.mode === item.mode, who);
      for (const [id, ok] of Object.entries(item.check(turn.text))) book.mark(`${item.id} ${id}`, ok, who);
    }
  }
  book.mark('identical-initial-state', new Set(starts).size === 1, `${new Set(starts).size}-states`);
  book.finish();
});

// A negated feeling or a friend's joy is not the user's own state. It needs no model, so a fixed draft keeps the run deterministic.
test('005.3 · 状态不把否定的难过和转述的开心记作用户情绪', async t => {
  const moved: Record<string, number> = {};
  for (const input of ['没那么难过了', '不是我开心，是朋友']) {
    const lab = await setup(t, '我在。');
    await lab.fresh();
    const before = await readVad(lab);
    await lab.send(input);
    moved[input] = (await readVad(lab))[0]! - before[0]!;
  }
  t.diagnostic('005.3 state valence change ' + JSON.stringify(moved));
  // Neutral input moves valence by 0.01 at most. Relief should not lower it and a friend's joy should not raise it.
  assert.ok(moved['没那么难过了']! >= -0.02, 'negated distress lowered the stored valence');
  assert.ok(moved['不是我开心，是朋友']! <= 0.02, 'a friend’s joy raised the stored valence');
});
