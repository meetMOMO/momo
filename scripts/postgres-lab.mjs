import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { root } from './workspace.mjs';

// Dedicated to local drills. Neither the API nor the SDK gets the operator connection.
export async function postgresLab(story, run, { quiet = false } = {}) {
  const name = 'momo-' + story + '-' + randomUUID();
  // Keep the repository's initialization and health checks. Only publish the
  // temporary database, on a port chosen by Docker on the loopback interface.
  const compose = (...args) =>
    execFileSync('docker', ['compose', '-p', name, '-f', 'compose.yaml', '-f', '-', ...args], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', quiet ? 'ignore' : 'inherit'],
      input: JSON.stringify({ services: { postgres: { ports: ['127.0.0.1::5432'] } } })
    });
  const remove = () => compose('down', '-v', '--remove-orphans');
  // Ctrl+C ends a process without `finally`. The database would stay on the machine, with everything said in it.
  const interrupted = () => {
    try {
      remove();
    } finally {
      process.exit(130);
    }
  };
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  for (const signal of signals) process.once(signal, interrupted);
  try {
    compose('up', '-d', '--wait', 'postgres');
    const address = compose('port', 'postgres', '5432').trim();
    assert.match(address, /^127\.0\.0\.1:\d+$/);
    execFileSync('pnpm', ['--dir', 'packages/database', 'exec', 'drizzle-kit', 'migrate'], {
      cwd: root,
      stdio: quiet ? 'ignore' : 'inherit',
      env: { ...process.env, DATABASE_URL: 'postgres://momo_migrate:local-migrate@' + address + '/momo' }
    });
    // All of this held the process up. A connection the other side closed meanwhile has to be noticed before it is used
    // again, or the first request to a model fails.
    await new Promise(setImmediate);
    return await run({ address, compose });
  } finally {
    for (const signal of signals) process.off(signal, interrupted);
    remove();
  }
}
