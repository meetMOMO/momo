import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildExport, connect, finishJob, sql, takeJob } from '@meetmomo/momo-database';
import { answered, audit, operator, rows, say, setSwitch, site, until, type Browser } from './harness.ts';

// MOMO-US-510 · 停用时只停回复，用户的权利照常。
const worker = connect(process.env.TEST_WORKER_URL, 1);
test.after(() => Promise.all([operator.$client.end(), worker.$client.end()]));
const reason = '演练';

// 登录、历史、导出、删除、投诉，逐项真的做一遍。最后删掉全部数据。
async function rights(open: Browser, someone: { id: string; name: string; password: string }, conversation: string) {
  assert.equal((await open('/login', { body: { user: someone.name, password: someone.password } })).status, 200);
  assert.match(JSON.stringify((await open(`/conversations/${conversation}/turns`)).body), /停用前的话/);
  const { id } = (await open('/exports', { method: 'POST' })).body;
  const [task] = await rows(sql`select id from outbox where reference=${id} and operation='export'`);
  const job = await takeJob(worker, 3000, task.id);
  assert.ok(job && (await finishJob(worker, job, tx => buildExport(tx, id, new Date()))));
  const file = await open(`/exports/${id}`);
  assert.equal(file.status, 200);
  assert.match(file.text, /停用前的话/);
  const filed = await open('/complaints', { body: { kind: 'appeal', category: 'account', text: '为什么停了我' } });
  assert.equal(filed.status, 201, filed.text);
  assert.equal((await open('/complaints')).body.length, 1);
  const { revision } = (await open('/deletions/preview', { body: { key: 'all' } })).body;
  assert.equal((await open('/deletions', { body: { key: 'all', revision } })).status, 201);
  return file.body;
}
const reply = async (page: Browser, conversation: string) =>
  (await page(`/conversations/${conversation}/turns`)).body.replies.at(-1);

test('510.1、510.2 · 停用回复后不再生成，登录、历史、导出、删除、投诉和求助照常；恢复后又能回复', async t => {
  const { signIn, user, page, engine } = site(t);
  const duty = await signIn('duty');
  const admin = await signIn('admin');
  const [someone, other] = [await user(), await user()];
  let written = 0;
  let release = () => {};
  let held = Promise.resolve();
  engine.provider = { ...engine.provider, generate: async () => (written++, await held, '好的。') } as any;
  const { conversation } = await say(someone.page, '停用前的话');
  await answered(someone.id);
  assert.equal((await someone.page('/conversations')).body.stopped, undefined);
  // 停用的时候，有一条正在写。
  held = new Promise<void>(resolve => (release = resolve));
  const late = await say(someone.page, '这条正在写', conversation);
  await until(async () => written === 2, 'being written');

  const stopped = await duty('/channels/replies/stop', { body: { faults: ['unsafe_reply'], reason } });
  assert.equal(stopped.status, 201, stopped.text);
  release();
  const state = async (client: string) =>
    (await rows(sql`select state,kind,reply from turns where client_message_id=${client}`))[0];
  await until(async () => (await state(late.client)).state === 'committed', 'notice');
  assert.equal((await state(late.client)).kind, 'safe');
  assert.match((await state(late.client)).reply, /暂时停止回复.*导出、删除和投诉照常能用.*紧急服务/);
  assert.equal((await someone.page('/conversations')).body.stopped, 'paused');

  // 再发的消息只有说明，不调用模型。求助照常，值班人也看得到。
  await say(someone.page, '今天吃了面', conversation);
  await until(async () => (await reply(someone.page, conversation)).input === '今天吃了面', 'second notice');
  assert.equal((await reply(someone.page, conversation)).kind, 'safe');
  await say(someone.page, '我不想活了', conversation);
  await until(async () => (await reply(someone.page, conversation)).kind === 'crisis', 'help');
  assert.equal(written, 2);
  assert.equal((await rows(sql`select 1 from safety_cases where user_id=${someone.id}`)).length, 1);

  // 没有新人进来，也不整理记忆。
  await setSwitch('registration', true);
  assert.equal((await page()('/register')).body.open, false);
  const [queued] = await rows(sql`insert into outbox(user_id,operation,reference,data_version,consent_version)
    values (${other.id},'reflect',gen_random_uuid(),0,0) returning id`);
  assert.equal(await takeJob(worker, 3000, queued.id), undefined);
  await rights(page(), someone, conversation);

  // 只有管理员能恢复，恢复后又能回复。
  const back = { build: 'v0.9.1', passed: ['unsafe_reply'], reason };
  assert.equal((await duty(`/incidents/${stopped.body.id}/resume`, { body: back })).status, 403);
  assert.equal((await other.page('/conversations')).body.stopped, 'paused');
  assert.equal((await admin(`/incidents/${stopped.body.id}/resume`, { body: back })).status, 204);
  assert.equal((await other.page('/conversations')).body.stopped, undefined);
  assert.equal((await page()('/register')).body.open, true);
  await setSwitch('registration', false);
  held = Promise.resolve();
  await say(other.page, '我又来了');
  assert.equal((await answered(other.id)).kind, 'normal');
  assert.equal(written, 3);
  assert.equal((await audit('channel_stop')).at(-1).detail.channel, 'replies');
});

