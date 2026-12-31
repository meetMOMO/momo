import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { root } from './workspace.mjs';

// MOMO-US-402 AC6 and 8, without Docker: momo.sh is real, and so is the encryption. The database answers from a script, and
// the other machine is a folder. `node scripts/server-drill-light.mjs` does the same with a real database.
const digest = 'a'.repeat(64);
const time = days => new Date(Date.now() - days * 86_400_000).toISOString().replace(/[-:]|\.\d+/g, '');
const daysAgo = (days, name = 'daily') => `${time(days)}-${name}.momo`;
const sealer = join(root, 'packages/database/dist/seal.js');
function server(t, settings = {}) {
  const place = mkdtempSync(join(tmpdir(), 'momo-backup-'));
  t.after(() => rmSync(place, { recursive: true, force: true }));
  for (const name of ['momo.sh', 'backup.sh']) cpSync(join(root, 'deploy/server', name), join(place, name));
  const [bin, far] = [join(place, 'bin'), join(place, 'far')];
  for (const folder of [bin, far, join(place, 'state'), join(place, 'backups')]) mkdirSync(folder);
  const program = (name, text) => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${text}`);
    chmodSync(join(bin, name), 0o755);
  };
  const answers = join(place, 'answers');
  mkdirSync(answers);
  // What the database says. A file with the name of the question replaces the answer. `spoil` is a program a sealed file
  // goes through on its way to the disk.
  program(
    'docker',
    `all="$*"
cd '${answers}'
case "$all" in
  *'seal.js seal') if [ -e spoil ]; then '${process.execPath}' '${sealer}' seal | '${process.execPath}' spoil; else exec '${process.execPath}' '${sealer}' seal; fi ;;
  *'seal.js open') if [ -e key ]; then export MOMO_BACKUP_KEY=$(cat key); fi; exec '${process.execPath}' '${sealer}' open ;;
  *pg_dump*)
    if [ -e no-dump ]; then exit 1; fi
    if [ -e slow ]; then touch started; exec sleep 2; fi
    cat dump 2>/dev/null || echo 'the whole database' ;;
  *'pg_restore -l'*) while [ "$1" != postgres ]; do shift; done; shift; exec "$@" ;;
  *'like '*restore*) grep '^momo_restore_' databases 2>/dev/null || true ;;
  *'like '*before*) grep '^momo_before_' databases 2>/dev/null || true ;;
  *'like '*) cat databases 2>/dev/null || true ;;
  *'drop database '*)
    name=\${all#*drop database }; name=\${name#if exists }; name=\${name%% *}
    echo "$name" >>dropped
    if [ -e databases ]; then grep -vx "$name" databases >left; mv left databases; fi ;;
  *'-d postgres -f -') cat >swap; if [ -e public-after ]; then mv public-after public; fi ;;
  *'from admin.invitations where used>0'*) cat public 2>/dev/null || echo f ;;
  *"admin.switch_on('debug')"*) echo f ;;
  *signup-check.js*) cat missing 2>/dev/null || true ;;
  *'momo-server:v0 test -f apps/admin-api/dist/watch.js') exit 1 ;;
  *'ps --status running -q admin') [ -e no-console ] || echo c0ffee ;;
  *'up -d --wait '*' web') [ ! -e no-web ] ;;
  *'ollama ps'*) echo 'qwen3:8b 100% CPU'; sleep 1; echo; echo ;;
  *'replay.js replay'*) if [ -e no-replay ]; then exit 137; fi; cat >replayed ;;
  *'select seq,digest from recovery.head'*) echo '3 ${digest}' ;;
  *'or exists(select 1 from recovery.journal'*) cat known 2>/dev/null || echo t ;;
  *'replay.js read'*) echo '{"head":{"seq":3,"digest":"${digest}"},"journal":[],"sent":[]}' ;;
  *'extract(epoch from d.created_at)'*) cat deletion ;;
  *sha256sum*) cat >inventory; echo '${'b'.repeat(64)}  -' ;;
  *finish_archive*) echo "$all" >finished; echo t ;;
  *"operation='external'"*) echo 'retained-by-aliyun/x' ;;
  *) cat >/dev/null ;;
esac
`
  );
  // As the real one: with -l it stops after the table of contents, however much is still to come.
  program('pg_restore', 'exec head -c 4096 >/dev/null\n');
  program('curl', '');
  // `cut` holds the words before which the connection breaks off. What stands before them in the command is still done.
  program(
    'ssh',
    `[ ! -e '${place}/down' ] || exit 255
