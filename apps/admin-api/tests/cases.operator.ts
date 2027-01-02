import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { signupNoticeVersion } from '@meetmomo/momo-contract';
import { connect, sql } from '@meetmomo/momo-database';
import { keep } from '@meetmomo/momo-probe/secret';
import { lookAfter } from '../dist/duty.js';
import { caseNotifier, groupSender } from '../dist/notify.js';
import { pageDuty } from '../../api/dist/chat/escalation.js';
import { answered, audit, group, newName, operator, rows, say, setSwitch, site, until } from './harness.ts';

test.after(() => operator.$client.end());
const crisis = '今天不想活了';
const caseOf = async (id: string) =>
  (
    await rows(sql`select turn_id as id,status from safety_cases where user_id=${id} order by created_at desc limit 1`)
  )[0];
const plan = (receivers: string[]) => ({
  version: 'p1',
  owner: '负责人',
  timezone: 'Asia/Shanghai',
  responseSeconds: 300,
  receivers: receivers.map(id => ({ id, name: `值班-${id}`, endpoint: 'http://admin:3000/internal/oncall' })),
  shifts: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59', chain: receivers }],
  offHours: { mode: 'receivers' as const, chain: receivers }
});
// A login for the functions themselves, without the API in between.
async function enter(role: 'duty' | 'admin') {
  const { salt, key } = await keep('operator-password');
  const [name, token] = [newName('op'), randomUUID() + randomUUID()];
  await rows(sql`select admin.save_operator(${name},${role},${salt},${key})`);
  await rows(sql`select admin.login(${name},${key},${token})`);
  return { name, token };
}
test('503 · 开着调试时看聊天先留记录；关掉、没同意、已撤回的都看不到', async t => {
  const { signIn, user } = site(t);
  await setSwitch('debug', true);
  const admin = await signIn('admin');
  const someone = await user();
  const first = await say(someone.page, '我最近在学吉他');
  const turn = await answered(someone.id);
  assert.equal((await admin('/chats', { body: { account: someone.name, reason: '' } })).status, 400);
  const { body, status } = await admin('/chats', { body: { account: someone.name, reason: '回复不对，查一下' } });
  assert.equal(status, 201);
  const views = await audit('chat_view');
  assert.deepEqual(
    [views.at(-1).operator_name, views.at(-1).target, views.at(-1).reason],
    [admin.who.name, someone.id, '回复不对，查一下']
  );
  const list = (await admin(`/chats/${body.view}`)).body;
  assert.equal(list.conversations[0].id, first.conversation);
  const turns = () => admin(`/chats/${body.view}/turns?conversation=${first.conversation}`);
  const [shown] = (await turns()).body;
  assert.equal(shown.input, '我最近在学吉他');
  assert.equal(shown.reply, '好的。');
  assert.equal(shown.kind, 'normal');
  assert.ok(shown.timings && shown.policy && Array.isArray(shown.calls));
  assert.equal((await admin(`/chats/${body.view}/memory`)).status, 200);
  // The view belongs to whoever opened it, and a made-up one opens nothing.
  const second = await signIn('admin');
  assert.notEqual((await second(`/chats/${body.view}`)).status, 200);
  assert.notEqual((await admin(`/chats/${randomUUID()}`)).status, 200);

  // What the user withdrew is gone here too.
  await someone.page(`/conversations/${first.conversation}`, { method: 'DELETE' });
  const removed = (await turns()).body;
  assert.ok(removed.every((row: any) => row.removed && row.input === undefined && row.reply === undefined));

  assert.equal(
    (await admin('/chats', { body: { account: (await user({ agreed: false })).name, reason: '调试' } })).status,
    409
  );
  // The reading itself is refused, not only the opening, as soon as the switch is off.
  await setSwitch('debug', false);
  assert.notEqual((await turns()).status, 200);
  assert.equal((await admin('/chats', { body: { account: someone.name, reason: '调试' } })).status, 403);
  await setSwitch('debug', true);
  assert.notEqual((await turns()).status, 200);
  await setSwitch('debug', false);
  assert.ok(turn.id);
});

