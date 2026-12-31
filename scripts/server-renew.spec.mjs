import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import test from 'node:test';
import { backupKey, open } from '../packages/database/dist/seal.js';
import { keep, matches } from '../packages/probe/dist/secret.js';
import { changing, runUntil, trap } from './server-kill.mjs';
import { daysAgo, sealed, server } from './server-stand-in.mjs';

// MOMO-US-413 AC3 to 5, without Docker. The drills do the same with a real database (server-drill-renew.mjs).
//   MOMO_KILL=all node --test scripts/server-renew.spec.mjs
// stops before and after every program that changes something, which takes a while. Without it only before them, and for the
// key only where a file takes its place, here or there.
const all = process.env.MOMO_KILL === 'all';
const old = 'c'.repeat(64);

async function opens(key, file) {
  const to = new PassThrough().resume();
  return open(backupKey(key), Readable.from([readFileSync(file)]), to).then(
    () => true,
    () => false
  );
}
const settings = place => readFileSync(join(place, '.env'), 'utf8');
function keys(place) {
  const find = name => new RegExp(`^${name}=(.*)$`, 'm').exec(settings(place))?.[1] ?? '';
  return { now: find('MOMO_BACKUP_KEY'), before: find('MOMO_BACKUP_KEY_OLD').split(',').filter(Boolean) };
}
const sealedFiles = place =>
  ['backups', 'far'].flatMap(folder =>
    readdirSync(join(place, folder))
      .filter(name => name.endsWith('.momo'))
      .map(name => join(place, folder, name))
  );

const stoppable = (it, names) => {
  trap(it.place, names, it.options.env.PATH);
  it.program('sleep', '');
};
const until = (it, ...args) => runUntil(it.place, it.options.env, ...args);
// What the operator is told to do after a killed command. The other lock goes by itself after half an hour.
function unlock({ place }) {
  rmSync(join(place, 'state/lock'), { recursive: true, force: true });
  if (existsSync(join(place, 'state/register-lock'))) utimesSync(join(place, 'state/register-lock'), 0, 0);
}
// Runs `once` for every step until the command gets to its end without having met it.
async function everyStep(once) {
  const cases = (function* () {
    for (let step = 1; ; step++) for (const when of all ? ['before', 'after'] : ['before']) yield [step, when];
  })();
  let count = 0;
  let done = false;
  const work = async () => {
    while (!done) {
      const [step, when] = cases.next().value;
      if (await once(step, when)) count++;
      else done = true;
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, work));
  return count;
}
const hidden = (output, ...secrets) => {
  for (const secret of secrets) assert.ok(!output.includes(secret), 'a secret was printed');
};

function withBackups(t, change = {}) {
  const it = server(t, change);
  const before = daysAgo(3);
  for (const folder of ['backups', 'far']) writeFileSync(join(it.place, folder, before), sealed(old, 'an older one'));
  return { ...it, before };
}
async function renewed(it) {
  const { now, before } = keys(it.place);
  assert.match(now, /^[0-9a-f]{64}$/);
  // One new key, not one for each time it was run.
  assert.deepEqual(before, [old]);
  const made = it.list('backups').at(-1);
  assert.notEqual(made, it.before);
  for (const file of [join('backups', made), join('far', made), join('far', 'register.momo')]) {
    assert.ok(await opens(now, join(it.place, file)), file);
    assert.ok(!(await opens(old, join(it.place, file))), `the old key opens ${file}`);
  }
  assert.ok(await opens(old, join(it.place, 'far', it.before)));
  for (const left of ['state/backup-key.next', '.env.partial', 'state/lock', 'state/register-lock'])
    assert.ok(!existsSync(join(it.place, left)), left);
  return now;
}