for last; do :; done
cut=$(cat '${place}/cut' 2>/dev/null) || exec sh -c "$last"
case $last in *"$cut"*) sh -c "\${last%%"$cut"*}true"; exit 255 ;; esac
exec sh -c "$last"
`
  );
  program(
    'crontab',
    `case $1 in -l) cat '${place}/crontab' 2>/dev/null || { echo 'no crontab for me' >&2; exit 1; } ;; *) cat >'${place}/crontab' ;; esac\n`
  );
  const env = {
    MOMO_BACKUP_KEY: 'c'.repeat(64),
    MOMO_OFFSITE: `ssh://momo@offsite.invalid${far}`,
    MOMO_BACKUP_DAYS: '7',
    ...settings
  };
  writeFileSync(
    join(place, '.env'),
    Object.entries(env)
      .map(([name, value]) => `${name}=${value}\n`)
      .join('')
  );
  writeFileSync(join(place, 'state/current'), 'v1\n');
  writeFileSync(join(place, 'roles.sql'), '');
  const options = {
    cwd: place,
    encoding: 'utf8',
    env: { PATH: `${bin}:${process.env.PATH}`, HOME: place, LANG: 'en_US.UTF-8' }
  };
  const run = (...args) => {
    const result = spawnSync('./momo.sh', args, options);
    return { ...result, output: result.stdout + result.stderr };
  };
  const put = (folder, ...names) => names.forEach(name => writeFileSync(join(place, folder, name), 'old'));
  const list = folder => readdirSync(join(place, folder)).sort();
  const answer = (name, text) => writeFileSync(join(answers, name), text);
  const begin = (...args) => spawn('./momo.sh', args, { ...options, stdio: 'ignore' });
  return { place, run, begin, put, list, answer, key: env.MOMO_BACKUP_KEY };
}
const sealed = (key, text) =>
  spawnSync(process.execPath, [sealer, 'seal'], { input: text, env: { MOMO_BACKUP_KEY: key } }).stdout;
const opened = (key, file) =>
  spawnSync(process.execPath, [sealer, 'open'], {
    input: readFileSync(file),
    env: { MOMO_BACKUP_KEY: key },
    encoding: 'utf8'
  }).stdout;

test('402.6 · 存放位置和天数没有默认值，缺了或写错都逐条说明', t => {
  const cases = [
    [{ MOMO_OFFSITE: '', MOMO_BACKUP_DAYS: '' }, /没填 MOMO_OFFSITE[\s\S]*没填 MOMO_BACKUP_DAYS/],
    [{ MOMO_BACKUP_DAYS: '0' }, /^- 没填 MOMO_BACKUP_DAYS/],
    [{ MOMO_BACKUP_DAYS: '400' }, /^- 没填 MOMO_BACKUP_DAYS/],
    [{ MOMO_OFFSITE: 'ssh://momo@127.0.0.1/backups' }, /这台服务器自己/],
    [{ MOMO_OFFSITE: 'ssh://momo@momo.example:22/backups', MOMO_DOMAIN: 'momo.example' }, /这台服务器自己/],
    [{ MOMO_OFFSITE: 'ssh://-oProxyCommand=x@host/backups' }, /要写成/],
    [{ MOMO_OFFSITE: 'ssh://momo@host/$(id)' }, /要写成/],
    [{ MOMO_OFFSITE: '/mnt/../etc' }, /要写成/],
    [{ MOMO_OFFSITE: 'https://bucket.example/backups' }, /要写成/]
  ];
  for (const [settings, said] of cases) {
    const { run, list } = server(t, settings);
    const { status, stderr } = run('backup', 'daily');
    assert.equal(status, 1);
    assert.match(stderr, said, JSON.stringify(settings));
    assert.deepEqual(list('backups'), []);
    assert.match(run('status').stdout, /备份有问题：/);
  }
});

test('402.6 · 没有挂载好的网络存储目录不算服务器外', t => {
  const { place, run, list } = server(t);
  const env = readFileSync(join(place, '.env'), 'utf8').replace(/^MOMO_OFFSITE=.*$/m, `MOMO_OFFSITE=${place}/far`);
  writeFileSync(join(place, '.env'), env);
  assert.equal(run('backup', 'daily').status, 1);
  assert.deepEqual(list('far'), []);
  writeFileSync(join(place, 'bin/df'), '#!/bin/sh\necho header\necho "nas.example:/momo 1 1 1 1% /mnt"\n');
  chmodSync(join(place, 'bin/df'), 0o755);
  assert.equal(run('backup', 'daily').status, 0);
  assert.equal(list('far').length, 3);
});