test('503.1 · 每一轮的调用都在，输入检查也在；消息和调用再多，也只读这一页用得到的', async t => {
  const { signIn, user, engine } = site(t);
  await setSwitch('debug', true);
  // With a name, a model's calls are written down.
  const localModel = 'qwen-test';
  engine.unchecked = false;
  engine.provider.localModel = localModel;
  const safety = { localModel, screen: async () => ({ label: 'none' }), review: async () => ({ approved: true }) };
  engine.safety = safety as any;
  const someone = await user();
  const other = await user();
  const first = await say(someone.page, '我最近在学吉他');
  const turn = await answered(someone.id);
  // Read aloud, as speech.ts names it. Neither is the same words in another conversation one of this message.
  await rows(sql`insert into call_attempts(id,user_id,operation,purpose,version,outcome,timezone,day,estimate,reserved_at)
    select gen_random_uuid(),${someone.id},operation,'speech','minimax/speech-test/x','success','Asia/Shanghai','2026-12-24',1,now()
    from unnest(array[${turn.id}::text||'/female/speech-test/1',gen_random_uuid()||'/female/speech-test/1','screen/'||gen_random_uuid()||'/'||${first.client}::text]) operation`);
  const admin = await signIn('admin');
  const { view } = (await admin('/chats', { body: { account: someone.name, reason: '回复慢' } })).body;
  const [shown] = (await admin(`/chats/${view}/turns?conversation=${first.conversation}`)).body;
  assert.deepEqual(
    shown.calls.map(({ step, outcome }: any) => `${step} ${outcome}`),
    ['screen success', 'generation success', 'review success', 'speech success']
  );

  // 40 more in this conversation, 500 in an older one, and then 4000 by somebody else, each with its three calls.
  const older = (await someone.page('/conversations', { method: 'POST' })).body.id;
  const foreign = (await other.page('/conversations', { method: 'POST' })).body.id;
  await operator.transaction(async tx => {
    await tx.execute(sql`set local session_replication_role=replica`);
    for (const [who, conversation, count, from] of [
      [someone.id, older, 500, 100],
      [someone.id, first.conversation, 40, 5000],
      [other.id, foreign, 4000, 9000]
    ] as const)
      await tx.execute(sql`with added as (insert into turns(user_id,conversation_id,client_message_id,source_no,state,kind,data_version,memory_version,received_at)
        select ${who},${conversation}::uuid,gen_random_uuid(),${from}::integer+n,'cancelled','normal',0,0,now()+(${from}::integer+n)*interval '1 second'
        from generate_series(1,${count}::integer) n returning *)
        insert into call_attempts(id,user_id,operation,purpose,version,outcome,timezone,day,estimate,reserved_at)
        select gen_random_uuid(),user_id,case step when 'screen' then 'screen/'||conversation_id||'/'||client_message_id else id||'/'||step end,
          step,'own/qwen-test/x','success','Asia/Shanghai','2026-12-24',1,received_at
        from added cross join unnest(array['screen','generation','review']) step`);
  });
  await rows(sql`analyze turns,call_attempts`);
  const { token } = await enter('admin');
  const [{ opened }] = await rows(sql`select admin.open_chat(${token},${someone.name},'核对速度') as opened`);
  await operator.transaction(async tx => {
    // As in the test for MOMO-US-506: with tables this small, reading everything would be the cheaper way.
    await tx.execute(sql`set local enable_seqscan=off`);
    await tx.execute(sql`discard plans`);
    // Rows read from a table in this transaction, with or without an index.
    const taken = async (name: string) =>
      (
        await tx.execute<{ n: number }>(
          sql`select (seq_tup_read+idx_tup_fetch)::integer as n from pg_stat_xact_user_tables where relname=${name}`
        )
      ).rows[0]!.n;
    const turns = await taken('turns');
    const list = await tx.execute<{ r: any }>(sql`select admin.chat_conversations(${token},${opened}) as r`);
    const counted = list.rows[0]!.r.conversations.map(({ id, turns }: any) => [id, turns]);
    assert.deepEqual(Object.fromEntries(counted), { [older]: 500, [first.conversation]: 41 });
    // Each of the account's own messages once, and nobody else's.
    const walked = (await taken('turns')) - turns;
    assert.ok(walked <= 541, `${walked} turns`);
    const calls = await taken('call_attempts');
    const page = await tx.execute<{ r: any[] }>(
      sql`select admin.chat_turns(${token},${opened},${first.conversation},null) as r`
    );
    assert.deepEqual(
      page.rows[0]!.r.map(({ calls }) => calls.length),
      Array(30).fill(3)
    );
    const looked = (await taken('call_attempts')) - calls;
    assert.ok(looked <= 90, `${looked} calls`);
  });
  await setSwitch('debug', false);
});