test('413.3 · 换备份密钥：新的备份和服务器外的登记用新的，旧的打不开，不显示，提醒分开另存', async t => {
  const it = withBackups(t, { MOMO_REPLY_API_KEY: '"a b" #1' });
  assert.equal(it.run('backup', 'daily').status, 0);
  const kept = settings(it.place);
  const { status, output } = it.run('renew', 'backup-key');
  assert.equal(status, 0, output);
  const now = await renewed(it);
  hidden(output + readFileSync(join(it.place, 'state/history'), 'utf8'), old, now);
  assert.match(output, /分开另存到这台服务器以外的地方[\s\S]*以前的备份还要用旧密钥打开/);
  assert.equal(
    settings(it.place),
    kept.replace(`MOMO_BACKUP_KEY=${old}`, `MOMO_BACKUP_KEY=${now}\nMOMO_BACKUP_KEY_OLD=${old}`)
  );
  assert.equal(statSync(join(it.place, '.env')).mode & 0o777, 0o600);
  assert.doesNotMatch(it.run('status').stdout, /有问题|没有做完/);

  // The backup from before, and the last register, can both still be used.
  const back = it.run('restore', it.before);
  assert.match(back.stdout, /都已重放/, back.output);
  // Again: the first one is kept too.
  rmSync(join(it.place, 'state/closed'), { force: true });
  assert.equal(it.run('renew', 'backup-key').status, 0);
  assert.deepEqual(keys(it.place).before, [now, old]);
});

test('413.3 · 服务器外连不上，或者登记对不上，就不开始，还用原来的密钥', async t => {
  for (const [spoil, said] of [
    [it => writeFileSync(join(it.place, 'down'), ''), /没有开始[\s\S]*连不上服务器外的存放位置/],
    [it => it.answer('known', 'f'), /没有开始[\s\S]*对不上/]
  ]) {
    const it = withBackups(t);
    assert.equal(it.run('backup', 'daily').status, 0);
    const kept = settings(it.place);
    spoil(it);
    const { status, stderr } = it.run('renew', 'backup-key');
    assert.equal(status, 1);
    assert.match(stderr, said);
    assert.equal(settings(it.place), kept);
    assert.ok(!existsSync(join(it.place, 'state/backup-key.next')));
  }
});

test('413.3 · 没有打开每日备份时，只在这台服务器上换', async t => {
  const it = withBackups(t, { MOMO_OFFSITE: '', MOMO_BACKUP_DAYS: '' });
  const { status, output } = it.run('renew', 'backup-key');
  assert.equal(status, 0, output);
  const made = join(it.place, 'backups', it.list('backups').at(-1));
  assert.ok((await opens(keys(it.place).now, made)) && !(await opens(old, made)));
});

test('413.5 · 换密钥在任何一步被强制结束，备份都打得开，再运行一次能做完', async t => {
  const count = await everyStep(async (step, when) => {
    const it = withBackups(t);
    stoppable(it, all ? changing : ['mv', 'ssh']);
    const { killed, status, output, given } = await until(it, step, when, 'renew', 'backup-key');
    const at = `${step} ${when} ${given().split('\n').at(-2)}`;
    if (!killed) {
      assert.equal(status, 0, output);
      await renewed(it);
      return false;
    }
    const { now, before } = keys(it.place);
    assert.ok([now, ...before].includes(old), at);
    for (const file of sealedFiles(it.place)) {
      const found = await Promise.all([now, ...before].map(key => opens(key, file)));
      assert.ok(found.includes(true), `${at} ${file}`);
    }
    unlock(it);
    // Killed after its last word, it had nothing left to do.
    if (!/以后才能删掉旧的/.test(output) || existsSync(join(it.place, 'state/backup-key.next'))) {
      const again = await until(it, 0, 'before', 'renew', 'backup-key');
      assert.equal(again.status, 0, `${at} ${again.output}`);
      hidden(again.output, now, old);
    }
    hidden(output + given(), await renewed(it), old);
    return true;
  });
  t.diagnostic(`${count} 个位置`);
  assert.ok(count >= 15, String(count));
});

const passwords = { sample: 'sample-password', another: 'another-password' };
async function withAccounts(t) {
  const it = server(t);
  const people = [
    ['another', 'command'],
    ['guest', 'invited'],
    ['newcomer', 'open'],
    ['sample', 'command'],
    ['sampler', 'unknown']
  ];
  const lines = people.map(async ([name, origin]) => {
    const { salt, key } = await keep(passwords[name] ?? `${name}-password`);
    return `${name} ${origin} ${salt}:${key}\n`;
  });
  it.answer('accounts', (await Promise.all(lines)).join(''));
  const accounts = () =>
    Object.fromEntries(
      readFileSync(join(it.place, 'answers/accounts'), 'utf8')
        .trim()
        .split('\n')
        .map(line => {
          const [name, , salt, key] = line.split(/[ :]/);
          return [name, { salt, key }];
        })
    );
  return { ...it, accounts };
}
function given(place, file = 'new-passwords') {
  const path = join(place, 'state', file);
  if (!existsSync(path)) return {};
  assert.equal(statSync(path).mode & 0o777, 0o600);
  const lines = readFileSync(path, 'utf8').trim().split('\n');
  return Object.fromEntries(lines.map(line => /^(\S+) password=([0-9a-f]{20})$/.exec(line).slice(1)));
}