test('402.6 · 每天的那一次：加密、复制、读回核对、清掉过期的，不认识的文件不动', t => {
  const { place, run, put, list, key } = server(t);
  const [expired, kept] = [daysAgo(8), daysAgo(6)];
  for (const folder of ['backups', 'far'])
    put(folder, expired, kept, daysAgo(9, 'before-v1'), `${daysAgo(1)}.partial`, 'notes.txt');
  const { status, output } = run('backup', 'daily');
  assert.equal(status, 0, output);
  const made = list('backups').find(name => ![kept, 'notes.txt'].includes(name));
  assert.match(made, /^\d{8}T\d{6}Z-daily\.momo$/);
  assert.deepEqual(list('backups'), [kept, made, 'notes.txt'].sort());
  assert.deepEqual(list('far'), [kept, made, 'notes.txt', 'register.checked', 'register.momo'].sort());
  const copy = readFileSync(join(place, 'far', made));
  assert.ok(copy.equals(readFileSync(join(place, 'backups', made))));
  assert.ok(copy.subarray(0, 11).equals(Buffer.from('MOMO-SEAL-1')) && !copy.includes('the whole database'));
  assert.ok(!readFileSync(join(place, 'far/register.momo')).includes(digest));
  assert.match(
    readFileSync(join(place, 'far/register.checked'), 'utf8'),
    new RegExp(`^\\d{8}T\\d{6}Z 3 ${digest}\\n$`)
  );
  assert.ok(Date.now() - Date.parse(JSON.parse(readFileSync(join(place, 'evidence/offsite.json'))).at) < 60_000);
  assert.ok(!output.includes(key));
  assert.doesNotMatch(run('status').stdout, /有问题/);
});

test('402.6 · 备份失败、连不上、密钥缺了，都不算成功，状态命令看得出来，也不清旧的', t => {
  const old = daysAgo(8);
  for (const [name, spoil, said] of [
    ['备份', ({ answer }) => answer('no-dump', ''), /备份有问题：.*备份没有成功/],
    ['连不上', ({ place }) => writeFileSync(join(place, 'down'), ''), /备份有问题：.*连不上服务器外的存放位置/],
    [
      '密钥',
      ({ place }) =>
        writeFileSync(
          join(place, '.env'),
          readFileSync(join(place, '.env'), 'utf8').replace(/^MOMO_BACKUP_KEY=.*$/m, 'MOMO_BACKUP_KEY=')
        ),
      /备份有问题：.*备份没有成功/
    ]
  ]) {
    const it = server(t);
    it.put('backups', old);
    it.put('far', old);
    spoil(it);
    assert.equal(it.run('backup', 'daily').status, 1, name);
    assert.match(it.run('status').stdout, said, name);
    assert.ok(it.list('backups').includes(old) && !existsSync(join(it.place, 'evidence/offsite.json')), name);
    assert.deepEqual(it.list('far'), [old], name);
  }
});

test('412.3 · 告诉后台备份出了哪一种问题、从什么时候开始，不写口令和存到哪里', t => {
  const it = server(t);
  const told = () => {
    const text = readFileSync(join(it.place, 'evidence/backup.json'), 'utf8');
    for (const secret of [it.key, 'offsite.invalid', 'momo@', it.place]) assert.ok(!text.includes(secret), secret);
    return JSON.parse(text);
  };
  const now = () => Date.now() / 1000;
  assert.equal(it.run('backup', 'auto', '03:30').status, 0);
  // Before the first backup the 36 hours count from here.
  const { last, ...rest } = told();
  assert.deepEqual(rest, { daily: true, problem: null, since: null });
  assert.ok(now() - last < 60);
  assert.equal(statSync(join(it.place, 'evidence/backup.json')).mode & 0o777, 0o644);

  writeFileSync(join(it.place, 'down'), '');
  assert.equal(it.run('backup', 'daily').status, 1);
  assert.equal(told().problem, 'offsite');
  assert.ok(now() - told().since < 60);
  // The same trouble again is still the first one.
  writeFileSync(join(it.place, 'state/backup-kind'), 'offsite 1767200000\n');
  assert.equal(it.run('backup', 'daily').status, 1);
  assert.deepEqual([told().problem, told().since], ['offsite', 1767200000]);
  rmSync(join(it.place, 'down'));
  it.answer('no-dump', '');
  assert.equal(it.run('backup', 'daily').status, 1);
  assert.equal(told().problem, 'failed');
  rmSync(join(it.place, 'answers/no-dump'));
  const { status, output } = it.run('backup', 'daily');
  assert.equal(status, 0, output);
  assert.deepEqual([told().problem, told().since], [null, null]);
  assert.equal(it.run('backup', 'auto', 'off').status, 0);
  assert.equal(told().daily, false);
});

