import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { root } from './workspace.mjs';
const project = 'ember-restore-' + randomUUID();
const run = (args, opts = {}) =>
  execFileSync('docker', ['compose', '-p', project, ...args], { cwd: root, stdio: 'inherit', ...opts });
const pg = (...args) => run(['exec', '-T', 'postgres', ...args]);
const target = 'ember_restore_drill';
const test = (phase, db = 'ember', input) =>
  run(
    [
      'run',
      '--no-deps',
      '--rm',
      '-T',
      '-e',
      `DATABASE_URL=postgres://ember_api:local-api@postgres/${db}`,
      '-e',
      `TEST_WORKER_URL=postgres://ember_worker:local-worker@postgres/${db}`,
      ...(input ? ['-e', `TEST_RESTORE_URL=postgres://postgres:local-admin@postgres/${target}`] : []),
      'api',
      'node',
      'apps/api/tests/restore-drill.mjs',
      phase
    ],
    { input, stdio: ['pipe', 'inherit', 'inherit'] }
  );
const read = statement =>
  JSON.parse(
    run(['exec', '-T', 'postgres', 'psql', '-XAt', '-U', 'postgres', '-d', 'ember', '-c', statement], {
      stdio: ['ignore', 'pipe', 'inherit'],
      encoding: 'utf8'
    })
  );
try {
  run(['up', '-d', '--wait', 'postgres', 'mock']);
  run(['run', '--no-deps', '--rm', 'migrate']);
  test('seed');
  pg('pg_dump', '-U', 'postgres', '-Fc', '-d', 'ember', '-f', '/tmp/before.dump');
  test('change');
  // The split inputs are read from the live origin, outside of the restored DB and its archive.
  const head = read("select json_build_object('seq',seq,'digest',digest) from recovery.head");
  const journal = read('select json_agg(j order by seq) from recovery.journal j');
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
    `grant connect on database ${target} to ember_api,ember_worker`
  );
  test('check', target);
} finally {
  run(['down', '-v']);
}
