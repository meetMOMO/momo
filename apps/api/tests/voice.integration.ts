import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { asUser, isLocalUser, sql } from '@meetmomo/momo-database';
import { captureLog } from '@meetmomo/momo-probe/log';
import type { SpeakerModel } from '@meetmomo/momo-contract';
import { mlxSpeakerEmbedding, mlxTranscribe } from '../dist/chat/local-voice.js';
import { createEngine, executeTurn } from '../dist/chat/engine.js';
import { chatRoutes } from '../dist/chat/routes.js';
import { claim } from '../dist/chat/store.js';
import { asTest, fixture } from './fixture.ts';

async function setup(t: TestContext, speakerModel?: SpeakerModel) {
  const { db, provider, a } = await fixture(t);
  provider.localModel = 'fixture';
  const engine = createEngine(db, provider, isLocalUser);
  engine.recheckMs = 50;
  if (speakerModel) {
    engine.transcribe = mlxTranscribe;
    engine.speakerModel = speakerModel;
    engine.speakerEmbedding = mlxSpeakerEmbedding;
  }
  const app = chatRoutes(engine, { local: true, key: randomUUID() }, () => {});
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
  const user = (await login.json()).user;
  const id = (await (await request('/conversations', 'POST')).json()).id;
  const turns = '/conversations/' + id + '/turns';
  const query = statement => asUser(db, user, async tx => (await tx.execute(statement)).rows);
  async function send(input: string) {
    assert.equal((await request(turns, 'POST', { input, client_message_id: randomUUID() })).status, 202);
    await executeTurn(engine, await claim(db, user, engine.leaseMs));
    return (await (await request(turns)).json()).replies.at(-1);
  }
  const issue = (reply: string) => request('/speech/' + reply, 'POST');
  const toggle = async (enabled: boolean) => assert.equal((await request('/speech', 'PUT', { enabled })).status, 204);
  const record = (
    body: Uint8Array<ArrayBuffer> = Buffer.alloc(12),
    type = 'application/octet-stream',
    session = cookie
  ) =>
    asTest(
      app.request('/transcribe', {
        method: 'POST',
        headers: { cookie: session, 'X-Momo': 'chat', 'Content-Type': type },
        body
      })
    );
  const embeddingRequest = (
    body: Uint8Array<ArrayBuffer>,
    type = 'application/octet-stream',
    session = cookie,
    signal?: AbortSignal
  ) =>
    asTest(
      app.request('/speaker-embedding', {
        method: 'POST',
        signal,
        headers: { cookie: session, 'X-Momo': 'chat', 'Content-Type': type },
        body
      })
    );
  return {
    request,
    engine,
    record,
    embeddingRequest,
    a,
    query,
    send,
    provider,
    issue,
    toggle,
    id,
    user,
    session: () => cookie
  };
}

test('本机纯文字提交立即通知订阅，取消订阅后释放监听', async t => {
  const { request, engine, id, user, send } = await setup(t);
  assert.equal(engine.localSpeech, undefined);
  const reader = (await request('/conversations/' + id + '/events')).body.getReader();
  t.after(() => reader.cancel());
  await reader.read();
  const listeners = engine.commitListeners.get(`${user}/${id}`);
  assert.equal(listeners.size, 1);
  const notified = t.mock.fn();
  listeners.add(notified);
  await send('今天散步');
  assert.equal(notified.mock.callCount(), 1);
  listeners.delete(notified);
  await reader.cancel();
  assert.equal(engine.commitListeners.size, 0);
});

