import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { globSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './workspace.mjs';

// Fresh database per run. Consumers are driven by the tests to make races reproducible.
const name = 'momo-tests-' + randomUUID();
const compose = (...args) => execFileSync('docker', ['compose', '-p', name, ...args], { cwd: root, stdio: 'inherit' });
try {
  compose('up', '-d', '--wait', 'postgres', 'mock');
  compose('run', '--no-deps', '--rm', 'migrate');
  const runTests = files =>
    compose(
      'run',
      '--no-deps',
      '--rm',
      '-T',
      '-e',
      'TEST_WORKER_URL=postgres://momo_worker:local-worker@postgres/momo',
      'api',
      'node',
      '--test',
      // Bound concurrent test files sharing one Postgres. In-test races still run in parallel.
      '--test-concurrency=2',
      '--test-timeout=30000',
      ...files.map(name => 'apps/api/tests/' + name)
    );
  // latency_health spans every tenant. A concurrent erasure can cancel the count
  // increment being measured, even when both operations behave correctly. The server suite starts the real API and
  // worker, which would take the turns and jobs the other suites drive by hand.
  const alone = ['latency.integration.ts', 'server.integration.ts'];
  const files = globSync('*.integration.ts', { cwd: join(root, 'apps/api/tests') }).sort();
  if (!alone.every(name => files.includes(name)) || files.length <= alone.length)
    throw new Error('Missing integration suites');
  for (const name of alone) runTests([name]);
  runTests(files.filter(name => !alone.includes(name)));
  // Only the offline test process receives operator access. Runtime services never get this connection.
  compose(
    'run',
    '--no-deps',
    '--rm',
    '-T',
    '-e',
    'TEST_OPERATOR_URL=postgres://momo_migrate:local-migrate@postgres/momo',
    '-e',
    'TEST_WORKER_URL=postgres://momo_worker:local-worker@postgres/momo',
    // The templates the owner fills in are not in the image.
    ...['oncall', 'evaluation'].flatMap(name => [
      '-v',
      `${join(root, `deploy/server/${name}.example.json`)}:/momo/deploy/server/${name}.example.json:ro`
    ]),
    'api',
    'node',
    '--test',
    '--test-concurrency=1',
    '--test-timeout=30000',
    'apps/api/tests/operator.ts',
    'apps/api/tests/signup.operator.ts'
  );
  // The console next to the chat service. Copying the database for a restore takes the superuser.
  compose(
    'run',
    '--no-deps',
    '--rm',
    '-T',
    '-e',
    'TEST_OPERATOR_URL=postgres://postgres:local-admin@postgres/momo',
    '-e',
    'TEST_CONSOLE_URL=postgres://momo_console:local-console@postgres/momo',
    '-e',
    'TEST_WORKER_URL=postgres://momo_worker:local-worker@postgres/momo',
    'api',
    'node',
    '--test',
    '--test-concurrency=1',
    '--test-timeout=60000',
    ...['console', 'cases', 'restore', 'replay', 'memory'].map(name => `apps/admin-api/tests/${name}.operator.ts`)
  );
  if (process.env.MOMO_TEST_OLLAMA === '1')
    compose(
      'run',
      '--no-deps',
      '--rm',
      '-T',
      '-e',
      'TEST_WORKER_URL=postgres://momo_worker:local-worker@postgres/momo',
      'api',
      'node',
      '--test',
      'apps/api/tests/recall.local.ts'
    );
} finally {
  compose('down', '-v');
}
