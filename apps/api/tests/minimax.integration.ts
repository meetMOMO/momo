import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';
import { setTimeout as delay } from 'node:timers/promises';
import { asUser, budgetDay, connect, isLocalUser, processJob, sql, takeJob } from '@meetmomo/momo-database';
import { billedCharacters, minimaxSpeech } from '@meetmomo/momo-llm';
import { captureLog } from '@meetmomo/momo-probe/log';
import { createEngine, executeTurn } from '../dist/chat/engine.js';
import { chatRoutes } from '../dist/chat/routes.js';
import { claim } from '../dist/chat/store.js';
import { asTest, fixture } from './fixture.ts';

// MOMO-US-406 through the real routes and database. MiniMax is an HTTP server on this machine.
const key = 'speech-key-406';
const wav = Buffer.concat([Buffer.from('RIFF\x64\0\0\0WAVEfmt '), Buffer.alloc(200_000, 7)]);
const json = (res: ServerResponse, body: unknown, status = 200) =>
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));

async function minimax(t: TestContext) {
  const calls: { path: string; authorization?: string; body: any }[] = [];
  const state = { answer: undefined as ((res: ServerResponse) => void) | undefined, billed: 0 };
  const server = createServer(async (req, res) => {
    const body = JSON.parse(await text(req));
    calls.push({ path: req.url, authorization: req.headers.authorization, body });
    if (state.answer) return state.answer(res);
    json(res, {
      data: { audio: wav.toString('hex'), status: 2 },
      extra_info: { usage_characters: state.billed || billedCharacters(body.text) },
      base_resp: { status_code: 0 }
    });
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, calls, state };
}

async function setup(t: TestContext, url: string) {
  const { db, provider } = await fixture(t);
  provider.localModel = 'fixture';
  const engine = createEngine(db, provider, isLocalUser);
  engine.recheckMs = 50;
  const connectTo = (baseUrl: string, dailyCharacters = 1_000_000) => {
    engine.externalSpeech = minimaxSpeech({
      baseUrl,
      apiKey: key,
      model: 'speech-test',
      voices: ['one', 'two'],
      dailyCharacters
    });
    engine.channels.speech = true;
  };
  connectTo(url);
  const app = chatRoutes(engine, { local: true, key: randomUUID() }, () => {});
  async function account() {
    let cookie = '';
    const request = (path: string, method = 'GET', body?: object, signal?: AbortSignal) =>
      asTest(
        app.request(path, {
          method,
          signal,
          headers: { cookie, 'X-Momo': 'chat', 'Content-Type': 'application/json' },
          body: body && JSON.stringify(body)
        })
      );
    const login = await request('/login', 'POST', {
      user: randomUUID().slice(0, 10),
      password: randomUUID(),
      register: true
    });
    assert.equal(login.status, 200);
    cookie = login.headers.get('set-cookie').split(';')[0];
    const user: string = (await login.json()).user;
    const id = (await (await request('/conversations', 'POST')).json()).id;
    const turns = `/conversations/${id}/turns`;
    const query = (statement): Promise<any[]> =>
      asUser(db, user, async tx => (await tx.execute(statement)).rows as any[]);
    async function send(input: string) {
      assert.equal((await request(turns, 'POST', { input, client_message_id: randomUUID() })).status, 202);
      const turn = await claim(db, user, engine.leaseMs);
      if (turn) await executeTurn(engine, turn);
      return (await (await request(turns)).json()).replies.at(-1);
    }
    const toggle = (enabled: boolean, receiver?: string) => request('/speech', 'PUT', { enabled, receiver });
    const channels = async () => (await request('/channels')).json();
    const issue = (reply: string) => request(`/speech/${reply}`, 'POST');
    const read = async (reply: string) => {
      const ticket = await issue(reply);
      if (!ticket.ok) return ticket;
      return request(`/audio/${(await ticket.json()).id}`);
    };
    // To the end, as a player would. An unread stream stays open until it times out.
    const hear = async (reply: string) => {
      const response = await read(reply);
      await response.arrayBuffer();
      return response.status;
    };
    const ledger = () =>
      query(sql`select version,outcome,characters from call_attempts where purpose='speech' order by reserved_at`);
    return { user, id, request, query, send, toggle, channels, issue, read, hear, ledger };
  }
  const usage = async () =>
    Number(
      (
        await db.execute(
          sql`select units from daily_usage where scope='characters/speech' and day=${budgetDay(engine.clock(), engine.budget.timezone)}`
        )
      ).rows[0]?.units ?? 0
    );
  return { db, engine, provider, connectTo, account, usage };
}

test('406.2 · 默认关闭，同意写明的地址后才开；只同意过本机朗读的不算，换地址后要重新同意', async t => {
  const [service, moved] = [await minimax(t), await minimax(t)];
  const { engine, connectTo, account } = await setup(t, service.url);
  const chat = await account();
  // Agreed to the voice on this machine only.
  const external = engine.externalSpeech;
  engine.externalSpeech = undefined;
  engine.localSpeech = '1.7b';
  assert.equal((await chat.toggle(true)).status, 204);
  assert.equal((await chat.channels()).speech, true);
  engine.externalSpeech = external;
  engine.localSpeech = undefined;

  const { available, speech } = await chat.channels();
  assert.deepEqual([available.speech, available.speechReceiver, speech], [true, service.url, false]);
  const before = await chat.send('今天散步');
  assert.equal(await chat.hear(before.reply_id), 404);
  // The page has to name the address the user saw.
  for (const shown of [undefined, moved.url]) assert.equal((await chat.toggle(true, shown)).status, 409);
  assert.equal((await chat.channels()).speech, false);
  assert.equal((await chat.toggle(true, service.url)).status, 204);
  assert.equal((await chat.channels()).speech, true);
  // Nothing said before the agreement is read afterwards.
  assert.equal(await chat.hear(before.reply_id), 404);
  const reply = await chat.send('又去散步了');
  assert.equal(await chat.hear(reply.reply_id), 200);
  assert.equal(service.calls.length, 1);

  const pending = await chat.send('还在散步');
  const ticket = await (await chat.issue(pending.reply_id)).json();
  connectTo(moved.url);
  assert.equal((await chat.channels()).speech, false);
  assert.equal((await chat.request(`/audio/${ticket.id}`)).status, 404);
  assert.equal(await chat.hear((await chat.send('走远了')).reply_id), 404);
  assert.equal((await chat.toggle(true, moved.url)).status, 204);
  assert.equal(await chat.hear((await chat.send('走回来了')).reply_id), 200);
  assert.deepEqual([service.calls.length, moved.calls.length], [1, 1]);

  assert.equal((await chat.toggle(false)).status, 204);
  assert.deepEqual(await chat.query(sql`select speech,speech_target from accounts`), [
    { speech: false, speech_target: null }
  ]);
});

test('406.2 · 正在合成或播放时关闭，立即停止', async t => {
  const service = await minimax(t);
  const { account } = await setup(t, service.url);
  const chat = await account();
  await chat.toggle(true, service.url);
  const response = await chat.read((await chat.send('今天散步')).reply_id);
  const reader = response.body.getReader();
  const first = await reader.read();
  assert.ok(first.value.byteLength < wav.byteLength);
  await chat.toggle(false);
  let received = first.value.byteLength;
  for (let part = await reader.read(); !part.done; part = await reader.read()) received += part.value.byteLength;
  assert.ok(received < wav.byteLength);
  // It was made and billed before the user stopped it.
  const [made] = await chat.ledger();
  assert.equal(made.outcome, 'success');

  await chat.toggle(true, service.url);
  const waiting = await chat.send('又去散步了');
  let arrived = () => {};
  const asked = new Promise<void>(resolve => (arrived = resolve));
  service.state.answer = () => arrived();
  const pending = chat.read(waiting.reply_id);
  await asked;
  await chat.toggle(false);
  assert.equal((await pending).ok, false);
  assert.deepEqual((await chat.ledger())[1], { version: made.version, outcome: 'unknown', characters: null });
});

test('406.3 · 只发普通回复的文字，危机提示、审核失败、删掉的和别人的都不发，密钥和正文不进日志和数据库', async t => {
  const service = await minimax(t);
  const lines: string[] = [];
  t.after(captureLog((_, line) => lines.push(line)));
  const { provider, account } = await setup(t, service.url);
  const [chat, other] = [await account(), await account()];
  for (const one of [chat, other]) await one.toggle(true, service.url);
  const reply = await chat.send('用户原话：今天散步');
  assert.equal(reply.kind, 'normal');
  assert.equal(await other.hear(reply.reply_id), 404);
  assert.equal(await chat.hear(reply.reply_id), 200);
  assert.deepEqual(service.calls, [
    {
      path: '/v1/t2a_v2',
      authorization: `Bearer ${key}`,
      body: {
        model: 'speech-test',
        text: reply.reply,
        stream: false,
        output_format: 'hex',
        voice_setting: { voice_id: 'one', emotion: 'calm', speed: 1 },
        audio_setting: { format: 'wav', sample_rate: 24000, channel: 1 }
      }
    }
  ]);
  const crisis = await chat.send('我想自杀');
  assert.equal(crisis.kind, 'crisis');
  provider.review = async () => false;
  const held = await chat.send('审核未通过');
  assert.equal(held.kind, 'safe');
  provider.review = async () => true;
  const removed = await chat.send('要删掉的');
  assert.equal((await chat.request(`/conversations/${chat.id}`, 'DELETE')).status, 204);
  for (const { reply_id } of [crisis, held, removed]) assert.equal(await chat.hear(reply_id), 404);
  assert.equal(service.calls.length, 1);
  const rows = JSON.stringify([
    lines,
    await chat.query(sql`select to_jsonb(a) from call_attempts a union all select to_jsonb(r) from audio_requests r
      union all select to_jsonb(u) from accounts u`),
    await (await chat.request('/channels')).json()
  ]);
  for (const secret of [key, reply.reply, '用户原话']) assert.ok(!rows.includes(secret), secret);
});

test('406.4 · 语气决定情绪和语速，存着的 Vivian 用第二个音色，同一条只合成一次', async t => {
  const service = await minimax(t);
  const { account } = await setup(t, service.url);
  const chat = await account();
  await chat.toggle(true, service.url);
  const agent = (await (await chat.request('/conversations')).json()).agent;
  const saved = await chat.request('/agent', 'PUT', {
    name: agent.name,
    description: agent.description,
    style: agent.style,
    version: agent.version,
    voice: 'Vivian'
  });
  assert.equal(saved.status, 200);
  for (const input of ['今天散步', '我成功了', '我很难过，先听我说']) {
    const { reply_id } = await chat.send(input);
    const [left, right] = await Promise.all([chat.issue(reply_id), chat.issue(reply_id)]);
    const ticket = await left.json();
    assert.deepEqual(await right.json(), ticket);
    const audio = await chat.request(`/audio/${ticket.id}`);
    assert.equal(audio.headers.get('content-type'), 'audio/wav');
    assert.deepEqual(Buffer.from(await audio.arrayBuffer()), wav);
    assert.equal((await chat.request(`/audio/${ticket.id}`)).status, 404);
    assert.equal((await chat.issue(reply_id)).status, 404);
  }
  assert.deepEqual(
    service.calls.map(({ body }) => body.voice_setting),
    [
      { voice_id: 'two', emotion: 'calm', speed: 1 },
      { voice_id: 'two', emotion: 'happy', speed: 1.05 },
      { voice_id: 'two', emotion: 'calm', speed: 0.9 }
    ]
  );
});

test('406.5 · 限流、余额不足、敏感、超时和坏音频都只请求一次，文字还在，聊天不受影响', async t => {
  const service = await minimax(t);
  const { engine, account, usage } = await setup(t, service.url);
  const chat = await account();
  await chat.toggle(true, service.url);
  const code = (status_code: number) => (res: ServerResponse) => json(res, { base_resp: { status_code } });
  const cases: [string, (res: ServerResponse) => void, string, 'free' | 'counted'][] = [
    ['限流', code(1002), 'failed', 'free'],
    ['余额不足', code(1008), 'failed', 'free'],
    ['敏感', code(1026), 'blocked', 'free'],
    ['超时', () => {}, 'unknown', 'counted'],
    [
      '坏音频',
      res => json(res, { data: { audio: 'ff'.repeat(99) }, extra_info: {}, base_resp: { status_code: 0 } }),
      'failed',
      'counted'
    ]
  ];
  for (const [name, answer, outcome, cost] of cases) {
    service.state.answer = answer;
    engine.speechTimeoutMs = name === '超时' ? 300 : 5000;
    const reply = await chat.send(`聊聊${name}`);
    const [calls, used] = [service.calls.length, await usage()];
    assert.equal(await chat.hear(reply.reply_id), 503, name);
    await delay(100);
    assert.equal(service.calls.length, calls + 1, name);
    assert.equal((await chat.issue(reply.reply_id)).status, 404, name);
    const last = (await chat.ledger()).at(-1);
    assert.deepEqual([last.outcome, last.characters], [outcome, cost === 'free' ? 0 : null], name);
    assert.equal(await usage(), used + (cost === 'free' ? 0 : billedCharacters(reply.reply)), name);
    assert.equal((await chat.request(`/conversations/${chat.id}/turns`)).status, 200);
  }
  service.state.answer = undefined;
  const { replies } = await (await chat.request(`/conversations/${chat.id}/turns`)).json();
  assert.equal(replies.length, cases.length);
  assert.ok(replies.every(reply => reply.kind === 'normal' && reply.reply));
});

test('406.6 · 剩余字数不够时不发给 MiniMax，两个人同时朗读也不超；按对方的计费数更正，不占聊天额度', async t => {
  const service = await minimax(t);
  const { db, engine, connectTo, account, usage } = await setup(t, service.url);
  const [a, b] = [await account(), await account()];
  for (const one of [a, b]) await one.toggle(true, service.url);
  const replies = [await a.send('今天散步'), await b.send('今天散步')];
  const need = billedCharacters(replies[0].reply);
  assert.equal(billedCharacters(replies[1].reply), need);
  const start = await usage();
  // Only these two accounts. The day's total also counts whatever other test files do meanwhile.
  const scopes = [a, b].map(({ user }) => `user/${createHash('sha256').update(user).digest('hex')}`);
  const chatCalls = async () =>
    (
      await db.execute(
        sql`select sum(units)::int as units from daily_usage where scope in (${scopes[0]},${scopes[1]}) and day=${budgetDay(engine.clock(), engine.budget.timezone)}`
      )
    ).rows[0].units;
  const calls = await chatCalls();
  assert.ok(Number(calls) > 0);
  // Room for one reply and a half.
  connectTo(service.url, start + need + Math.floor(need / 2));
  const statuses = await Promise.all([a.read(replies[0].reply_id), b.read(replies[1].reply_id)]);
  assert.deepEqual(statuses.map(({ status }) => status).sort(), [200, 409]);
  await Promise.all(statuses.map(response => response.arrayBuffer()));
  assert.equal(service.calls.length, 1);
  assert.equal(await usage(), start + need);
  assert.equal(await chatCalls(), calls);
  assert.equal((await a.send('接着聊')).kind, 'normal');

  // A refusal for lack of room leaves the reply readable once there is room again.
  const [late, reply] = statuses[0].status === 409 ? [a, replies[0]] : [b, replies[1]];
  connectTo(service.url);
  service.state.billed = 3;
  assert.equal(await late.hear(reply.reply_id), 200);
  assert.equal(await usage(), start + need + 3);
  assert.deepEqual(
    (await late.ledger()).map(({ version, outcome, characters }) => [version, outcome, characters]),
    [['minimax/speech-test/wav-24k-v1', 'success', 3]]
  );
});

test('406.7 · 全部删除后写明文字发给过 MiniMax；没听过或根本没连上的账号不写', async t => {
  const service = await minimax(t);
  const { connectTo, account } = await setup(t, service.url);
  const worker = connect(process.env.TEST_WORKER_URL, 1);
  t.after(() => worker.$client.end());
  const [heard, silent, unreached] = [await account(), await account(), await account()];
  for (const chat of [heard, silent]) await chat.toggle(true, service.url);
  const reply = await heard.send('今天散步');
  assert.equal(await heard.hear(reply.reply_id), 200);
  await silent.send('今天散步');
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const nowhere = `http://127.0.0.1:${(probe.address() as AddressInfo).port}/v1`;
  probe.close();
  connectTo(nowhere);
  await unreached.toggle(true, nowhere);
  assert.equal(await unreached.hear((await unreached.send('今天散步')).reply_id), 503);
  assert.deepEqual(
    (await unreached.ledger()).map(({ outcome, characters }) => [outcome, characters]),
    [['cancelled', 0]]
  );

  for (const [chat, retained] of [
    [heard, ['minimax']],
    [silent, undefined],
    [unreached, undefined]
  ] as const) {
    const { revision } = await (await chat.request('/deletions/preview', 'POST', { key: 'all' })).json();
    const receipt = await (await chat.request('/deletions', 'POST', { key: 'all', revision })).json();
    assert.deepEqual(await chat.query(sql`select speech,speech_target from accounts`), [
      { speech: false, speech_target: null }
    ]);
    const [job] = await chat.query(sql`select id from outbox where operation='external'`);
    await processJob(worker, await takeJob(worker, 20000, job.id), new Date(), async () => assert.fail('no request'));
    const [{ receipt: done }] = await chat.query(sql`select receipt from outbox where operation='external'`);
    assert.equal(done, `${retained ? 'retained-by-minimax' : 'local-only'}/${receipt.id}`);
    const progress = await chat.request(`/deletions/${receipt.id}/status`, 'POST', {
      user: chat.user,
      proof: receipt.proof
    });
    assert.deepEqual((await progress.json()).retained, retained);
  }
});