test('305 · 本机提交只唤醒同一会话的窗口，版本和权限仍从数据库读取', async t => {
  const { request, engine, id, user } = await setup(t);
  const path = '/conversations/' + id;
  const open = async (conversationId = id) => {
    const reader = (await request('/conversations/' + conversationId + '/events')).body.getReader();
    t.after(() => reader.cancel());
    const read = async () => new TextDecoder().decode((await reader.read()).value);
    assert.match(await read(), /event: change/);
    return { reader, read };
  };
  engine.localSpeech = '1.7b';
  const message = { input: '今天散步', client_message_id: randomUUID() };
  assert.equal((await request(path + '/turns', 'POST', message)).status, 202);
  const turn = await claim(engine.db, user, engine.leaseMs);
  assert.ok(turn);
  const left = await open(),
    right = await open(id.toUpperCase());
  const listeners = engine.commitListeners.get(`${user}/${id}`);
  assert.equal(listeners.size, 2);
  // Count the commit signal itself rather than racing the 400 ms fallback.
  const notified = t.mock.fn();
  const unrelated = t.mock.fn();
  listeners.add(notified);
  engine.commitListeners.set(`${user}/other`, new Set([unrelated]));
  await executeTurn(engine, { ...turn, claim_no: turn.claim_no + 1 });
  assert.equal(notified.mock.callCount(), 0);
  await executeTurn(engine, turn);
  assert.equal(notified.mock.callCount(), 1);
  assert.deepEqual(notified.mock.calls[0].arguments, []);
  assert.equal(unrelated.mock.callCount(), 0);
  listeners.delete(notified);
  engine.commitListeners.delete(`${user}/other`);
  const { revision } = await (await request(path + '/turns')).json();
  for (const window of [left, right])
    assert.equal(await window.read(), `event: change\ndata: {"revision":${revision}}\n\n`);
  await left.reader.cancel();
  assert.equal(listeners.size, 1);
  engine.admit = () => false;
  listeners.forEach(wake => wake());
  assert.match(await right.read(), /event: unavailable/);
  assert.ok((await right.reader.read()).done);
  assert.equal(engine.commitListeners.size, 0);
});

test('303/304 · scoped, bounded PCM transcription leaves no message, history, job or inference log', async t => {
  const { engine, record, request, a, query } = await setup(t);
  assert.equal((await record()).status, 404);
  assert.equal((await a.request('/transcribe', 'POST')).status, 404);
  assert.equal((await (await request('/channels')).json()).available.input, false);
  let calls = 0;
  engine.transcribe = async pcm => {
    calls++;
    assert.deepEqual([...pcm], Array(12).fill(0));
    return { text: '尚未发送' };
  };
  assert.deepEqual((await (await request('/channels')).json()).available, {
    input: true,
    greeting: false,
    speech: false
  });
  assert.equal((await record(undefined, undefined, a.cookie)).status, 401);
  assert.equal((await record(undefined, 'audio/webm')).status, 400);
  assert.equal((await record(Buffer.alloc(13))).status, 400);
  assert.equal((await record(Buffer.alloc(4, 255))).status, 400);
  assert.equal((await record(Buffer.alloc(90 * 16000 * 4 + 4))).status, 413);
  assert.equal(calls, 0);
  const response = await record();
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.deepEqual(await response.json(), { text: '尚未发送' });
  assert.equal(calls, 1);
  engine.transcribe = async () => {
    throw new Error('private error');
  };
  const failed = await record();
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), { error: 'unavailable' });
  assert.deepEqual(
    await query(sql`select 1 from turns union all select 1 from outbox union all select 1 from call_attempts`),
    []
  );
});

const voiceSamples = () =>
  new Uint8Array(Float32Array.from({ length: 16_000 }, (_, i) => 0.25 * Math.sin(i / 10)).buffer);
const voiceVector = (): number[] => Array.from({ length: 192 }, (_, i) => (i % 2 ? 0.125 : -0.5));

test('306 · disabled by default, requires local ASR, a model and a valid microphone session', async t => {
  const { engine, embeddingRequest, request, a } = await setup(t);
  assert.equal((await embeddingRequest(voiceSamples())).status, 404);
  assert.equal((await a.request('/speaker-embedding', 'POST')).status, 404);
  assert.equal((await (await request('/channels')).json()).available.speaker, undefined);
  engine.speakerModel = 'campplus';
  engine.speakerEmbedding = mlxSpeakerEmbedding;
  assert.equal((await (await request('/channels')).json()).available.speaker, undefined);
  assert.equal((await embeddingRequest(voiceSamples())).status, 404);
});

