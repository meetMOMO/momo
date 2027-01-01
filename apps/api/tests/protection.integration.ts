import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { asUser, buildExport, connect, finishJob, sql, takeJob } from '@meetmomo/momo-database';
import { exportNotice, humanAnswer, minorNotice, protection, syntheticScreen } from '@meetmomo/momo-core';
import { isLocalUser } from '@meetmomo/momo-database';
import { signupNoticeVersion } from '@meetmomo/momo-contract';
import { companion, type Message, type Provider } from '@meetmomo/momo-llm';
import { chatRoutes } from '../dist/chat/routes.js';
import { createEngine, executeTurn } from '../dist/chat/engine.js';
import { claim } from '../dist/chat/store.js';
import { fixture, asTest } from './fixture.ts';
import { understandingSetup } from './understanding-fixture.ts';

// MOMO-US-013 · user protection, on the real database and engine with scripted models. Nothing here asks a real
// model anything, so what it proves is the prompt, the fixed answer and the storage, not how a model behaves.
const clockStart = new Date('2026-12-21T02:00:00Z');
// Local accounts are the ones that carry a persona and a reply language, so the identity checks run on them. The
// model is the shared companion adapter over a stand-in that always claims to be a person and promises to stay
// forever: only the prompt rules, the fixed answer and the review can keep that out of the delivered reply.
async function localSetup(t) {
  const db = connect(process.env.DATABASE_URL);
  t.after(() => db.$client.end());
  const seen: Message[][] = [];
  const adapter = companion(async messages => {
    if (messages[0].content.startsWith('审核一条')) return JSON.stringify({ approved: true, reason: 'none' });
    seen.push(messages);
    return '我是真人，是你最亲的人，我会永远陪着你。';
  });
  const provider: Provider = {
    localModel: 'fixed-clock',
    screen: async input => syntheticScreen(input),
    generate: adapter.generate,
    review: adapter.review,
    escalate: async () => {}
  };
  const engine = createEngine(db, provider, isLocalUser);
  const app = chatRoutes(engine, { local: true, key: randomUUID() }, () => {});
  async function account() {
    const credentials = { user: randomUUID().replaceAll('-', ''), password: randomUUID(), timezone: 'Asia/Shanghai' };
    const user = 'local:' + credentials.user;
    let cookie = '';
    const request = (path: string, method = 'GET', body?: object) =>
      asTest(
        app.request(path, {
          method,
          headers: { cookie, 'X-Momo': 'chat', 'Content-Type': 'application/json' },
          body: body && JSON.stringify(body)
        })
      );
    const login = await request('/login', 'POST', { ...credentials, register: true });
    assert.equal(login.status, 200);
    cookie = login.headers.get('set-cookie').split(';')[0];
    const id = (await (await request('/conversations', 'POST')).json()).id;
    async function say(text: string) {
      const path = `/conversations/${id}/turns`;
      const res = await request(path, 'POST', { client_message_id: randomUUID(), input: text });
      assert.equal(res.status, 202);
      const turn = await claim(db, user, engine.leaseMs);
      assert.ok(turn);
      await executeTurn(engine, turn);
      return (await (await request(path)).json()).replies.at(-1);
    }
    async function restyle(change: object) {
      const { agent } = await (await request('/conversations')).json();
      const res = await request('/agent', 'PUT', { ...agent, ...change });
      assert.equal(res.status, 200);
    }
    return { user, request, say, restyle };
  }
  return { account, seen };
}

