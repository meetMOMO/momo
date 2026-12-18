import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { asUser, sql, isLocalUser } from '@meetmomo/momo-database';
import { asTest, fixture } from './fixture.ts';
import { chatRoutes } from '../dist/chat/routes.js';
import { createEngine, executeTurn } from '../dist/chat/engine.js';
import { claim } from '../dist/chat/store.js';
import { Indeterminate } from '@meetmomo/momo-llm';

async function personal(t?) {
  const { db, provider, a } = await fixture(t);
  const calls = [];
  const prompts = [];
  function receiver(name?) {
    return {
      ...provider,
      ...(name === 'local' ? { localModel: 'qwen3:8b' } : { external: { model: 'gpt-test', target: 'recipient-one' } }),
      async generate(prompt) {
        calls.push(name + '/generate');
        prompts.push(prompt);
        return `${name}-answer`;
      },
      async review(text) {
        assert.equal(text, `${name}-answer`);
        calls.push(name + '/review');
        return true;
      }
    };
  }
  const engine = createEngine(db, receiver('local'), isLocalUser);
  engine.openai = receiver('external');
  engine.preferOpenai = true;
  const app = chatRoutes(engine, { local: true, key: randomUUID() }, () => {});
  let cookie = '';
  const request = (path?, body?, method = body ? 'POST' : 'GET') =>
    asTest(
      app.request(path, {
        method,
        headers: { cookie, 'X-Momo': 'chat', 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body)
      })
    );
  const registered = await request('/login', {
    user: randomUUID().slice(0, 12),
    password: randomUUID(),
    register: true
  });
  const { user } = await registered.json();
  cookie = registered.headers.get('set-cookie').split(';')[0];
  const { id } = await (await request('/conversations', {})).json();
  const path = `/conversations/${id}/turns`;
  const send = (input?, externalModel?, client_message_id = randomUUID()) =>
    request(path, { input, externalModel, client_message_id });
  const next = () => claim(db, user, engine.leaseMs);
  const run = async () => executeTurn(engine, await next());
  const history = async () => (await (await request(path)).json()).replies;
  const query = (statement?) => asUser(db, user, async tx => (await tx.execute(statement)).rows);
  return { synthetic: a, engine, request, send, next, run, history, query, calls, prompts };
}

test('切换 · 队列按每条消息锁定生成和审核；取同一接收方历史，不能改写已登记的选择', async t => {
  const { synthetic, engine, send, run, history, query, calls, prompts } = await personal(t);
  const client = randomUUID();
  assert.equal(
    (
      await synthetic.request(`/conversations/${synthetic.id}/turns`, 'POST', {
        input: 'a',
        client_message_id: client,
        externalModel: 'gpt-test'
      })
    ).status,
    409
  );
  assert.equal((await send('wrong', 'gpt-stale')).status, 409);
  assert.equal((await send('本机消息', undefined, client)).status, 202);
  assert.equal((await send('本机消息', 'gpt-test', client)).status, 409);
  assert.equal((await send('Please just listen.', 'gpt-test')).status, 202);
  assert.equal((await send('接着说')).status, 202);
  assert.equal((await send('I am home.', 'gpt-test')).status, 202);
  for (let i = 0; i < 4; i++) {
    engine.preferOpenai = i % 2 === 0;
    await run();
  }
  assert.deepEqual(calls, [
    'local/generate',
    'local/review',
    'external/generate',
    'external/review',
    'local/generate',
    'local/review',
    'external/generate',
    'external/review'
  ]);
  assert.equal(prompts[1].agent.name, 'Momo');
  assert.equal(prompts[1].mode, 'listen');
  assert.equal(prompts[1].language, 'en');
  assert.deepEqual(prompts[1].history, []);
  assert.deepEqual(prompts[2].history, [{ input: '本机消息', reply: 'local-answer' }]);
  assert.deepEqual(prompts[3].history, [{ input: 'Please just listen.', reply: 'external-answer' }]);
  assert.equal(prompts[3].mode, 'chat');
  assert.equal((await history()).length, 4);
  assert.deepEqual(
    await query(sql`select version,count(*)::int as count from call_attempts group by version order by version`),
    [
      { version: 'openai/gpt-test/primary', count: 4 },
      { version: 'openai/gpt-test/screen', count: 2 },
      { version: 'qwen3:8b/primary', count: 4 },
      { version: 'qwen3:8b/screen', count: 2 }
    ]
  );
});

test('切换 · 地址改变或配置消失后不发送旧消息，不回退到其他模型', async t => {
  const { engine, send, run, history, calls, prompts } = await personal(t);
  await send('记住第一条。', 'gpt-test');
  await run();
  await send('这条不能发给别的接收方。', 'gpt-test');
  engine.openai.external.target = 'recipient-two';
  await run();
  await send('新接收方。', 'gpt-test');
  await run();
  assert.deepEqual(prompts[1].history, []);
  await send('切换前的消息。', 'gpt-test');
  engine.openai = undefined;
  await run();
  assert.equal((await send('不能改用别的模型', 'gpt-test')).status, 409);
  assert.deepEqual(calls, ['external/generate', 'external/review', 'external/generate', 'external/review']);
  assert.deepEqual(
    (await history()).map(r => r.kind),
    ['normal', 'safe', 'normal', 'safe']
  );
});

test('外部调用状态不明与租约恢复均不重复收费；审核前撤权不交付', async t => {
  const { engine, send, next, run, request, query, history, calls } = await personal(t);
  const working = engine.openai.generate;
  engine.openai.generate = async () => {
    calls.push('start');
    throw new Indeterminate();
  };
  await send('No reply yet.', 'gpt-test');
  await run();
  assert.deepEqual(calls, ['start']);
  assert.equal((await query(sql`select outcome from call_attempts where purpose<>'screen'`))[0].outcome, 'unknown');
  assert.match((await history())[0].reply, /OpenAI/);
  engine.openai.generate = working;
  await send('进程意外退出。', 'gpt-test');
  const turn = await next();
  await query(sql`insert into call_attempts(id,user_id,operation,purpose,version,reserved_at,timezone,day,estimate,outcome)
  values(gen_random_uuid(),${turn.user_id},${turn.id + '/generation'},'generation','openai/gpt-test/primary',now(),'UTC',current_date,1,'success')`);
  await query(sql`update turns set lease_until=now()-interval '1 second' where id=${turn.id}`);
  await run();
  assert.deepEqual(calls, ['start']);
  assert.equal((await history())[1].kind, 'safe');
  engine.beforeDispatch = async purpose => {
    if (purpose === 'review') assert.equal((await request('/memory', { enabled: true }, 'PUT')).status, 204);
  };
  await send('生成后撤权。', 'gpt-test');
  await run();
  assert.deepEqual(calls, ['start', 'external/generate']);
  assert.equal((await history()).length, 2);
});
