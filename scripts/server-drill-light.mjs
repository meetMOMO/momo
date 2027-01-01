// Backups and restoring on a server, without building images: momo.sh, PostgreSQL, the proxy and the programs are real, but
// the programs run from this checkout in plain Node containers. Build them first (`pnpm build`). Takes minutes, and more on a busy machine.
//   node scripts/server-drill-light.mjs [renew]      with `renew` only what replaces leaked secrets (MOMO-US-413)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { backupDrill, program, standIns } from './server-drill-backup.mjs';
import { renewDrill } from './server-drill-renew.mjs';
import { fakeDigest } from './fake-chat.mjs';
import { change, cleanUp, domain, layOut, place, step, tag, works } from './server-drill-tools.mjs';
import { root } from './workspace.mjs';

const version = tag('light');
const node = /^FROM (\S+)/m.exec(readFileSync(join(root, 'Dockerfile'), 'utf8'))[1];
const caddy = [...readFileSync(join(root, 'deploy/server/web.Dockerfile'), 'utf8').matchAll(/^FROM (\S+)$/gm)].at(
  -1
)[1];
let failed = true;
try {
  layOut();
  standIns();
  const real = execFileSync('sh', ['-c', 'command -v docker'], { encoding: 'utf8' }).trim();
  // Stands between momo.sh and Docker: an image of ours becomes this folder in a Node container.
  program(
    'docker',
    `#!/bin/sh
case "$1 $2 $3" in 'image inspect momo-server'*) exit 0 ;; esac
if [ "$1" = run ]; then
  for part; do
    shift
    case $part in
      momo-server:*) set -- "$@" -v '${root}:/momo:ro' -w /momo ${node} ;;
      *) set -- "$@" "$part" ;;
    esac
  done
fi
exec '${real}' "$@"
`
  );
  mkdirSync(join(place, 'page'));
  writeFileSync(join(place, 'page/index.html'), '<div id="root"></div>');
  // drizzle-kit brings a program for this machine, not for the container. Its own library does and records the same.
  const migrate = `import { drizzle } from 'drizzle-orm/node-postgres';
    import { migrate } from 'drizzle-orm/node-postgres/migrator';
    const db = drizzle(process.env.DATABASE_URL);
    await migrate(db, { migrationsFolder: 'drizzle' });
    await db.$$client.end();`;
  const ours = `image: ${node}\n    user: node\n    volumes: ['${root}:/momo:ro']`;
  writeFileSync(
    join(place, 'drill.yaml'),
    `services:
  migrate:
    ${ours}
    command: ['node', '--input-type=module', '-e', ${JSON.stringify(migrate)}]
  api:
    ${ours}
    working_dir: /momo
    command: ['sh', '-c', "node -e \\"import('/momo/scripts/fake-chat.mjs').then(m => m.fakeChat(4892))\\" & exec node apps/api/dist/index.js"]
  worker:
    ${ours}
    working_dir: /momo
  admin:
    ${ours}
    working_dir: /momo
    command: ['sh', '-c', "node -e \\"import('/momo/scripts/fake-group.mjs').then(m => m.fakeGroup(4894))\\" & exec node apps/admin-api/dist/index.js"]
  web:
    image: ${caddy}
    command: ['/etc/caddy/web.sh']
    volumes: ['./:/etc/caddy:ro', './page:/srv:ro', './page:/srv-admin:ro']
`
  );
  cpSync(join(place, '.env.example'), join(place, '.env'));
  for (const [name, value] of Object.entries({
    MOMO_DOMAIN: domain,
    MOMO_REPLY_BASE_URL: 'http://127.0.0.1:4892/v1',
    MOMO_REPLY_API_KEY: 'stand-in-key',
    MOMO_REPLY_MODEL: 'stand-in',
    MOMO_SAFETY_BASE_URL: 'http://127.0.0.1:4892',
    MOMO_SAFETY_MODEL: 'stand-in',
    MOMO_OLLAMA_DIGEST: fakeDigest,
    MOMO_INTENT_MODEL: '',
    MOMO_RECALL_MODEL: '',
    MOMO_EXTRACT_MODEL: ''
  }))
    change(name, value);
  works('secrets');
  step('部署');
  assert.match(works('deploy', version).stdout, /正在运行/);
  if (process.argv[2] !== 'renew') await backupDrill({ version });
  await renewDrill({ version });
  failed = false;
  console.log('通过');
} finally {
  cleanUp(failed);
}
