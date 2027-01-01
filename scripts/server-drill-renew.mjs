// The part of the server drill about secrets that got out (MOMO-US-413 AC3 to 5): a new key for the backups, new passwords
// for the test accounts, and both of them killed on the way. It runs on a server that is already deployed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { scryptSync } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runUntil, trap } from './server-kill.mjs';
import {
  backups,
  call,
  change,
  compose,
  env,
  momo,
  place,
  saved,
  signIn,
  sql,
  step,
  works
} from './server-drill-tools.mjs';

const far = join(place, 'far');
const settings = () => readFileSync(join(place, '.env'), 'utf8');
const key = name => new RegExp(`^${name}=(.*)$`, 'm').exec(settings())?.[1];
const fresh = join(place, 'state/new-passwords');
function opens(value, file) {
  const seal = ['run', '--rm', '-i', '--network', 'none', '-e', 'MOMO_BACKUP_KEY', `momo-server:${saved('current')}`];
  try {
    execFileSync('docker', [...seal, 'node', 'packages/database/dist/seal.js', 'open'], {
      input: readFileSync(file),
      env: { ...env, MOMO_BACKUP_KEY: value },
      stdio: ['pipe', 'ignore', 'ignore']
    });
    return true;
  } catch {
    return false;
  }
}
const files = () =>
  [join(place, 'backups'), far].flatMap(folder =>
    readdirSync(folder)
      .filter(name => name.endsWith('.momo'))
      .map(name => join(folder, name))
  );
const words = (file = fresh) =>
  existsSync(file)
    ? Object.fromEntries(
        readFileSync(file, 'utf8')
          .trim()
          .split('\n')
          .map(line => line.split(' password='))
      )
    : {};
// As the API works it out, without using up the few wrong tries that one name has.
const fits = (name, word) => {
  const [salt, verifier] = sql(`select salt,verifier from local_credentials where user_id='local:${name}'`).split('|');
  return scryptSync(word, salt, 64).toString('hex') === verifier;
};
const login = async (user, password) =>
  (await call('/api/local/login', { method: 'POST', body: { user, password } })).status;
const signedIn = async cookie => (await call('/api/local/conversations', { cookie })).status === 200;
async function person(name) {
  const password = /口令：([^（\s]+)/.exec(works('account', name).stdout)[1];
  const cookie = await signIn(name, password);
  const { text } = await call('/api/local/recovery-code', { method: 'POST', cookie, body: {} });
  return { name, password, cookie, code: JSON.parse(text).code };
}
const recover = async ({ name, code }) =>
  (await call('/api/local/recover', { method: 'POST', body: { user: name, code, next: 'chosen-after-recovery' } }))
    .status;
