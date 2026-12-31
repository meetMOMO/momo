import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { signupNoticeVersion, type AppTokens, type Conversations, type SignupState } from '@meetmomo/momo-contract';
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

async function install(t: TestContext, hosted = true) {
  const apple = fakeApple();
  const lab = await deviceLab(t, {
    ...(hosted && {
      server: {
        idleMs: 3_600_000,
        maxMs: 3_600_000,
        signup: 'anyone' as const,
        apple: appleAccounts(apple.settings, { fetch: apple.fetch })
      }
    })
  });
  const phone = () => {
    let tokens: AppTokens | undefined;
    const ended: string[] = [];
    const client = apiClient({
      server: lab.origin,
      app: 'ios/1.0.0',
      fetch: fetch as unknown as Fetch,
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

test('615.4 · 不开放注册的服务器答得清楚，App 不会当成登录失效', async t => {
  const { phone } = await install(t, false);
  const { client, ended } = phone();
  await assert.rejects(client.open('GET', '/register'), { code: 'not_found', retry: false });
  assert.deepEqual(ended, []);
});
