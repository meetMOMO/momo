// After building apps/eval: node --test apps/eval/tests/letta-provider.integration.ts
import assert from 'node:assert/strict';
import childProcess, { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { json, text } from 'node:stream/consumers';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Preload only in the evaluator and its Node descendants. A broken provider override
// must fail before DNS lookup, not send the synthetic prompt to a public endpoint.
if (import.meta.url.endsWith('#loopback')) {
  const { connect } = Socket.prototype;
  Socket.prototype.connect = function (...args) {
    const options = Array.isArray(args[0]) ? args[0][0] : args[0];
    const host = typeof options === 'object' ? options.host : args[1];
    if (typeof host === 'string' && host !== '127.0.0.1' && host !== '::1') throw new Error('Non-loopback connection');
    return connect.apply(this, args);
  };

  // The runner clears both execArgv and env on fork. Pass only this guard through
  // to the isolated trial and the real Letta app-server it spawns.
  const { fork } = childProcess;
  childProcess.fork = ((file, args, options) =>
    fork(file, args, {
      ...options,
      env: { ...options.env, NODE_OPTIONS: `--import=${import.meta.url}` }
    })) as typeof fork;
  syncBuiltinESMExports();
} else {
  test('208 · Letta 使用自定义 Responses 服务，首次请求失败后不重试、不泄密并清理', { timeout: 90_000 }, t =>
    checkProvider(t)
  );
  test('006 · 首次生成失败时报告阶段并清理，结果不含上游错误', { timeout: 90_000 }, t => checkProvider(t, true));
  test('006 · 真实本地 SDK 跨进程恢复、压缩和换模型，逐次核对请求边界', { timeout: 120_000 }, checkContinuity);
}

async function checkProvider(t?, continuity = false) {
  const root = await mkdtemp(join(tmpdir(), 'momo-provider-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const key = `sk-fake-${randomUUID()}`;
  const model = 'gpt-6.2-sol';
  const marker = 'SYNTHETIC_RESPONSES_REJECTION';
  const requests = [];
  const server = createServer(async (req, res) => {
    const body: any = await json(req).catch(() => null);
    requests.push({
      method: req.method,
      path: req.url,
      model: body?.model,
      effort: body?.reasoning?.effort,
      outputLimit: body?.max_output_tokens,
      store: body?.store,
      initialMemory: /摄影/.test(JSON.stringify(body)),
      leakedCorrection: /画画|\bdrawing\b/i.test(JSON.stringify(body)),
      authorized: req.headers.authorization === `Bearer ${key}`
    });
    res.writeHead(400, { 'content-type': 'application/json', 'x-should-retry': 'false' });
    res.end(JSON.stringify({ error: { type: 'invalid_request_error', message: `${marker} ${key} ${baseURL}` } }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const baseURL = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/v1`;

  const runner = fileURLToPath(
    new URL(continuity ? '../dist/continuity-trial.js' : '../dist/letta.js', import.meta.url)
  );
  const child = spawn(process.execPath, [`--import=${import.meta.url}#loopback`, runner], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    signal: t.signal,
    // Supplying all four settings bypasses the runner's .env fallback.
    env: {
      HOME: root,
      TMPDIR: root,
      OPENAI_API_KEY: key,
      OPENAI_MODEL: model,
      OPENAI_BASE_URL: baseURL,
      LETTA_EVAL_RUNS: '1',
      LETTA_EVAL_SECOND_MODEL: 'gpt-5.4'
    }
  });
  const [[code], stdout, stderr] = await Promise.all([once(child, 'close'), text(child.stdout), text(child.stderr)]);

  if (continuity) {
    assert.equal(requests.length, 1);
    assert.partialDeepStrictEqual(requests[0], {
      model,
      path: '/v1/responses',
      authorized: true,
      store: false,
      initialMemory: false
    });
  } else
    assert.deepEqual(requests, [
      {
        method: 'POST',
        path: '/v1/responses',
        model,
        effort: 'medium',
        outputLimit: 512,
        store: false,
        initialMemory: true,
        leakedCorrection: false,
        authorized: true
      }
    ]);
  assert.equal(code, 1);
  for (const [stream, output] of Object.entries({ stdout, stderr })) {
    for (const [name, value] of Object.entries({ key, address: '127.0.0.1', marker })) {
      assert.ok(!output.includes(value), `${stream} leaked ${name}`);
    }
  }
  assert.deepEqual(await readdir(root), []);
  const report = JSON.parse(stdout);
  if (continuity) return assert.deepEqual(report, { ok: false, stage: 'identity', cleanup: true });
  assert.partialDeepStrictEqual(report, {
    ok: false,
    requestedRuns: 1,
    completedRuns: 0,
    unexecutedRuns: 0,
    failure: { run: 1, stage: 'identity', cleanup: true },
    cleanup: true,
    evaluation: { ok: false, failedRun: 1, failedStage: 'identity' }
  });
  assert.deepEqual(report.reports, []);
}

// Stream a synthetic Responses result through the actual SDK, without an external model.
function respond(res: import('node:http').ServerResponse, model: string, reply: string) {
  const id = 'msg_' + randomUUID();
  const response = {
    id: 'resp_' + randomUUID(),
    object: 'response',
    model,
    created_at: Math.floor(Date.now() / 1000),
    status: 'in_progress',
    output: []
  };
  const part = { type: 'output_text', text: reply, annotations: [] };
  const item = { id, type: 'message', role: 'assistant', status: 'completed', content: [part] };
  let sequence = 0;
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  function emit(type: string, data: object) {
    res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, sequence_number: sequence++, ...data }) + '\n\n');
  }
  const ref = { item_id: id, output_index: 0, content_index: 0 };
  emit('response.created', { response });
  emit('response.output_item.added', { output_index: 0, item: { ...item, content: [], status: 'in_progress' } });
  emit('response.content_part.added', { ...ref, part: { ...part, text: '' } });
  emit('response.output_text.delta', { ...ref, delta: reply });
  emit('response.output_text.done', { ...ref, text: reply });
  emit('response.content_part.done', { ...ref, part });
  emit('response.output_item.done', { output_index: 0, item });
  emit('response.completed', {
    response: {
      ...response,
      status: 'completed',
      output: [item],
      usage: { input_tokens: 20, output_tokens: 5, total_tokens: 25 }
    }
  });
  res.end();
}

async function checkContinuity(t?) {
  const root = await mkdtemp(join(tmpdir(), 'momo-continuity-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const requests = [];
  const model = 'gpt-6.2-sol';
  const switched = 'gpt-5.4';
  const server = createServer(async (req, res) => {
    const body: any = await json(req);
    const prompt = JSON.stringify(body.input).replaceAll('\\"', '"');
    requests.push({ model: body.model, prompt });
    const reply = prompt.includes('红色风车')
      ? '被拒绝的草稿'
      : prompt.includes('冬雪')
        ? '小满，冬雪，画画'
        : prompt.includes('夏雨')
          ? '小满，夏雨，摄影'
          : prompt.includes('保留地名') && prompt.includes('青石桥')
            ? '青石桥的蓝灯。'
            : '听着呢。';
    respond(res, body.model, reply);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const baseURL = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/v1`;
  const runner = fileURLToPath(new URL('../dist/continuity-trial.js', import.meta.url));
  const child = spawn(process.execPath, [`--import=${import.meta.url}#loopback`, runner], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    signal: t.signal,
    env: {
      HOME: root,
      TMPDIR: root,
      OPENAI_API_KEY: 'sk-fake-' + randomUUID(),
      OPENAI_MODEL: model,
      OPENAI_BASE_URL: baseURL,
      LETTA_EVAL_RUNS: '1',
      LETTA_EVAL_SECOND_MODEL: switched
    }
  });
  const [[code], stdout, stderr] = await Promise.all([once(child, 'close'), text(child.stdout), text(child.stderr)]);
  assert.deepEqual(await readdir(root), []);
  assert.equal(code, 0, JSON.stringify({ stdout, stderr, models: requests.map(r => r.model) }));
  assert.deepEqual(JSON.parse(stdout), {
    ok: true,
    checks: {
      retry: true,
      denied: true,
      separate: true,
      otherProfile: true,
      window: true,
      rejected: true,
      identities: true,
      localTemplate: true,
      continued: true,
      fresh: true
    },
    cleanup: true
  });
  assert.deepEqual(
    requests.map(r => r.model),
    [...Array(11).fill(model), switched, switched]
  );
  assert.doesNotMatch(requests[1].prompt, /青石桥|夏雨/);
  assert.match(requests[9].prompt, /后来我又走了7步/);
  assert.match(requests[10].prompt, /红色风车/);
  const resumed = requests[11].prompt;
  const fresh = requests[12].prompt;
  assert.match(resumed, /青石桥的蓝灯/);
  assert.match(resumed, /"mode":"listen"/);
  assert.match(fresh, /"mode":"chat"/);
  assert.doesNotMatch(fresh, /青石桥/);
  for (const prompt of [resumed, fresh]) {
    assert.match(prompt, /"recent":\[\]/);
    assert.doesNotMatch(prompt, /我只想说说|后来我又走了|听着呢|冬雪|画画|红色风车|被拒绝的草稿/);
  }
}
