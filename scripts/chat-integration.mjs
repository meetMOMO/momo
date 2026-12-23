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
  // increment being measured, even when both operations behave correctly.
  const latency = 'latency.integration.ts';
  const files = globSync('*.integration.ts', { cwd: join(root, 'apps/api/tests') }).sort();
  if (!files.includes(latency) || files.length < 2) throw new Error('Missing integration suites');
  runTests([latency]);
  runTests(files.filter(name => name !== latency));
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
    'api',
    'node',
    '--test',
    '--test-timeout=15000',
    'apps/api/tests/operator.ts'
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
