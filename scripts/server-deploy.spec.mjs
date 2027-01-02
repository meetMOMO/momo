import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fakeGroup } from './fake-group.mjs';
import { fileDigests, sendFiles } from './server-files.mjs';
import { daysAgo, opened, sealed, server } from './server-stand-in.mjs';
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
// the words in `broken`. A container keeps the passwords it was made with: `made` are those of the database's own,
// `database` the ones in force, and `programs` the ones the programs sign in with. Nobody gets in with another, and like
// drizzle-kit the migration does not say why. `key` is what the database was told about the console's. Without a key for
// logins the chat service says so and does not start.
function deployed(t) {
  const it = server(t, { MOMO_SESSION_KEY: 'd'.repeat(64) });
  const at = name => join(it.place, name);
  const write = (name, ...lines) => writeFileSync(at(name), lines.map(line => `${line}\n`).join(''));
  const lines = name => readFileSync(at(name), 'utf8').split('\n').filter(Boolean);
  renameSync(at('bin/docker'), at('docker.behind'));
  it.program(
    'docker',
    `cd '${it.place}'
echo "$MOMO_VERSION $*" >>asked
fits() { [ "$(grep "$1" .env)" = "$(grep "$1" database)" ]; }
case "$MOMO_VERSION $*" in *"$(cat broken)"*) echo 'what Docker says' >&2; exit 1 ;; esac
case "$*" in
  'info --format '*) echo '${it.place}/far' ;;
  'image inspect --format '*) cat label 2>/dev/null || echo ;;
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
  'compose up '*' postgres') grep ^MOMO_DB_ .env >made ;;
  *' -v later=1 -f -') cat >/dev/null; { grep _MIGRATE_ made; grep -v _MIGRATE_ database; } >left; mv left database ;;
  *' -1 -f -') cat >/dev/null; cat made >database ;;
  'compose exec -T postgres psql '*' -d momo')
    cat >told
    if grep -q set_service_key told; then mv told key; else cd - >/dev/null; exec '${it.place}/docker.behind' "$@" <'${it.place}/told'; fi ;;
  'compose run '*' migrate'*) fits _MIGRATE_ || exit 1; cd - >/dev/null; exec '${it.place}/docker.behind' "$@" ;;
  *' api node --input-type=module '*) grep -q '^MOMO_SESSION_KEY=.' .env || echo '- 缺 MOMO_SESSION_KEY（登录签名密钥）' ;;
  'compose up '*' api '*)
    grep ^MOMO_DB_ .env >programs
    cp .env answers/running
    grep -q '^MOMO_SESSION_KEY=.' .env && fits _API_ && fits _WORKER_ && fits _CONSOLE_ ;;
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
  const passwords = ['MIGRATE', 'API', 'WORKER', 'CONSOLE'].map(role => `MOMO_DB_${role}_PASSWORD`);
  for (const name of ['made', 'database', 'programs'])
    write(name, ...lines('.env').filter(line => /^MOMO_DB_/.test(line)));
  const changeAll = word => passwords.forEach(name => change(name, word));
  // The passwords that the programs have and those in force, each only once.
  const both = () => {
    const words = name =>
      new Set(
        lines(name)
          .filter(line => !/_ADMIN_/.test(line))
          .map(line => line.split('=')[1])
      );
    return ['programs', 'database'].map(name => [...words(name)].join());
  };
  // How many gigabytes are left in this folder, and where Docker keeps its things.
  const free = (here, docker = here) =>
    it.program(
      'df',
      `echo header\ncase $2 in */far) echo '${docker === here ? 'x' : 'y'} 9 9 ${docker * 1024 * 1024} 9% /' ;; *) echo 'x 9 9 ${here * 1024 * 1024} 9% /' ;; esac\n`
    );
  free(100);
  return { ...it, write, lines, change, changeAll, both, free, saved: name => lines(`state/${name}`)[0] };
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

test('402.6、412.3 · 用 root 来帮忙部署，后台照样看着每日备份，也不请人再开一个定时', t => {
  const { place, run, program } = deployed(t);
  assert.equal(run('backup', 'auto', '03:30').status, 0);
  // A crontab shows only to the account it belongs to.
  rmSync(join(place, 'crontab'));
  program('id', `case $1 in -un) echo root ;; *) exec /usr/bin/id "$@" ;; esac\n`);
  const { status, output } = run('deploy', 'v2');
  assert.equal(status, 0, output);
  assert.doesNotMatch(output, /每日备份没有打开/);
  assert.equal(JSON.parse(readFileSync(join(place, 'evidence/backup.json'), 'utf8')).daily, true);
});

test('402 · 别人的账号用不了这些命令时，写明要用哪个账号，什么都不改', t => {
  const { place, run, program } = deployed(t);
  // Only the owner of a file and root may change its mode. Here the folder belongs to whoever runs the tests.
  program(
    'chmod',
    `case "$*" in '600 .env') echo 'chmod: .env: Operation not permitted' >&2; exit 1 ;; *) exec /bin/chmod "$@" ;; esac\n`
  );
  const owner = spawnSync('id', ['-un'], { encoding: 'utf8' }).stdout.trim();
  for (const command of [['deploy', 'v2'], ['backup', 'auto', '04:00'], ['status']]) {
    const { status, output } = run(...command);
    assert.equal(status, 1, command.join(' '));
    assert.equal(
      output,
      `这个账号用不了这里的命令，什么都没有改。.env 是账号 ${owner} 的，用那个账号或者 root 登录再运行。\n`
    );
  }
  assert.ok(!existsSync(join(place, 'crontab')));
});

test('402 · 部署文件和镜像要的不是同一份就不部署，写明是哪几个、怎么再传；正在运行的版本只提醒，镜像里没有记的也只提醒', t => {
  const { place, run, write, lines, saved } = deployed(t);
  const digests = () =>
    spawnSync('sha256sum', ['momo.sh', 'backup.sh', 'renew.sh', 'roles.sql'], { cwd: place, encoding: 'utf8' }).stdout;
  const label = digests();
  writeFileSync(join(place, 'label'), label);
  const same = run('deploy', 'v2');
  assert.equal(same.status, 0, same.output);
  assert.doesNotMatch(same.output, /部署文件/);

  appendFileSync(join(place, 'renew.sh'), '# of another version\n');
  rmSync(join(place, 'roles.sql'));
  write('asked');
  const other = run('deploy', 'v3');
  assert.equal(other.status, 1);
  assert.match(other.stderr, /^没有部署，程序没有变。服务器上的部署文件和 v3 要的不是同一份/);
  assert.match(other.stderr, /不一样的有：renew\.sh roles\.sql\n/);
  assert.ok(
    other.stderr.includes(`\ngit archive v3:deploy/server | ssh <服务器> 'tar -xf - -C ${realpathSync(place)}'\n`)
  );
  assert.ok(!lines('asked').some(line => / compose /.test(line)), lines('asked').join('\n'));
  assert.equal(saved('current'), 'v2');

  // What runs brings nothing new, and it is how a changed .env gets in after a rollback.
  write('roles.sql');
  const again = run('deploy', 'v2');
  assert.equal(again.status, 0, again.output);
  assert.match(again.stdout, /注意：服务器上的部署文件和 v2 要的不是同一份[^\n]*不一样的有：renew\.sh\n/);

  // Built before the label, or by hand.
  rmSync(join(place, 'label'));
  const unknown = run('deploy', 'v3');
  assert.equal(unknown.status, 0, unknown.output);
  assert.match(unknown.stdout, /注意：v3 的镜像没有记下要配哪一份部署文件，所以没有核对。\n/);
});

test('402 · 镜像里记的是提交过的那一份部署文件，和清单里那条命令传过去的一样', t => {
  const place = mkdtempSync(join(tmpdir(), 'momo-files-'));
  t.after(() => rmSync(place, { recursive: true, force: true }));
  const archive = spawnSync('git', ['archive', 'HEAD:deploy/server'], { cwd: root, maxBuffer: 1 << 26 });
  assert.equal(spawnSync('tar', ['-xf', '-', '-C', place], { input: archive.stdout }).status, 0);
  const { status, stdout } = spawnSync('sha256sum', ['-c', '-'], {
    cwd: place,
    input: `${fileDigests()}\n`,
    encoding: 'utf8'
  });
  assert.equal(status, 0, stdout);
  // Only what the commands read. Whoever renamed the template to `.env`, or copied without the hidden files, has all of it.
  assert.deepEqual(
    stdout.trim().split('\n'),
    ['backup.sh', 'compose.voice.yaml', 'compose.yaml', 'momo.sh', 'renew.sh', 'roles.sql'].map(name => `${name}: OK`)
  );
  assert.ok(readFileSync(join(root, 'docs/first-invitations.md'), 'utf8').includes(`\n${sendFiles()}\n`));
});

test('412.10 · status 写明这个目录和 Docker 用的磁盘各剩多少，是同一块只写一次；哪一块快满了都说明怎么清', t => {
  const { free, run } = deployed(t);
  const told = () => run('status').stdout;
  free(93.5);
  assert.match(told(), /^磁盘剩余：93 GB\n(?!注意：磁盘)/m);
  free(100, 20);
  assert.match(told(), /^磁盘剩余：这个目录 100 GB，Docker 用的那块 20 GB\n(?!注意：磁盘)/m);
  free(100, 4.9);
  assert.match(
    told(),
    /^磁盘剩余：这个目录 100 GB，Docker 用的那块 4 GB\n注意：磁盘只剩 4 GB，至少要有 5 GB.*\n.*docker image rm/m
  );
});

test('402、412.7 · 聊天页和后台的网址都查，证书过期写明是证书，部署以后和 status 都看得到；里面都正常也不算通过', t => {
  const { run, program, answer } = deployed(t);
  // The first certificate may take a minute. Here nobody waits for it.
  program('sleep', '');
  const answers = (name, code) => program('curl', `case "$*" in *'https://${name}:'*) exit ${code} ;; esac\n`);
  const well = run('status');
  assert.equal(well.status, 0, well.output);
  assert.match(well.stdout, /网页：https:\/\/momo\.example\n就绪检查：通过\n$/);
  for (const [name, code] of [
    ['momo.example', 60],
    ['admin.momo.example', 51]
  ]) {
    answers(name, code);
    const said = `注意：https://${name} 的证书过期或不对，`;
    const deploy = run('deploy', 'v1');
    assert.equal(deploy.status, 0, deploy.output);
    const status = run('status');
    assert.equal(status.status, 1, name);
    assert.match(status.stdout, /\n就绪检查：没有通过\n$/);
    for (const { stdout } of [deploy, status]) {
      assert.ok(stdout.includes(said), stdout);
      assert.equal(stdout.match(/^注意：https/gm).length, 1, stdout);
      assert.doesNotMatch(stdout, /还打不开/);
      assert.equal(stdout.includes('网页：https://momo.example\n'), name !== 'momo.example');
    }
  }
  // Nobody there is another matter.
  answers('momo.example', 7);
  assert.match(run('status').stdout, /https:\/\/momo\.example 还打不开[^\n]*\n就绪检查：没有通过\n$/);
  // Behind a good certificate something else may answer, or the page is broken. A redirect is what the console says.
  program('curl', `case "$*" in *'https://momo.example:'*) printf 502 ;; *) printf 302 ;; esac\n`);
  const broken = run('status');
  assert.equal(broken.status, 1);
  assert.match(
    broken.stdout,
    /注意：https:\/\/momo\.example 有回答，但是回答的是错误 502，[^\n]*\n就绪检查：没有通过\n$/
  );
  // Somebody set a proxy in the shell, to pull images. This machine is asked without it.
  program('curl', `case "$*" in *'--noproxy *'*) ;; *) exit 5 ;; esac\n`);
  assert.equal(run('status').status, 0);
  // One name for both is asked once.
  answer('console', 'momo.example');
  answers('momo.example', 60);
  assert.equal(run('status').stdout.match(/证书过期或不对/g).length, 1);
});