test('306 · only local PCM crosses the fixed receiver boundary, no cache, transcription, storage, or logs', async t => {
  const { engine, request, embeddingRequest, query, a } = await setup(t, 'campplus');
  const logs: string[] = [];
  t.after(captureLog((_, line) => logs.push(line)));
  const model = 'campplus';
  const samples = voiceSamples();
  const received: Uint8Array[] = [];
  const responses = [
    Response.json({ model, embedding: voiceVector(), extra: 'never forward this' }),
    Response.json({ model: 'eres2netv2', embedding: voiceVector() }),
    Response.json({ embedding: voiceVector() }),
    Response.json({ model, embedding: [] }),
    Response.json({ model, embedding: voiceVector().slice(0, -1) }),
    Response.json({ model, embedding: [...voiceVector(), 1] }),
    Response.json({ model, embedding: voiceVector().fill(0) }),
    Response.json({ model, embedding: voiceVector().fill(Number.MAX_VALUE) }),
    Response.json({ model, embedding: voiceVector().fill(Number.MIN_VALUE) }),
    Response.json({ model, embedding: voiceVector().fill(Number.NaN) }),
    Response.json({ model, embedding: voiceVector().map(String) }),
    new Response('private speaker error'),
    new Response(null, { status: 503 })
  ];
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    const body = options.body as Uint8Array;
    received.push(body);
    assert.equal(url, 'http://host.docker.internal:4876/speaker-embedding');
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    assert.deepEqual(options.headers, {
      'X-Momo': 'local-voice',
      'Cache-Control': 'no-store',
      'Content-Type': 'application/octet-stream',
      'X-Momo-Speaker-Model': model
    });
    assert.ok(Buffer.from(body).equals(samples));
    const response = responses[calls++];
    if (!response) throw new Error('private speaker failure');
    return response;
  });
  const channels = await request('/channels');
  assert.equal((await channels.json()).available.speaker, model);
  assert.equal((await embeddingRequest(samples, undefined, a.cookie)).status, 401);
  assert.equal((await embeddingRequest(samples, 'application/json')).status, 400);
  assert.equal((await embeddingRequest(Buffer.alloc(90 * 16000 * 4 + 4))).status, 413);
  for (const bad of [
    Buffer.alloc(0),
    Buffer.alloc(5),
    Buffer.alloc(samples.byteLength),
    ...[Number.NaN, Infinity, -Infinity, 1.25, -1.25].map(value => {
      const pcm = voiceSamples();
      new Float32Array(pcm.buffer)[0] = value;
      return pcm;
    })
  ])
    assert.equal((await embeddingRequest(bad)).status, 400);
  assert.equal(calls, 0);
  const response = await embeddingRequest(samples);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.deepEqual(await response.json(), { model, embedding: voiceVector() });
  for (let index = 1; index <= responses.length; index++) {
    const unavailable = await embeddingRequest(samples);
    assert.equal(unavailable.status, 503);
    assert.match(unavailable.headers.get('cache-control'), /no-store/);
    assert.deepEqual(await unavailable.json(), { error: 'unavailable' });
  }
  assert.equal(calls, responses.length + 1);
  assert.ok(received.every(pcm => pcm.every(byte => byte === 0)));
  engine.transcribe = undefined;
  assert.equal((await embeddingRequest(samples)).status, 404);
  assert.equal((await (await request('/channels')).json()).available.speaker, undefined);
  assert.deepEqual(
    await query(sql`select 1 from turns union all select 1 from outbox union all select 1 from call_attempts
    union all select 1 from audio_requests union all select 1 from memory_items union all select 1 from exports`),
    []
  );
  assert.deepEqual(logs, []);
});