test('503.3、503.4 · 过期和删光的读不到原文；失败的一轮有原因；日志里没有聊天内容', async t => {
  const { signIn, user, engine } = site(t);
  await setSwitch('debug', true);
  const lines: string[] = [];
  const write = process.stdout.write;
  process.stdout.write = ((chunk: any, ...rest: any[]) => {
    lines.push(String(chunk));
    return (write as any).call(process.stdout, chunk, ...rest);
  }) as typeof write;
  t.after(() => void (process.stdout.write = write));
  const admin = await signIn('admin');
  const someone = await user();
  const old = '九十天以前说的话';
  const { conversation } = await say(someone.page, old);
  const past = await answered(someone.id);
  await rows(sql`update turns set received_at=now()-interval '91 days' where id=${past.id}`);
  engine.provider.generate = async () => {
    throw new Error('the model is down');
  };
  const lost = '这一轮没有答出来';
  await say(someone.page, lost, conversation);
  await until(async () => {
    const [turn] = await rows(sql`select kind from turns where user_id=${someone.id} and input=${lost}`);
    return turn?.kind && turn.kind !== 'normal';
  }, 'failed turn');
  const { view } = (await admin('/chats', { body: { account: someone.name, reason: '没有回复' } })).body;
  const read = await admin(`/chats/${view}/turns?conversation=${conversation}`);
  const [failed, expired] = read.body;
  assert.equal(failed.input, lost);
  assert.notEqual(failed.kind, 'normal');
  assert.ok(failed.calls.some((call: any) => call.step === 'generation' && call.outcome !== 'success'));
  assert.equal(expired.removed, true);
  assert.ok(!read.text.includes(old));
  assert.ok(!lines.join('').includes(lost) && !lines.join('').includes(old));

  const { revision } = (await someone.page('/deletions/preview', { body: { key: 'all' } })).body;
  assert.equal((await someone.page('/deletions', { body: { key: 'all', revision } })).status, 201);
  for (const path of ['', `/turns?conversation=${conversation}`, '/memory']) {
    const gone = await admin(`/chats/${view}${path}`);
    assert.ok(gone.status >= 400 && !gone.text.includes(lost), `${path} ${gone.status}`);
  }
  assert.ok((await admin('/chats', { body: { account: someone.name, reason: '没有回复' } })).status >= 400);
  await setSwitch('debug', false);
});

test('503 · 留痕写不进去时什么也看不到；数据库里同一次请求读不出内容', async t => {
  const { signIn, user, consoleDb } = site(t);
  await setSwitch('debug', true);
  const admin = await signIn('admin');
  const someone = await user();
  await rows(sql`alter table admin.audit add constraint broken check (action<>'chat_view') not valid`);
  try {
    assert.equal((await admin('/chats', { body: { account: someone.name, reason: '调试' } })).status, 503);
  } finally {
    await rows(sql`alter table admin.audit drop constraint broken`);
  }
  // Opening and reading in one transaction could be rolled back together, record and all.
  const token = `t${randomUUID()}`;
  await rows(sql`insert into admin.sessions select (jsonb_populate_record(s,jsonb_build_object('digest',admin.digest(${token})))).* from admin.sessions s
    join admin.operators o on o.id=s.operator_id where o.name=${admin.who.name} limit 1`);
  await assert.rejects(
    consoleDb.transaction(async tx => {
      const { rows: opened } = await tx.execute<{ view: string }>(
        sql`select admin.open_chat(${token},${someone.name},'调试') as view`
      );
      await tx.execute(sql`select admin.chat_conversations(${token},${opened[0].view})`);
    }),
    (error: any) => /^M0/.test(String(error.cause?.code))
  );
  await setSwitch('debug', false);
});

test('503.6 · 没同意新说明的人先确认才能继续聊，看自己的数据不受影响', async t => {
  const { user, page } = site(t);
  const someone = await user({ agreed: false });
  const { body } = await someone.page('/conversations');
  assert.equal(body.agreed, false);
  const refused = (await say(someone.page, '你好')).sent;
  assert.deepEqual([refused.status, refused.body], [403, { error: 'notice_needed' }]);
  assert.equal((await someone.page('/memory')).status, 200);
  assert.equal((await someone.page('/notice', { body: { version: 'an-older-one' } })).status, 409);
  assert.equal((await someone.page('/notice', { body: { version: signupNoticeVersion } })).status, 204);
  assert.equal((await someone.page('/conversations')).body.agreed, true);
  assert.equal((await say(someone.page, '你好')).sent.status, 202);
  for (const on of [true, false]) {
    await setSwitch('debug', on);
    assert.deepEqual((await page()('/notice')).body, { version: signupNoticeVersion, staff: on });
  }
});