test('413.4 · 测试账号各换一个不同的口令，只写进一个只有管理员能读的文件，别的账号不动', async t => {
  const it = await withAccounts(t);
  const before = it.accounts();
  const { status, output } = it.run('renew', 'accounts');
  assert.equal(status, 0, output);
  const words = given(it.place);
  assert.deepEqual(Object.keys(words), ['another', 'sample']);
  assert.notEqual(words.sample, words.another);
  const after = it.accounts();
  for (const [name, word] of Object.entries(words)) {
    assert.ok(await matches(word, after[name]));
    assert.ok(!(await matches(passwords[name], after[name])));
  }
  for (const name of ['guest', 'newcomer', 'sampler']) assert.deepEqual(after[name], before[name]);
  hidden(output + readFileSync(join(it.place, 'state/history'), 'utf8'), ...Object.values(words));
  assert.match(output, /已换 2 个测试账号的口令：another sample[\s\S]*没有登记是怎么来的，没有动：sampler/);

  // Not over a file that nobody has put away yet.
  assert.match(it.run('renew', 'accounts').stderr, /新口令还在 state\/new-passwords/);
  assert.match(it.run('status').stdout, /新口令还在 state\/new-passwords/);
  rmSync(join(it.place, 'state/new-passwords'));
  assert.equal(it.run('renew', 'accounts', 'sampler').status, 0);
  assert.deepEqual(Object.keys(given(it.place)), ['sampler']);
});

test('413.4 · 写了名字就只换那几个；有一个是用户自己的或者不存在，就一个都不换', async t => {
  const it = await withAccounts(t);
  const before = it.accounts();
  for (const [name, said] of [
    ['guest', /guest 是用户自己注册的/],
    ['newcomer', /newcomer 是用户自己注册的/],
    ['sampl', /没有 sampl 这个账号/],
    ["x';--", /只能用小写字母/]
  ]) {
    const { status, stderr } = it.run('renew', 'accounts', 'sample', name);
    assert.equal(status, 1);
    assert.match(stderr, said);
  }
  assert.deepEqual(it.accounts(), before);
  assert.ok(!existsSync(join(it.place, 'state/new-passwords.next')));
  assert.equal(it.run('renew', 'accounts', 'sample').status, 0);
  assert.deepEqual(Object.keys(given(it.place)), ['sample']);
  assert.deepEqual(it.accounts().another, before.another);
});

test('413.5 · 换口令在任何一步被强制结束，每个账号都有一个口令打得开，再运行一次能做完', async t => {
  const count = await everyStep(async (step, when) => {
    const it = await withAccounts(t);
    stoppable(it, changing);
    const { killed, status, output, given: args } = await until(it, step, when, 'renew', 'accounts');
    if (!killed) {
      assert.equal(status, 0, output);
      return false;
    }
    const known = { ...given(it.place, 'new-passwords.next'), ...given(it.place) };
    const halfway = it.accounts();
    for (const name of Object.keys(passwords)) {
      const works = [passwords[name], known[name]].filter(Boolean).map(word => matches(word, halfway[name]));
      assert.ok((await Promise.all(works)).includes(true), `${step} ${when} ${name}`);
    }
    unlock(it);
    const finished = existsSync(join(it.place, 'state/new-passwords'));
    const again = await until(it, 0, 'before', 'renew', 'accounts');
    // Killed after the last step, it has nothing left to do and says so.
    assert.equal(again.status, finished ? 1 : 0, again.output);
    if (finished) assert.match(again.output, /上一次已经换完/);
    const words = given(it.place);
    assert.deepEqual(Object.keys(words), ['another', 'sample']);
    const after = it.accounts();
    for (const [name, word] of Object.entries(words)) assert.ok(await matches(word, after[name]), `${step} ${name}`);
    assert.ok(!existsSync(join(it.place, 'state/new-passwords.next')));
    hidden(output + again.output + args(), ...Object.values(words), ...Object.values(known));
    return true;
  });
  t.diagnostic(`${count} 个位置`);
  assert.ok(count >= 10, String(count));
});