test('402.4 · 回到后台还不在 /admin/ 下面的旧版本，聊天照常就算通过，不去问后台的网址，也不说它打不开是域名的问题', t => {
  const { place, run, write, lines, program } = deployed(t);
  write('.env', ...lines('.env'), 'MOMO_ADMIN_DOMAIN=admin.momo.example');
  write('broken', 'test -f /etc/caddy/console-path.caddy');
  program('sleep', `echo x >>'${place}/slept'\n`);
  // The proxy of that version does not know the name.
  program('curl', `case "$*" in *'https://admin.momo.example:'*) exit 35 ;; esac\n`);
  const back = run('rollback');
  assert.equal(back.status, 0, back.output);
  assert.match(back.stdout, /这个版本的后台不在 \/admin\/ 下面，打不开。聊天照常/);
  assert.doesNotMatch(back.stdout, /还打不开/);
  assert.ok(!existsSync(join(place, 'slept')));
  const { status, stdout } = run('status');
  assert.equal(status, 0, stdout);
  assert.match(stdout, /网页：https:\/\/momo\.example\n就绪检查：通过\n$/);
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
    it.changeAll(fresh);
    it.change('MOMO_ADMIN_ONCALL_KEY', fresh);
    return it;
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
  undone.changeAll(old);
  // The one before does not start either, and the current one has to get in again.
  undone.write('broken', 'v0 compose up -d --wait --wait-timeout 180');
  assert.match(undone.run('rollback').stderr, /没有回退，仍在运行 v1/);
  assert.deepEqual(undone.both(), [old, old]);

  const restored = world();
  restored.free(4);
  assert.equal(restored.run('deploy', 'v2').status, 1);
  assert.match(restored.run('restore', backupOf(restored)).stdout, /都已重放/);
  const { status, output } = reopened(restored);
  assert.equal(status, 0, output);
  assert.deepEqual(restored.both(), [fresh, fresh]);
  assert.ok(restored.lines('key')[0].includes(fresh));
});

