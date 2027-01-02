import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  signupNoticeVersion,
  type AgentProfile,
  type AppTokens,
  type Conversations,
  type EmergencyContact,
  type LoginRecord,
  type SignupState
} from '@meetmomo/momo-contract';
import { connect, sql } from '../../../packages/database/dist/index.js';
import { appleAccounts } from '../../api/dist/chat/apple.js';
import { fakeApple, nonceOf } from '../../api/tests/apple-fixture.ts';
import { deviceLab } from '../../api/tests/device-lab.ts';
import { apiClient, type Fetch } from '../src/client.ts';

// Coming in on the phone (MOMO-US-615): the app's own client against the real server. Apple is a fake one.
const operator = connect(process.env.TEST_OPERATOR_URL, 1);
const open = (on: boolean) => operator.execute(sql`select admin.set_switch('registration',${on})`);
test.before(() => open(true));
test.after(async () => {
  await open(false);
  await operator.$client.end();
});

async function install(t: TestContext, signup: 'anyone' | 'invited' | 'closed' = 'anyone') {
  const apple = fakeApple();
  const lab = await deviceLab(t, {
    ...(signup !== 'closed' && {
      server: {
        idleMs: 3_600_000,
        maxMs: 3_600_000,
        signup: signup === 'anyone' ? signup : true,
        apple: appleAccounts(apple.settings, { fetch: apple.fetch })
      }
    })
  });
  const phone = (go = fetch as unknown as Fetch) => {
    let tokens: AppTokens | undefined;
    const ended: string[] = [];
    const client = apiClient({
      server: lab.origin,
      app: 'ios/1.0.0',
      fetch: go,
      vault: { read: async () => tokens, write: async next => void (tokens = next) },
      ended: why => ended.push(why)
    });
    return { client, ended, tokens: () => tokens };
  };
  return { apple, phone };
}
const agreement = { notice: signupNoticeVersion, agreed: true, clientName: '测试手机', timezone: 'Asia/Shanghai' };

test('615.1 · 新手机注册后直接能聊天，另一台手机用同样的口令能登录', async t => {
  const { phone } = await install(t);
  const { client } = phone();
  const state = await client.open<SignupState>('GET', '/register');
  assert.deepEqual(state, { open: true, notice: signupNoticeVersion, anyone: true, apple: true });
  const form = { user: `u${randomUUID().slice(0, 12)}`, password: 'sample-password' };
  assert.equal(await client.enter('/register', { ...form, ...agreement }), `local:${form.user}`);
  assert.ok((await client.call<{ code: string }>('POST', '/recovery-code', {})).code);
  assert.ok((await client.call<{ id: string }>('POST', '/conversations')).id);
  assert.equal(await phone().client.enter('/login', form), `local:${form.user}`);
});

test('615 · 退出时服务器确认了，那边也就停了。没有网时手机照样退出，那次登录能在另一台手机上停掉', async t => {
  const { phone } = await install(t);
  let down = false;
  const go: Fetch = async (url, init) => {
    if (down) throw new TypeError('Network request failed');
    return fetch(url, init);
  };
  const [left, other] = [phone(go), phone()];
  const form = { user: `u${randomUUID().slice(0, 12)}`, password: 'sample-password' };
  await left.client.enter('/register', { ...form, ...agreement });
  await other.client.enter('/login', form);
  const logins = () => other.client.call<LoginRecord[]>('GET', '/sessions');
  assert.equal(await left.client.logout(), true);
  assert.equal((await logins()).length, 1);
  await left.client.enter('/login', form);
  down = true;
  assert.equal(await left.client.logout(), false);
  assert.equal(left.tokens(), undefined);
  const still = (await logins()).filter(({ current }) => !current);
  assert.equal(still.length, 1);
  await other.client.call('DELETE', `/sessions/${still[0]!.id}`);
  assert.equal((await logins()).length, 1);
  // The page takes this answer for done (MOMO-US-613).
  await assert.rejects(other.client.call('DELETE', `/sessions/${still[0]!.id}`), { code: 'not_found' });
});