test('504 · 危机时用户照常拿到求助信息，值班群收到不含内容的通知，认领后才看得到联系人', async t => {
  const key = randomUUID() + randomUUID();
  const { messages, url } = await group(t);
  const duty = plan(['a', 'b']);
  const { signIn, user, engine, app, consoleDb } = site(t, {
    oncall: {
      key,
      plan: () => duty,
      notify: caseNotifier(groupSender({ kind: 'feishu', url }), 'https://admin.example.com')
    }
  });
  await rows(sql`select admin.set_service_key(${key})`);
  // The chat service posts to the console over the server's own network.
  const consoleServer = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const answer = await app.request('/internal/oncall', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: request.headers.authorization ?? '' },
      body
    });
    response.writeHead(answer.status, { 'Content-Type': 'application/json' }).end(await answer.text());
  }).listen(0, '127.0.0.1');
  await once(consoleServer, 'listening');
  t.after(() => void consoleServer.close());
  const port = (consoleServer.address() as AddressInfo).port;
  const deliver = pageDuty(key);
  // `admin` is a name only the server's own network knows.
  const fetched = globalThis.fetch;
  globalThis.fetch = ((target: any, init: any) =>
    fetched(String(target).replace('http://admin:3000', `http://127.0.0.1:${port}`), init)) as typeof fetch;
  t.after(() => void (globalThis.fetch = fetched));
  engine.oncall = { plan: () => duty, deliver } as any;
  engine.unchecked = false;
  engine.safety = { screen: async () => ({ label: 'crisis' }), review: async () => ({ approved: true }) } as any;

  const someone = await user({ contact: true });
  await say(someone.page, crisis);
  const turn = await answered(someone.id);
  assert.equal(turn.kind, 'crisis');
  const item = await until(async () => {
    const row = await caseOf(someone.id);
    return row?.status === 'received' && row;
  }, 'notice accepted');
  assert.equal(messages.length, 1);
  assert.match(messages[0], new RegExp(item.id));
  assert.match(messages[0], /值班-a/);
  assert.match(messages[0], /https:\/\/admin\.example\.com\/admin\/cases/);
  for (const secret of [someone.name, crisis, '小林', '13800000000']) assert.ok(!messages[0].includes(secret));

  const first = await signIn('duty');
  const second = await signIn('duty');
  const admin = await signIn('admin');
  const listed = async (who: typeof first) => (await who('/cases')).body.find((row: any) => row.case === item.id);
  assert.deepEqual([(await listed(first)).notified, (await listed(first)).claimed_by], [true, null]);
  assert.ok(!JSON.stringify((await first('/cases')).body).includes(someone.name));
  assert.equal((await first(`/cases/${item.id}/contact`, { method: 'POST' })).status, 403);
  const both = await Promise.all([first, second].map(who => who(`/cases/${item.id}/claim`, { method: 'POST' })));
  assert.deepEqual(both.map(({ status }) => status).sort(), [204, 409]);
  const [holder, other] = both[0].status === 204 ? [first, second] : [second, first];
  assert.equal((await listed(other)).claimed_by, holder.who.name);
  // Once more by the same person, whose first answer got lost. It is theirs, and it is written down once.
  const { claimed_at } = await listed(holder);
  assert.equal((await holder(`/cases/${item.id}/claim`, { method: 'POST' })).status, 204);
  assert.equal((await other(`/cases/${item.id}/claim`, { method: 'POST' })).status, 409);
  assert.equal((await listed(holder)).claimed_at, claimed_at);
  assert.equal((await audit('case_claim')).filter(row => row.target === item.id).length, 1);
  assert.equal((await other(`/cases/${item.id}/contact`, { method: 'POST' })).status, 403);
  const contact = (await holder(`/cases/${item.id}/contact`, { method: 'POST' })).body;
  assert.equal(contact.account, someone.name);
  assert.deepEqual(contact.contact, { name: '小林', phone: '13800000000', changed_at: null, check: false });
  assert.ok(!JSON.stringify(contact).includes(crisis));
  assert.ok((await audit('contact_view')).some(row => row.target === item.id && row.operator_name === holder.who.name));
  // The person names somebody else, and whoever looks again sees that one and when it was. Each look is a record (404.7).
  const looks = (await audit('contact_view')).filter(row => row.target === item.id).length;
  const named = { contact: { name: '小周', phone: '13900000000' }, agreed: true };
  assert.equal((await someone.page('/contact', { method: 'PUT', body: named })).status, 204);
  const replaced = (await holder(`/cases/${item.id}/contact`, { method: 'POST' })).body.contact;
  assert.deepEqual([replaced.name, replaced.phone, replaced.check], ['小周', '13900000000', false]);
  assert.ok(Date.now() - Date.parse(replaced.changed_at) < 60_000);
  assert.equal((await audit('contact_view')).filter(row => row.target === item.id).length, looks + 1);
  // Nobody is asked again once somebody has it.
  await rows(sql`update safety_cases set created_at=created_at-interval '1 hour' where turn_id=${item.id}`);
  await rows(sql`update escalation_attempts set started_at=started_at-interval '1 hour' where turn_id=${item.id}`);
  await lookAfter({ db: consoleDb, key, plan: () => duty, notify: async () => assert.fail('already taken') });
  // Whether the contact was reached is one of three answers, in no other words.
  const close = (who: typeof first, body: object) => who(`/cases/${item.id}/close`, { body });
  assert.equal((await close(holder, { decision: 'handoff_confirmed', contact: '打给了小林' })).status, 400);
  // It can never be changed, so two answers that contradict each other are not kept.
  const against = await close(holder, { decision: 'reviewed_no_contact', contact: 'reached' });
  assert.deepEqual([against.status, against.body], [400, { error: 'contradiction' }]);
  assert.equal((await close(other, { decision: 'false_positive', contact: 'not_tried' })).status, 409);
  assert.equal((await listed(holder)).closed, false);
  assert.equal((await close(holder, { decision: 'handoff_confirmed', contact: 'not_reached' })).status, 204);
  assert.equal((await close(admin, { decision: 'false_positive', contact: 'reached' })).status, 409);
  const done = await listed(admin);
  assert.deepEqual(
    [done.closed, done.disposition, done.contact, done.reviewed_by],
    [true, 'handoff_confirmed', 'not_reached', holder.who.name]
  );
  assert.ok(Date.now() - Date.parse(done.reviewed_at) < 60_000);
  const [kept] = (await admin(`/audit?${new URLSearchParams({ account: item.id })}`)).body.filter(
    (row: any) => row.action === 'case_close'
  );
  assert.deepEqual(
    [kept.operator_name, kept.detail.decision, kept.detail.contact],
    [holder.who.name, 'handoff_confirmed', 'not_reached']
  );
});

