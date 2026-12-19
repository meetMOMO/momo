import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { root } from './workspace.mjs';
const channel = process.argv[2] ?? 'text';
if (!['text', 'greeting', 'speech'].includes(channel)) throw new Error('invalid channel');
const project = 'momo-restore-' + randomUUID();
const run = (args, opts = {}) =>
  execFileSync('docker', ['compose', '-p', project, ...args], { cwd: root, stdio: 'inherit', ...opts });
const pg = (...args) => run(['exec', '-T', 'postgres', ...args]);
const target = 'momo_restore_drill';
const test = (phase, db = 'momo', input) =>
  run(
    [
      'run',
      '--no-deps',
      '--rm',
      '-T',
      '-e',
      `DATABASE_URL=postgres://momo_api:local-api@postgres/${db}`,
      '-e',
      `TEST_WORKER_URL=postgres://momo_worker:local-worker@postgres/${db}`,
      '-e',
      `DRILL_CHANNEL=${channel}`,
      ...(['close', 'replay'].includes(phase)
        ? ['-e', `TEST_RESTORE_URL=postgres://postgres:local-admin@postgres/${target}`]
        : []),
      'api',
      'node',
      'apps/api/tests/restore-drill.ts',
      phase
    ],
    { input, stdio: ['pipe', ['seed', 'change'].includes(phase) ? 'pipe' : 'inherit', 'inherit'] }
  );
const read = statement =>
  JSON.parse(
    run(['exec', '-T', 'postgres', 'psql', '-XAt', '-U', 'postgres', '-d', 'momo', '-c', statement], {
      stdio: ['ignore', 'pipe', 'inherit'],
      encoding: 'utf8'
    })
  );
try {
  run(['up', '-d', '--wait', 'postgres', 'mock', ...(channel === 'speech' ? ['speech'] : [])]);
  run(['run', '--no-deps', '--rm', 'migrate']);
  const sessions = JSON.parse(test('seed'));
  pg('pg_dump', '-U', 'postgres', '-Fc', '-d', 'momo', '-f', '/tmp/before.dump');
  const receipts = JSON.parse(test('change'));
  // The split inputs are read from the live origin, outside of the restored DB and its archive.
  const head = read("select json_build_object('seq',seq,'digest',digest) from recovery.head");
  const journal = read('select json_agg(j order by seq) from recovery.journal j');
  // Take the origin offline before using the separately captured head and journal.
  pg('psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', 'alter database momo allow_connections false');
  pg('createdb', '-U', 'postgres', target);
  pg('psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', `revoke connect on database ${target} from public`);
  pg('pg_restore', '-U', 'postgres', '--exit-on-error', '--single-transaction', '-d', target, '/tmp/before.dump');
  test('replay', target, JSON.stringify({ head, journal }));
  pg(
    'psql',
    '-U',
    'postgres',
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    `grant connect on database ${target} to momo_api,momo_worker`
  );
  test('check', target, JSON.stringify(sessions));
  run([
    'run',
    '--no-deps',
    '--rm',
    '-T',
    '-e',
    `DATABASE_URL=postgres://momo_api:local-api@postgres/${target}`,
    '-e',
    `TEST_WORKER_URL=postgres://momo_worker:local-worker@postgres/${target}`,
    'api',
    'node',
    '--test',
    // Bound concurrent test files sharing one Postgres. In-test races still run in parallel.
    '--test-concurrency=2',
    '--test-timeout=30000',
    ...['memory', 'conversation', 'routing', 'beta'].map(group => `apps/api/tests/${group}.integration.ts`)
  ]);
  // Dispose of this project's only archive after the last verification. Other environments require their own evidence.
  const inventory = run(['exec', '-T', 'postgres', 'sha256sum', '/tmp/before.dump'], {
    stdio: ['ignore', 'pipe', 'inherit'],
    encoding: 'utf8'
  });
  pg('rm', '/tmp/before.dump');
  pg('test', '!', '-e', '/tmp/before.dump');
  const digest = createHash('sha256').update(inventory).digest('hex');
  test('close', target, JSON.stringify({ head, digest, receipts }));
} finally {
  run(['--profile', 'speech', 'down', '-v']);
}