test('615 · 服务器停掉了前一个人的登录，答复却丢了，这时换人登录：后来的人不会被退掉，还能接着用', async t => {
  const { phone } = await install(t);
  const lost = Promise.withResolvers<never>();
  let arrived = false;
  const go: Fetch = async (url, init) => {
    const answer = await fetch(url, init);
    if (!url.endsWith('/logout')) return answer;
    arrived = true;
    return lost.promise;
  };
  const { client, tokens, ended } = phone(go);
  const [before, after] = [0, 1].map(() => ({ user: `u${randomUUID().slice(0, 12)}`, password: 'sample-password' }));
  await client.enter('/register', { ...before, ...agreement });
  const leaving = client.logout();
  while (!arrived) await new Promise(resolve => setTimeout(resolve, 20));
  // Another page asks meanwhile, and hears that the login is over.
  await assert.rejects(client.call('GET', '/conversations'), { code: 'signed_out' });
  assert.deepEqual([tokens(), ended], [undefined, ['signed_out']]);
  await client.enter('/register', { ...after, ...agreement });
  lost.reject(new TypeError('Network request failed'));
  await leaving;
  assert.equal(tokens()?.user, `local:${after!.user}`);
  assert.equal((await client.call<Conversations>('GET', '/conversations')).user, `local:${after!.user}`);
  assert.equal((await client.call<LoginRecord[]>('GET', '/sessions')).length, 1);
});

// What the app and the page count on when an answer got lost: how the server refuses the second try, and what helps then.
test('404.11、509.5、509.6 · 答复丢了以后再试一次：服务器说名字用过、恢复码不对，但口令已经能登录，用口令能换到新的恢复码', async t => {
  const { phone } = await install(t);
  const { client } = phone();
  const user = `u${randomUUID().slice(0, 12)}`;
  const code = async (body: object) => (await client.call<{ code: string }>('POST', '/recovery-code', body)).code;
  const first = { user, password: 'sample-password' };
  await phone().client.enter('/register', { ...first, ...agreement });
  await assert.rejects(client.enter('/register', { ...first, ...agreement }), { code: 'name_taken', retry: false });
  await client.enter('/login', first);
  const unseen = await code({});
  await assert.rejects(code({}), { code: 'changed', retry: false });
  const seen = await code({ password: first.password });
  assert.notEqual(seen, unseen);
  const recover = (code: string) => client.open('POST', '/recover', { user, code, next: 'another-password' });
  await assert.rejects(recover(unseen), { code: 'wrong_password', retry: false });
  await recover(seen);
  await assert.rejects(recover(seen), { code: 'wrong_password', retry: false });
  await client.enter('/login', { user, password: 'another-password' });
  await recover(await code({ password: 'another-password' }));
});

test('615.3、615.7 · 用 Apple 注册、换一台登录、全部删除，一路走完', async t => {
  const { apple, phone } = await install(t);
  const subject = randomUUID();
  const vouched = () => apple.statement(subject, nonceOf());
  const { client, ended, tokens } = phone();
  await assert.rejects(client.enter('/login/apple', await vouched()), { code: 'signup_needed' });
  assert.equal(tokens(), undefined);
  const user = await client.enter('/register/apple', { ...(await vouched()), ...agreement });
  const { signIn } = await client.call<Conversations>('GET', '/conversations');
  assert.deepEqual(signIn, ['apple']);
  const other = phone();
  assert.equal(await other.client.enter('/login/apple', await vouched()), user);
  // No password to change, and trying does not throw anybody out.
  await assert.rejects(client.call('POST', '/password', { current: 'whatever-it-is', next: 'another-password' }));
  assert.deepEqual(ended, []);
  const { revision } = await client.call<{ revision: string }>('POST', '/deletions/preview', { key: 'all' });
  const body = { key: 'all', revision, extras: [], appleCode: apple.code(subject) };
  const receipt = await client.call<{ apple?: string }>('POST', '/deletions', body);
  assert.equal(receipt.apple, 'ended');
  await assert.rejects(other.client.call('GET', '/conversations'), { code: 'signed_out' });
  assert.deepEqual(other.ended, ['signed_out']);
  await assert.rejects(client.enter('/login/apple', await vouched()), { code: 'signup_needed' });
});