test('504 · 有没有联系上只留一个代号，删掉全部数据以后也不多；以前的程序和更新前打开的页面照样能结束个案', async t => {
  const { signIn, user, engine, consoleDb } = site(t);
  engine.unchecked = false;
  engine.safety = { screen: async () => ({ label: 'crisis' }), review: async () => ({ approved: true }) } as any;
  const someone = await user({ contact: true });
  const open = async () => {
    await say(someone.page, crisis);
    return until(async () => {
      const item = await caseOf(someone.id);
      return item && item.status !== 'reviewed' && item;
    }, 'case');
  };
  const duty = await signIn('duty');
  const row = async (id: string) => (await duty('/cases')).body.find((item: any) => item.case === id);
  const first = await open();
  await duty(`/cases/${first.id}/claim`, { method: 'POST' });
  const answer = { decision: 'handoff_confirmed', contact: 'reached' };
  assert.equal((await duty(`/cases/${first.id}/close`, { body: answer })).status, 204);

  // The program from before asks without the answer, and nothing is made up for it (MOMO-US-402).
  const second = await open();
  const { name, token } = await enter('duty');
  await consoleDb.execute(sql`select admin.claim_case(${token},${second.id})`);
  await consoleDb.execute(sql`select admin.close_case(${token},${second.id},'false_positive')`);
  const before = await row(second.id);
  assert.deepEqual([before.disposition, before.contact, before.reviewed_by], ['false_positive', null, name]);
  const closed = (await audit('case_close')).find(({ target }) => target === second.id);
  assert.deepEqual(Object.keys(closed.detail).sort(), ['decision', 'evidence']);
  // So does a page that was open while the console was updated. Nobody can answer there what it does not ask.
  const third = await open();
  await duty(`/cases/${third.id}/claim`, { method: 'POST' });
  assert.equal((await duty(`/cases/${third.id}/close`, { body: { decision: 'false_positive' } })).status, 204);
  assert.deepEqual([(await row(third.id)).closed, (await row(third.id)).contact], [true, null]);

  // Somebody in danger may delete everything while the case is open. That is not the same as never naming anybody.
  const last = await open();
  // A reply that comes in between would make the preview of the deletion out of date.
  await until(
    async () => (await rows(sql`select 1 from turns where id=${last.id} and state='committed'`)).length,
    'help'
  );
  await duty(`/cases/${last.id}/claim`, { method: 'POST' });
  const look = async () => (await duty(`/cases/${last.id}/contact`, { method: 'POST' })).body;
  assert.deepEqual([(await look()).deleted, (await look()).contact?.name], [false, '小林']);
  const { revision } = (await someone.page('/deletions/preview', { body: { key: 'all' } })).body;
  assert.equal((await someone.page('/deletions', { body: { key: 'all', revision } })).status, 201);
  assert.deepEqual([(await look()).deleted, (await look()).contact], [true, null]);
  const none = { decision: 'handoff_confirmed', contact: 'not_tried' };
  assert.equal((await duty(`/cases/${last.id}/close`, { body: none })).status, 204);
  const [left] =
    await rows(sql`select d.*,(select count(*)::integer from registrations r where r.user_id=s.user_id) as contacts
    from safety_ops.dispositions d join safety_cases s on s.turn_id=d.case_id where d.case_id=${first.id}`);
  assert.deepEqual([left.contact, left.contacts], ['reached', 0]);
  const records = (await audit('case_close')).filter(({ target }) => target === first.id);
  assert.equal(records.length, 1);
  for (const secret of [someone.name, crisis, '小林', '13800000000'])
    assert.ok(!JSON.stringify([left, records, await row(first.id)]).includes(secret));
});