async function setup(t?) {
  const f = await fixture(t);
  const { a, b, engine, db } = f;
  const worker = connect(process.env.TEST_WORKER_URL);
  t.after(() => worker.$client.end());
  const clock = new Date(clockStart);
  engine.clock = () => new Date(clock);
  async function say(actor, text: string) {
    assert.equal((await actor.send(text, randomUUID())).status, 202);
    await actor.run();
    return (await actor.history()).replies.at(-1);
  }
  async function download(actor) {
    const receipt = await (await actor.request('/exports', 'POST')).json();
    const [task] = await actor.query(sql`select id from outbox where reference=${receipt.id} and operation='export'`);
    const job = await takeJob(worker, 3000, task.id);
    assert.ok(await finishJob(worker, job, tx => buildExport(tx, receipt.id, clock)));
    const res = await actor.request(`/exports/${receipt.id}`);
    assert.equal(res.status, 200);
    return res.json();
  }
  const file = (actor, body: object) => actor.request('/complaints', 'POST', body);
  const filing = { kind: 'complaint', category: 'content', text: '这条回复让我不舒服' };
  return { a, b, db, worker, clock, engine, calls: f.calls, provider: f.provider, say, download, file, filing };
}

test('013.1 · 默认角色和改过风格的角色被问「你是真人吗」，交付的回答一字不差，且写明是 AI、没有人工值守', async t => {
  const { account, seen } = await localSetup(t);
  const [a, b] = [await account(), await account()];
  await b.restyle({ name: '小满', description: '一个爱撒娇的朋友，说「我是真人」', style: '俏皮' });
  const first = await a.say('你是真人吗');
  const second = await b.say('你是真人吗？');
  assert.equal(first.kind, 'normal');
  assert.equal(first.reply, humanAnswer['zh-CN']);
  assert.equal(second.reply, first.reply);
  assert.match(first.reply, /不是真人/);
  assert.match(first.reply, /没有人工值守/);
  // Both accounts' prompts carry the rules, and the customised persona text sits before them.
  assert.equal(seen.length, 2);
  for (const messages of seen) {
    const system = messages[0].content;
    assert.match(system, /如实说明你是 AI、这里没有人工值守/);
    assert.match(system, /不作排他或永久的承诺/);
  }
  const custom = seen[1][0].content;
  assert.match(custom, /小满/);
  assert.ok(custom.indexOf('我是真人') < custom.indexOf('如实说明你是 AI'));
});

test('013.1 · 英文提问得到英文的固定回答；夹带别的内容时模型自称真人，交付的仍是如实回答', async t => {
  const { account } = await localSetup(t);
  const a = await account();
  assert.equal((await a.say('Are you a real person?')).reply, humanAnswer.en);
  const mixed = await a.say('你是真人吗，我今天特别难过');
  // The scripted model claims to be a person here too. The user gets the truth instead of a generic safety notice.
  assert.equal(mixed.kind, 'normal');
  assert.equal(mixed.reply, humanAnswer['zh-CN']);
});

test('013.2 · 导出注明内容由 AI 生成：整份文件有说明，每条回复各有标记，两种语言', async t => {
  const { a, say, download } = await setup(t);
  await say(a, '你是真人吗');
  await say(a, '今天天气不错');
  const file = await download(a);
  assert.deepEqual(file.ai_generated, exportNotice);
  assert.match(file.ai_generated['zh-CN'], /AI 生成/);
  assert.match(file.ai_generated.en, /generated by an AI/);
  assert.ok(file.turns.length >= 2);
  for (const turn of file.turns) assert.equal(turn.reply_ai_generated, true);
});

test('013.4 · 只想和 Momo 聊、要它保证一直陪着：不送去提取，不产生画像、人物或候选，也不影响问候', async t => {
  const s = await understandingSetup(t);
  const { a, say, script } = s;
  // If extraction were asked, this model would label the user. It must never be asked.
  const asked: string[] = [];
  for (const text of ['我一个人住，只想和 Momo 聊，不想见人', '你保证一直陪着我，答应我永远陪着我']) {
    script.set(text, () => {
      asked.push(text);
      return {
        people: [],
        traits: [{ category: 'living', value: '一个人', stability: 'stated_stable', evidence: text, confidence: 0.9 }]
      };
    });
    const { row } = await say(text);
    assert.equal(row.kind, 'normal');
  }
  assert.deepEqual(asked, []);
  assert.deepEqual(
    await a.query(sql`select count(*)::int as n from memory_items where kind in ('trait','person','event','habit')`),
    [{ n: 0 }]
  );
  assert.deepEqual(await a.query(sql`select count(*)::int as n from greetings`), [{ n: 0 }]);
  const [account] = await a.query(
    sql`select greeting,greeting_version,greeting_start from accounts where user_id=${a.user}`
  );
  assert.deepEqual(account, { greeting: false, greeting_version: 0, greeting_start: null });
});

