import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { root } from './workspace.mjs';

// MOMO-US-402, the parts that need no Docker. `pnpm test:server` deploys for real.
const folder = join(root, 'deploy/server');
const read = name => readFileSync(join(folder, name), 'utf8');
const names = [...read('.env.example').matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map(match => match[1]);
// The names one service of compose.yaml is given.
function given(service) {
  const [, block] = new RegExp(`\\n  ${service}:\\n([\\s\\S]*?)(?=\\n  [a-z]+:\\n|\\n[a-z]+:\\n)`).exec(
    read('compose.yaml')
  );
  return new Set([...block.matchAll(/\$\{([A-Z0-9_]+)/g)].map(match => match[1]));
}

test('402.1 · 模板里的每个设置都交到该用它的程序，密钥只给聊天接口', () => {
  // Read by momo.sh and by Docker Compose itself.
  const deployment = new Set(['MOMO_BACKUP_KEY', 'COMPOSE_PROFILES']);
  const owners = { postgres: /^MOMO_DB_/, web: /^MOMO_DOMAIN$/, worker: /^MOMO_EXTRACT_/ };
  for (const name of names) {
    if (deployment.has(name)) continue;
    const [service] = Object.entries(owners).find(([, pattern]) => pattern.test(name)) ?? ['api'];
    assert.ok(given(service).has(name), `${name} → ${service}`);
  }
  for (const service of ['postgres', 'migrate', 'worker', 'web'])
    for (const name of given(service))
      assert.doesNotMatch(name, /API_KEY|SESSION_KEY|BACKUP_KEY/, `${service}: ${name}`);
  assert.ok(!given('api').has('MOMO_DB_ADMIN_PASSWORD'));
});

test('411.3 · 试听录音放在部署目录里，不进仓库', () => {
  assert.match(read('compose.yaml'), /MOMO_VOICE_SAMPLES: \/samples\n/);
  assert.match(read('compose.yaml'), /volumes: \['\.\/samples:\/samples'\]/);
  assert.match(read('.gitignore'), /^samples\/$/m);
});

test('402 · 命令脚本里的变量名不会和后面的中文连在一起', () => {
  // In a UTF-8 locale Bash takes the first bytes of the next character for part of the name.
  assert.deepEqual(read('momo.sh').match(/\$(?:[A-Za-z_]\w*|\d)\P{ASCII}/gu), null);
});

test('402.1 · 生成口令只补空着的，不改已填的，也不打印', t => {
  const place = mkdtempSync(join(tmpdir(), 'momo-secrets-'));
  t.after(() => rmSync(place, { recursive: true, force: true }));
  cpSync(join(folder, 'momo.sh'), join(place, 'momo.sh'));
  const run = () => spawnSync('./momo.sh', ['secrets'], { cwd: place, encoding: 'utf8' });
  assert.match(run().stderr, /还没有 \.env/);
  const kept =
    'MOMO_REPLY_API_KEY=a b\\n"$HOME" #1\nMOMO_DB_API_PASSWORD=already-chosen-1234\n# 注释\n\nMOMO_VOICE=Chinese (Mandarin)_Warm';
  writeFileSync(join(place, '.env'), `MOMO_SESSION_KEY=\n${kept}\nMOMO_BACKUP_KEY=`);
  const { status, stdout, stderr } = run();
  assert.equal(status, 0, stderr);
  const after = readFileSync(join(place, '.env'), 'utf8');
  assert.ok(after.includes(kept), after);
  const made = [...after.matchAll(/^(MOMO_\w+)=([0-9a-f]{64})$/gm)];
  assert.deepEqual(made.map(match => match[1]).sort(), [
    'MOMO_BACKUP_KEY',
    'MOMO_DB_ADMIN_PASSWORD',
    'MOMO_DB_MIGRATE_PASSWORD',
    'MOMO_DB_WORKER_PASSWORD',
    'MOMO_SESSION_KEY'
  ]);
  assert.equal(new Set(made.map(match => match[2])).size, 5);
  for (const [, , value] of made) assert.ok(!(stdout + stderr).includes(value));
  assert.match(stdout, /MOMO_BACKUP_KEY 另存一份/);
  assert.equal(statSync(join(place, '.env')).mode & 0o777, 0o600);
  assert.equal(run().status, 1);
  assert.equal(readFileSync(join(place, '.env'), 'utf8'), after);
});
