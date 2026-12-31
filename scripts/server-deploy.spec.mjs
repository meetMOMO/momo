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
  const deployment = new Set([
    'MOMO_BACKUP_KEY',
    'MOMO_BACKUP_KEY_OLD',
    'MOMO_OFFSITE',
    'MOMO_BACKUP_DAYS',
    'COMPOSE_PROFILES'
  ]);
  const owners = {
    postgres: /^MOMO_DB_/,
    web: /^MOMO_(?:DOMAIN|ADMIN_DOMAIN|ADMIN_ALLOW)$/,
    admin: /^MOMO_ADMIN_/,
    worker: /^MOMO_EXTRACT_/
  };
  for (const name of names) {
    if (deployment.has(name)) continue;
    const [service] = Object.entries(owners).find(([, pattern]) => pattern.test(name)) ?? ['api'];
    assert.ok(given(service).has(name), `${name} → ${service}`);
  }
  for (const service of ['postgres', 'migrate', 'worker', 'admin', 'web'])
    for (const name of given(service))
      assert.doesNotMatch(name, /API_KEY|SESSION_KEY|BACKUP_KEY|PRIVATE_KEY/, `${service}: ${name}`);
  assert.ok(!given('api').has('MOMO_DB_ADMIN_PASSWORD'));
  // Both ends of the notice need the key, and the page's address goes into it (MOMO-US-504).
  assert.ok(given('api').has('MOMO_ADMIN_ONCALL_KEY') && given('admin').has('MOMO_ADMIN_DOMAIN'));
  assert.deepEqual(
    [...given('admin')].filter(name => name.startsWith('MOMO_DB_')),
    ['MOMO_DB_CONSOLE_PASSWORD']
  );
});

test('412.1、412.3 · 只有后台拿到值班群的地址；它看得到聊天服务、后台任务、网页和备份留下的状态', () => {
  const [, block] = /\n {2}admin:\n([\s\S]*?)\n {2}# Our own Qwen/.exec(read('compose.yaml'));
  assert.match(block, /MOMO_ADMIN_WATCH_CHAT: http:\/\/api:3000\n/);
  assert.match(block, /MOMO_ADMIN_WATCH_WORKER: http:\/\/worker:3000\n/);
  assert.match(block, /MOMO_ADMIN_WATCH_WEB: http:\/\/web:8080\n/);
  assert.match(read('Caddyfile'), /^http:\/\/:8080 \{\n\trespond 200\n\}/m);
  assert.match(block, /MOMO_EVIDENCE: \/evidence\n/);
  assert.match(block, /'\.\/evidence:\/evidence:ro'/);
  for (const service of ['postgres', 'migrate', 'api', 'worker', 'web'])
    assert.ok(!given(service).has('MOMO_ADMIN_NOTIFY_URL'), service);
});

test('411.3 · 试听录音放在部署目录里，不进仓库', () => {
  assert.match(read('compose.yaml'), /MOMO_VOICE_SAMPLES: \/samples\n/);
  assert.match(read('compose.yaml'), /volumes: \['\.\/samples:\/samples'[,\]]/);
  assert.match(read('.gitignore'), /^samples\/$/m);
});

test('504.1 · 值班表模板填好真名才能用，后台代理只放行 /api，先看来源', async () => {
  const { parsePlan } = await import('../packages/admission/dist/index.js');
  const template = read('oncall.example.json');
  assert.equal(parsePlan(JSON.parse(template)), undefined);
  let person = 0;
  assert.ok(parsePlan(JSON.parse(template.replaceAll('待定', () => `真名${++person}`))));
  assert.match(read('.gitignore'), /^duty\/$/m);
  assert.match(read('.gitignore'), /^evidence\/$/m);
  const site = read('console-path.caddy');
  assert.deepEqual([...site.matchAll(/^\t\thandle (\S+) \{/gm)].map(match => match[1]).sort(), [
    '/api/*',
    '/assets/*',
    '/momo.svg'
  ]);
  // Whoever may not open the console is turned away before anything else in the route.
  assert.match(site, /\n\troute \{\n(?:\t\t#.*\n)*\t\trespond @elsewhere "Forbidden" 403\n/);
  assert.equal(site.match(/reverse_proxy/g).length, 1);
  for (const name of ['Caddyfile', 'console-site.caddy', 'console-none.caddy'])
    assert.doesNotMatch(read(name), /admin:3000/);
});

test('402 · 命令脚本里的变量名不会和后面的中文连在一起', () => {
  // In a UTF-8 locale Bash takes the first bytes of the next character for part of the name.
  for (const name of ['momo.sh', 'backup.sh', 'renew.sh'])
    assert.deepEqual(read(name).match(/\$(?:[A-Za-z_]\w*|\d)\P{ASCII}/gu), null, name);
});

test('402.6 · 命令脚本里，管道后面的程序都把输入读到最后', () => {
  // With pipefail one that leaves early makes the program before it fail, as soon as there is more than a pipe holds.
  const early = /(?<!\|)\|\s*(?:head\b|grep -\w*[qm]|(?:dc|docker) [^|]*pg_restore -l(?!.*\bcat\b))/g;
  for (const name of ['momo.sh', 'backup.sh', 'renew.sh']) assert.deepEqual(read(name).match(early), null, name);
});

test('402.1 · 生成口令只补空着的，不改已填的，也不打印', t => {
  const place = mkdtempSync(join(tmpdir(), 'momo-secrets-'));
  t.after(() => rmSync(place, { recursive: true, force: true }));
  for (const name of ['momo.sh', 'backup.sh', 'renew.sh']) cpSync(join(folder, name), join(place, name));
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
    'MOMO_ADMIN_ONCALL_KEY',
    'MOMO_BACKUP_KEY',
    'MOMO_DB_ADMIN_PASSWORD',
    'MOMO_DB_CONSOLE_PASSWORD',
    'MOMO_DB_MIGRATE_PASSWORD',
    'MOMO_DB_WORKER_PASSWORD',
    'MOMO_PROVIDER_KEY',
    'MOMO_SESSION_KEY'
  ]);
  assert.equal(new Set(made.map(match => match[2])).size, 8);
  for (const [, , value] of made) assert.ok(!(stdout + stderr).includes(value));
  assert.match(stdout, /MOMO_BACKUP_KEY 另存一份/);
  assert.equal(statSync(join(place, '.env')).mode & 0o777, 0o600);
  assert.equal(run().status, 1);
  assert.equal(readFileSync(join(place, '.env'), 'utf8'), after);
});