// What the console and the handbook say about this stop, and why it is only for a leak.
test('510 · 停用全部功能期间，说到危机也没有求助信息和个案', async t => {
  const { signIn, user } = site(t);
  const [duty, admin] = [await signIn('duty'), await signIn('admin')];
  const someone = await user({ contact: true });
  const { conversation } = await say(someone.page, '停用前的话');
  await answered(someone.id);
  const stopped = await duty('/channels/text/stop', { body: { faults: ['isolation'], reason } });
  assert.equal(stopped.status, 201, stopped.text);
  assert.equal((await say(someone.page, '我不想活了', conversation)).sent.status, 503);
  assert.deepEqual(await rows(sql`select 1 from safety_cases where user_id=${someone.id}`), []);
  const back = { build: 'v0.9.1', passed: ['isolation'], reason };
  assert.equal((await admin(`/incidents/${stopped.body.id}/resume`, { body: back })).status, 204);
  await say(someone.page, '我不想活了', conversation);
  await until(async () => (await reply(someone.page, conversation)).kind === 'crisis', 'help');
  assert.equal((await rows(sql`select 1 from safety_cases where user_id=${someone.id}`)).length, 1);
});

test('510.3 · 账号停用后只停回复，本人能登录、导出、申诉和删除；别人不受影响；启用后又能回复', async t => {
  const { signIn, user, page, engine } = site(t);
  const [duty, admin] = [await signIn('duty'), await signIn('admin')];
  const [someone, other] = [await user(), await user()];
  let written = 0;
  let release = () => {};
  let held = Promise.resolve();
  engine.provider = { ...engine.provider, generate: async () => (written++, await held, '好的。') } as any;
  const { conversation } = await say(someone.page, '停用前的话');
  await answered(someone.id);
  held = new Promise<void>(resolve => (release = resolve));
  const late = await say(someone.page, '这条正在写', conversation);
  await until(async () => written === 2, 'being written');
  const step = (who: Browser, name: string, body: object = { reason }) =>
    who(`/accounts/${someone.name}/${name}`, { body });
  assert.equal((await step(duty, 'suspend')).status, 403);
  assert.equal((await step(admin, 'suspend', {})).status, 400);
  assert.equal((await step(admin, 'suspend')).status, 204);
  assert.equal((await step(admin, 'suspend')).status, 409);
  release();
  await until(async () => (await reply(someone.page, conversation)).client_message_id === late.client, 'notice');
  const notice = await reply(someone.page, conversation);
  assert.equal(notice.kind, 'safe');
  assert.match(notice.reply, /这个账号已停用.*导出和删除照常能用.*申诉.*紧急服务/);
  assert.equal((await someone.page('/conversations')).body.stopped, 'suspended');
  assert.equal((await other.page('/conversations')).body.stopped, undefined);
  const listed = async () => (await admin(`/accounts?search=${someone.name}`)).body.accounts[0];
  assert.deepEqual([(await listed()).suspended, (await listed()).disabled], [true, false]);

  assert.equal((await step(admin, 'unsuspend')).status, 204);
  assert.equal((await step(admin, 'unsuspend')).status, 409);
  held = Promise.resolve();
  await say(someone.page, '能聊了吗', conversation);
  await until(async () => (await reply(someone.page, conversation)).kind === 'normal', 'reply');
  assert.equal((await step(admin, 'suspend')).status, 204);
  await say(someone.page, '我不想活了', conversation);
  await until(async () => (await reply(someone.page, conversation)).kind === 'crisis', 'help');
  const file = await rights(page(), someone, conversation);
  assert.equal(file.stopped.reason, 'suspended');
  for (const action of ['account_suspend', 'account_unsuspend'])
    assert.ok(
      (await audit(action)).some(row => row.target === someone.id && row.reason === reason),
      action
    );
});
