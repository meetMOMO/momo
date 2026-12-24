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
  rmSync,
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

// A backup from before anybody came in, so the database that comes back knows nothing of it.
const early = ({ place, key }) => {
  const name = daysAgo(1);
  writeFileSync(join(place, 'backups', name), sealed(key, 'a dump'));
  return name;
};
const gap = '- 没有值班表\n';
const closed = it => existsSync(join(it.place, 'state/closed'));

test('508.4 · 只调试过的服务器恢复以后可以按调试开放', t => {
  const it = server(t, { COMPOSE_PROFILES: 'gpu' });
  it.answer('missing', gap);
  assert.match(it.run('restore', early(it)).stderr, /没有对外开放，还差：\n- 没有值班表/);
  assert.ok(closed(it));
  const { status, output } = it.run('reopen', 'debug');
  assert.equal(status, 0, output);
  assert.ok(!closed(it) && !existsSync(join(it.place, 'state/public')));
  assert.match(output, /千问没有全部放进显卡/);
});
