// After building apps/eval: node --test apps/eval/tests/letta-provider.integration.ts
import assert from 'node:assert/strict';
import childProcess, { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { json, text } from 'node:stream/consumers';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { localModel, respond } from './letta-loopback.ts';

const guard = new URL('./loopback-only.ts', import.meta.url);
if (process.send && process.argv[2] === 'faults') {
  const { interruptions } = await import('./continuity-faults.ts');
  await interruptions(respond);
} else {
  test('208 · Letta 使用自定义 Responses 服务，首次请求失败后不重试、不泄密并清理', { timeout: 90_000 }, t =>
    checkProvider(t)
  );
  test('006 · 首次生成失败时报告阶段并清理，结果不含上游错误', { timeout: 90_000 }, t => checkProvider(t, true));
  test('006 · 真实本地 SDK 跨进程恢复、压缩和换模型，逐次核对请求边界', { timeout: 120_000 }, t => checkContinuity(t));
  test('006 · SDK 创建回执丢失、在途取消、停用、角色变更和断开恢复', { timeout: 90000 }, async t => {
    const { isolatedTrial } = await import('../dist/letta.js');
    await isolatedTrial(async (cwd, env) => {
      const child = childProcess.fork(new URL(import.meta.url), ['faults'], {
        cwd,
        env: { ...env, NODE_OPTIONS: `--import=${guard}` },
        execArgv: [],
        signal: t.signal,
        stdio: ['ignore', 'ignore', 'ignore', 'ipc']
      });
      let phase = 'start';
      child.on('message', (message: string) => {
        phase = message;
      });
      const [code] = await once(child, 'close');
      assert.equal(code, 0, phase);
      assert.equal(phase, 'recovered');
    });
  });
  if (process.env.MOMO_CONTINUITY_OLLAMA === '1')
    test('006 · 两个本机模型跨进程续说和新会话回忆', { timeout: 360_000 }, t => checkContinuity(t, true));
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
  const child = spawn(process.execPath, [`--import=${guard}`, runner], {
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

async function checkContinuity(t: import('node:test').TestContext, live = false) {
  const root = await mkdtemp(join(tmpdir(), 'momo-continuity-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const requests = [];
  const model = 'gpt-6.2-sol';
  const switched = 'gpt-5.4';
  const routes = new Map<string, Awaited<ReturnType<typeof localModel>>>();
  if (live) {
    const before = await localModel('qwen3:0.6b', process.env.MOMO_CONTINUITY_FIRST_PORT);
    const after = await localModel('qwen3:8b');
    assert.notEqual(before.digest, after.digest);
    routes.set(model, before);
    routes.set(switched, after);
    for (const route of routes.values()) t.diagnostic(route.name + ' ' + route.digest);
  }
  const server = createServer(async (req, res) => {
    const body: any = await json(req);
    const prompt = JSON.stringify(body.input).replaceAll('\\"', '"');
    requests.push({ model: body.model, prompt });
    if (live) {
      try {
        const route = routes.get(body.model);
        assert.ok(route);
        respond(res, body.model, await route.reply(body));
      } catch {
        res.writeHead(400, { 'content-type': 'application/json', 'x-should-retry': 'false' });
        res.end(JSON.stringify({ error: { message: 'Local model failed' } }));
      }
      return;
    }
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
  const child = spawn(process.execPath, [`--import=${guard}`, runner], {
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
      scopedRemoval: true,
      sdkCleanup: true,
      ledgerCleanup: true,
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
