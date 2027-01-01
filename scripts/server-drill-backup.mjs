// The part of the server drill about backups: every night, the copy elsewhere, the way back, and what has to be there
// before anyone is invited (MOMO-US-402 AC6 to 8, MOMO-US-508 AC4, MOMO-US-206 AC5). It runs on a server that is already
// deployed. The other machine and the timer are stand-ins: a folder reached through a fake `ssh`, and a fake `crontab`.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import { fakeDigest, fakeReply } from './fake-chat.mjs';
import {
  backups,
  call,
  change,
  compose,
  consoleDomain,
  desk,
  env,
  momo,
  place,
  saved,
  say,
  signIn,
  sql,
  step,
  until,
  works
} from './server-drill-tools.mjs';

const bin = join(place, 'bin');
const far = join(place, 'far');
const down = join(place, 'far-is-down');
const timer = join(place, 'crontab.txt');
export function program(name, text) {
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, name), text);
  chmodSync(join(bin, name), 0o755);
}
export function standIns() {
  // Runs what it is told in the same shell a real one would. It keeps its arguments, to look for secrets in them.
  program(
    'ssh',
    `#!/bin/sh
printf '%s\\n' "$*" >>'${place}/ssh.log'
[ ! -e '${down}' ] || { echo 'connect to host: Connection timed out' >&2; exit 255; }
for last; do :; done
exec sh -c "$last"
`
  );
  program(
    'crontab',
    `#!/bin/sh
case $1 in
  -l) [ -e '${timer}' ] || { echo 'no crontab for drill' >&2; exit 1; }; cat '${timer}' ;;
  -) cat >'${timer}' ;;
esac
`
  );
  env.PATH = `${bin}:${env.PATH}`;
}
const there = () => (existsSync(far) ? readdirSync(far).sort() : []);
const listed = name => readFileSync(join(far, name), 'utf8');
const newest = () => backups().at(-1);
const head = () => sql("select seq||' '||digest from recovery.head");
const json = async (...args) => {
  const response = await call(...args);
  assert.ok([200, 201].includes(response.status), `${args[0]} ${response.status} ${response.text}`);
  return JSON.parse(response.text);
};
const closed = () => assert.rejects(call('/'), 'the page can be reached');
const password = name => /口令：([^（\s]+)/.exec(works('account', name).stdout)[1];
async function person(name) {
  const words = password(name);
  const cookie = await signIn(name, words);
  const conversation = (await json('/api/local/conversations', { method: 'POST', cookie, body: {} })).id;
  return { name, words, cookie, conversation, tell: input => say(cookie, conversation, input) };
}
async function erase({ name, cookie }, key) {
  const { revision } = await json('/api/local/deletions/preview', { method: 'POST', cookie, body: { key } });
  const { id, proof } = await json('/api/local/deletions', { method: 'POST', cookie, body: { key, revision } });
  const progress = () =>
    json(`/api/local/deletions/${id}/status`, { method: 'POST', body: { user: `local:${name}`, proof } }).then(
      result => ({
        ...result,
        ...Object.fromEntries(result.stages.map(({ operation, state }) => [operation, state]))
      })
    );
  return { id, progress };
}
const cleaned = ({ progress }) =>
  until(
    async () => {
      const { online, external } = await progress();
      return online === 'done' && external === 'done';
    },
    30,
    'the worker did not finish'
  );
// As after a leak: new ones in .env that nothing was deployed with. Over the network PostgreSQL asks for the one in force,
// so a program that starts after this has signed in with a new one.
function leaked() {
  for (const role of ['MIGRATE', 'API', 'WORKER', 'CONSOLE'])
    change(`MOMO_DB_${role}_PASSWORD`, randomBytes(16).toString('hex'));
  const key = randomBytes(32).toString('hex');
  change('MOMO_ADMIN_ONCALL_KEY', key);
  return () => assert.equal(sql(`select value=admin.digest('${key}') from admin.secrets where name='service'`), 't');
}
// A few days go by, as far as names can tell.
function age(match, stamp) {
  let count = 0;
  for (const folder of [join(place, 'backups'), far])
    for (const name of readdirSync(folder).filter(name => match(name))) {
      renameSync(join(folder, name), join(folder, `${stamp}-${count++}${name.slice(name.indexOf('-'))}`));
    }
}
const roster = () => {
  let person = 0;
  mkdirSync(join(place, 'duty'), { recursive: true });
  writeFileSync(
    join(place, 'duty/oncall.json'),
    readFileSync(join(place, 'oncall.example.json'), 'utf8').replaceAll('待定', () => `演练${++person}`)
  );
};
const conclusion = (change = {}) => {
  mkdirSync(join(place, 'evidence'), { recursive: true });
  const text = {
    ...JSON.parse(readFileSync(join(place, 'evaluation.example.json'), 'utf8')),
    passed: true,
    date: '2026-12-24',
    decidedBy: '演练',
    report: '演练，不是真的结论',
    reply: { model: 'stand-in' },
    safety: { model: 'stand-in', digest: fakeDigest },
    ...change
  };
  writeFileSync(join(place, 'evidence/409.json'), JSON.stringify(text), { mode: 0o644 });
};