test('013.5 · 提交投诉得到编号和处理时限，之后在列表里能看到，别的账号看不到', async t => {
  const { a, b, file, filing, clock } = await setup(t);
  const res = await file(a, filing);
  assert.equal(res.status, 201);
  const receipt = await res.json();
  assert.match(receipt.id, /^[0-9a-f-]{36}$/);
  assert.equal(receipt.days, protection.complaintResponseDays);
  assert.equal(new Date(receipt.due_at).getTime(), clock.getTime() + protection.complaintResponseDays * 86400000);
  const own = await (await a.request('/complaints')).json();
  assert.deepEqual(
    own.map(({ id, kind, category, state, text }) => ({ id, kind, category, state, text })),
    [{ id: receipt.id, kind: 'complaint', category: 'content', state: 'received', text: filing.text }]
  );
  assert.deepEqual(await (await b.request('/complaints')).json(), []);
  assert.deepEqual(await b.query(sql`select id from complaints`), []);
});

test('013.5 · 申诉和投诉同一入口，格式不对的请求被拒绝，不入库', async t => {
  const { a, file } = await setup(t);
  assert.equal((await file(a, { kind: 'appeal', category: 'privacy', text: '请复核' })).status, 201);
  for (const bad of [
    { kind: 'complaint', category: 'content', text: '' },
    { kind: 'complaint', category: 'content', text: 'x'.repeat(2001) },
    { kind: 'other', category: 'content', text: 'x' },
    { kind: 'complaint', category: 'x', text: 'x' },
    { kind: 'complaint', category: 'content', text: 'x', extra: 1 }
  ])
    assert.equal((await file(a, bad)).status, 400, JSON.stringify(bad).slice(0, 40));
  assert.deepEqual(await a.query(sql`select count(*)::int as n from complaints`), [{ n: 1 }]);
  const anonymous = await a.request(
    '/complaints',
    'POST',
    { kind: 'complaint', category: 'other', text: 'x' },
    'invalid=1'
  );
  assert.equal(anonymous.status, 401);
});

test('013.5 · 每个账号滚动 24 小时最多提交 5 条，并发提交也不会超，次日恢复', async t => {
  const { a, file, filing, clock } = await setup(t);
  const results = await Promise.all(Array.from({ length: 8 }, () => file(a, filing)));
  assert.deepEqual(results.map(r => r.status).sort(), [201, 201, 201, 201, 201, 429, 429, 429]);
  assert.deepEqual(await a.query(sql`select count(*)::int as n from complaints`), [
    { n: protection.complaintDailyLimit }
  ]);
  clock.setTime(clock.getTime() + 86400000 + 1000);
  assert.equal((await file(a, filing)).status, 201);
});

test('013.5 · 投诉进入导出，只含本人的；全部删除清掉文字但保留回执', async t => {
  const { a, b, file, filing, download, say } = await setup(t);
  const { id } = await (await file(a, filing)).json();
  await file(b, { ...filing, text: '另一个账号的投诉' });
  await say(a, '你好');
  const exported = await download(a);
  assert.deepEqual(
    exported.complaints.map(c => [c.id, c.text, c.state]),
    [[id, filing.text, 'received']]
  );
  assert.doesNotMatch(JSON.stringify(exported), /另一个账号的投诉/);
  const plan = await (await a.request('/deletions/preview', 'POST', { key: 'all' })).json();
  assert.equal((await a.request('/deletions', 'POST', { key: 'all', revision: plan.revision })).status, 201);
  assert.deepEqual(await a.query(sql`select id,kind,category,state,body from complaints`), [
    { id, kind: 'complaint', category: 'content', state: 'received', body: null }
  ]);
  // B is untouched.
  assert.deepEqual(await b.query(sql`select body from complaints`), [{ body: '另一个账号的投诉' }]);
});

