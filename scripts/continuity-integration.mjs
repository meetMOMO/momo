// Opt-in only. Use fresh accounts, an isolated PostgreSQL volume and a private
// evaluator home shared across exactly two processes. No product SDK dependency.
import assert from 'node:assert/strict';
import { execFileSync, fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { root } from './workspace.mjs';

async function phase(cwd, env, config) {
  const guard = new URL('../apps/eval/tests/loopback-only.ts', import.meta.url);
  const child = fork(new URL(import.meta.url), ['--phase'], {
    cwd,
    env: { ...env, NODE_OPTIONS: '--import=' + guard },
    execArgv: [],
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    timeout: 240000
  });
  let stage = 'startup';
  let result;
  let location = '';
  child.on('message', message => {
    if (message.stage) stage = message.stage;
    if (message.line) location = ' (' + message.line + ')';
    if (message.result) result = message.result;
  });
  const done = once(child, 'close');
  child.send(config);
  const [code] = await done;
  assert.ok(code === 0 && result, 'Continuity trial failed at ' + stage + location);
  return result;
}

async function trial() {
  const { isolatedTrial } = await import('../apps/eval/dist/letta.js');
  const name = 'momo-006-' + randomUUID();
  // Keep the repository's initialization and health checks. Only publish the
  // temporary database, on a port chosen by Docker on the loopback interface.
  const compose = (...args) =>
    execFileSync('docker', ['compose', '-p', name, '-f', 'compose.yaml', '-f', '-', ...args], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'inherit'],
      input: JSON.stringify({ services: { postgres: { ports: ['127.0.0.1::5432'] } } })
    });
  try {
    compose('up', '-d', '--wait', 'postgres');
    const address = compose('port', 'postgres', '5432').trim();
    assert.match(address, /^127\.0\.0\.1:\d+$/);
    execFileSync('pnpm', ['--dir', 'packages/database', 'exec', 'drizzle-kit', 'migrate'], {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: 'postgres://momo_migrate:local-migrate@' + address + '/momo' }
    });
    const config = {
      url: 'postgres://momo_api:local-api@' + address + '/momo',
      accounts: Array.from({ length: 2 }, () => ({ user: randomUUID().replaceAll('-', ''), password: randomUUID() }))
    };
    return await isolatedTrial(async (cwd, env) => {
      const first = await phase(cwd, env, config);
      const second = await phase(cwd, env, { ...config, prior: first });
      assert.equal(first.digest, second.digest);
      return {
        model: 'qwen3:8b',
        digest: first.digest.slice(0, 12),
        requests: first.requests + second.requests,
        accounts: 2,
        processes: 2
      };
    });
  } finally {
    compose('down', '-v', '--remove-orphans');
  }
}

if (process.send && process.argv[2] === '--phase') {
  const [config] = await once(process, 'message');
  const progress = stage => process.send({ stage });
  try {
    progress('local model and SDK');
    const { productCandidate } = await import('../apps/eval/tests/continuity-provider.ts');
    const { runProductTrial } = await import('../apps/api/tests/continuity.local.ts');
    const candidate = await productCandidate(config.prior?.port);
    try {
      const outcome = await runProductTrial(config, candidate, progress);
      process.send({
        result: { ...outcome, port: candidate.port, digest: candidate.digest, requests: candidate.prompts.length }
      });
    } finally {
      await candidate.close();
    }
  } catch (error) {
    // No response text, cookies, credentials, prompts or upstream error messages.
    const line = error.stack?.match(/(?:continuity\.local\.ts|continuity-provider\.ts|letta-loopback\.ts):\d+/)?.[0];
    if (line) process.send({ line });
    process.exitCode = 1;
  } finally {
    process.disconnect();
  }
} else {
  console.log('MOMO-US-006', await trial());
}