function backupOf({ place, key }) {
  const name = daysAgo(1);
  writeFileSync(join(place, 'backups', name), sealed(key, 'a dump'));
  return name;
}
// What a message says to run, to see whether it helps.
const told = text => /运行 \.\/momo\.sh ([a-z0-9][a-z0-9 -]*)/.exec(text)[1].trim().split(' ');
// A restore turns every account of the console off, and the page waits for somebody who can open a case.
const reopened = it => {
  assert.equal(it.run('operator', 'enable', 'lin').status, 0);
  return it.run('reopen');
};
const stopped = ({ lines }) => lines('asked').some(line => / stop web /.test(line));

test('402.7 · 改了口令或密钥还没部署，恢复停下服务以后没有做完，照提示运行 reopen 就能重新打开', t => {
  const fresh = '0'.repeat(32);
  for (const [name, renew] of [
    ['只改聊天接口的口令', it => it.change('MOMO_DB_API_PASSWORD', fresh)],
    ['四个口令都改', it => it.changeAll(fresh)],
    ['只改后台的密钥', it => it.change('MOMO_ADMIN_ONCALL_KEY', fresh)]
  ]) {
    const it = deployed(t);
    renew(it);
    it.answer('no-replay', '');
    const halted = it.run('restore', backupOf(it));
    assert.equal(halted.status, 1, name);
    assert.match(halted.stderr, /没有恢复，原来的数据库没有动。服务现在关着/, name);
    assert.ok(existsSync(join(it.place, 'state/closed')), name);
    const { status, output } = it.run(...told(halted.stderr));
    assert.equal(status, 0, `${name}\n${output}`);
    assert.match(output, /服务已重新开放/, name);
    assert.ok(!existsSync(join(it.place, 'state/closed')), name);
    const [programs, database] = it.both();
    assert.equal(programs, database, name);
    // The same key on both sides, or the console could not tell anyone about a crisis.
    const key = it.lines('.env').find(line => line.startsWith('MOMO_ADMIN_ONCALL_KEY='));
    assert.ok(it.lines('key')[0].includes(`'${key.split('=')[1]}'`), name);
  }
});

test('402.7 · 口令或密钥清空了还没生成，恢复和 reopen 都不开始，不动数据库里在用的，照提示补上就能做完', t => {
  const empty = {
    passwords: [
      it => it.changeAll(''),
      /- 缺 MOMO_DB_MIGRATE_PASSWORD（数据库口令）\n[^]*- 缺 MOMO_DB_CONSOLE_PASSWORD/
    ],
    logins: [it => it.change('MOMO_SESSION_KEY', ''), /\n- 缺 MOMO_SESSION_KEY/],
    console: [it => it.change('MOMO_ADMIN_ONCALL_KEY', ''), /\n- MOMO_ADMIN_ONCALL_KEY 没填/]
  };
  for (const [command, what, said, halt] of [
    ['restore', 'passwords', /^没有开始，服务照常/],
    ['restore', 'logins', /^没有开始，服务照常/],
    ['restore', 'console', /^没有开始，服务照常/],
    // The one before did not finish, and nobody can reach the page any more.
    ['restore', 'passwords', /^没有开始，服务仍然关着/, true],
    ['reopen', 'passwords', /^服务仍然关着/, true],
    ['reopen', 'console', /^服务仍然关着/, true]
  ]) {
    const at = `${command}, ${what}`;
    const it = deployed(t);
    const name = backupOf(it);
    if (halt) {
      it.answer('no-replay', '');
      assert.equal(it.run('restore', name).status, 1, at);
      rmSync(join(it.place, 'answers/no-replay'));
    }
    const [clear, missing] = empty[what];
    clear(it);
    it.write('asked');
    const args = command === 'reopen' ? [command] : [command, name];
    const { status, stderr } = it.run(...args);
    assert.equal(status, 1, at);
    assert.match(stderr, said, at);
    assert.match(stderr, missing, at);
    // An empty one would take away the one in force.
    assert.ok(!it.lines('asked').some(line => / psql | up | stop /.test(line)), at);
    assert.equal(existsSync(join(it.place, 'state/closed')), !!halt, at);
    assert.equal(it.run(...told(stderr)).status, 0, at);
    if (command === 'restore') assert.match(it.run(...args).stdout, /都已重放/, at);
    const again = command === 'restore' ? reopened(it) : it.run(...args);
    assert.equal(again.status, 0, `${at}\n${again.output}`);
    const [programs, database] = it.both();
    assert.equal(programs, database, at);
    assert.ok(!database.split(',').includes(''), at);
    assert.match(it.lines('key')[0], /'\w{32,}'/, at);
  }
});

test('402.7 · 网页的设置写错时恢复也不开始；上一次恢复停住以后，别的原因不开始时也说明服务仍然关着', t => {
  const it = deployed(t);
  const name = backupOf(it);
  it.write('.env', ...it.lines('.env'), 'MOMO_ADMIN_ALLOW=office');
  const wrong = it.run('restore', name);
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /^没有开始，服务照常[^]*- MOMO_ADMIN_ALLOW 只能写 IP 或网段/);
  assert.ok(!stopped(it));
  it.change('MOMO_ADMIN_ALLOW', '');
  it.answer('no-replay', '');
  assert.match(it.run('restore', name).stderr, /服务现在关着/);
  writeFileSync(join(it.place, 'down'), '');
  const { stderr } = it.run('restore', name);
  assert.match(stderr, /连不上服务器外的存放位置[^]*没有开始，服务仍然关着/);
  assert.doesNotMatch(stderr, /服务照常/);
});