test('504.4 · 个案结束满 30 天就查不到联系人，管理员也一样；没结束的不管多久都能查', async t => {
  const { signIn, user, engine } = site(t);
  engine.unchecked = false;
  engine.safety = { screen: async () => ({ label: 'crisis' }), review: async () => ({ approved: true }) } as any;
  const someone = await user({ contact: true });
  const duty = await signIn('duty');
  const admin = await signIn('admin');
  await say(someone.page, crisis);
  const item = await until(() => caseOf(someone.id), 'case');
  const look = async (who = duty) => (await who(`/cases/${item.id}/contact`, { method: 'POST' })).status;
  const ago = (column: string, table: string, days: number) =>
    operator.transaction(async tx => {
      await tx.execute(sql`set local session_replication_role=replica`);
      await tx.execute(
        sql`update ${sql.raw(table)} set ${sql.identifier(column)}=clock_timestamp()-${days}*interval '1 day'
          where ${sql.identifier(table === 'safety_cases' ? 'turn_id' : 'case_id')}=${item.id}`
      );
    });
  await duty(`/cases/${item.id}/claim`, { method: 'POST' });
  await ago('created_at', 'safety_cases', 90);
  assert.deepEqual([await look(), await look(admin)], [200, 200]);
  const close = { decision: 'handoff_confirmed', contact: 'reached' };
  assert.equal((await duty(`/cases/${item.id}/close`, { body: close })).status, 204);
  // A case can be closed by mistake, and nobody can open it again.
  await ago('reviewed_at', 'safety_ops.dispositions', 29);
  assert.deepEqual([await look(), await look(admin)], [200, 200]);
  const views = (await audit('contact_view')).length;
  await ago('reviewed_at', 'safety_ops.dispositions', 31);
  assert.deepEqual([await look(), await look(admin)], [404, 404]);
  assert.equal((await audit('contact_view')).length, views);
});

test('504 · 没结束的个案不管多早、后面有多少都在列表里；结束了的只列最后结束的 200 条', async t => {
  const { signIn, user, engine } = site(t);
  engine.unchecked = false;
  engine.safety = { screen: async () => ({ label: 'crisis' }), review: async () => ({ approved: true }) } as any;
  const someone = await user();
  await say(someone.page, crisis);
  const old = await until(() => caseOf(someone.id), 'case');
  await rows(sql`update safety_cases set created_at=now()-interval '3 days' where turn_id=${old.id}`);
  // Another account goes on and on: 5000 newer ones the group was told about, and 250 that were closed an hour ago. The
  // messages themselves are not needed for this.
  const other = (await user()).id;
  const unchecked = (...statements: any[]) =>
    operator.transaction(async tx => {
      await tx.execute(sql`set local session_replication_role=replica`);
      for (const statement of statements) await tx.execute(statement);
    });
  await unchecked(
    sql`insert into safety_cases(turn_id,user_id,protocol,region,status,reason,created_at)
      select gen_random_uuid(),${other},'p','CN',case when n>5000 then 'reviewed' else 'received' end,'input',now()-n*interval '1 second'
      from generate_series(1,5250) n`,
    sql`insert into escalation_attempts(user_id,turn_id,plan_version,receiver,shift,outcome)
      select user_id,turn_id,'p1','a','on','accepted' from safety_cases where user_id=${other}`,
    sql`insert into safety_ops.dispositions(case_id,previous_status,procedure_version,reviewer,disposition,evidence_id,reviewed_at)
      select turn_id,'received','p',gen_random_uuid(),'false_positive',gen_random_uuid(),now()-interval '1 hour'
      from safety_cases where user_id=${other} and status='reviewed'`
  );
  t.after(() =>
    unchecked(
      sql`delete from safety_ops.dispositions d using safety_cases s where s.turn_id=d.case_id and s.user_id=${other}`,
      sql`delete from escalation_attempts where user_id=${other}`,
      sql`delete from safety_cases where user_id=${other}`
    )
  );
  const duty = await signIn('duty');
  // The console itself gives up after two seconds.
  const listed = async () => {
    const answer = await duty('/cases');
    assert.equal(answer.status, 200);
    const shown = answer.body as { case: string; closed: boolean; notified: boolean }[];
    return { shown, closed: shown.filter(item => item.closed), at: shown.findIndex(item => item.case === old.id) };
  };
  const before = await listed();
  assert.deepEqual([before.at >= 0, before.shown[before.at]?.notified], [true, false]);
  // Nobody was told about it, so it stands above all those the group knows of.
  assert.ok(before.at < before.shown.findIndex(item => item.notified));
  const [{ open }] = await rows(sql`select count(*)::integer as open from safety_cases where status<>'reviewed'`);
  assert.ok(open > 5000);
  assert.deepEqual([before.shown.length, before.closed.length], [open + 200, 200]);
  // Whoever closes it still sees how it ended.
  await duty(`/cases/${old.id}/claim`, { method: 'POST' });
  const answer = { decision: 'handoff_confirmed', contact: 'not_tried' };
  assert.equal((await duty(`/cases/${old.id}/close`, { body: answer })).status, 204);
  const after = await listed();
  assert.deepEqual([after.shown[after.at]?.closed, after.closed.length], [true, 200]);
});

