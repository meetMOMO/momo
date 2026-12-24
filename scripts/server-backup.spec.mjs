import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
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
const daysAgo = (days, name = 'daily') =>
  `${new Date(Date.now() - days * 86_400_000).toISOString().replace(/[-:]|\.\d+/g, '')}-${name}.momo`;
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
  // What the database says. A file with the name of the question replaces the answer.
  program(
    'docker',
    `case "$*" in
  *seal.js*) for last; do :; done; exec '${process.execPath}' '${root}/packages/database/dist/seal.js' "$last" ;;
  *pg_dump*)
    if [ -e '${answers}/no-dump' ]; then exit 1; fi
    if [ -e '${answers}/slow' ]; then touch '${answers}/started'; exec sleep 2; fi
    echo 'the whole database' ;;
  *pg_restore*) cat >/dev/null ;;
  *'select seq,digest from recovery.head'*) echo '3 ${digest}' ;;
  *'or exists(select 1 from recovery.journal'*) cat '${answers}/known' 2>/dev/null || echo t ;;
  *'replay.js read'*) echo '{"head":{"seq":3,"digest":"${digest}"},"journal":[],"sent":[]}' ;;
  *'extract(epoch from d.created_at)'*) cat '${answers}/deletion' ;;
  *sha256sum*) cat >'${answers}/inventory'; echo '${'b'.repeat(64)}  -' ;;
  *finish_archive*) echo "$*" >'${answers}/finished'; echo t ;;
  *"operation='external'"*) echo 'retained-by-aliyun/x' ;;
  *) ;;
esac
`
  );
  program('ssh', `[ ! -e '${place}/down' ] || exit 255\nfor last; do :; done\nexec sh -c "$last"\n`);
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
  // The note alone is missing: nobody can say how much the register should know.
  rmSync(join(place, 'far/register.checked'));
  assert.match(run('backup', 'register').stderr, /对不上，没有动它/);
  assert.equal(readFileSync(join(place, 'far/register.momo'), 'utf8'), 'the only one');
  assert.match(run('status').stdout, /登记有问题：/);
});

test('402.6 · 换过备份密钥，或者外面的登记坏了，下一次备份会重新放一份打得开的', t => {
  const { place, run } = server(t);
  const opened = key =>
    spawnSync(process.execPath, [join(root, 'packages/database/dist/seal.js'), 'open'], {
      input: readFileSync(join(place, 'far/register.momo')),
      env: { MOMO_BACKUP_KEY: key },
      encoding: 'utf8'
    }).stdout.includes('"journal"');
  assert.equal(run('backup', 'daily').status, 0);
  const env = readFileSync(join(place, '.env'), 'utf8');
  const next = 'e'.repeat(64);
  writeFileSync(join(place, '.env'), env.replace(/^MOMO_BACKUP_KEY=.*$/m, `MOMO_BACKUP_KEY=${next}`));
  assert.equal(opened(next), false);
  assert.equal(run('backup', 'daily').status, 0);
  assert.equal(opened(next), true);
  writeFileSync(join(place, 'far/register.momo'), 'damaged');
  assert.equal(run('backup', 'daily').status, 0);
  assert.equal(opened(next), true);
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