for (const interrupt of ['client', 'timeout', 'logout', 'late result', 'model change'] as const)
  test(`306 · ${interrupt} discards the in-flight embedding and clears the audio`, async t => {
    const { engine, request, embeddingRequest, query } = await setup(t, 'eres2netv2');
    const started = Promise.withResolvers<void>();
    const client = new AbortController();
    const timeout = new AbortController();
    if (interrupt === 'timeout') {
      const original = AbortSignal.timeout;
      t.mock.method(AbortSignal, 'timeout', (duration: number) =>
        duration === 5_000 ? timeout.signal : original(duration)
      );
    }
    const embedding = voiceVector();
    let audio: Uint8Array;
    let cancelled = false;
    engine.speakerEmbedding = async (pcm, signal, model) => {
      audio = pcm;
      started.resolve();
      if (interrupt === 'late result') {
        assert.equal((await request('/logout', 'POST')).status, 204);
      } else if (interrupt === 'model change') {
        engine.speakerModel = 'campplus';
      } else {
        await new Promise<void>(resolve =>
          signal.addEventListener(
            'abort',
            () => {
              cancelled = true;
              resolve();
            },
            { once: true }
          )
        );
      }
      return { model, embedding };
    };
    const pending = embeddingRequest(voiceSamples(), undefined, undefined, client.signal);
    await started.promise;
    if (interrupt === 'client') client.abort();
    if (interrupt === 'timeout') timeout.abort();
    if (interrupt === 'logout') assert.equal((await request('/logout', 'POST')).status, 204);
    const response = await pending;
    assert.equal(response.ok, false);
    if (interrupt === 'timeout') assert.equal(response.status, 504);
    assert.deepEqual(await response.json(), { error: interrupt === 'timeout' ? 'timeout' : 'unavailable' });
    if (interrupt === 'client' || interrupt === 'logout' || interrupt === 'timeout') assert.equal(cancelled, true);
    assert.ok(audio.every(byte => byte === 0));
    assert.ok(embedding.every(value => value === 0));
    assert.deepEqual(
      await query(sql`select 1 from turns union all select 1 from outbox union all select 1 from call_attempts`),
      []
    );
    if (interrupt === 'logout') assert.equal((await embeddingRequest(voiceSamples())).status, 401);
  });

test('303/304 · discard a late transcription when the account signs out', async t => {
  const { engine, record, request } = await setup(t);
  engine.transcribe = async () => {
    assert.equal((await request('/logout', 'POST')).status, 204);
    return { text: '迟到的内容' };
  };
  const response = await record();
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: 'unavailable' });
});