test('402.7 · 恢复时数据库的口令设不进去：停服务以前就说明，服务照常；停了以后说明服务关着，好了再 reopen', t => {
  const it = deployed(t);
  it.changeAll('0'.repeat(32));
  for (const words of ['compose up -d --wait --wait-timeout 120 postgres', '-v later=1 -f -']) {
    it.write('broken', words);
    const { status, stderr } = it.run('restore', backupOf(it));
    assert.equal(status, 1);
    assert.match(
      stderr,
      /数据库没有起来，或者角色没有设好。没有恢复，程序没有变。用 \.\/momo\.sh logs postgres 看原因/
    );
    assert.ok(!stopped(it) && !existsSync(join(it.place, 'state/closed')), words);
    assert.match(readFileSync(join(it.place, 'answers/dropped'), 'utf8'), /^momo_restore_\w+\n$/);
    rmSync(join(it.place, 'answers/dropped'));
  }
  // Once the backup is in its place, only the passwords are missing.
  it.write('broken', '-1 -f -');
  const late = it.run('restore', backupOf(it));
  assert.equal(late.status, 1);
  assert.match(late.stdout, /都已重放/);
  assert.match(late.stderr, /口令和密钥没有设好。服务仍然关着。用 \.\/momo\.sh logs postgres 看原因/);
  assert.ok(existsSync(join(it.place, 'state/closed')));
  it.write('broken', 'nothing');
  const { status, output } = reopened(it);
  assert.equal(status, 0, output);
});

test('402.7 · 原来的数据库坏了又改过口令，加 lost 照样能恢复', t => {
  const it = deployed(t);
  assert.equal(it.run('backup', 'daily').status, 0);
  it.changeAll('0'.repeat(32));
  // Nothing can be asked in it any more, until the restored one has its name.
  it.write('broken', ' -d momo -');
  const late = it.run('restore', backupOf(it), 'lost');
  assert.match(late.stdout, /换上恢复好的数据库[\s\S]*都已重放/, late.output);
  it.write('broken', 'nothing');
  const { status, output } = reopened(it);
  assert.equal(status, 0, output);
});

test('402.7、504 · 恢复以后没有人能登录后台就不开放，写明要启用谁；只换口令、只启用运维都不够', t => {
  const it = deployed(t);
  // One was turned off long before the backup.
  it.answer('operators', 'gone admin off\nlin duty on\nwang admin on\nzhao ops on\n');
  const nobody = /还差：\n- 没有能登录后台的值班账号，运行 \.\/momo\.sh operator enable <账号名>\n都补好/;
  const restored = it.run('restore', backupOf(it));
  assert.equal(restored.status, 1);
  const listed = [...restored.stdout.matchAll(/^ {2}\.\/momo\.sh (operator enable .*)$/gm)].map(match => match[1]);
  assert.deepEqual(
    listed,
    ['lin  # 值班员', 'wang  # 管理员', 'zhao  # 运维'].map(name => `operator enable ${name}`),
    restored.stdout
  );
  assert.match(restored.stdout, /\n备份以前就停用的不在里面，用 \.\/momo\.sh operator list 看得到全部。\n/);
  assert.match(restored.stderr, nobody);
  // As somebody does who takes it for a password that was forgotten.
  const words = '一个足够长的新口令一二三四\n';
  const renewed = spawnSync('./momo.sh', ['operator', 'password', 'lin'], { ...it.options, input: words });
  assert.equal(renewed.status, 0, renewed.stderr);
  assert.match(renewed.stdout, /lin 现在是停用的，用新口令也登录不了[^\n]*\.\/momo\.sh operator enable lin\n/);
  assert.match(it.run('reopen').stderr, nobody);
  // That one sees the providers, and no cases.
  assert.equal(it.run('operator', 'enable', 'zhao').status, 0);
  assert.match(it.run('reopen').stderr, nobody);
  assert.match(it.run('launch-check').stderr, /没有能登录后台的值班账号/);
  assert.ok(existsSync(join(it.place, 'state/closed')));
  // The whole line, as it is copied.
  const typed = spawnSync('bash', ['-c', `./momo.sh ${listed[0]}`], it.options);
  assert.equal(typed.status, 0, typed.stderr);
  const open = it.run('reopen');
  assert.equal(open.status, 0, open.output);
  const again = spawnSync('./momo.sh', ['operator', 'password', 'lin'], { ...it.options, input: words });
  assert.doesNotMatch(again.stdout, /停用/);

  // Later on they are all turned off by hand.
  assert.equal(it.run('operator', 'disable', 'lin').status, 0);
  for (const command of [['signup', 'open'], ['launch-check']]) {
    const { status, stderr } = it.run(...command);
    assert.equal(status, 1);
    assert.equal(stderr.split('没有能登录后台的值班账号').length, 2, stderr);
  }
  it.answer('operators', 'zhao ops on\n');
  assert.match(
    it.run('signup', 'open').stderr,
    /没有能登录后台的值班账号，运行 \.\/momo\.sh operator add <账号名> duty/
  );
});

test('501.6 · 用命令设后台口令，太常见的和拿账号名拼的都不收，没有开成账号', t => {
  const it = deployed(t);
  const add = input => spawnSync('./momo.sh', ['operator', 'add', 'zhangsan', 'duty'], { ...it.options, input });
  for (const words of ['password1234', 'zhangsan@20270102']) {
    const { status, stderr } = add(`${words}\n`);
    assert.equal(status, 1, words);
    assert.match(stderr, /这个口令太常见，或者和账号名太像，容易被人猜到。请换一个。\n.*没有改动/);
  }
  assert.doesNotMatch(readFileSync(join(it.place, 'answers/operators'), 'utf8'), /zhangsan/);
  const made = add('雨天想吃一碗热的小馄饨呀\n');
  assert.equal(made.status, 0, made.stderr);
  assert.match(made.stdout, /已开后台账号 zhangsan，值班员。/);
});

test('508.4 · 只调试过的服务器恢复以后，没有人能登录后台也能按调试开放', t => {
  const it = deployed(t);
  assert.equal(it.run('restore', backupOf(it)).status, 1);
  const { status, output } = it.run('reopen', 'debug');
  assert.equal(status, 0, output);
});

