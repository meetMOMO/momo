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
  test('208 · Letta 使用自定义 Responses 服务，首次请求失败后不重试、不泄密并清理', { timeout: 90_000 }, checkProvider);
}

async function checkProvider(t?) {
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

  const runner = fileURLToPath(new URL('../dist/letta.js', import.meta.url));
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
      LETTA_EVAL_RUNS: '1'
    }
  });
  const [[code], stdout, stderr] = await Promise.all([once(child, 'close'), text(child.stdout), text(child.stderr)]);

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
  const report = JSON.parse(stdout);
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
  assert.deepEqual(await readdir(root), []);
}