export async function backupDrill({ version }) {
  const secret = `只有我知道的暗号-${randomBytes(6).toString('hex')}`;
  for (const name of [
    'MOMO_OFFSITE',
    'MOMO_BACKUP_DAYS',
    'MOMO_SUPPORT_REGION',
    'MOMO_ADMIN_ALLOW',
    'MOMO_ADMIN_DOMAIN',
    'MOMO_ADMIN_NOTIFY_URL',
    'MOMO_ADMIN_NOTIFY_KIND'
  ])
    change(name, '');
  change('MOMO_SAFETY_PROVIDER', 'off');
  rmSync(join(place, 'duty/oncall.json'), { force: true });
  works('deploy', version);

  step('206.5 · 缺值班表、值班群、后台网址、测试通知、热线、异地备份和 409 结论时，邀请注册打不开，逐条说明');
  const refused = momo('signup', 'open');
  assert.equal(refused.status, 1);
  for (const said of [
    /没有值班表/,
    /没有值班群/,
    /后台没有网址/,
    /值班群还没有收到过测试通知/,
    /没有核对过的求助热线/,
    /没有成功的异地备份/,
    /没有外部模型评测（409）的结论/
  ])
    assert.match(refused.stderr, said);
  assert.match(momo('duty', 'test').stderr, /没有送到：没有值班群/);
  change('MOMO_ADMIN_DOMAIN', consoleDomain);
  assert.equal(sql("select admin.switch_on('registration')"), 'f');

  // As big as a database gets after some time. A small one fits into the pipes between the programs, and nobody notices
  // when one of them stops reading early.
  sql(`create schema drill; create table drill.ballast as
    select string_agg(md5(random()::text||n),'') as body from generate_series(1,160000) n group by n%1000`);

  step('402.6 · 没定存放位置和天数时不备份到外面，说明缺哪一项，状态命令看得出来');
  const unset = momo('backup', 'daily');
  assert.equal(unset.status, 1);
  assert.match(unset.stderr, /没填 MOMO_OFFSITE[\s\S]*没填 MOMO_BACKUP_DAYS/);
  assert.match(momo('backup', 'auto', '03:30').stderr, /没填 MOMO_OFFSITE/);
  assert.match(works('status').stdout, /每日备份：没有打开[\s\S]*还没有成功过[\s\S]*备份有问题：.*没填 MOMO_OFFSITE/);
  change('MOMO_OFFSITE', 'ssh://momo@127.0.0.1/backups');
  assert.match(momo('deploy', version).stderr, /这台服务器自己[\s\S]*没填 MOMO_BACKUP_DAYS/);
  change('MOMO_OFFSITE', `ssh://momo@offsite.invalid:2222${far}`);
  change('MOMO_BACKUP_DAYS', '1');
  works('deploy', version);
  writeFileSync(timer, '15 4 * * * someone-else --percent 5\n');
  works('backup', 'auto', '03:05');
  works('backup', 'auto', '03:30');
  const lines = readFileSync(timer, 'utf8').trim().split('\n');
  assert.equal(lines.length, 3);
  assert.equal(lines[0], '15 4 * * * someone-else --percent 5');
  assert.match(lines[1], /^30 3 \* \* \* cd .* backup daily /);
  assert.match(lines[2], /^\*\/5 \* \* \* \* cd .* backup register /);
  assert.match(works('status').stdout, /每日备份：每天 03:30/);

  // The time of debugging: the switch is on, and the console can read along.
  const operator = { name: 'drill', password: `演练口令-${randomBytes(6).toString('hex')}` };
  works('operator', 'add', operator.name, 'admin', { input: `${operator.password}\n` });
  works('debug', 'open');
  const [gone, forgot, left, late, stays] = [
    await person('gone'),
    await person('forgot'),
    await person('left'),
    await person('late'),
    await person('stays')
  ];
  for (const { tell } of [gone, left, stays]) assert.equal(await tell(secret), fakeReply);
  await forgot.tell('我住在苏州');
  await forgot.tell(secret);

  step('402.6 · 到点的那一次：加密备份和删除登记都到了服务器外，读回来一致，密钥和内容不外露');
  const nightly = works('backup', 'daily');
  const first = newest();
  assert.match(first, /-daily\.momo$/);
  assert.deepEqual(there(), [first, 'register.checked', 'register.momo']);
  for (const file of [join(far, first), join(far, 'register.momo')]) {
    const bytes = readFileSync(file);
    assert.equal(bytes.subarray(0, 12).toString(), 'MOMO-SEAL-1\n', file);
    for (const plain of ['PGDMP', secret, 'local:gone']) assert.ok(!bytes.includes(plain), `${file} ${plain}`);
  }
  assert.ok(readFileSync(join(far, first)).equals(readFileSync(join(place, 'backups', first))));
  assert.match(listed('register.checked'), new RegExp(`Z ${head()}\\n$`));
  const key = /^MOMO_BACKUP_KEY=(.+)$/m.exec(readFileSync(join(place, '.env'), 'utf8'))[1];
  assert.ok(!(nightly.output + readFileSync(join(place, 'ssh.log'), 'utf8')).includes(key));
  assert.match(works('status').stdout, /服务器外的备份：\S+ \S+ 成功\n/);
  assert.doesNotMatch(works('status').stdout, /有问题/);

  step('402.7 · 备份以后：一个人删掉全部，一个人忘记一件事，一个人登出，一个人先说了话再删掉全部');
  const all = await erase(gone, 'all');
  await erase(forgot, 'city');
  assert.equal((await call('/api/local/logout', { method: 'POST', cookie: left.cookie, body: {} })).status, 204);
  await late.tell('备份里没有这一句');
  const lateAll = await erase(late, 'all');
  await Promise.all([all, lateAll].map(cleaned));
  works('debug', 'close');
  works('backup', 'register');
  assert.match(listed('register.checked'), new RegExp(` ${head()}\n$`));

  step('402.7 · 核对记录不见了：恢复不开始，服务照常；登记是这个数据库写的，核对时补上');
  unlinkSync(join(far, 'register.checked'));
  assert.match(momo('restore', first).stderr, /没有开始，服务照常/);
  assert.equal((await call('/')).status, 200);
  works('backup', 'register');
  assert.match(listed('register.checked'), new RegExp(` ${head()}\n$`));

  step('402.6 · 连不上那台机器时命令失败，状态命令写明原因，好了以后自己恢复');
  writeFileSync(down, '');
  const alone = momo('backup', 'daily');
  assert.equal(alone.status, 1);
  assert.match(works('status').stdout, /备份有问题：/);
  sql("update accounts set speech_version=speech_version+1 where user_id='local:stays'");
  assert.equal(momo('backup', 'register').status, 1);
  assert.match(works('status').stdout, /登记有问题：.*连不上服务器外的存放位置/);
  assert.match(momo('deletion', 'finish', all.id).stderr, /连不上服务器外的存放位置/);
  assert.match(momo('restore', first).stderr, /没有开始，服务照常/);
  assert.equal((await call('/')).status, 200);
  unlinkSync(down);
  works('backup', 'register');
  works('backup', 'daily');
  assert.doesNotMatch(works('status').stdout, /有问题/);

  step('402.8 · 还有删除以前的备份时，不能结束这次删除的备份步骤');
  assert.match(
    works('deletion', 'list').stdout,
    new RegExp(`${all.id} {2}.* {2}全部数据 {2}线上完成 外部完成 备份未完成`)
  );
  const early = momo('deletion', 'finish', all.id);
  assert.equal(early.status, 1);
  assert.ok(early.stderr.includes(first), early.stderr);
  assert.equal((await all.progress()).backup, 'queued');

  step('402.7 · 登记对不上时停下，服务不开放，原来的数据库不动。这时换了口令和密钥也能重新开放');
  const note = listed('register.checked');
  writeFileSync(join(far, 'register.checked'), note.replace(/ \d+ \w+\n$/, ` 999 ${'a'.repeat(64)}\n`));
  assert.match(momo('backup', 'daily').stderr, /比这个数据库新，或者对不上/);
  const doubted = momo('restore', first);
  assert.equal(doubted.status, 1);
  assert.match(doubted.stderr, /比现在的数据库新，或者对不上[\s\S]*服务现在关着/);
  await closed();
  assert.match(momo('status').stdout, /服务关着/);
  assert.equal(sql("select count(*) from accounts where user_id='local:gone' and deleted_at is not null"), '1');
  assert.equal(sql("select count(*) from pg_database where datname like 'momo\\_restore\\_%'"), '0');
  // A deployment in between does not open it either.
  assert.match(works('deploy', version).stdout, /服务还关着/);
  await closed();
  writeFileSync(join(far, 'register.checked'), note);
  const reopened = leaked();
  works('reopen', 'debug');
  reopened();
  assert.equal((await call('/')).status, 200);

  step('402.7 · 换了口令和密钥还没部署，从备份恢复：删掉的不回来，旧登录全部失效，其余的都在');
  // Forgetting also takes the messages that were answered with it in mind. What is left has to be the same afterwards.
  const kept = () =>
    sql(`select string_agg(user_id||state||coalesce(input,'')||coalesce(reply,''),'|' order by user_id,source_no) from turns
      where user_id in ('local:forgot','local:left','local:stays') and input is distinct from '恢复以后'`);
  const rest = kept();
  assert.equal(rest.split(secret).length, 3);
  const restored = leaked();
  const back = momo('restore', first);
  assert.match(back.stdout, /备份以后的删除和撤权都已重放/, back.output);
  assert.equal(back.status, 1);
  restored();
  assert.match(back.stderr, /服务仍然关着，没有对外开放，还差：[\s\S]*没有值班表/);
  await closed();
  works('reopen', 'debug');
  for (const { cookie } of [gone, forgot, left, late, stays])
    assert.equal((await call('/api/local/conversations', { cookie })).status, 401);
  for (const { name, words } of [gone, late])
    assert.equal(
      (await call('/api/local/login', { method: 'POST', body: { user: name, password: words } })).status,
      401
    );
  assert.equal(sql("select count(*) from turns where user_id='local:gone' and coalesce(input,reply) is not null"), '0');
  assert.equal(sql("select count(*) from turns where input like '%苏州%'"), '0');
  assert.equal(kept(), rest);
  assert.equal(sql("select count(*) from memory_items where user_id='local:forgot' and key='city'"), '0');
  assert.equal(await say(await signIn(stays.name, stays.words), stays.conversation, '恢复以后'), fakeReply);
  assert.equal(sql("select count(*) from pg_database where datname like 'momo\\_%'"), '0');

  step('508.4 · 调试期的备份恢复后，看聊天和重置口令仍不可用');
  const enter = async () => {
    const response = await desk('/api/login', { method: 'POST', body: operator });
    return { status: response.status, cookie: response.headers['set-cookie']?.[0].split(';')[0] };
  };
  const barred = async () => {
    assert.match(works('debug', 'status').stdout, /关/);
    const { status, cookie } = await enter();
    assert.equal(status, 200);
    const ask = (path, body) => desk(path, { method: 'POST', cookie, body: { reason: '演练', ...body } });
    assert.equal((await ask('/api/chats', { account: stays.name })).status, 403);
    assert.equal((await ask(`/api/accounts/${stays.name}/password`)).status, 403);
  };
  assert.equal((await enter()).status, 401);
  works('operator', 'enable', operator.name);
  await barred();

  step('402.8 · 旧备份过期清掉以后才能结束，外部一步仍写明按对方规则保留');
  await Promise.all([all, lateAll].map(cleaned));
  // What was sent after the backup is in no backup, and the deletion still says where it went.
  assert.deepEqual((await lateAll.progress()).retained, ['external']);
  writeFileSync(join(far, 'copied-by-hand.dump'), '');
  // The command counts a backup as an old one until a minute after the deletion, which it rounds up to the next second.
  // to_char cuts the fraction off, so one second more, or a backup of exactly that second stays and counts as old.
  const line = sql(
    `select to_char((max(created_at)+interval '61 seconds') at time zone 'utc','YYYYMMDD"T"HH24MISS"Z"') from deletions`
  );
  age(name => name.endsWith('.momo') && name !== 'register.momo' && name.split('-')[0] <= line, '20261201T000000Z');
  // Killed halfway, a restore leaves this behind. Its name is newer than the deletion, the backup in it is not.
  sql('create database momo_restore_20991231t000000z');
  assert.match(momo('deletion', 'finish', all.id).stderr, /momo_restore_20991231t000000z（没做完的恢复留下的/);
  // So a backup made right after the deletion would never do. Two seconds more, for what the command rounds up.
  const past = "select now() > max(created_at) + interval '62 seconds' from deletions";
  await until(() => sql(past) === 't', 90, 'the minute after the deletion did not pass');
  works('backup', 'daily');
  assert.equal(sql("select count(*) from pg_database where datname like 'momo\\_restore\\_%'"), '0');
  for (const names of [backups(), there()]) assert.ok(!names.some(name => name.startsWith('20261201')), names.join());
  assert.match(momo('deletion', 'finish', all.id).stderr, /认不出的文件[\s\S]*copied-by-hand\.dump/);
  unlinkSync(join(far, 'copied-by-hand.dump'));
  works('deletion', 'finish', all.id);
  const ended = await all.progress();
  assert.deepEqual([ended.backup, ended.complete, ended.retained], ['done', true, ['external']]);
  assert.equal(momo('deletion', 'finish', all.id).status, 1);

  step('206.5 · 都有了才打开。值班群没收下测试通知就打不开。打开以后少一样，新的注册马上被拒绝，补上就好');
  works('debug', 'open');
  works('backup');
  const debugging = newest();
  works('debug', 'close');
  change('MOMO_SAFETY_PROVIDER', 'local');
  for (const [name, value] of [
    ['MOMO_SUPPORT_REGION', 'CN'],
    ['MOMO_SUPPORT_PHONE', '12356'],
    ['MOMO_SUPPORT_SOURCE', '演练'],
    ['MOMO_SUPPORT_CHECKED', '2026-12-24']
  ])
    change(name, value);
  roster();
  conclusion();
  // The group is a stand-in inside the container of the console.
  const robot = 'http://127.0.0.1:4894';
  const group = path => {
    change('MOMO_ADMIN_NOTIFY_URL', path && `${robot}/${path}`);
    return works('deploy', version).stdout;
  };
  // It may hear about faults as well.
  const tests = () =>
    JSON.parse(
      compose('exec', '-T', 'admin', 'node', '-e', `fetch('${robot}').then(r => r.text()).then(console.log)`)
    ).filter(text => text.includes('测试消息'));
  change('MOMO_ADMIN_NOTIFY_KIND', 'feishu');
  assert.match(group('refuses'), /运行 \.\/momo\.sh duty test/);
  const thrown = momo('duty', 'test');
  assert.equal(thrown.status, 1);
  assert.match(thrown.stderr, /群机器人没有收下，它回答的代号是 19024/);
  assert.ok(!thrown.output.includes(robot));
  const untold = momo('signup', 'open');
  assert.match(untold.stderr, /还差：\n- 值班群还没有收到过测试通知.*\n都补好/);
  assert.match(untold.stderr, /从备份恢复以后要通过上线检查.*\n- 后台在哪里都能打开/);
  group('first');
  const cases = sql('select count(*) from safety_cases');
  // A pause is for the notices about faults.
  works('alerts', 'pause', '60');
  assert.match(works('duty', 'test').stdout, /已送到值班群/);
  works('alerts', 'pause', 'off');
  const [text, ...more] = tests();
  assert.match(text, new RegExp(`这是一条测试消息[^]*https://${consoleDomain}/admin/cases$`));
  assert.equal(more.length, 0);
  assert.equal(sql('select count(*) from safety_cases'), cases);
  // A restore closes the debug switch by itself, so that is nothing to put right.
  works('debug', 'open');
  const opened = works('signup', 'open').stdout;
  works('debug', 'close');
  assert.match(opened, /从备份恢复以后要通过上线检查.*\n- 后台在哪里都能打开/);
  assert.doesNotMatch(opened, /调试开关/);
  const open = async () => (await json('/api/local/register')).open;
  assert.equal(await open(), true);
  // The chat service knows that a notice arrived, and not where.
  const known = compose('exec', '-T', 'api', 'sh', '-c', 'env; cat /evidence/duty.json');
  assert.match(known, /"at": "\d{4}-/);
  assert.ok(!known.includes('4894'));
  for (const [path, said] of [
    ['second', /收到以后换过群/],
    ['', /没有值班群/]
  ]) {
    assert.match(group(path), /邀请注册开着，但现在不接受新的注册，因为：\n- 值班群还没有收到过测试通知/);
    assert.equal(await open(), false, path);
    assert.match(works('signup', 'status').stdout, /收到以后换过群/);
    assert.match(momo('signup', 'open').stderr, said);
    if (!path) group('second');
    works('duty', 'test');
    assert.equal(await open(), true, path);
  }
  const without = async (file, said, text) => {
    const path = join(place, file);
    const before = readFileSync(path);
    if (text === undefined) unlinkSync(path);
    else writeFileSync(path, text);
    assert.equal(await open(), false, file);
    assert.match(works('signup', 'status').stdout, said);
    assert.match(momo('signup', 'open').stderr, said);
    writeFileSync(path, before);
    assert.equal(await open(), true, file);
  };
  await without('duty/oncall.json', /没有值班表/);
  await without('evidence/409.json', /没有外部模型评测（409）的结论/);
  await without('evidence/offsite.json', /没有成功的异地备份/, '{ "at": "2026-12-01T00:00:00Z" }');
  conclusion({ reply: { model: 'another' } });
  assert.match(momo('signup', 'open').stderr, /测的不是现在用的模型/);
  conclusion();

  step('508.4 · 收紧以后恢复调试期的备份：检查没通过就不对外开放，也不能按调试开放');
  change('MOMO_ADMIN_ALLOW', '127.0.0.1/32 192.168.0.0/16 172.16.0.0/12 10.0.0.0/8');
  works('deploy', version);
  assert.match(works('launch-check').stdout, /^通过/);
  assert.ok(there().includes('register.public'));
  // A server that opened signup before it was upgraded has written neither of the two. Its database knows.
  unlinkSync(join(place, 'state/public'));
  unlinkSync(join(far, 'register.public'));
  change('MOMO_ADMIN_ALLOW', '');
  const loose = momo('restore', debugging);
  assert.equal(loose.status, 1);
  assert.match(loose.stderr, /后台在哪里都能打开/);
  assert.doesNotMatch(loose.stderr, /调试开关还开着/);
  await closed();
  assert.match(momo('reopen', 'debug').stderr, /不能再按调试开放/);
  await closed();
  change('MOMO_ADMIN_ALLOW', '127.0.0.1/32 192.168.0.0/16 172.16.0.0/12 10.0.0.0/8');
  // People could write then, and nobody could open a case.
  assert.match(momo('reopen').stderr, /还差：\n- 没有能登录后台的值班账号，.*operator enable <账号名>\n都补好/);
  await closed();
  works('operator', 'enable', operator.name);
  works('reopen');
  assert.equal((await call('/')).status, 200);
  assert.equal(await open(), false);
  await barred();

  step('402.7 · 整台服务器没了：新装的一台不会盖掉外面的登记，不加 lost 恢复不了，登记缺了也不行');
  works('backup', 'daily');
  const last = there()
    .filter(name => name.endsWith('-daily.momo'))
    .at(-1);
  compose('down', '-v');
  for (const name of ['state', 'backups', 'evidence']) rmSync(join(place, name), { recursive: true, force: true });
  works('deploy', version);
  const register = readFileSync(join(far, 'register.momo'));
  assert.match(momo('backup', 'daily').stderr, /先从备份恢复/);
  assert.ok(readFileSync(join(far, 'register.momo')).equals(register));
  const fresh = momo('restore', last);
  assert.match(fresh.stderr, /才在命令最后加 lost/);
  await closed();
  renameSync(join(far, 'register.momo'), join(place, 'register.away'));
  assert.match(momo('restore', last, 'lost').stderr, /没有删除登记[\s\S]*服务现在关着/);
  await closed();
  renameSync(join(place, 'register.away'), join(far, 'register.momo'));
  const found = momo('restore', last, 'lost');
  assert.match(found.stdout, /删除登记最后一次复制出来是[\s\S]*都已重放/, found.output);
  assert.match(found.stdout, new RegExp(`^ {2}\\./momo\\.sh operator enable ${operator.name}  # 管理员$`, 'm'));
  assert.match(found.stderr, /值班群还没有收到过测试通知[\s\S]*没有成功的异地备份/);
  // This one never let anybody in. The one before it did.
  assert.match(momo('reopen', 'debug').stderr, /不能再按调试开放/);
  await closed();
  assert.equal(sql("select count(*) from accounts where user_id='local:gone' and deleted_at is not null"), '1');
  assert.equal(kept(), rest);
  // The missing piece can be made while nobody gets in.
  works('backup', 'daily');
  works('duty', 'test');
  conclusion();
  works('operator', 'enable', operator.name);
  works('reopen');
  assert.equal(await say(await signIn(stays.name, stays.words), stays.conversation, '新服务器上'), fakeReply);
  assert.match(saved('history'), /restore .*\n.*reopen/);
}