// Only the console can put these two right, and it opens together with the page. The real check for it is in
// apps/admin-api/tests/providers.operator.ts.
test('508.4、511.8 · 在后台选过供应商的服务器恢复以后也能重新开放，写明哪里收不到回复、到哪里启用；别的没补好照样不开放', async t => {
  const { forConsole } = await import('../apps/api/dist/chat/signup.js');
  const it = deployed(t);
  const lines = gaps => gaps.map(gap => `- ${gap}\n`).join('');
  const silent = /注意：这些区域选的回复供应商没有启用，[^\n]*中国大陆 CN。\n[^\n]*「区域和供应商」里[^\n]*再启用/;
  assert.doesNotMatch(it.run('status').stdout, /区域/);
  it.answer('providers', 't\n');
  const restored = it.run('restore', backupOf(it));
  assert.match(restored.stdout, /后台里填过的供应商也都停用了，区域都不再开放注册/);
  const evaluation = '没有外部模型评测（409）的结论';
  it.answer('missing', lines([...forConsole, evaluation]));
  it.answer('missing-restored', lines([evaluation]));
  it.answer('silent', '中国大陆 CN\n');
  const closed = reopened(it);
  assert.equal(closed.status, 1);
  assert.match(closed.stderr, new RegExp(`还差：\n- ${evaluation}\n都补好`));
  it.answer('missing', lines(forConsole));
  it.answer('missing-restored', '');
  const open = it.run('reopen');
  assert.equal(open.status, 0, open.output);
  for (const { stdout } of [open, it.run('status')]) assert.match(stdout, silent);
  // Nobody new comes in until they are done.
  for (const command of [['signup', 'open'], ['launch-check']])
    assert.ok(it.run(...command).stderr.includes(lines(forConsole)), command.join(' '));
});

test('413.5 · 数据库口令改了还没部署就换备份密钥：停下时说明原因和下一条命令，照着做就能换完', t => {
  const it = deployed(t);
  const old = it.key;
  assert.equal(it.run('backup', 'daily').status, 0);
  it.changeAll('0'.repeat(32));
  const renewed = it.run('renew', 'backup-key');
  const nightly = it.run('backup', 'daily');
  for (const { status, stderr } of [renewed, nightly]) {
    assert.equal(status, 1);
    assert.match(stderr, /删除登记没有读出来[^\n]*数据库口令[^\n]*还没有部署/);
    assert.deepEqual(told(stderr), ['deploy', 'v1']);
  }
  assert.match(it.run('status').stdout, /备份有问题：.*先运行 \.\/momo\.sh deploy v1/);
  assert.equal(it.run(...told(renewed.stderr)).status, 0);
  const { status, output } = it.run('renew', 'backup-key');
  assert.equal(status, 0, output);
  const now = /^MOMO_BACKUP_KEY=(.*)$/m.exec(readFileSync(join(it.place, '.env'), 'utf8'))[1];
  const register = join(it.place, 'far/register.momo');
  assert.notEqual(now, old);
  assert.ok(opened(now, register).includes('"journal"') && !opened(old, register).includes('"journal"'));
  assert.ok(existsSync(join(it.place, 'far', it.list('backups').at(-1))));
});

// The robot of the group answers from this very process, so nothing may block it meanwhile. Whoever opens an account types
// a password for it.
const waiting =
  ({ options }) =>
  (...args) =>
    new Promise(resolve =>
      execFile('./momo.sh', args, options, (error, stdout, stderr) =>
        resolve({ status: error?.code ?? 0, stdout, stderr, output: stdout + stderr })
      ).stdin.end(args[0] === 'operator' ? '雨天想吃一碗热的小馄饨呀\n' : '')
    );
// The real program of the console sends it, and the real chat service reads what momo.sh writes down about it.
test('206.5、504.1 · 测试通知送到值班群才算数；没送到时说明是哪一种，不显示地址；换了群或去掉群以后不再算数', async t => {
  const { signupBlockers } = await import('../apps/api/dist/chat/signup.js');
  const it = deployed(t);
  const { server: robot, taken, port } = await fakeGroup();
  t.after(() => robot.close());
  const run = waiting(it);
  const evidence = join(it.place, 'evidence');
  const counts = () => !signupBlockers({ evidence }).some(gap => gap.includes('测试通知'));
  const hook = (path, number = port) => `http://127.0.0.1:${number}/${path}/key-of-the-group`;
  it.write('.env', ...it.lines('.env'), 'MOMO_ADMIN_NOTIFY_URL=', 'MOMO_ADMIN_NOTIFY_KIND=feishu');
  const tried = async (address, said) => {
    it.change('MOMO_ADMIN_NOTIFY_URL', address);
    assert.equal((await run('deploy', 'v1')).status, 0);
    const { status, output } = await run('duty', 'test');
    assert.equal(status, said ? 1 : 0, output);
    assert.match(output, said ?? /^已送到值班群/);
    assert.doesNotMatch(output, /还没有部署/);
    assert.doesNotMatch(output, /127\.0\.0\.1|key-of-the-group/);
    assert.equal(counts(), !said, output);
  };
  await tried('', /没有送到：没有值班群/);
  await tried(hook('refuses'), /没有送到：群机器人没有收下，它回答的代号是 19024/);
  await tried(hook('taken', 1), /没有送到：连不上群机器人的地址/);
  // Maintenance holds back the notices about faults, not this one.
  await run('alerts', 'pause', '60');
  await tried(hook('taken'));
  assert.equal(taken.length, 1);
  assert.match(taken[0], /^Momo 值班通知：这是一条测试消息，没有个案/);
  assert.doesNotMatch(readFileSync(join(evidence, 'duty.json'), 'utf8'), /127\.0\.0\.1|key-of-the-group/);
  assert.equal(statSync(join(evidence, 'duty.json')).mode & 0o777, 0o644);

  // The same group after a deployment, and after a version that knows nothing of this.
  for (const command of [['deploy', 'v1'], ['rollback'], ['rollback']]) {
    const { status, output } = await run(...command);
    assert.equal(status, 0, output);
    assert.doesNotMatch(output, /duty test/);
    assert.ok(counts(), command.join(' '));
  }
  for (const address of [hook('another'), '']) {
    await tried(hook('taken'));
    it.change('MOMO_ADMIN_NOTIFY_URL', address);
    assert.ok(counts(), 'nothing was deployed yet');
    assert.match((await run('deploy', 'v1')).output, /运行 \.\/momo\.sh duty test/);
    assert.ok(!counts(), address);
  }
  // .env names another group already. The one that runs got it, and nobody is to think that the new one works.
  const moved = /\.env 里的值班群和正在运行的不一样，还没有部署/;
  await tried(hook('taken'));
  it.change('MOMO_ADMIN_NOTIFY_URL', hook('refuses'));
  const early = await run('duty', 'test');
  assert.match(early.stdout, moved);
  assert.ok(counts(), early.output);
  assert.equal((await run('deploy', 'v1')).status, 0);
  assert.ok(!counts());
  it.change('MOMO_ADMIN_NOTIFY_URL', hook('taken'));
  assert.match((await run('duty', 'test')).stderr, moved);
  // A version that cannot send one says nothing about the group, so what was proven stays. Without that, it opens nothing:
  // its chat service does not ask.
  await tried(hook('taken'));
  const sent = taken.length;
  assert.equal((await run('rollback')).status, 0);
  assert.match((await run('duty', 'test')).stderr, /现在运行的版本还不能发测试通知/);
  assert.ok(counts());
  assert.equal((await run('signup', 'open')).status, 0);
  rmSync(join(evidence, 'duty.json'));
  assert.match((await run('signup', 'open')).stderr, /还差：\n- 现在运行的版本发不了测试通知/);
  assert.equal(taken.length, sent);
  assert.equal((await run('rollback')).status, 0);
  // A group that stopped taking them counts no longer, either.
  await tried(hook('taken'));
  await tried(hook('refuses'), /没有送到/);
  await tried(hook('taken'));
  it.answer('no-console', '');
  assert.match((await run('duty', 'test')).stderr, /没有送到：后台没有运行/);
  assert.ok(!counts());
  assert.equal((await run('duty', 'pause')).status, 1);
});