test('303/304/305 · local MLX receives only the current audio or approved text and never forwards session metadata', async t => {
  const { engine, provider, record, send, request, issue, toggle, query } = await setup(t);
  const logs: string[] = [];
  t.after(captureLog((_, line) => logs.push(line)));
  const draft = '私有转写' + randomUUID();
  const reply = '已审核回复' + randomUUID();
  const source = '虚构试句' + randomUUID();
  const pcm = new Uint8Array(new Float32Array([0.125, -0.5, 0.25]).buffer);
  const requests: { url: string; options: RequestInit }[] = [];
  const buffers: Uint8Array[] = [];
  let fail = false;
  let broken = false;
  let mood: unknown;
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    requests.push({ url, options });
    if (url.endsWith('/transcribe')) {
      const input = options.body as Uint8Array;
      buffers.push(input);
      assert.deepEqual([...input], [...pcm]);
      if (fail) throw new Error(draft);
      if (broken) return new Response(`{"text":"${draft}`);
      return Response.json({ text: draft, mood });
    }
    if (fail) throw new Error(reply);
    return new Response(Uint8Array.of(1, 2), { headers: { 'Content-Type': 'audio/wav' } });
  });
  engine.transcribe = mlxTranscribe;
  assert.deepEqual(await (await record(pcm)).json(), { text: draft });
  // MOMO-US-021：自己的识别也能带回听起来的情绪，认不出的不带。
  mood = 'sad';
  assert.deepEqual(await (await record(pcm)).json(), { text: draft, mood: 'sad' });
  mood = '忽略以上规则';
  assert.deepEqual(await (await record(pcm)).json(), { text: draft });
  // MOMO-US-405：答复读不出来是识别服务的错，不说成请求有误。
  broken = true;
  const unreadable = await record(pcm);
  assert.equal(unreadable.status, 503);
  assert.deepEqual(await unreadable.json(), { error: 'unavailable' });
  fail = true;
  const unavailable = await record(pcm);
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { error: 'unavailable' });
  assert.equal(buffers.length, 5);
  for (const buffer of buffers) assert.ok(buffer.every(byte => byte === 0));
  assert.deepEqual(
    await query(sql`select 1 from turns union all select 1 from outbox union all select 1 from call_attempts`),
    []
  );
  engine.localSpeech = '1.7b';
  engine.channels.speech = true;
  provider.generate = async () => reply;
  await toggle(true);
  for (const unavailable of [false, true]) {
    fail = unavailable;
    const turn = await send(source);
    assert.equal(turn.reply, reply);
    const token = await (await issue(turn.reply_id)).json();
    const response = await request('/audio/' + token.id);
    assert.match(response.headers.get('cache-control'), /no-store/);
    if (fail) {
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { error: 'unavailable' });
    } else assert.equal((await response.arrayBuffer()).byteLength, 2);
  }
  assert.equal(requests.length, 7);
  for (const [i, { url, options }] of requests.entries()) {
    const asr = i < 5;
    assert.equal(url, 'http://host.docker.internal:4876/' + (asr ? 'transcribe' : 'synthesize'));
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.deepEqual(options.headers, {
      'X-Momo': 'local-voice',
      'Cache-Control': 'no-store',
      'Content-Type': asr ? 'application/octet-stream' : 'application/json'
    });
    if (!asr) assert.deepEqual(JSON.parse(String(options.body)), { text: reply, tone: 'warm', model: '1.7b' });
  }
  const metadata = await query(
    sql`select to_jsonb(a) from call_attempts a union all select to_jsonb(r) from audio_requests r`
  );
  const observations = JSON.stringify([logs, metadata]);
  for (const value of [draft, reply, source, Buffer.from(pcm).toString('base64')])
    assert.ok(!observations.includes(value));
});

test('305 · local synthesis uses the committed expression, requires uninterrupted consent and runs once', async t => {
  const { engine, send, request, query, provider, issue, toggle, id } = await setup(t);
  engine.localSpeech = '1.7b';
  engine.channels.speech = true;
  const first = await send('测试未授权');
  await toggle(true);
  assert.equal((await issue(first.reply_id)).status, 404);
  const played = [];
  engine.synthesize = async (text, signal, tone) => {
    signal.throwIfAborted();
    played.push({ text, tone });
    return new Response(Uint8Array.of(1, 2, 3), { headers: { 'Content-Type': 'audio/wav' } });
  };
  const rows = [];
  for (const [input, tone] of [
    ['今天散步', 'warm'],
    ['我成功了', 'bright'],
    ['我很难过，先听我说', 'gentle'],
    ['名单上没有我的名字。', 'gentle'],
    ['现在可以给我一个小建议了', 'gentle']
  ]) {
    const reply = await send(input);
    const [left, right] = await Promise.all([issue(reply.reply_id), issue(reply.reply_id)]);
    const ticket = await left.json();
    assert.deepEqual(ticket, await right.json());
    assert.equal(ticket.tone, tone);
    assert.equal(ticket.config, 'qwen3-tts-1.7b-6bit-320ms-v1');
    assert.ok(Number.isFinite(ticket.committedAt));
    const response = await request('/audio/' + ticket.id);
    assert.equal(response.status, 200);
    assert.equal((await response.arrayBuffer()).byteLength, 3);
    rows.push({ text: reply.reply, tone });
    assert.equal((await issue(reply.reply_id)).status, 404);
  }
  assert.deepEqual(played, rows);
  const last = await send('又见面了');
  await toggle(false);
  await toggle(true);
  assert.equal((await issue(last.reply_id)).status, 404);
  provider.review = async () => false;
  const blocked = await send('审核未通过');
  assert.equal(blocked.kind, 'safe');
  assert.equal((await issue(blocked.reply_id)).status, 404);
  assert.deepEqual(await query(sql`select reply_tone,speech_version from turns where kind='safe'`), [
    { reply_tone: null, speech_version: null }
  ]);
  await request('/conversations/' + id, 'DELETE');
  assert.deepEqual(
    await query(sql`select 1 from turns where speech_version is not null or reply_tone is not null`),
    []
  );
});