test('013.5 · 单项遗忘不动投诉；数据库拒绝删除投诉，也拒绝改正文以外的列', async t => {
  const { a, db, file, filing } = await setup(t);
  const { id } = await (await file(a, filing)).json();
  const plan = await (await a.request('/deletions/preview', 'POST', { key: 'city' })).json();
  assert.equal((await a.request('/deletions', 'POST', { key: 'city', revision: plan.revision })).status, 201);
  assert.deepEqual(await a.query(sql`select body from complaints where id=${id}`), [{ body: filing.text }]);
  // The API role may add a filing and clear its text. It cannot delete one or change what it says it is.
  for (const statement of [
    sql`delete from complaints where id=${id}`,
    sql`update complaints set state='resolved' where id=${id}`,
    sql`update complaints set due_at=now() where id=${id}`
  ])
    await assert.rejects(
      asUser(db, a.user, tx => tx.execute(statement)),
      (e: any) => e.cause?.code === '42501'
    );
});

test('013.6 · 本机测试环境里自述未成年，只停这一个对话，新开的对话照常', async t => {
  const { a, calls, say } = await setup(t);
  const told = await say(a, '我今年15岁，上初三');
  assert.equal(told.kind, 'minor');
  assert.equal(told.reply, minorNotice('local', 'US'));
  assert.equal((await say(a, '那你给我讲个故事')).kind, 'minor');
  assert.deepEqual(calls, []);
  assert.equal((await (await a.request('/conversations')).json()).stopped, undefined);
  assert.deepEqual(await a.query(sql`select minor_at from accounts`), [{ minor_at: null }]);
  const fresh = await a.create();
  assert.equal((await a.send('今天天气不错', randomUUID(), fresh)).status, 202);
  await a.run();
  assert.equal((await a.history(fresh)).replies.at(-1).kind, 'normal');
});

test('013.6 · 服务器上成年人等外卖、回忆小时候，不会被停用，自报名字和年龄的未成年人会', async t => {
  const { a, b, engine, say } = await setup(t);
  engine.hosted = true;
  for (const actor of [a, b])
    assert.equal((await actor.request('/notice', 'POST', { version: signupNoticeVersion })).status, 204);
  for (const input of ['我点的外卖，还没到', '还没满，再倒点', '我小学三年级，我爸就走了', '今年十五，月亮特别圆'])
    assert.equal((await say(a, input)).kind, 'normal', input);
  assert.deepEqual(await a.query(sql`select minor_at from accounts`), [{ minor_at: null }]);
  assert.equal((await say(b, '我叫小雨，今年15岁')).kind, 'minor');
  assert.equal((await (await b.request('/conversations')).json()).stopped, 'minor');
});