test('206.5 · 值班表、值班群、后台网址、测试通知缺一样就不打开，逐条说明；还说明以后恢复时上线检查会拦什么', t => {
  const it = deployed(t);
  const group = '- 没有值班群。填 MOMO_ADMIN_NOTIFY_URL 和 MOMO_ADMIN_NOTIFY_KIND';
  const roster = '- 没有值班表。把 oncall.example.json 复制成 duty/oncall.json，填好真实的值班人';
  const untested = '- 值班群还没有收到过测试通知';
  const refused = (file, text, said) => {
    it.answer(file, text);
    const { status, stderr } = it.run('signup', 'open');
    assert.equal(status, 1, said);
    assert.match(stderr, /^没有打开邀请注册，还差：\n/);
    assert.equal(stderr.split(said).length, 2, stderr);
    assert.ok(!existsSync(join(it.place, 'state/public')));
    rmSync(join(it.place, 'answers', file));
  };
  refused('gaps', `${group}\n`, group);
  refused('console', '', '- 后台没有网址');
  refused('missing', `${untested}\n`, untested);
  // The setting is there. Nobody can read it while the page is away.
  refused('no-page', '', '- 读不出后台的网址，网页可能没有运行');
  // Both programs say so.
  it.answer('missing', `${roster}\n`);
  refused('gaps', `${roster}\n`, roster);
  it.answer('missing', '');

  // The address of the chat itself, and open to everyone: fine for the first ten (D-21), but a restore asks for more.
  it.answer('console', 'momo.example');
  it.answer('allow', '');
  const later = /从备份恢复以后要通过上线检查[^\n]*\n- 后台和聊天页在同一个网址上.*\n- 后台在哪里都能打开/;
  it.answer('gaps', `${group}\n`);
  const early = it.run('signup', 'open');
  assert.equal(early.status, 1);
  assert.match(early.stderr, later);
  assert.equal(early.stderr.split(group).length, 2, early.stderr);
  // With D-41 nothing is asked for, and everything is told.
  it.answer('missing', '- 现在谁都可以注册，不用邀请码。要去掉 MOMO_SIGNUP=open\n');
  const anyone = it.run('signup', 'open');
  assert.equal(anyone.status, 0, anyone.output);
  assert.match(anyone.stdout, /正式上线前还差：\n- 现在谁都可以注册.*\n- 没有值班群/);
  assert.match(anyone.stdout, later);
  it.answer('missing', '');
  it.answer('gaps', '');
  const open = it.run('signup', 'open');
  assert.equal(open.status, 0, open.output);
  assert.match(open.stdout, /邀请注册已打开/);
  assert.match(open.stdout, later);
  // The restore closes the debug switch itself, so nobody has to do it for that.
  it.answer('debug', 't\n');
  const debugging = it.run('signup', 'open');
  assert.match(debugging.stdout, later);
  assert.doesNotMatch(debugging.stdout, /调试开关/);
  it.answer('console', 'admin.momo.example');
  it.answer('allow', '192.0.2.1');
  assert.doesNotMatch(it.run('signup', 'open').stdout, /从备份恢复/);
});

test('404 · 服务器在境内还没填备案号时，打开注册会提醒一句，照样打开；填了或者在别处就不说', t => {
  const it = deployed(t);
  const reminder = /提醒：登录页还没有写网站备案号。服务器在境内要先办好备案，再填 MOMO_ICP_FILING/;
  const opened = () => {
    const { status, output } = it.run('signup', 'open');
    assert.equal(status, 0, output);
    return output;
  };
  it.answer('filing', 'MOMO_SERVER_COUNTRY=CN');
  assert.match(opened(), reminder);
  // Nobody has to say where the server stands. Then it goes by where its users are.
  it.answer('filing', 'MOMO_SUPPORT_REGION=CN MOMO_SERVER_COUNTRY=');
  assert.match(opened(), reminder);
  it.answer('missing', '- 现在谁都可以注册，不用邀请码。要去掉 MOMO_SIGNUP=open\n');
  assert.match(opened(), reminder);
  for (const running of [
    'MOMO_SERVER_COUNTRY=CN MOMO_ICP_FILING=京ICP备00000000号-1',
    'MOMO_SUPPORT_REGION=CN MOMO_ICP_FILING=京ICP备00000000号-1',
    'MOMO_SUPPORT_REGION=CN MOMO_SERVER_COUNTRY=SG',
    'MOMO_SUPPORT_REGION=SG',
    ''
  ]) {
    it.answer('filing', running);
    assert.doesNotMatch(opened(), /备案/, running);
  }
});

test('206.5、404.8 · 邀请注册开着却不接受新的注册时，部署结果、status 和 signup status 都说明原因；没打开或谁都能注册时不说', t => {
  const it = deployed(t);
  const gap = '- 值班群还没有收到过测试通知，或者收到以后换过群';
  const stopped = `邀请注册开着，但现在不接受新的注册，因为：\n${gap}`;
  const told = (...command) => it.run(...command).stdout;
  it.answer('missing', `${gap}\n`);
  // The address of the console is asked for once, when signup is opened. It keeps nobody out later.
  it.answer('console', '');
  assert.doesNotMatch(told('deploy', 'v1') + told('status'), /不接受新的注册/);
  it.answer('registration', 't\n');
  for (const command of [['deploy', 'v1'], ['status']])
    assert.ok(told(...command).includes(stopped), command.join(' '));
  assert.match(told('signup', 'status'), new RegExp(`^邀请注册：开\n现在不接受新的注册，因为：\n${gap}\n(?!-)`));
  it.answer('missing', `- 现在谁都可以注册，不用邀请码。要去掉 MOMO_SIGNUP=open\n${gap}\n`);
  assert.doesNotMatch(told('deploy', 'v1') + told('status') + told('signup', 'status'), /不接受新的注册/);
  it.answer('missing', '');
  assert.doesNotMatch(
    told('deploy', 'v1') + told('status') + told('signup', 'status'),
    /不接受新的注册|后台没有网址，值班/
  );
});