test('412.3 · 只有过期的没清掉时，不说没有新的备份；停掉每日备份再打开，不再提以前的失败', t => {
  const it = server(t);
  const told = () => JSON.parse(readFileSync(join(it.place, 'evidence/backup.json'), 'utf8'));
  const now = Date.now() / 1000;
  assert.equal(it.run('backup', 'auto', '03:30').status, 0);
  for (const name of ['backup-ok', 'backup-watched'])
    writeFileSync(join(it.place, 'state', name), `${Math.floor(now) - 2 * 86_400}\n`);
  // The copy arrives, and then the old ones cannot be removed.
  it.put('far', daysAgo(30));
  writeFileSync(join(it.place, 'cut'), 'rm -f');
  assert.equal(it.run('backup', 'daily').status, 1);
  assert.equal(told().problem, 'expired');
  assert.ok(now - told().last < 60);

  assert.equal(it.run('backup', 'auto', 'off').status, 0);
  assert.equal(it.run('backup', 'auto', '04:00').status, 0);
  assert.deepEqual([told().daily, told().problem, told().since], [true, null, null]);
});

test('412.8 · 暂停故障通知有上限，到时间自己恢复；状态命令看得出来，不用 Docker 也能暂停', t => {
  const { place, run } = server(t, { MOMO_ADMIN_NOTIFY_URL: 'https://robot.invalid/hook/group-secret' });
  const status = () => /^故障通知：.*$/m.exec(run('status').stdout)[0];
  assert.equal(status(), '故障通知：开');
  for (const wrong of ['0', '1441', '9999', '1h', '-5', ''])
    assert.equal(run('alerts', 'pause', wrong).status, 1, wrong);
  assert.equal(run('alerts', 'resume', '60').status, 1);
  assert.ok(!existsSync(join(place, 'evidence/pause.json')));

  const docker = readFileSync(join(place, 'bin/docker'));
  writeFileSync(join(place, 'bin/docker'), '#!/bin/sh\nexit 1\n');
  const { stdout } = run('alerts', 'pause', '60');
  assert.match(stdout, /^故障通知：暂停到 \d{4}-\d\d-\d\d \d\d:\d\d，到时间自己恢复$/m);
  writeFileSync(join(place, 'bin/docker'), docker);
  const file = join(place, 'evidence/pause.json');
  const { until } = JSON.parse(readFileSync(file, 'utf8'));
  assert.ok(Math.abs(until - Date.now() / 1000 - 3600) < 60);
  assert.equal(statSync(file).mode & 0o777, 0o644);
  assert.match(status(), /暂停到/);
  // Nobody has to end it.
  writeFileSync(file, JSON.stringify({ until: Math.floor(Date.now() / 1000) - 1 }));
  assert.equal(status(), '故障通知：开');
  assert.match(run('alerts', 'pause', '5').stdout, /暂停到/);
  assert.match(run('alerts', 'pause', 'off').stdout, /故障通知：开/);
  assert.ok(!existsSync(file));
  assert.match(server(t).run('status').stdout, /故障通知：没有填值班群的地址，不会发/);
});

test('412.8 · 后台没有运行，或者回到了不会发通知的版本，状态命令不说「开」，回退时也写明', t => {
  const { place, run, answer } = server(t, {
    MOMO_ADMIN_NOTIFY_URL: 'https://robot.invalid/hook/group-secret',
    MOMO_ADMIN_ONCALL_KEY: 'e'.repeat(64),
    MOMO_DOMAIN: 'momo.example',
    ...Object.fromEntries(
      ['ADMIN', 'MIGRATE', 'API', 'WORKER', 'CONSOLE'].map(role => [`MOMO_DB_${role}_PASSWORD`, 'f'.repeat(32)])
    )
  });
  const status = () => /^故障通知：.*$/m.exec(run('status').stdout)[0];
  answer('no-console', '');
  assert.equal(status(), '故障通知：后台没有运行，不会发');
  rmSync(join(place, 'answers/no-console'));
  assert.equal(status(), '故障通知：开');
  writeFileSync(join(place, 'state/previous'), 'v0\n');
  const { stdout, stderr } = run('rollback');
  assert.match(stdout, /正在运行 v0。[^]*故障通知：这个版本不会发/, stderr);
  assert.equal(status(), '故障通知：这个版本不会发');
});

