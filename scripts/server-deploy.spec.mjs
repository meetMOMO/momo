import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { daysAgo, sealed, server } from './server-stand-in.mjs';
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

// A server that v1 runs on, after v0. Docker here knows which images there are, writes down what it is told, and fails at
// the words in `broken`. A container keeps the password it was made with: `made` is that of the database's own, `database`
// the one in force, and `api` the one the program signs in with. `key` is what the database was told about the console's.
function deployed(t) {
  const it = server(t, {
    MOMO_DOMAIN: 'momo.example',
    MOMO_ADMIN_ONCALL_KEY: 'e'.repeat(64),
    ...Object.fromEntries(
      ['ADMIN', 'MIGRATE', 'API', 'WORKER', 'CONSOLE'].map(role => [`MOMO_DB_${role}_PASSWORD`, 'f'.repeat(32)])
    )
  });
  const at = name => join(it.place, name);
  const write = (name, ...lines) => writeFileSync(at(name), lines.map(line => `${line}\n`).join(''));
  const lines = name => readFileSync(at(name), 'utf8').split('\n').filter(Boolean);
  renameSync(at('bin/docker'), at('docker.behind'));
  it.program(
    'docker',
    `cd '${it.place}'
echo "$MOMO_VERSION $*" >>asked
case "$MOMO_VERSION $*" in *"$(cat broken)"*) exit 1 ;; esac
case "$*" in
  'info --format '*) echo '${it.place}/far' ;;
  'image inspect '*) grep -qx "$3" images ;;
  'image rm '*)
    shift 2
    for name; do
      if grep -qx "$name" images; then echo "Untagged: $name"; else code=1; fi
      grep -vx "$name" images >left
      mv left images
    done
    exit "\${code:-0}" ;;
  *to_regclass*) echo t ;;
  *'from drizzle.'*) echo 32 ;;
  'compose up '*' postgres') grep ^MOMO_DB_API_PASSWORD= .env >made ;;
  'compose exec -T postgres psql '*' -d momo -f -' | *' -1 -f -') cat >/dev/null; cat made >database ;;
  'compose exec -T postgres psql '*' -d momo') cat >key ;;
  'compose up '*' api '*) grep ^MOMO_DB_API_PASSWORD= .env >api; cmp -s api database ;;
  *) cd - >/dev/null; exec '${it.place}/docker.behind' "$@" ;;
esac
`
  );
  write('images', ...['v0', 'v1', 'v2', 'v3'].flatMap(name => [`momo-server:${name}`, `momo-server-web:${name}`]));
  write('state/previous', 'v0');
  write('state/history', '2026-12-30T00:00:00Z deploy v0', '2026-12-31T00:00:00Z deploy v1');
  write('asked');
  write('broken', 'nothing');
  const change = (name, word) =>
    write('.env', ...lines('.env').map(line => (line.startsWith(`${name}=`) ? `${name}=${word}` : line)));
  for (const name of ['made', 'database', 'api']) write(name, `MOMO_DB_API_PASSWORD=${'f'.repeat(32)}`);
  // How many gigabytes are left in this folder, and where Docker keeps its things.
  const free = (here, docker = here) =>
    it.program(
      'df',
      `echo header\ncase $2 in */far) echo 'x 9 9 ${docker * 1024 * 1024} 9% /' ;; *) echo 'x 9 9 ${here * 1024 * 1024} 9% /' ;; esac\n`
    );
  free(100);
  return { ...it, write, lines, change, free, saved: name => lines(`state/${name}`)[0] };
}

test('402.4 · 部署成功以后，只留现在的和上一个版本的镜像；没有部署过的不动，部署失败时一个都不清', t => {
  const { run, write, lines, saved } = deployed(t);
  const versions = () => lines('images').map(name => name.replace('momo-server', ''));
  write('broken', 'v2 compose up -d --wait --wait-timeout 180');
  assert.match(run('deploy', 'v2').stderr, /已经回到 v1/);
  assert.equal(versions().length, 8);
  write('broken', 'nothing');
  const { status, output } = run('deploy', 'v2');
  assert.equal(status, 0, output);
  assert.match(output, /已清掉更早版本的镜像：v0\n/);
  assert.deepEqual([saved('current'), saved('previous')], ['v2', 'v1']);
  const kept = [':v1', '-web:v1', ':v2', '-web:v2', ':v3', '-web:v3'];
  assert.deepEqual(versions(), kept);
  // Once more for new settings, and back and forth. The images of v0 are gone by now, which is no trouble.
  assert.doesNotMatch(run('deploy', 'v2').output, /已清掉/);
  assert.equal(run('rollback').status, 0);
  assert.equal(run('deploy', 'v1').status, 0);
  assert.deepEqual(versions(), kept);
  assert.ok(!lines('asked').some(line => /image rm.* -f|prune/.test(line)));
});