test('404 · 发邀请码时注册关着，或者开着却不接受新的注册，当场说明，码照样有效', t => {
  const { run, answer } = deployed(t);
  const code = /^邀请码：AAAA-BBBB-CCCC-DDDD（只显示这一次，1 人可用，7 天后过期）\n编号：\S+，作废时用 [^\n]+\n/;
  const said = () => {
    const { status, output } = run('invite', '1', '7');
    assert.equal(status, 0, output);
    assert.match(output, code);
    return output.replace(code, '');
  };
  assert.equal(said(), '注意：注册现在关着，这个码要等 ./momo.sh signup open 以后才能用。\n');
  answer('registration', 't');
  assert.equal(said(), '');
  answer('missing', '- 回复还在用外部模型\n');
  assert.equal(said(), '注意：邀请注册开着，但现在不接受新的注册，因为：\n- 回复还在用外部模型\n');
});

test('206.5、504 · 开着注册时，最后一个能打开个案的账号没有了，停用它的命令、部署、status、发邀请码都当场说明，不说会自己停', t => {
  const it = deployed(t);
  it.answer('operators', 'lin duty on\nwang admin on\nzhao ops on\n');
  const opened = it.run('signup', 'open');
  assert.match(opened.stdout, /\n有两条只在打开时核对：后台有网址，有值班员或管理员能登录。以后没有了，注册不会自己停/);
  assert.match(opened.stdout, /\n别的条件以后少了一条，新的注册会自动停下。\n/);
  it.answer('registration', 't\n');
  const nobody =
    /注意：危机个案现在没有人能打开，因为：\n- 没有能登录后台的值班账号，运行 \.\/momo\.sh operator enable <账号名>\n/;
  const goesOn = /新的注册不会自己停下。补好以前，先运行 \.\/momo\.sh signup close/;
  // One of the two is enough.
  assert.doesNotMatch(it.run('operator', 'disable', 'lin').stdout, /危机个案/);
  const told = () =>
    [['status'], ['signup', 'status'], ['invite', '1', '7'], ['deploy', 'v1']].map(command => [
      command,
      it.run(...command)
    ]);
  for (const [command, { stdout }] of told()) assert.doesNotMatch(stdout, /危机个案现在/, command.join(' '));
  const last = it.run('operator', 'disable', 'wang');
  for (const [command, { status, output, stdout }] of [[['disable'], last], ...told()]) {
    assert.equal(status, 0, output);
    assert.match(stdout, nobody, command.join(' '));
    assert.match(stdout, goesOn, command.join(' '));
  }
  // Those who are here already may need somebody as well.
  it.answer('registration', 'f\n');
  const closed = it.run('status').stdout;
  assert.match(closed, nobody);
  assert.doesNotMatch(closed, goesOn);
  assert.equal(it.run('operator', 'enable', 'lin').status, 0);
  assert.doesNotMatch(it.run('status').stdout, /危机个案现在/);
});

