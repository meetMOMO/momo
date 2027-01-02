import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { globSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './workspace.mjs';

// Fresh database per run. Consumers are driven by the tests to make races reproducible.
const name = 'momo-tests-' + randomUUID();
const compose = (...args) => execFileSync('docker', ['compose', '-p', name, ...args], { cwd: root, stdio: 'inherit' });
// What lies beside the images on a server is not in them.
const beside = (...names) =>
  names.flatMap(name => ['-v', `${join(root, 'deploy/server', name)}:/momo/deploy/server/${name}:ro`]);
try {
  compose('up', '-d', '--wait', 'postgres', 'mock');
  compose('run', '--no-deps', '--rm', 'migrate');
  // The console shows switches, usage and cases of everybody, so each of its suites gets a database that the suites
  // before it have not used. Copied now, while nothing is connected to the original.
  const consoleSuites = ['console', 'cases', 'restore', 'replay', 'erase', 'memory', 'rights', 'providers', 'watch'];
  for (const suite of consoleSuites)
    compose(
      'exec',
      '-T',
      'postgres',
      'psql',
      '-X',
      '-q',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      'postgres',
      '-c',
      `CREATE DATABASE momo_${suite} TEMPLATE momo`,
      // What is granted on the database itself is not copied, see deploy/local/init.sql.
      '-c',
      `GRANT CREATE ON DATABASE momo_${suite} TO momo_migrate`,
      '-c',
      `REVOKE TEMPORARY ON DATABASE momo_${suite} FROM PUBLIC`
    );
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
    ...beside('oncall.example.json', 'evaluation.example.json'),
    'api',
    'node',
    '--test',
    '--test-concurrency=1',
    '--test-timeout=30000',
    'apps/api/tests/apple.operator.ts',
    'apps/api/tests/operator.ts',
    'apps/api/tests/signup.operator.ts'
  );
  // The console next to the chat service. Copying the database for a restore takes the superuser.
  for (const suite of consoleSuites) {
    const url = (role, password) => `postgres://${role}:${password}@postgres/momo_${suite}`;
    compose(
      'run',
      '--no-deps',
      '--rm',
      '-T',
      '-e',
      `DATABASE_URL=${url('momo_api', 'local-api')}`,
      '-e',
      `TEST_OPERATOR_URL=${url('postgres', 'local-admin')}`,
      '-e',
      `TEST_CONSOLE_URL=${url('momo_console', 'local-console')}`,
      '-e',
      `TEST_WORKER_URL=${url('momo_worker', 'local-worker')}`,
      ...beside('oncall.example.json', 'momo.sh'),
      'api',
      'node',
      '--test',
      '--test-timeout=60000',
      `apps/admin-api/tests/${suite}.operator.ts`
    );
  }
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