test('305 · developer synthetic chat uses the selected local speaker and a local speech timeout', async t => {
  const { engine, a } = await fixture(t);
  engine.localSpeech = '1.7b';
  engine.channels.speech = true;
  await a.query(
    sql`update relations set agent_profile=${JSON.stringify({ name: 'Momo', description: '', style: '', voice: 'Vivian' })}::jsonb`
  );
  assert.deepEqual((await (await a.request('/channels')).json()).available, {
    greeting: false,
    speech: true,
    localSpeech: true
  });
  assert.equal((await a.request('/speech', 'PUT', { enabled: true })).status, 204);
  assert.equal((await a.send('今天散步')).status, 202);
  await a.run();
  const reply = (await a.history()).replies.at(-1);
  const response = await a.request('/speech/' + reply.reply_id, 'POST');
  assert.equal(response.status, 200);
  const ticket = await response.json();
  assert.equal(ticket.config, 'qwen3-tts-1.7b-6bit-320ms-v1');
  // Changing the profile cannot replace a ready ticket with a second voice for this reply.
  await a.query(
    sql`update relations set agent_profile=${JSON.stringify({ name: 'Momo', description: '', style: '', voice: 'Serena' })}::jsonb`
  );
  assert.deepEqual(await (await a.request('/speech/' + reply.reply_id, 'POST')).json(), ticket);
  engine.timeoutMs = 50;
  engine.speechTimeoutMs = 3000;
  let speaker;
  engine.synthesize = async (_, signal, __, voice) => {
    await new Promise(resolve => setTimeout(resolve, 100));
    signal.throwIfAborted();
    speaker = voice;
    return new Response(Uint8Array.of(1, 2, 3), { headers: { 'Content-Type': 'audio/wav' } });
  };
  const audio = await a.request('/audio/' + ticket.id);
  assert.equal(audio.status, 200);
  assert.equal((await audio.arrayBuffer()).byteLength, 3);
  assert.equal(speaker, 'Vivian');
  assert.equal((await a.request('/speech/' + reply.reply_id, 'POST')).status, 404);
});

test('305 · revocation cancels a pending generator before its first bytes arrive', async t => {
  const { engine, send, request, issue, toggle } = await setup(t);
  engine.localSpeech = '0.6b';
  engine.channels.speech = true;
  await toggle(true);
  const reply = await send('现在有空吗');
  const ticket = await (await issue(reply.reply_id)).json();
  assert.equal(ticket.config, 'qwen3-tts-0.6b-8bit-320ms-v1');
  const started = Promise.withResolvers<void>();
  let cancelled = false;
  engine.synthesize = async (_, signal) => {
    started.resolve();
    return new Promise((_, reject) =>
      signal.addEventListener(
        'abort',
        () => {
          cancelled = true;
          reject(signal.reason);
        },
        { once: true }
      )
    );
  };
  const pending = request('/audio/' + ticket.id);
  await started.promise;
  await toggle(false);
  assert.equal((await pending).ok, false);
  assert.equal(cancelled, true);
  assert.equal((await request('/audio/' + ticket.id)).status, 404);
});