// The commands a page tells people to run, in their order.
const commandsOf = text => [...text.matchAll(/\.\/momo\.sh ([^`\n]+)/g)].map(([, words]) => words.trim());

test('206 · 开放清单里的命令都在，照顺序运行一遍都成功；写的公开镜像和部署用的一样', async t => {
  const guide = readFileSync(join(root, 'docs/first-invitations.md'), 'utf8');
  const images = [...guide.matchAll(/\b(?:postgres|ollama\/ollama):[\w.-]+/g)].map(([name]) => name);
  const used = [...read('compose.yaml').matchAll(/image: ((?:postgres|ollama\/ollama):\S+)/g)].map(match => match[1]);
  assert.deepEqual(new Set(images), new Set(used));
  for (const [, file] of guide.matchAll(/^cp (\S+) \S+$/gm)) assert.ok(existsSync(join(folder, file)), file);
  const known = new Set(
    read('.env.example')
      .match(/^(?:# ?)?(?:MOMO|COMPOSE)_[A-Z_]+(?==)/gm)
      .map(name => name.replace(/^# ?/, ''))
  );
  for (const [name] of guide.matchAll(/\b(?:MOMO|COMPOSE)_[A-Z_]+/g)) assert.ok(known.has(name), name);
  for (const [, name] of guide.matchAll(/^pnpm (\S+)$/gm))
    assert.ok(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts[name], name);

  const { server: robot, taken, port } = await fakeGroup();
  t.after(() => robot.close());
  const it = deployed(t);
  const settings = {
    MOMO_SESSION_KEY: '',
    COMPOSE_PROFILES: 'gpu',
    MOMO_SAFETY_MODEL: 'qwen3:8b',
    MOMO_OLLAMA_DIGEST: '500a1f067a9f',
    MOMO_ADMIN_NOTIFY_URL: `http://127.0.0.1:${port}/first`,
    MOMO_ADMIN_NOTIFY_KIND: 'feishu'
  };
  const others = it.lines('.env').filter(line => !(line.split('=')[0] in settings));
  it.answer('operators', '');
  it.write('.env', ...others, ...Object.entries(settings).map(pair => pair.join('=')));
  const own = { '<版本>': 'v1', '<账号名>': 'first', '<编号>': '00000000-0000-4000-8000-000000000001' };
  const commands = commandsOf(guide);
  for (const needed of ['duty test', 'signup open', 'invite 1 7']) assert.ok(commands.includes(needed), needed);
  // No command notices a wrong key for the replies. So somebody has to get one, and try a case, before anyone is invited.
  const trial = commands.indexOf('account <账号名>');
  assert.ok(trial > commands.indexOf('duty test') && trial < commands.indexOf('signup open'), commands.join('\n'));
  const { messages } = await import('../packages/core/dist/index.js');
  for (const text of [messages['zh-CN'].unavailable, messages['zh-CN'].safe])
    assert.ok(guide.includes(`「${text.slice(0, text.indexOf('。') + 1)}」`), text);
  // Opening cannot be undone for a restore, so what would stop one is looked at before.
  assert.ok(
    commands.indexOf('launch-check') >= 0 && commands.indexOf('launch-check') < commands.indexOf('signup open')
  );
  // Who may come is the same for whoever invites and for whoever is invited (D-31).
  for (const text of [guide, readFileSync(join(root, 'docs/invitation.md'), 'utf8')])
    assert.match(text, /年满 18 岁、未满 60 岁/);
  const run = waiting(it);
  for (const command of commands) {
    const { status, output } = await run(...command.split(' ').map(word => own[word] ?? word));
    assert.equal(status, 0, `${command}\n${output}`);
  }
  assert.equal(taken.length, 1);
});

test('402.7 · 服务器手册里的命令照顺序运行都成功：平时，服务器没了换一台恢复，换人，换域名，更新', async t => {
  const book = readFileSync(join(root, 'docs/server-handbook.md'), 'utf8');
  for (const [name] of book.matchAll(/\b(?:MOMO|COMPOSE)_[A-Z_]+/g))
    assert.match(read('.env.example'), new RegExp(`^(?:# ?)?${name}=`, 'm'), name);
  const sections = book.split(/^(?=## )/m).slice(1);
  const at = number => sections.find(text => text.startsWith(`## ${number}. `));
  const { server: robot, port } = await fakeGroup();
  t.after(() => robot.close());
  const settings = {
    COMPOSE_PROFILES: 'gpu',
    MOMO_SAFETY_MODEL: 'qwen3:8b',
    MOMO_OLLAMA_DIGEST: '500a1f067a9f',
    MOMO_ADMIN_NOTIFY_URL: `http://127.0.0.1:${port}/first`,
    MOMO_ADMIN_NOTIFY_KIND: 'feishu'
  };
  const own = { '<版本>': 'v1', '<新版本>': 'v2', '<账号名>': 'lin', '<新账号名>': 'second' };
  const ran = [];
  const all = async (it, text, expected = {}) => {
    const run = waiting(it);
    for (const command of commandsOf(text)) {
      const { status, output } = await run(...command.split(' ').map(word => own[word] ?? word));
      const wrong = Object.keys(expected).find(name => command.startsWith(`${name} `));
      if (wrong) assert.match(output, expected[wrong]);
      assert.equal(status, wrong ? 1 : 0, `${command}\n${output}`);
      ran.push(command);
    }
  };

  const old = deployed(t);
  const write = (it, more) =>
    it.write('.env', ...it.lines('.env'), ...Object.entries(more).map(pair => pair.join('=')));
  write(old, settings);
  await all(old, at(1));
  assert.equal(old.run('backup', 'daily').status, 0);
  own['<备份>'] = old.list('far').find(name => name.endsWith('-daily.momo'));

  // Nothing is left of it but what lies elsewhere.
  const empty = () => {
    const it = deployed(t);
    rmSync(join(it.place, 'state'), { recursive: true });
    cpSync(join(old.place, 'far'), join(it.place, 'far'), { recursive: true });
    // An empty server is asked for its ports and its memory first, which are not those of this machine.
    it.program('ss', '');
    it.program('awk', `case "$1" in *MemAvailable*) echo 16000 ;; *) exec /usr/bin/awk "$@" ;; esac\n`);
    return it;
  };
  const closed = { restore: /服务仍然关着，没有对外开放，还差：[\s\S]*operator enable/ };
  const keyOf = it =>
    it
      .lines('.env')
      .find(line => line.startsWith('MOMO_BACKUP_KEY='))
      .split('=')[1];
  // With the whole `.env`, as the page asks for. Then everybody runs what stands in the blocks, and nothing else.
  const blocks = [...at(2).matchAll(/^```bash\n(.*?)^```/gms)].map(([, commands]) => commands).join('');
  // The archive with the program has none of these two.
  assert.match(blocks, /^mkdir -p duty evidence$/m);
  const same = empty();
  write(same, settings);
  await all(same, blocks, closed);
  assert.ok(!existsSync(join(same.place, 'state/closed')));
  assert.equal(keyOf(same), keyOf(old));

  // Of the settings only the key of the backups was kept: the new server makes keys of its own, with one more command.
  const it = empty();
  it.change('MOMO_BACKUP_KEY', '');
  write(it, { ...settings, MOMO_BACKUP_KEY_OLD: keyOf(old) });
  await all(it, at(2), closed);
  assert.ok(!existsSync(join(it.place, 'state/closed')));
  assert.notEqual(keyOf(it), keyOf(old));

  for (const number of [3, 4, 5]) await all(it, at(number));
  assert.deepEqual([it.saved('current'), it.saved('previous')], ['v1', 'v2']);
  assert.deepEqual(it.lines('answers/operators'), ['lin duty off', 'second admin on']);
  for (const needed of [
    'restore <备份> lost',
    'operator enable <账号名>',
    'reopen',
    'backup auto 03:30',
    'signup open'
  ])
    assert.ok(ran.includes(needed), needed);
  // Both other guides lead here.
  const guide = readFileSync(join(root, 'docs/first-invitations.md'), 'utf8').split(/^(?=## )/m);
  for (const number of [3, 7])
    assert.match(
      guide.find(text => text.startsWith(`## ${number}. `)),
      /\]\(server-handbook\.md/,
      String(number)
    );
});

test('402 · 说明和提示里写的 Docker Compose 命令，在服务器上照着运行都带着版本，读不出设置时看得到 Docker 说的原因', t => {
  const it = deployed(t);
  const typed = command => {
    it.write('asked');
    const { stderr } = spawnSync('sh', ['-c', command], it.options);
    return { asked: it.lines('asked'), stderr };
  };
  const written = [read('.env.example'), readFileSync(join(root, 'scripts/README.md'), 'utf8')].flatMap(text =>
    [...text.matchAll(/^[# ] +(.*docker compose .*record\.js --(\w+))/gm)].map(([, command, how]) => [command, how])
  );
  assert.deepEqual(
    written.map(([, how]) => how),
    ['list', 'speech', 'list', 'speech']
  );
  for (const [command, how] of written)
    assert.deepEqual(typed(command).asked, [`v1 compose exec api node apps/api/dist/voice/record.js --${how}`]);

  // Before the first deployment there is no version to look up, so the message has it. It may be Docker that refuses, with
  // nothing wrong in .env. What it says is not repeated, since it may hold a value, but the command has to show it.
  it.write('broken', 'compose run --rm --no-deps');
  it.write('asked');
  const { stderr } = it.run('deploy', 'v2');
  const asked = it.lines('asked').join('\n');
  const hints = [...stderr.matchAll(/读不出程序的设置，请运行 (.+) 看原因/g)].map(match => match[1]);
  const files = { admin: 'apps/admin-api/dist/config.js', api: 'apps/api/dist/config.js' };
  assert.equal(hints.length, 2, stderr);
  assert.doesNotMatch(stderr, /what Docker says/);
  for (const [at, [service, file]] of Object.entries(files).entries()) {
    assert.ok(asked.includes(` /momo/${file}`), asked);
    const shown = typed(hints[at]);
    assert.deepEqual(shown.asked, [`v2 compose run --rm --no-deps ${service} node ${file}`]);
    assert.match(shown.stderr, /what Docker says/);
  }
});