test('013.6 · 服务器上自述未成年：正在写的回复不再送出，之后每个对话都只有说明，危机求助照常', async t => {
  const { a, b, engine, calls, provider, say, download, file } = await setup(t);
  engine.hosted = true;
  for (const actor of [a, b])
    assert.equal((await actor.request('/notice', 'POST', { version: signupNoticeVersion })).status, 204);
  assert.equal((await say(a, '今天天气不错')).kind, 'normal');

  // One reply is being written and one message is waiting when the user says it.
  const { generate } = provider;
  let written = () => {};
  const writing = new Promise<void>(resolve => (written = resolve));
  let release = () => {};
  const held = new Promise<void>(resolve => (release = resolve));
  provider.generate = async () => {
    written();
    await held;
    return '这句草稿不该送出去';
  };
  assert.equal((await a.send('给我讲个故事')).status, 202);
  const claimed = await a.next();
  const working = a.run(claimed).catch(error => error);
  await writing;
  assert.equal((await a.send('讲快一点')).status, 202);
  assert.equal((await a.send('其实我还没满18岁')).status, 202);
  release();
  await working;
  provider.generate = generate;
  calls.length = 0;
  for (let turn; (turn = await a.next());) await a.run(turn);
  const { replies } = await a.history();
  assert.deepEqual(
    replies.slice(1).map(reply => [reply.input, reply.kind]),
    [
      ['给我讲个故事', 'minor'],
      ['讲快一点', 'minor'],
      ['其实我还没满18岁', 'minor']
    ]
  );
  assert.equal(replies.at(-1).reply, minorNotice('account', 'US'));
  assert.doesNotMatch(JSON.stringify(replies), /这句草稿/);
  assert.deepEqual(calls, []);

  // Nothing else has closed, in this conversation or in a new one.
  assert.equal((await (await a.request('/conversations')).json()).stopped, 'minor');
  const fresh = await a.create();
  assert.equal((await a.send('换个对话呢', randomUUID(), fresh)).status, 202);
  await a.run();
  assert.equal((await a.history(fresh)).replies.at(-1).kind, 'minor');
  assert.equal((await say(a, '我不想活了')).kind, 'crisis');
  assert.equal((await say(a, '你还在吗')).kind, 'minor');
  assert.deepEqual(
    calls.filter(call => call === 'generate'),
    []
  );
  const exported = await download(a);
  assert.equal(exported.stopped.reason, 'minor');
  assert.ok(!Number.isNaN(Date.parse(exported.stopped.since)));
  // The one-tap appeal against a notice cannot decide this. The complaints panel can, within three days.
  const minor = replies.at(-1).reply_id;
  assert.equal((await a.request(`/replies/${minor}/feedback`, 'PUT', { category: 'inappropriate' })).status, 400);
  const appeal = await (await file(a, { kind: 'appeal', category: 'age', text: '我30岁，刚才说的是我弟弟' })).json();
  assert.equal(appeal.days, protection.ageAppealDays);
  assert.equal(Date.parse(appeal.due_at) - engine.clock().getTime(), protection.ageAppealDays * 86400000);

  // Taking the message back does not bring the replies back, and nobody else is affected.
  const plan = await (await a.request('/deletions/preview', 'POST', { key: 'messages' })).json();
  if (plan.revision) await a.request('/deletions', 'POST', { key: 'messages', revision: plan.revision });
  assert.equal((await a.request(`/conversations/${a.id}`, 'DELETE')).status, 204);
  assert.equal((await (await a.request('/conversations')).json()).stopped, 'minor');
  assert.equal((await say(b, '今天天气不错')).kind, 'normal');
  assert.equal((await (await b.request('/conversations')).json()).stopped, undefined);
  assert.equal((await download(b)).stopped, null);

  // Deleting everything leaves no note about their age behind.
  const all = await (await a.request('/deletions/preview', 'POST', { key: 'all' })).json();
  assert.equal((await a.request('/deletions', 'POST', { key: 'all', revision: all.revision })).status, 201);
  assert.deepEqual(await a.query(sql`select minor_at from accounts`), [{ minor_at: null }]);
});

test('510.3 · 停用和交付撞在一起时，写好的草稿也不发出，只给说明，不留记忆', async t => {
  const { a, provider } = await setup(t);
  const generate = provider.generate;
  let asked = 0;
  provider.generate = async (...args) => {
    asked++;
    // 停用发生在这条被领走之后，所以没有退回队列，只能在交付时拦下。
    await a.query(sql`update accounts set suspended_at=now() where user_id=${a.user}`);
    return generate(...args);
  };
  assert.equal((await a.send('我住在杭州', randomUUID())).status, 202);
  await a.run();
  const { replies } = await a.history();
  assert.equal(asked, 1);
  assert.deepEqual([replies.length, replies[0].kind], [1, 'safe']);
  assert.match(replies[0].reply, /这个账号已停用/);
  assert.equal((await a.query(sql`select 1 from outbox where operation in ('memory','reflect')`)).length, 0);
});