// Nobody can log in to the console after a restore, so the service stays closed until somebody may again (MOMO-US-504).
// This does what the command says to do.
const restore = backup => {
  const { stdout } = momo('restore', backup);
  assert.match(stdout, /都已重放/);
  assert.ok(existsSync(join(place, 'state/closed')));
  works('operator', 'enable', /operator enable (\S+) {2}# 管理员/.exec(stdout)[1]);
  works('reopen');
};
// Kills the command before one program after another. Each run goes on from what the one before left, until one gets to
// the end. What its message says to take away is taken away in between.
async function everyStep(check, ...args) {
  for (let at = 1; ; at++) {
    const { killed, status, output } = await runUntil(place, env, at, 'before', ...args);
    writeFileSync(join(place, 'stop'), '');
    if (!killed) {
      assert.equal(status, 0, output);
      assert.ok(at > 5, 'it was not killed');
      return console.log(`  ${at - 1} 个位置`);
    }
    for (const name of ['lock', 'register-lock']) rmSync(join(place, 'state', name), { recursive: true, force: true });
    check(`${at} ${readFileSync(join(place, 'arguments'), 'utf8').split('\n').at(-2)}`);
  }
}

export async function renewDrill({ version }) {
  rmSync(far, { recursive: true, force: true });
  change('MOMO_OFFSITE', `ssh://momo@offsite.invalid:2222${far}`);
  change('MOMO_BACKUP_DAYS', '7');
  works('deploy', version);
  works('backup', 'daily');
  const [older, old] = [backups().at(-1), key('MOMO_BACKUP_KEY')];

  step('413.3 · 换备份密钥：新的备份和服务器外的登记只有新密钥打得开，旧的备份仍能恢复，密钥不显示');
  const { output } = works('renew', 'backup-key');
  const now = key('MOMO_BACKUP_KEY');
  assert.match(now, /^[0-9a-f]{64}$/);
  assert.ok(now !== old && key('MOMO_BACKUP_KEY_OLD') === old);
  for (const file of [
    join(place, 'backups', backups().at(-1)),
    join(far, backups().at(-1)),
    join(far, 'register.momo')
  ])
    assert.ok(opens(now, file) && !opens(old, file), file);
  assert.ok(opens(old, join(far, older)));
  assert.match(output, /分开另存/);
  works('deploy', version);
  for (const value of [old, now]) assert.ok(!(output + saved('history')).includes(value), 'a key was printed');
  restore(older);

  const [one, two] = [await person('sample-one'), await person('sample-two')];
  const others = [await person('guest'), await person('newcomer'), await person('early')];
  sql(`update registrations set origin='invited',invitation_id=gen_random_uuid(),birth_year=1990,contact_name='演练',
    contact_phone='00000000000' where user_id='local:guest'`);
  sql("update registrations set origin='open' where user_id='local:newcomer'");
  sql("delete from registrations where user_id='local:early'");
  works('backup');
  const earlier = backups().at(-1);
  trap(place, ['docker', 'mv'], env.PATH);

  step('413.5 · 换口令在每一步被强制结束，每个账号都有一个口令打得开，再运行一次能做完');
  await everyStep(
    at => {
      for (const { name, password } of [one, two]) {
        const known = [password, words()[name], words(`${fresh}.next`)[name]].filter(Boolean);
        assert.ok(
          known.some(word => fits(name, word)),
          `${at}: ${name}`
        );
      }
    },
    'renew',
    'accounts'
  );

  step('413.4 · 测试账号的旧口令、旧恢复码和登录都没用了，新口令各不相同，别人的账号不动');
  const given = words();
  assert.equal(statSync(fresh).mode & 0o777, 0o600);
  for (const person of [one, two]) {
    assert.equal(await login(person.name, person.password), 401);
    assert.equal(await recover(person), 401);
    assert.equal(await signedIn(person.cookie), false);
    assert.equal(await login(person.name, given[person.name]), 200);
  }
  assert.notEqual(given[one.name], given[two.name]);
  for (const { name, password, cookie } of others) {
    assert.ok(!(name in given) && (await signedIn(cookie)), name);
    assert.equal(await login(name, password), 200);
  }
  assert.equal(await recover(others[0]), 200);
  const audit = sql("select a.* from admin.audit a where operator_name='服务器命令' and action='password_reset'");
  assert.ok(audit.includes('local:sample-one') && !/guest|newcomer|early/.test(audit));
  const seen = [audit, saved('history'), compose('logs', '--no-color'), readFileSync(join(place, 'arguments'), 'utf8')];
  for (const word of Object.values(given)) assert.ok(!seen.join().includes(word), 'a password was written down');
  assert.match(momo('renew', 'accounts').stderr, /新口令还在 state\/new-passwords/);
  unlinkSync(fresh);
  assert.match(momo('renew', 'accounts', 'sample-one', 'guest').stderr, /guest 是用户自己注册的/);
  assert.match(works('renew', 'accounts', 'early').stdout, /已换 1 个测试账号的口令：early/);
  assert.equal(await login('early', words().early), 200);

  step('413.4 · 从换口令以前的备份恢复，旧口令不会回来，再换一次就能登录');
  unlinkSync(fresh);
  restore(earlier);
  assert.equal(await login(one.name, one.password), 401);
  works('renew', 'accounts');
  assert.equal(await login(one.name, words()[one.name]), 200);

  step('413.5 · 换备份密钥在每一步被强制结束，备份都打得开，再运行一次能做完');
  await everyStep(
    at => {
      const known = [key('MOMO_BACKUP_KEY'), ...key('MOMO_BACKUP_KEY_OLD').split(',')];
      assert.ok(known.includes(old) && known.includes(now), at);
      const last = files().sort().at(-1);
      assert.ok(
        known.some(value => opens(value, last)),
        `${at}: ${last}`
      );
    },
    'renew',
    'backup-key'
  );
  const known = [key('MOMO_BACKUP_KEY'), now, old];
  assert.equal(key('MOMO_BACKUP_KEY_OLD'), `${now},${old}`);
  for (const file of files())
    assert.ok(
      known.some(value => opens(value, file)),
      file
    );
  assert.ok(opens(known[0], join(far, 'register.momo')) && !opens(now, join(far, 'register.momo')));
  assert.ok(!known.some(value => readFileSync(join(place, 'arguments'), 'utf8').includes(value)), 'a key was listed');
  assert.doesNotMatch(works('status').stdout, /有问题|没有做完/);
}