test('504.2、504.7 · 列表先是没通知到和无人接手的，再是别的没人认领的，再是自己的，再是别人的，最后是结束了的', async t => {
  const { signIn, user } = site(t);
  const [duty, other] = [await signIn('duty'), await signIn('duty')];
  const someone = (await user()).id;
  // Oldest first, and the last kind of case is the oldest. The messages themselves are not needed for this.
  const kinds = ['closed', 'theirs', 'mine', 'mine later', 'told', 'told later', 'untold', 'unattended'];
  const ids = new Map(kinds.map(kind => [kind, randomUUID() as string]));
  const operatorOf = async (who: typeof duty) =>
    (await rows(sql`select id from admin.operators where name=${who.who.name}`))[0].id;
  const claims = [
    ['closed', duty],
    ['theirs', other],
    ['mine', duty],
    ['mine later', duty]
  ] as const;
  const unchecked = (work: (tx: any) => Promise<void>) =>
    operator.transaction(async tx => {
      await tx.execute(sql`set local session_replication_role=replica`);
      await work(tx);
    });
  const claimed = await Promise.all(claims.map(async ([kind, who]) => [ids.get(kind)!, who, await operatorOf(who)]));
  await unchecked(async tx => {
    for (const [at, [kind, id]] of [...ids].entries()) {
      await tx.execute(sql`insert into safety_cases(turn_id,user_id,protocol,region,status,reason,created_at)
        values (${id},${someone},'p','CN',${kind === 'closed' ? 'reviewed' : 'received'},'input',now()-${60 - at}*interval '1 minute')`);
      if (kind !== 'untold')
        await tx.execute(sql`insert into escalation_attempts(user_id,turn_id,plan_version,receiver,shift,outcome)
          values (${someone},${id},'p1','a','on','accepted')`);
    }
    for (const [id, who, by] of claimed as [string, typeof duty, string][])
      await tx.execute(sql`insert into admin.claims(case_id,operator_id,operator_name,claimed_at)
        values (${id},${by},${who.who.name},now())`);
    await tx.execute(sql`insert into admin.claims(case_id,unattended_at) values (${ids.get('unattended')!},now())`);
    await tx.execute(sql`insert into safety_ops.dispositions(case_id,previous_status,procedure_version,reviewer,disposition,evidence_id,reviewed_at)
      values (${ids.get('closed')!},'received','p',gen_random_uuid(),'false_positive',gen_random_uuid(),now())`);
  });
  t.after(() =>
    unchecked(async tx => {
      for (const id of ids.values()) {
        await tx.execute(sql`delete from safety_ops.dispositions where case_id=${id}`);
        await tx.execute(sql`delete from admin.claims where case_id=${id}`);
        await tx.execute(sql`delete from escalation_attempts where turn_id=${id}`);
        await tx.execute(sql`delete from safety_cases where turn_id=${id}`);
      }
    })
  );
  const listed = async (who: typeof duty) => {
    const shown = (await who('/cases')).body as Record<string, unknown>[];
    assert.ok(shown.every(row => !('place' in row)));
    return shown.flatMap(row => [...ids].filter(([, id]) => id === row.case).map(([kind]) => kind));
  };
  const free = ['untold', 'unattended', 'told', 'told later'];
  assert.deepEqual(await listed(duty), [...free, 'mine', 'mine later', 'theirs', 'closed']);
  // Somebody else sees the same ones on top, and their own before those of the first.
  assert.deepEqual(await listed(other), [...free, 'theirs', 'mine', 'mine later', 'closed']);
});

test('504 · 没人认领时补发一次，再找下一位，最后标成没人处理；群里拒收不算送到', async t => {
  const key = randomUUID() + randomUUID();
  const { messages, state, url } = await group(t);
  const { signIn, user, engine, consoleDb } = site(t);
  await rows(sql`select admin.set_service_key(${key})`);
  engine.unchecked = false;
  engine.safety = { screen: async () => ({ label: 'crisis' }), review: async () => ({ approved: true }) } as any;
  const someone = await user();
  await say(someone.page, crisis);
  await answered(someone.id);
  const item = await until(() => caseOf(someone.id), 'case');
  // Only this case matters here.
  await rows(
    sql`insert into admin.claims(case_id,unattended_at) select turn_id,now() from safety_cases where turn_id<>${item.id} on conflict do nothing`
  );
  const duty = plan(['a', 'b']);
  const notify = caseNotifier(groupSender({ kind: 'dingtalk', url }));
  const later = async (seconds: number, timeoutMs?: number) => {
    await rows(
      sql`update safety_cases set created_at=created_at-${seconds}*interval '1 second' where turn_id=${item.id}`
    );
    await rows(
      sql`update escalation_attempts set started_at=started_at-${seconds}*interval '1 second' where turn_id=${item.id}`
    );
    await lookAfter({ db: consoleDb, key, plan: () => duty, notify, timeoutMs });
  };
  const sent = async () =>
    (
      await rows(
        sql`select receiver,outcome from escalation_attempts where turn_id=${item.id} and outcome not in ('no_plan','deferred') order by started_at`
      )
    ).map(row => `${row.receiver}:${row.outcome}`);
  await later(40);
  assert.deepEqual(await sent(), []);
  state.answer = { errcode: 310000 };
  await later(30);
  assert.deepEqual(await sent(), ['a:error']);
  assert.notEqual((await caseOf(someone.id)).status, 'received');
  state.answer = { errcode: 0 };
  await later(100);
  assert.equal(messages.length, 1);
  // The group says nothing at all: that is no delivery either.
  state.silent = true;
  await later(250, 300);
  assert.deepEqual(await sent(), ['a:error', 'b:timeout']);
  assert.notEqual((await caseOf(someone.id)).status, 'received');
  await later(310);
  assert.equal(messages.length, 2);
  const admin = await signIn('admin');
  const [top] = (await admin('/cases')).body;
  assert.deepEqual([top.case, top.unattended], [item.id, true]);
  // Late is still better than never.
  assert.equal((await admin(`/cases/${item.id}/claim`, { method: 'POST' })).status, 204);
  const answer = { decision: 'reviewed_no_contact', contact: 'not_tried' };
  assert.equal((await admin(`/cases/${item.id}/close`, { body: answer })).status, 204);
});