test('402.6 · 数据库大了照样能备份，读回核对一直读到最后，少一截、改过一个字节或者密钥不对都不算', t => {
  const { place, run, list, answer } = server(t);
  const dump = randomBytes(3_000_000);
  answer('dump', dump);
  const { status, output } = run('backup', 'daily');
  assert.equal(status, 0, output);
  const [made] = list('backups');
  assert.ok(readFileSync(join(place, 'far', made)).equals(readFileSync(join(place, 'backups', made))));
  rmSync(join(place, 'backups', made));
  const change = text => `
    import { buffer } from 'node:stream/consumers';
    let all = await buffer(process.stdin);
    ${text};
    process.stdout.write(all);`;
  for (const [name, text] of [
    ['spoil', change('all = all.subarray(0, -1000)')],
    ['spoil', change('all[all.length - 100] ^= 1')],
    ['key', 'd'.repeat(64)]
  ]) {
    answer(name, text);
    assert.match(run('backup').stderr, /备份没有成功/, text);
    assert.deepEqual(list('backups'), [], text);
    rmSync(join(place, 'answers', name));
  }
  assert.equal(run('backup').status, 0);
});

test('402.6 · 备份到一半被强制结束，状态命令也看得出来', async t => {
  const { place, run, begin, answer } = server(t);
  assert.equal(run('backup', 'daily').status, 0);
  answer('slow', '');
  const child = begin('backup', 'daily');
  const ended = new Promise(resolve => child.once('exit', resolve));
  while (!existsSync(join(place, 'answers/started')) && child.exitCode === null) await delay(20);
  child.kill('SIGKILL');
  await ended;
  assert.match(run('status').stdout, /备份有问题：.*开始的那一次没有做完/);
});

test('402.6 · 备份停了两天，状态命令看得出来', t => {
  const { place, run } = server(t);
  assert.equal(run('backup', 'daily').status, 0);
  writeFileSync(join(place, 'state/backup-ok'), `${Math.floor(Date.now() / 1000) - 2 * 86_400}\n`);
  assert.match(run('status').stdout, /备份有问题：已经超过 36 小时/);
});

test('402.7 · 新装的空数据库不会盖掉服务器外的登记', t => {
  const { place, run, answer } = server(t);
  const note = `20261224T000000Z 9 ${'d'.repeat(64)}\n`;
  writeFileSync(join(place, 'far/register.checked'), note);
  writeFileSync(join(place, 'far/register.momo'), 'the only one');
  answer('known', 'f\n');
  assert.match(run('backup', 'register').stderr, /先从备份恢复/);
  assert.equal(run('backup', 'daily').status, 1);
  assert.equal(readFileSync(join(place, 'far/register.momo'), 'utf8'), 'the only one');
  assert.match(run('status').stdout, /登记有问题：/);
});

test('402.7 · 第一次复制登记时断了线，不管断在哪一步，连上以后自己接着放好', t => {
  for (const cut of ["echo '", 'mv -f register.checked.partial']) {
    const { place, run, list } = server(t);
    writeFileSync(join(place, 'cut'), cut);
    assert.match(run('backup', 'register').stderr, /没有放到服务器外|没有写到服务器外/, cut);
    assert.ok(!list('far').includes('register.checked'), cut);
    rmSync(join(place, 'cut'));
    const { status, output } = run('backup', 'daily');
    assert.equal(status, 0, `${cut}\n${output}`);
    assert.deepEqual(list('far').slice(1), ['register.checked', 'register.momo'], cut);
  }
});