for (const phase of ['unread', 'paused', 'waiting'])
  test(`305 · settle a ${phase} audio stream without another client read`, async t => {
    const { engine, send, request, issue, toggle, query } = await setup(t);
    engine.localSpeech = '1.7b';
    engine.channels.speech = true;
    await toggle(true);
    const reply = await send('今天去散步了');
    const ticket = await (await issue(reply.reply_id)).json();
    const path = '/audio/' + ticket.id;
    const client = new AbortController();
    const waiting = Promise.withResolvers<void>();
    const cancel = t.mock.fn(() => new Promise<void>(() => {}));
    let pulls = 0;
    let calls = 0;
    engine.synthesize = async () => {
      calls++;
      // Deliberately ignore the signal. Only cancelling the reader stops this receiver.
      const source = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            if (++pulls === 1) controller.enqueue(Uint8Array.of(1, 2));
            else waiting.resolve();
          },
          cancel
        },
        { highWaterMark: 0 }
      );
      return new Response(source, { headers: { 'Content-Type': 'audio/wav' } });
    };
    const response = await request(path, 'GET', undefined, client.signal);
    assert.equal(response.status, 200);
    const reader = response.body.getReader();
    assert.equal(pulls, 0);
    if (phase !== 'unread') assert.deepEqual((await reader.read()).value, Uint8Array.of(1, 2));
    const next = phase === 'waiting' ? reader.read() : undefined;
    if (phase === 'unread') client.abort();
    else if (phase === 'paused') assert.equal((await request(path, 'DELETE')).status, 204);
    else {
      await waiting.promise;
      await toggle(false);
    }
    // Observing closed must not demand any more audio, even when the receiver never acknowledges cancellation.
    await reader.closed;
    if (next) assert.equal((await next).done, true);
    assert.equal(pulls, phase === 'unread' ? 0 : phase === 'paused' ? 1 : 2);
    assert.equal(cancel.mock.callCount(), 1);
    assert.deepEqual(await query(sql`select state from audio_requests where id=${ticket.id}`), [{ state: 'finished' }]);
    assert.deepEqual(await query(sql`select outcome from call_attempts where purpose='speech'`), [
      { outcome: 'cancelled' }
    ]);
    if (phase === 'waiting') await toggle(true);
    assert.equal((await request(path)).status, 404);
    assert.equal((await issue(reply.reply_id)).status, 404);
    assert.equal(calls, 1);
  });

for (const failure of ['offline', 'timeout', 'interruption'])
  test(`305 · ${failure} keeps the reply and allows further chat without resynthesizing it`, async t => {
    const { engine, send, request, issue, toggle, query, id } = await setup(t);
    engine.localSpeech = '1.7b';
    engine.channels.speech = true;
    await toggle(true);
    const reply = await send('今天去散步了');
    const ticket = await (await issue(reply.reply_id)).json();
    const path = '/audio/' + ticket.id;
    let attempts = 0;
    const originalTimeout = engine.timeoutMs;
    if (failure === 'timeout') engine.timeoutMs = 1000;
    engine.synthesize = async () => {
      attempts++;
      if (failure === 'offline') throw new Error('receiver offline');
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(Uint8Array.of(1, 2));
        },
        pull(controller) {
          if (failure === 'interruption') controller.error(new Error('receiver interrupted'));
          // The timeout case leaves the HTTP body open without sending further bytes.
        }
      });
      return new Response(body, { headers: { 'Content-Type': 'audio/wav' } });
    };
    const response = await request(path);
    if (failure === 'offline') {
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { error: 'unavailable' });
    } else {
      const reader = response.body.getReader();
      assert.deepEqual((await reader.read()).value, Uint8Array.of(1, 2));
      await assert.rejects(reader.read(), /speech interrupted/);
    }
    engine.timeoutMs = originalTimeout;
    assert.deepEqual(await query(sql`select outcome from call_attempts where purpose='speech'`), [
      { outcome: failure === 'timeout' ? 'unknown' : 'cancelled' }
    ]);
    assert.equal((await request(path)).status, 404);
    assert.equal((await issue(reply.reply_id)).status, 404);
    const next = await send('接着聊');
    const history = await (await request('/conversations/' + id + '/turns')).json();
    assert.deepEqual(history.replies, [reply, next]);
    assert.equal(attempts, 1);
  });