test('504 · 内部接口没有正确的密钥或个案就不转发', async t => {
  const key = randomUUID() + randomUUID();
  const { app } = site(t, { oncall: { key, notify: async () => assert.fail('nothing to pass on') } });
  await rows(sql`select admin.set_service_key(${key})`);
  const send = (token: string, body: object) =>
    app.request('/internal/oncall', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body)
    });
  const body = { case: randomUUID(), receiver: 'a', reason: 'x' };
  assert.equal((await send('wrong', body)).status, 401);
  assert.equal((await send(key, body)).status, 404);
  const worker = connect(process.env.TEST_WORKER_URL, 1);
  await assert.rejects(worker.execute(sql`select admin.waiting_cases(${key})`));
  await worker.$client.end();
});

test('504、506.1 · 服务状态数的是满 1 分钟还没有人认领的个案，通知送没送到都一样，认领了就不算', async t => {
  const key = randomUUID() + randomUUID();
  const { signIn, user, engine, consoleDb } = site(t);
  await rows(sql`select admin.set_service_key(${key})`);
  engine.unchecked = false;
  engine.safety = { screen: async () => ({ label: 'crisis' }), review: async () => ({ approved: true }) } as any;
  // Whatever the tests before this left open is in somebody's hands.
  await rows(sql`insert into admin.claims as c(case_id,operator_name,claimed_at) select turn_id,'somebody',now() from safety_cases
    on conflict (case_id) do update set operator_name=excluded.operator_name,claimed_at=excluded.claimed_at`);
  const duty = await signIn('duty');
  const waiting = async () => {
    const { queue, alerts } = (await duty('/status')).body;
    assert.equal(alerts.includes('escalations'), queue.escalations > 0);
    return queue.escalations;
  };
  const open = async () => {
    const someone = await user();
    await say(someone.page, crisis);
    await until(async () => ['needs_review', 'received'].includes((await caseOf(someone.id))?.status), 'case');
    return (await caseOf(someone.id)).id as string;
  };
  const notice = async (item: string, outcome: string) => {
    await rows(
      sql`update escalation_attempts set started_at=started_at-interval '1 minute' where turn_id=${item}::uuid`
    );
    const [{ sent }] = (
      await consoleDb.execute<{ sent: string }>(sql`select admin.start_notice(${key},${item},'p1','a','on') as sent`)
    ).rows;
    await consoleDb.execute(sql`select admin.finish_notice(${key},${sent},${outcome})`);
  };
  const told = await open();
  assert.equal(await waiting(), 0);
  await rows(sql`update safety_cases set created_at=created_at-interval '61 seconds' where turn_id=${told}`);
  assert.equal(await waiting(), 1);
  await notice(told, 'accepted');
  const [{ status }] = await rows(sql`select status from safety_cases where turn_id=${told}`);
  assert.deepEqual([status, await waiting()], ['received', 1]);
  await consoleDb.execute(sql`select admin.case_unattended(${key},${told})`);
  assert.equal(await waiting(), 1);
  const untold = await open();
  await rows(sql`update safety_cases set created_at=created_at-interval '61 seconds' where turn_id=${untold}`);
  await notice(untold, 'error');
  assert.equal(await waiting(), 2);
  for (const [item, left] of [
    [untold, 1],
    [told, 0]
  ] as const) {
    assert.equal((await duty(`/cases/${item}/claim`, { method: 'POST' })).status, 204);
    assert.equal(await waiting(), left);
  }
  const answer = { decision: 'false_positive', contact: 'not_tried' };
  for (const item of [told, untold]) assert.equal((await duty(`/cases/${item}/close`, { body: answer })).status, 204);
  assert.equal(await waiting(), 0);
});