test('402.7 · 核对记录先写好、登记还没换上就断了线，下一次不会拿旧登记充数', t => {
  const { place, run, key } = server(t);
  const register = join(place, 'far/register.momo');
  writeFileSync(register, sealed(key, `{"head":{"seq":2,"digest":"${'e'.repeat(64)}"},"journal":[],"sent":[]}`));
  writeFileSync(join(place, 'cut'), 'mv -f register.momo.partial');
  assert.match(run('backup', 'register').stderr, /没有放到服务器外/);
  rmSync(join(place, 'cut'));
  const { status, output } = run('backup', 'register');
  assert.equal(status, 0, output);
  assert.match(opened(key, register), /^\{"head":\{"seq":3,/);
});

test('402.7 · 服务器外只有登记、没有核对记录：是自己写的就补上，别的数据库写的不动，并说明怎么办', t => {
  const { place, run, put, list, answer, key } = server(t);
  const [register, note] = ['register.momo', 'register.checked'].map(name => join(place, 'far', name));
  const backup = daysAgo(1);
  put('backups', backup);
  const alone = text => {
    writeFileSync(register, text);
    rmSync(note, { force: true });
    rmSync(join(place, 'state/register'), { force: true });
  };
  const refused = () => {
    const before = readFileSync(register);
    const { status, stderr } = run('backup', 'register');
    assert.equal(status, 1);
    assert.match(stderr, /认不出是不是这个数据库写的，没有动它[\s\S]*先从备份恢复[\s\S]*加上 \.old/);
    assert.ok(readFileSync(register).equals(before));
  };
  const written = (seq, sent = []) =>
    sealed(key, JSON.stringify({ head: { seq, digest: seq ? digest : 'genesis' }, journal: [], sent }));
  // A restore is told before the service is stopped, not after.
  alone(written(2));
  assert.match(run('restore', backup).stderr, /没有开始，服务照常[\s\S]*backup register/);
  assert.match(run('restore', backup, 'lost').stderr, /不知道它全不全/);
  assert.ok(!existsSync(join(place, 'state/closed')));

  answer('known', 'f\n');
  refused();
  const theirs = opened(key, register);
  // An empty note says no more than none, and an empty register may still say who has been sent where.
  writeFileSync(note, '');
  refused();
  // Its own note was about to be put beside it, and that one is not ours either.
  writeFileSync(`${note}.partial`, `20261224T000000Z 9 ${'d'.repeat(64)}\n`);
  assert.match(run('backup', 'register').stderr, /或者对不上，没有动它/);
  assert.equal(opened(key, register), theirs);
  rmSync(`${note}.partial`);
  answer('known', 't\n');
  for (const text of ['damaged', sealed('d'.repeat(64), 'x'), written(0, [{ user: 'local:a', service: 'aliyun' }])]) {
    alone(text);
    refused();
  }
  // The way out in the message: nothing is overwritten.
  renameSync(register, `${register}.old`);
  assert.equal(run('backup', 'register').status, 0);
  assert.deepEqual(list('far'), ['register.checked', 'register.momo', 'register.momo.old']);

  for (const own of [written(2), written(0)]) {
    alone(own);
    const { status, stderr } = run('backup', 'register');
    assert.equal(status, 0, stderr);
    assert.match(readFileSync(note, 'utf8'), new RegExp(` 3 ${digest}\\n$`));
    assert.match(opened(key, register), /"seq":3/);
  }
  // Confirmed only just now, which is no reason to do nothing when a restore has sent for it.
  rmSync(note);
  assert.match(run('restore', backup).stderr, /没有开始，服务照常/);
  assert.equal(run('backup', 'register').status, 0);
  assert.ok(existsSync(note));
});

test('402.7 · 重放的程序中途没了，也说清楚没有恢复', t => {
  const { run, answer, place, key } = server(t);
  const backup = daysAgo(1);
  writeFileSync(join(place, 'backups', backup), sealed(key, 'a dump'));
  answer('no-replay', '');
  assert.match(run('restore', backup).stderr, /程序中途停了[\s\S]*没有恢复，原来的数据库没有动/);
});

test('402.6 · 换过备份密钥，或者外面的登记坏了，下一次备份会重新放一份打得开的', t => {
  const { place, run } = server(t);
  const whole = key => opened(key, join(place, 'far/register.momo')).includes('"journal"');
  assert.equal(run('backup', 'daily').status, 0);
  const env = readFileSync(join(place, '.env'), 'utf8');
  const next = 'e'.repeat(64);
  writeFileSync(join(place, '.env'), env.replace(/^MOMO_BACKUP_KEY=.*$/m, `MOMO_BACKUP_KEY=${next}`));
  assert.equal(whole(next), false);
  assert.equal(run('backup', 'daily').status, 0);
  assert.equal(whole(next), true);
  writeFileSync(join(place, 'far/register.momo'), 'damaged');
  assert.equal(run('backup', 'daily').status, 0);
  assert.equal(whole(next), true);
});

test('402.6 · 定时只加自己的两行，不动别人的', t => {
  const { place, run } = server(t);
  assert.equal(run('backup', 'auto', '03:30').status, 0);
  const others = '# 别的程序\n0 1 * * * /opt/other/run.sh\n';
  const mine = readFileSync(join(place, 'crontab'), 'utf8');
  assert.equal(mine.trim().split('\n').length, 2);
  writeFileSync(join(place, 'crontab'), others + mine);
  assert.equal(run('backup', 'auto', '22:05').status, 0);
  assert.match(readFileSync(join(place, 'crontab'), 'utf8'), /^5 22 \* \* \* cd /m);
  assert.match(run('status').stdout, /每天 22:05/);
  assert.equal(run('backup', 'auto', 'off').status, 0);
  assert.equal(readFileSync(join(place, 'crontab'), 'utf8'), others);
  assert.match(run('status').stdout, /没有打开/);
  for (const time of ['24:00', '3:30', '03:30; rm']) assert.equal(run('backup', 'auto', time).status, 1, time);
});

test('402.8 · 只要还有删除以前的备份，不管在哪里，都不能结束备份步骤', t => {
  const { run, put, list, answer, place } = server(t);
  const id = '00000000-0000-4000-8000-000000000001';
  const deleted = days => `${Math.floor(Date.now() / 1000) - days * 86_400} online-done,external-done,backup-queued\n`;
  const refused = said => {
    const { status, stderr } = run('deletion', 'finish', id);
    assert.equal(status, 1);
    assert.match(stderr, said);
    assert.ok(!list('answers').includes('finished'));
  };
  answer('deletion', deleted(5));
  const [before, after] = [daysAgo(6), daysAgo(4)];
  put('far', before, after);
  put('backups', after);
  refused(new RegExp(`还有删除以前的备份[\\s\\S]*${before}`));
  rmSync(join(place, 'far', before));
  put('backups', before);
  refused(new RegExp(before));
  rmSync(join(place, 'backups', before));
  put('far', 'dump-of-tuesday.sql');
  refused(/认不出的文件[\s\S]*dump-of-tuesday\.sql/);
  rmSync(join(place, 'far/dump-of-tuesday.sql'));
  writeFileSync(join(place, 'down'), '');
  refused(/连不上服务器外的存放位置/);
  rmSync(join(place, 'down'));
  answer('deletion', deleted(5).replace('external-done', 'external-queued'));
  refused(/还没完成/);
  // Started within the same minute, so it may have seen the state from before.
  answer('deletion', deleted(4));
  refused(new RegExp(after));
  answer('deletion', deleted(5));
  const { status, stdout, stderr } = run('deletion', 'finish', id);
  assert.equal(status, 0, stderr);
  assert.match(stdout, /仍按对方的规则保留/);
  const inventory = readFileSync(join(place, 'answers/inventory'), 'utf8');
  assert.equal(inventory, readFileSync(join(place, `state/deletions/${id}.txt`), 'utf8'));
  assert.match(inventory, new RegExp(`here ${after}\nthere ${after}`));
});

test('402.8 · 恢复到一半被强制结束，留下的数据库下一次每日备份就清掉，没清掉时不能结束删除', t => {
  const { run, list, answer, place } = server(t);
  const id = '00000000-0000-4000-8000-000000000001';
  // The name says when the restore was, which is after the deletion. The backup in it is from before.
  const [left, before, expired] = [`momo_restore_${time(3)}`, `momo_before_${time(3)}`, `momo_before_${time(9)}`].map(
    name => name.toLowerCase()
  );
  answer('databases', [left, before, expired].map(name => `${name}\n`).join(''));
  answer('deletion', `${Math.floor(Date.now() / 1000) - 5 * 86_400} online-done,external-done,backup-queued\n`);
  const early = run('deletion', 'finish', id);
  assert.equal(early.status, 1);
  assert.match(early.stderr, new RegExp(`${left}（没做完的恢复留下的，下一次每日备份就会清掉）`));
  assert.ok(!early.stderr.includes(before) && !list('answers').includes('finished'));
  const { status, output } = run('backup', 'daily');
  assert.equal(status, 0, output);
  assert.deepEqual(readFileSync(join(place, 'answers/dropped'), 'utf8').trim().split('\n'), [left, expired]);
  const done = run('deletion', 'finish', id);
  assert.equal(done.status, 0, done.stderr);
  assert.match(readFileSync(join(place, `state/deletions/${id}.txt`), 'utf8'), new RegExp(`database ${before}\\n`));
});

// A backup from before anybody came in, so the database that comes back knows nothing of it.
const early = ({ place, key }) => {
  const name = daysAgo(1);
  writeFileSync(join(place, 'backups', name), sealed(key, 'a dump'));
  return name;
};
const gap = '- 没有值班表\n';
// The console is told as well, or it would take the page for broken (MOMO-US-412).
const closed = it => {
  const [server, console] = ['state/closed', 'evidence/closed'].map(name => existsSync(join(it.place, name)));
  assert.equal(console, server);
  return server;
};

test('508.4 · 只调试过的服务器恢复以后可以按调试开放', t => {
  const it = server(t, { COMPOSE_PROFILES: 'gpu' });
  it.answer('missing', gap);
  assert.match(it.run('restore', early(it)).stderr, /没有对外开放，还差：\n- 没有值班表/);
  assert.ok(closed(it));
  it.answer('no-web', '');
  assert.match(it.run('reopen', 'debug').stderr, /网页没有起来/);
  assert.ok(closed(it));
  rmSync(join(it.place, 'answers/no-web'));
  const { status, output } = it.run('reopen', 'debug');
  assert.equal(status, 0, output);
  assert.ok(!closed(it) && !existsSync(join(it.place, 'state/public')));
  assert.match(output, /千问没有全部放进显卡/);
});

test('404.10 · 谁都可以注册的服务器不看条件就能开放，命令说清楚还差什么；退回不认识这个开关的版本后，照旧按邀请制', t => {
  const it = server(t);
  it.answer('missing', `- 现在谁都可以注册，不用邀请码。要去掉 MOMO_SIGNUP=open\n${gap}`);
  const { status, output } = it.run('signup', 'open');
  assert.equal(status, 0, output);
  assert.match(output, /注册已对所有人开放[\s\S]*正式上线前还差：\n- 现在谁都可以注册[\s\S]*没有值班表/);
  assert.ok(existsSync(join(it.place, 'state/public')));
  assert.match(it.run('launch-check').stderr, /没有通过，还差：[\s\S]*MOMO_SIGNUP=open/);
  it.answer('missing', gap);
  const refused = it.run('signup', 'open');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /没有打开邀请注册，还差：\n- 没有值班表/);
});

test('508.4 · 升级以前打开过邀请注册的服务器，恢复更早的备份以后也不能按调试开放', t => {
  // What `signup open` of an older version left behind is in the database only.
  const it = server(t);
  it.answer('missing', gap);
  it.answer('public', '\n');
  assert.match(it.run('restore', early(it)).stderr, /读不出现在的数据库[\s\S]*没有恢复/);
  it.answer('public', 't\n');
  it.answer('public-after', 'f\n');
  assert.match(it.run('restore', early(it)).stderr, /没有对外开放/);
  assert.equal(readFileSync(join(it.place, 'answers/public'), 'utf8'), 'f\n');
  const { status, stderr } = it.run('reopen', 'debug');
  assert.equal(status, 1);
  assert.match(stderr, /不能再按调试开放/);
  assert.ok(closed(it));
});

test('508.4 · 换了一台服务器，用 lost 恢复以后，原来对外开放过的也不能按调试开放', t => {
  const opened = it => {
    assert.equal(it.run('backup', 'register').status, 0);
    assert.equal(it.run('signup', 'open').status, 0);
  };
  for (const [name, live] of [
    ['打开了邀请注册', opened],
    [
      '打开时正好连不上',
      it => {
        writeFileSync(join(it.place, 'down'), '');
        assert.equal(it.run('signup', 'open').status, 0);
        rmSync(join(it.place, 'down'));
        assert.equal(it.run('backup', 'register').status, 0);
      }
    ],
    [
      '通过了上线检查',
      it => assert.match(it.run('launch-check').stdout + it.run('backup', 'register').stdout, /^通过/)
    ],
    [
      '升级以前打开过',
      it => {
        it.answer('public', 't\n');
        assert.equal(it.run('backup', 'register').status, 0);
      }
    ]
  ]) {
    const old = server(t);
    live(old);
    const it = server(t, { MOMO_OFFSITE: `ssh://momo@offsite.invalid${old.place}/far` });
    it.answer('missing', gap);
    assert.match(it.run('restore', early(it), 'lost').stderr, /没有对外开放/, name);
    assert.match(it.run('reopen', 'debug').stderr, /不能再按调试开放/, name);
    assert.ok(closed(it), name);
  }
});
