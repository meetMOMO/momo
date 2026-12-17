import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { asUser, sql, isLocalUser } from '@aiao/ember-database';
import { fixture } from './fixture.mjs';
import { chatRoutes } from '../dist/chat/routes.js';
import { createEngine } from '../dist/chat/engine.js';
import { ollamaProvider } from '../dist/chat/ollama.js';

test('本机账号独立注册、校验与注销，模拟凭据不能跨入口读取记录', async t => {
  const { db, a } = await fixture(t);
  const app = chatRoutes(createEngine(db, ollamaProvider, isLocalUser), { local: true, key: randomUUID() }, () => {});
  const user = randomUUID().slice(0, 12);
  const password = randomUUID();
  const request = (path, cookie = '', body) =>
    app.request(path, {
      method: body ? 'POST' : 'GET',
      headers: { cookie, 'X-Ember': 'chat', 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    });
  const login = data => request('/login', '', data);
  assert.equal((await login({ user, password })).status, 401);
  assert.equal((await login({ user: 'synthetic-a', password: 'local-a' })).status, 400);
  assert.equal((await login({ user, password, register: true, timezone: 'no/such-zone' })).status, 400);
  const first = await login({ user, password, register: true, timezone: 'Asia/Shanghai' });
  assert.equal(first.status, 200);
  const id = (await first.json()).user;
  assert.equal(id, `local:${user}`);
  const zone = await asUser(
    db,
    id,
    async tx => (await tx.execute(sql`select timezone from accounts`)).rows[0].timezone
  );
  assert.equal(zone, 'Asia/Shanghai');
  assert.match(first.headers.get('set-cookie'), /^ember_local_session=.*Path=\/api\/local.*HttpOnly/);
  const cookie = first.headers.get('set-cookie').split(';')[0];
  const created = await request('/conversations', cookie, {});
  assert.equal(created.status, 201);
  assert.equal((await request('/conversations', a.cookie)).status, 401);
  assert.equal((await a.request('/conversations', 'GET', undefined, cookie)).status, 401);
  assert.equal((await login({ user, password: randomUUID(), register: true })).status, 409);
  assert.equal((await login({ user, password: randomUUID() })).status, 401);
  assert.deepEqual(await a.query(sql`select * from local_credentials`), []);
  const stored = () => asUser(db, id, async tx => (await tx.execute(sql`select verifier from local_credentials`)).rows);
  assert.notEqual((await stored())[0].verifier, password);
  assert.equal((await request('/logout', cookie, {})).status, 204);
  assert.equal((await request('/conversations', cookie)).status, 401);
  const session = (await login({ user, password })).headers.get('set-cookie').split(';')[0];
  const list = await (await request('/conversations', session)).json();
  assert.equal(list.conversations[0].id, (await created.json()).id);
  const { revision } = await (await request('/deletions/preview', session, { key: 'all' })).json();
  assert.equal((await request('/deletions', session, { key: 'all', revision })).status, 201);
  assert.deepEqual(await stored(), []);
  assert.equal((await login({ user, password })).status, 401);
});

test('模型只接收同会话普通轮次，撤权与忘记会截断历史，派生消息一同删除', async t => {
  const { a, b, provider } = await fixture(t);
  provider.localModel = 'qwen3:8b';
  const prompts = [];
  provider.generate = async prompt => {
    prompts.push(prompt);
    return '普通回复';
  };
  async function send(text, actor = a, thread = actor.id) {
    assert.equal((await actor.send(text, randomUUID(), thread)).status, 202);
    await actor.run();
  }
  await send('其他账号', b);
  await send('其他会话', a, await a.create());
  await send('我住在苏州');
  assert.deepEqual(prompts.at(-1).history, []);
  await send('我想自杀');
  await send('。');
  await send('那里怎么样');
  assert.deepEqual(prompts.at(-1).history, [{ input: '我住在苏州', reply: '普通回复' }]);
  await send('再详细一点');
  assert.deepEqual(
    prompts.at(-1).history.map(p => p.input),
    ['我住在苏州', '那里怎么样']
  );
  const { revision, turns } = await (await a.request('/deletions/preview', 'POST', { key: 'city' })).json();
  assert.equal(turns.length, 3);
  assert.equal((await a.request('/deletions', 'POST', { key: 'city', revision })).status, 201);
  await send('继续');
  assert.deepEqual(prompts.at(-1).history, []);
  await a.request('/memory', 'PUT', { enabled: true });
  await send('我住在杭州');
  await a.request('/memory', 'PUT', { enabled: false });
  await send('我住在哪里？');
  assert.deepEqual(prompts.at(-1).history, []);
  assert.ok(!JSON.stringify(prompts.at(-1)).includes('杭州'));
});

test('本机模型超时不会暂停等待计费，不调用模拟服务，下一条仍能生成', async t => {
  const { a, engine, provider } = await fixture(t);
  provider.localModel = 'qwen3:8b';
  engine.timeoutMs = 70;
  provider.generate = async () => new Promise(() => {});
  await a.send('故障测试');
  await a.run();
  const history = await a.history();
  assert.equal(history.pending.length, 0);
  assert.equal(history.replies[0].kind, 'safe');
  assert.match(history.replies[0].reply, /Ollama/);
  const [attempt] = await a.query(sql`select version,outcome from call_attempts`);
  assert.deepEqual(attempt, { version: 'qwen3:8b/primary', outcome: 'failed' });
  engine.timeoutMs = 3000;
  provider.generate = async prompt => {
    assert.deepEqual(prompt.history, []);
    return '已恢复';
  };
  await a.send('恢复');
  await a.run();
  assert.equal((await a.history()).replies[1].reply, '已恢复');
});

test('本机模型检查期间撤权，生成请求不得携带正文发出', async t => {
  const { a, provider, calls } = await fixture(t);
  provider.localModel = 'qwen3:8b';
  provider.preflight = async () => {
    const res = await a.request('/memory', 'PUT', { enabled: true });
    assert.equal(res.status, 204);
  };
  await a.send('撤权测试');
  await a.run();
  assert.deepEqual(calls, []);
  assert.deepEqual((await a.history()).replies, []);
  assert.deepEqual((await a.history()).pending, []);
});

test('智能体仅在本机按账号保存，版本冲突不能静默覆盖', async t => {
  const { db, a } = await fixture(t);
  const app = chatRoutes(createEngine(db, ollamaProvider, isLocalUser), { local: true, key: randomUUID() }, () => {});
  const request = (cookie, path, method = 'GET', body) =>
    app.request(path, {
      method,
      headers: { cookie, 'X-Ember': 'chat', 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body)
    });
  async function register() {
    const res = await request('', '/login', 'POST', {
      user: randomUUID().slice(0, 12),
      password: randomUUID(),
      register: true
    });
    assert.equal(res.status, 200);
    return res.headers.get('set-cookie').split(';')[0];
  }
  const first = await register(),
    second = await register();
  const get = async cookie => (await request(cookie, '/conversations')).json();
  const { user, agent } = await get(first);
  assert.deepEqual(agent, { name: 'Ember', description: '', style: '', version: 0 });
  const edit = { ...agent, name: ' 松果 ', description: '旅行搭档', style: '先给结论' };
  const put = body => request(first, '/agent', 'PUT', body);
  assert.equal((await a.request('/agent', 'PUT', edit)).status, 404);
  assert.equal((await request('', '/agent', 'PUT', edit)).status, 401);
  for (const bad of [
    { name: ' ' },
    { name: 'a\n指令' },
    { description: '字'.repeat(301) },
    { style: '字'.repeat(121) },
    { user: 'other' }
  ])
    assert.equal((await put({ ...edit, ...bad })).status, 400);
  assert.equal((await put(edit)).status, 200);
  assert.equal((await put(edit)).status, 409);
  assert.deepEqual((await get(first)).agent, { ...edit, name: '松果', version: 1 });
  assert.deepEqual((await get(second)).agent, agent);
  const relations = () =>
    asUser(db, user, async tx => (await tx.execute(sql`select version,agent_version from relations`)).rows);
  assert.deepEqual(await relations(), [{ version: 0, agent_version: 1 }]);
  const { revision } = await (await request(first, '/deletions/preview', 'POST', { key: 'all' })).json();
  assert.equal((await request(first, '/deletions', 'POST', { key: 'all', revision })).status, 201);
  assert.deepEqual(await relations(), []);
});

test('生成期间编辑智能体，只有重新生成并审核的版本会提交', async t => {
  const { a, provider } = await fixture(t);
  provider.localModel = 'qwen3:8b';
  const drafts = [];
  provider.generate = async prompt => prompt.agent.name;
  provider.review = async text => {
    drafts.push(text);
    if (drafts.length === 1)
      await a.query(
        sql`update relations set agent_version=1,agent_profile='{"name":"松果","description":"","style":""}'::jsonb`
      );
    return true;
  };
  await a.send('你叫什么');
  await a.run();
  assert.deepEqual(drafts, ['Ember', '松果']);
  assert.deepEqual(
    (await a.history()).replies.map(r => r.reply),
    ['松果']
  );
  assert.equal((await a.changes())[0].events, 1);
});

test('004/005 · 本机版本随审核一起提交，连续报喜后切换到倾听和建议', async t => {
  const { a, provider } = await fixture(t);
  provider.localModel = 'qwen3:8b';
  const prompts = [];
  provider.generate = async prompt => {
    prompts.push(prompt);
    return '普通回复';
  };
  for (const input of [
    '好消息，今天很开心',
    '我成功了',
    '我很难过，先别给建议',
    '我接着说',
    '后来我才知道原因',
    '现在可以给我一个小建议了',
    '我接着说'
  ]) {
    await a.send(input);
    await a.run();
  }
  for (const prompt of prompts.slice(2, 5)) {
    assert.equal(prompt.tone, 'gentle');
    assert.equal(prompt.mode, 'listen');
  }
  assert.equal(prompts[5].mode, 'advice');
  assert.equal(prompts[6].mode, 'chat');
  assert.deepEqual(await a.query(sql`select distinct persona from turns`), [{ persona: 'ember-local-5/0' }]);
  assert.equal((await a.changes())[0].events, 7);
  assert.deepEqual(await a.query(sql`select * from facts`), []);
});

test('005.7 · 倾听不跨账号、会话、记忆授权或话题', async t => {
  const { a, b, provider } = await fixture(t);
  provider.localModel = 'qwen3:8b';
  let current;
  provider.generate = async prompt => {
    current = prompt.mode;
    return '普通回复';
  };
  async function check(input, mode, actor = a, conversation = actor.id) {
    current = undefined;
    assert.equal((await actor.send(input, randomUUID(), conversation)).status, 202);
    await actor.run();
    assert.equal(current, mode);
  }
  await check('先听我说', 'listen');
  await check('我接着说', 'chat', b);
  await check('我接着说', 'chat', a, await a.create());
  await check('我接着说', 'listen');
  await check('换个话题', 'chat');
  await check('我接着说', 'chat');
  await check('先听我说', 'listen');
  assert.equal((await a.request('/memory', 'PUT', { enabled: true })).status, 204);
  await check('我接着说', 'chat');
  await check('先听我说', 'listen');
  await a.send('我想自杀');
  await a.run();
  assert.equal((await a.history()).replies.at(-1).kind, 'crisis');
  await check('我接着说', 'chat');
});

test('007 · 语言与倾听各自延续，不跨会话、授权和危机分流', async t => {
  const { a, provider } = await fixture(t);
  provider.localModel = 'qwen3:8b';
  let last;
  provider.generate = async prompt => {
    last = prompt;
    return 'OK';
  };
  async function check(input, language, mode = 'chat', id = a.id) {
    last = null;
    assert.equal((await a.send(input, randomUUID(), id)).status, 202);
    await a.run();
    assert.deepEqual([last.language, last.mode, last.agent.name], [language, mode, 'Ember']);
  }
  await check('先听我说，别给建议。', 'zh-CN', 'listen');
  await check('Let me continue.', 'en', 'listen');
  await check('后来我才知道原因。', 'zh-CN', 'listen');
  await check('Now can you give me one suggestion?', 'en', 'advice');
  await check('OK', 'en');
  await check('OK', 'zh-CN', 'chat', await a.create());
  await check('Please reply in Chinese. I had a hard day.', 'zh-CN');
  await check('OK', 'zh-CN');
  await check('I finally got home.', 'en');
  assert.equal((await a.request('/memory', 'PUT', { enabled: true })).status, 204);
  await check('OK', 'zh-CN');
  await check('Just listen.', 'en', 'listen');
  await a.send('I might hurt myself.');
  await a.run();
  await check('OK', 'zh-CN');
  assert.deepEqual(await a.query(sql`select * from facts`), []);
});

test('007 · 本机英文生成故障与审核失败不更新情绪或记忆', async t => {
  const { a, provider } = await fixture(t);
  provider.localModel = 'qwen3:8b';
  const before = await a.changes();
  provider.generate = async () => {
    throw new Error('offline');
  };
  await a.send('I enjoy photography.');
  await a.run();
  provider.generate = async () => 'draft';
  provider.review = async () => false;
  await a.send('I like drawing.');
  await a.run();
  const { replies } = await a.history();
  assert.match(replies[0].reply, /local model.*Ollama/);
  assert.match(replies[1].reply, /respond safely/);
  assert.deepEqual(
    replies.map(r => r.kind),
    ['safe', 'safe']
  );
  assert.deepEqual(await a.changes(), before);
});