test('402.5 · 磁盘剩得太少时不部署新版本，说明怎么清，程序、数据库和备份都不动；正在运行的版本照样能再部署', t => {
  const { place, free, run, lines, list, saved } = deployed(t);
  for (const [here, docker] of [
    [4.9, 100],
    [100, 4.9]
  ]) {
    free(here, docker);
    const { status, stderr } = run('deploy', 'v2');
    assert.equal(status, 1);
    assert.match(stderr, /没有部署[\s\S]*磁盘只剩 4 GB，至少要有 5 GB[\s\S]*docker image rm[\s\S]*backups/);
  }
  assert.ok(
    !lines('asked').some(line => /compose (?:up|exec|run .*migrate)/.test(line)),
    readFileSync(join(place, 'asked'), 'utf8')
  );
  assert.deepEqual([saved('current'), list('backups')], ['v1', []]);
  const again = run('deploy', 'v1');
  assert.equal(again.status, 0, again.output);
  assert.match(again.stdout, /注意：磁盘只剩 4 GB/);
  assert.doesNotMatch(again.output, /没有部署/);
  free(6);
  const { status, output } = run('deploy', 'v2');
  assert.equal(status, 0, output);
  assert.doesNotMatch(output, /磁盘/);
});

test('402.5 · 换了数据库口令，新版本启动以前失败时，正在运行的版本用的口令不变；启动前和回退前才一起换', t => {
  const { run, write, lines } = deployed(t);
  const kinds = {
    'only for the migration': / -v later=1 -f -$/,
    backup: / pg_dump /,
    migration: / -T migrate$/,
    'every password': / -1 -f -$/,
    start: / up .* api /
  };
  // What is done to the database and the programs, in order.
  const steps = (...args) => {
    write('asked');
    const result = run(...args);
    const names = lines('asked').map(line => Object.keys(kinds).find(name => kinds[name].test(line)));
    return { ...result, steps: names.filter(Boolean) };
  };
  const all = Object.keys(kinds);
  for (const [words, reached] of [
    ['pg_dump', 2],
    ['-T migrate', 3],
    ['-1 -f -', 4]
  ]) {
    write('broken', words);
    const failed = steps('deploy', 'v2');
    assert.match(failed.stderr, /仍在运行 v1/, words);
    assert.deepEqual([failed.status, failed.steps], [1, all.slice(0, reached)], words);
  }
  write('broken', 'nothing');
  assert.deepEqual(steps('deploy', 'v2').steps, all);
  assert.deepEqual(steps('rollback').steps, ['every password', 'start']);
  // The first round leaves the programs out that are running.
  const [, first, rest] = /^([^]*?)\n\\if :\{\?later\}\n\\else\n([^]*?)\n\\endif\n/.exec(read('roles.sql'));
  const named = text => [...text.matchAll(/^ALTER ROLE (\w+) PASSWORD/gm)].map(match => match[1]);
  assert.deepEqual([named(first), named(rest)], [['momo_migrate'], ['momo_api', 'momo_worker', 'momo_console']]);
});

test('402.4 · 改了口令和密钥以后部署被拒绝，或者没做完又改回去，再回退或恢复，程序和数据库用的还是同一份', t => {
  const old = 'f'.repeat(32);
  const fresh = '0'.repeat(32);
  const world = () => {
    const it = deployed(t);
    it.change('MOMO_DB_API_PASSWORD', fresh);
    it.change('MOMO_ADMIN_ONCALL_KEY', fresh);
    return { ...it, both: () => ['api', 'database'].map(name => it.lines(name)[0].split('=')[1]) };
  };

  const short = world();
  short.free(4);
  assert.equal(short.run('deploy', 'v2').status, 1);
  assert.deepEqual(short.both(), [old, old]);
  const back = short.run('rollback');
  assert.equal(back.status, 0, back.output);
  assert.deepEqual([short.saved('current'), ...short.both()], ['v0', fresh, fresh]);
  // Without it the console could no longer tell anyone about a crisis.
  assert.ok(short.lines('key')[0].includes(fresh));

  const undone = world();
  undone.write('broken', '-T migrate');
  assert.match(undone.run('deploy', 'v2').stderr, /仍在运行 v1/);
  undone.change('MOMO_DB_API_PASSWORD', old);
  // The one before does not start either, and the current one has to get in again.
  undone.write('broken', 'v0 compose up -d --wait --wait-timeout 180');
  assert.match(undone.run('rollback').stderr, /没有回退，仍在运行 v1/);
  assert.deepEqual(undone.both(), [old, old]);

  const restored = world();
  const name = daysAgo(1);
  writeFileSync(join(restored.place, 'backups', name), sealed(restored.key, 'a dump'));
  const { status, output } = restored.run('restore', name);
  assert.equal(status, 0, output);
  assert.deepEqual(restored.both(), [fresh, fresh]);
});