test('611.8 · 用 Apple 注册、没有口令的人，在手机上也能改 Momo 的名字和语气；别处先改过就不会盖掉', async t => {
  const { apple, phone } = await install(t);
  const subject = randomUUID();
  const vouched = () => apple.statement(subject, nonceOf());
  const [mine, other] = [phone().client, phone().client];
  await mine.enter('/register/apple', { ...(await vouched()), ...agreement });
  await other.enter('/login/apple', await vouched());
  const agent = async ({ call }: typeof mine) => (await call<Conversations>('GET', '/conversations')).agent!;
  const { version } = await agent(mine);
  const written = { name: '小满', description: '养了一盆薄荷', style: '短一点' };
  const saved = await mine.call<AgentProfile>('PUT', '/agent', { ...written, version });
  assert.deepEqual(await agent(other), saved);
  assert.deepEqual([saved.name, saved.style], [written.name, written.style]);
  await assert.rejects(other.call('PUT', '/agent', { ...written, name: '团子', version }), { code: 'changed' });
  const wrong = { ...written, name: '#', version: saved.version };
  await assert.rejects(other.call('PUT', '/agent', wrong), { code: 'invalid_request' });
  assert.equal((await agent(mine)).name, '小满');
});

test('404.7 · 凭邀请码注册的人在手机上看得到、换得了紧急联系人，写错的和没说过征得同意的不收', async t => {
  const { phone } = await install(t, 'invited');
  const { client } = phone();
  const issued = await operator.execute<{ code: string }>(
    sql`select code from admin.issue_invitation(null,'服务器命令',1,1)`
  );
  const first = { name: '小林', phone: '+86 138 0000 0000' };
  await client.enter('/register', {
    user: `u${randomUUID().slice(0, 12)}`,
    password: 'sample-password',
    invitation: issued.rows[0]!.code,
    birthDate: '1990-05-06',
    contact: first,
    ...agreement
  });
  const read = () => client.call<EmergencyContact>('GET', '/contact');
  assert.equal((await client.call<Conversations>('GET', '/conversations')).contact, 'given');
  assert.deepEqual(await read(), { ...first, changed_at: null, check: false });
  const put = (contact: object, agreed = true) => client.call('PUT', '/contact', { contact, agreed });
  await assert.rejects(put({ name: '小陈', phone: '没有' }), { code: 'invalid_request' });
  await assert.rejects(put({ name: '陈'.repeat(41), phone: '13911112222' }), { code: 'too_long' });
  await assert.rejects(put({ name: '小陈', phone: '13911112222' }, false), { code: 'invalid_request' });
  assert.deepEqual(await read(), { ...first, changed_at: null, check: false });
  await put({ name: ' 小陈 ', phone: '139 1111 2222' });
  const { changed_at, ...now } = await read();
  assert.deepEqual(now, { name: '小陈', phone: '139 1111 2222', check: false });
  assert.equal(new Date(changed_at!).toISOString(), changed_at);
});

test('404.7 · 没有填过紧急联系人的账号，手机上问起来答得清楚，App 不会当成登录失效，也不显示这一项', async t => {
  const { phone } = await install(t);
  const { client, ended } = phone();
  const form = { user: `u${randomUUID().slice(0, 12)}`, password: 'sample-password' };
  await client.enter('/register', { ...form, ...agreement });
  assert.equal((await client.call<Conversations>('GET', '/conversations')).contact, undefined);
  const contact = { name: '小林', phone: '+86 138 0000 0000' };
  await assert.rejects(client.call('GET', '/contact'), { code: 'not_found', retry: false });
  await assert.rejects(client.call('PUT', '/contact', { contact, agreed: true }), { code: 'not_found', retry: false });
  assert.deepEqual(ended, []);
});

test('615.4 · 不开放注册的服务器答得清楚，App 不会当成登录失效', async t => {
  const { phone } = await install(t, 'closed');
  const { client, ended } = phone();
  await assert.rejects(client.open('GET', '/register'), { code: 'not_found', retry: false });
  assert.deepEqual(ended, []);
});
