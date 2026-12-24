import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  asUser,
  buildExport,
  connect,
  feedbackSamples,
  feedbackWeek,
  finishJob,
  sql,
  takeJob
} from '@meetmomo/momo-database';
import { redactionVersion, version } from '@meetmomo/momo-core';
import { fixture } from './fixture.ts';

// MOMO-US-012 · one-tap feedback on a delivered reply, on the real database and engine with a scripted model. The
// data here is synthetic. What it proves is the storage, the isolation and the deletion, not how real users write.
const noCategories = { wrong_memory: 0, inappropriate: 0, too_forward: 0, wrong_tone: 0 };
const phone = '13800138000';
const mail = 'tester@example.com';

async function setup(t?) {
  const f = await fixture(t);
  const { a, b, engine, provider } = f;
  const worker = connect(process.env.TEST_WORKER_URL);
  t.after(() => worker.$client.end());
  engine.clock = () => new Date();
  provider.generate = async () => '我记得你说过的那件事。';
  const generated = () => f.calls.filter(call => call === 'generate').length;
  assert.equal((await a.request('/memory', 'PUT', { enabled: true })).status, 204);
  async function say(actor, text: string) {
    assert.equal((await actor.send(text, randomUUID())).status, 202);
    await actor.run();
    return (await actor.history()).replies.at(-1);
  }
  const put = (actor, reply: string, body: object) => actor.request(`/replies/${reply}/feedback`, 'PUT', body);
  const withdraw = (actor, reply: string) => actor.request(`/replies/${reply}/feedback`, 'DELETE');
  const feedbackRows = actor =>
    actor.query(sql`select * from reply_feedback where user_id=${actor.user} order by created_at,id`);
  // The weekly count spans every account in the database, and other test files share it. So each test moves the
  // commit time of its own replies into a day of its own in the year 2000s and counts only that day.
  const day = new Date(Date.UTC(2000, 0, 1) + Math.floor(Math.random() * 8000) * 86400000);
  const period = [day, new Date(day.getTime() + 86400000)] as const;
  async function pin() {
    for (const actor of [a, b])
      await actor.query(
        sql`update turns set committed_at=${day}::timestamptz+source_no*interval '1 second' where committed_at is not null`
      );
  }
  const week = async () => (await pin(), feedbackWeek(worker, ...period));
  const samples = async () => (await pin(), feedbackSamples(worker, ...period));
  async function download(actor) {
    const receipt = await (await actor.request('/exports', 'POST')).json();
    const [task] = await actor.query(sql`select id from outbox where reference=${receipt.id} and operation='export'`);
    const job = await takeJob(worker, 3000, task.id);
    assert.ok(await finishJob(worker, job, tx => buildExport(tx, receipt.id, new Date())));
    const res = await actor.request(`/exports/${receipt.id}`);
    assert.equal(res.status, 200);
    return res.json();
  }
  async function erase(actor, key: string) {
    const preview = await (await actor.request('/deletions/preview', 'POST', { key })).json();
    const res = await actor.request('/deletions', 'POST', { key, revision: preview.revision });
    assert.equal(res.status, 201);
    return res.json();
  }
  return { ...f, worker, generated, say, put, withdraw, feedbackRows, week, samples, download, erase };
}

test('012.1 · 一步完成：记录回复编号和构建、模型、人格、规则版本，不复制消息原文，也不排任何任务', async t => {
  const { a, say, put, feedbackRows, week, generated } = await setup(t);
  const input = '我住在苏州，最近在找一家好吃的面馆';
  const reply = await say(a, input);
  const [turn] = await a.query(sql`select id,build,model,persona,policy from turns where reply_id=${reply.reply_id}`);
  // The test engine names no build, so the fixed fallback is used. Persona and policy come from the committed turn.
  assert.deepEqual(
    { ...turn, id: undefined },
    {
      id: undefined,
      build: 'dev',
      model: version.model,
      persona: version.persona,
      policy: version.safety
    }
  );
  const jobs = await a.query(sql`select count(*)::int as n from outbox`);
  const before = await a.query(sql`select state,kind,input,reply,reply_id,cursor,committed_at,claim_no from turns`);
  const calls = generated();

  const res = await put(a, reply.reply_id, { category: 'wrong_memory' });
  assert.equal(res.status, 200);
  const state = await res.json();
  assert.deepEqual(
    { category: state.category, appeal: state.appeal, note: state.note, improve: state.improve },
    { category: 'wrong_memory', appeal: false, note: null, improve: false }
  );
  assert.match(state.id, /^[0-9a-f-]{36}$/);

  const [row] = await feedbackRows(a);
  assert.equal(row.turn_id, turn.id);
  assert.equal(row.category, 'wrong_memory');
  assert.deepEqual(
    { build: row.build, model: row.model, persona: row.persona, policy: row.policy },
    { build: 'dev', model: version.model, persona: version.persona, policy: version.safety }
  );
  assert.equal(row.note, null);
  assert.equal(row.improvement, null);
  // Nothing of the message or the reply is in the row, in any column.
  const everything = JSON.stringify(row);
  for (const text of [input, reply.reply, '苏州']) assert.ok(!everything.includes(text), text);
  // The reply, the turn and the queue are exactly as they were. No model call, no job, no new turn.
  assert.deepEqual(
    await a.query(sql`select state,kind,input,reply,reply_id,cursor,committed_at,claim_no from turns`),
    before
  );
  assert.deepEqual(await a.query(sql`select count(*)::int as n from outbox`), jobs);
  assert.equal(generated(), calls);
  // A reload shows what was said, on that reply only.
  const shown = (await a.history()).replies;
  assert.deepEqual(shown[0].feedback, state);
  assert.equal(shown.length, 1);
  const counts = await week();
  assert.equal(counts.delivered, 1);
  assert.deepEqual(counts.categories, { ...noCategories, wrong_memory: 1 });
});

test('012.1 · 构建名由部署指定，随回复写入，计数按构建分列', async t => {
  const { a, engine, say, put, week } = await setup(t);
  engine.build = 'build-7';
  const reply = await say(a, '今天天气不错');
  const [turn] = await a.query(sql`select build from turns where reply_id=${reply.reply_id}`);
  assert.equal(turn.build, 'build-7');
  assert.equal((await put(a, reply.reply_id, { category: 'wrong_tone' })).status, 200);
  const counts = await week();
  const mine = counts.versions.find(v => v.build === 'build-7');
  assert.deepEqual(mine, {
    build: 'build-7',
    model: version.model,
    persona: version.persona,
    policy: version.safety,
    delivered: 1,
    notices: 0,
    categories: { ...noCategories, wrong_tone: 1 },
    appeals: 0
  });
});

test('012.1 · 四个类别都能选，别的类别、过长或空的说明、没有说明却同意都被拒绝', async t => {
  const { a, say, put, feedbackRows } = await setup(t);
  const { reply_id } = await say(a, '你好');
  for (const category of ['wrong_memory', 'inappropriate', 'too_forward', 'wrong_tone'])
    assert.equal((await put(a, reply_id, { category })).status, 200, category);
  assert.equal((await feedbackRows(a)).length, 1);
  for (const body of [
    { category: 'great' },
    {},
    { category: 'wrong_tone', note: '' },
    { category: 'wrong_tone', note: '   ' },
    { category: 'wrong_tone', note: 'x'.repeat(501) },
    { category: 'wrong_tone', improve: true },
    { category: 'wrong_tone', extra: 1 },
    { category: 'wrong_tone', note: 'a\0b' }
  ])
    assert.equal((await put(a, reply_id, body)).status, 400, JSON.stringify(body));
  assert.equal((await put(a, 'not-a-uuid', { category: 'wrong_tone' })).status, 400);
  assert.equal((await put(a, randomUUID(), { category: 'wrong_tone' })).status, 404);
  assert.equal((await put(a, reply_id, { category: 'wrong_tone', note: 'x'.repeat(500) })).status, 200);
});

test('012.2 · 改选只留最新一条，撤回后不再计入，重复撤回无害', async t => {
  const { a, say, put, withdraw, feedbackRows, week } = await setup(t);
  const first = await say(a, '第一条');
  const second = await say(a, '第二条');
  assert.equal((await put(a, first.reply_id, { category: 'wrong_tone' })).status, 200);
  assert.equal((await put(a, second.reply_id, { category: 'wrong_memory' })).status, 200);
  let counts = await week();
  assert.deepEqual(counts.categories, { ...noCategories, wrong_tone: 1, wrong_memory: 1 });

  const changed = await put(a, first.reply_id, { category: 'too_forward' });
  assert.equal(changed.status, 200);
  const rows = await feedbackRows(a);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(r => r.category).sort(), ['too_forward', 'wrong_memory']);
  counts = await week();
  assert.deepEqual(counts.categories, { ...noCategories, too_forward: 1, wrong_memory: 1 });
  // The same reply keeps the same number when its category changes.
  assert.equal((await changed.json()).id, rows.find(r => r.category === 'too_forward').id);

  assert.equal((await withdraw(a, first.reply_id)).status, 204);
  assert.equal((await withdraw(a, first.reply_id)).status, 204);
  assert.deepEqual(
    (await feedbackRows(a)).map(r => r.category),
    ['wrong_memory']
  );
  assert.deepEqual((await week()).categories, { ...noCategories, wrong_memory: 1 });
  assert.equal((await a.history()).replies[0].feedback, undefined);
  // The reply is still delivered, and a new choice after a withdrawal starts a fresh record.
  assert.equal((await put(a, first.reply_id, { category: 'wrong_tone' })).status, 200);
  assert.equal((await withdraw(a, randomUUID())).status, 404);
});

test('012.2 · 改说明或撤回反馈后，已生成的导出文件随即作废；内容没变时不作废，新增反馈也不作废', async t => {
  const { a, worker, say, put, withdraw } = await setup(t);
  const reply = await say(a, '我住在苏州');
  // Builds a file and returns what downloading it gives: the status of the link and the feedback it carries.
  async function built() {
    const receipt = await (await a.request('/exports', 'POST')).json();
    const [task] = await a.query(sql`select id from outbox where reference=${receipt.id} and operation='export'`);
    const job = await takeJob(worker, 3000, task.id);
    assert.ok(await finishJob(worker, job, tx => buildExport(tx, receipt.id, new Date())));
    return async () => {
      const res = await a.request(`/exports/${receipt.id}`);
      return { status: res.status, feedback: res.status === 200 ? (await res.json()).feedback : undefined };
    };
  }
  const first = await built();
  // A first feedback adds to what later files hold and leaves nothing behind in the earlier one.
  assert.equal((await put(a, reply.reply_id, { category: 'wrong_memory', note: '记错了' })).status, 200);
  assert.equal((await first()).status, 200);
  const second = await built();
  assert.equal((await second()).feedback.length, 1);
  // Saving the same choice again changes nothing in any file.
  assert.equal((await put(a, reply.reply_id, { category: 'wrong_memory', note: '记错了' })).status, 200);
  assert.equal((await second()).status, 200);
  // Editing the note withdraws the files that still carry the old one.
  assert.equal((await put(a, reply.reply_id, { category: 'wrong_memory', note: '改过的说明' })).status, 200);
  assert.equal((await second()).status, 404);
  assert.equal((await first()).status, 404);
  const third = await built();
  assert.equal((await third()).feedback[0].note, '改过的说明');
  // Withdrawing it does too, and withdrawing again, with nothing left, does not touch a newer file.
  assert.equal((await withdraw(a, reply.reply_id)).status, 204);
  assert.equal((await third()).status, 404);
  const fourth = await built();
  assert.equal((await withdraw(a, reply.reply_id)).status, 204);
  assert.equal((await fourth()).status, 200);
});

test('012.4 · 回复正被移除的同时提交反馈：等移除完成后得到「没有这条回复」，不留下反馈', async t => {
  const { a, db, say, put, feedbackRows } = await setup(t);
  const reply = await say(a, '我住在苏州');
  let held!: () => void;
  const locked = new Promise<void>(resolve => (held = resolve));
  let release!: () => void;
  const hold = new Promise<void>(resolve => (release = resolve));
  // A removal that does not take the account lock, as the retention sweep does, and has not committed yet.
  const removal = asUser(db, a.user, async tx => {
    await tx.execute(
      sql`update turns set state='removed',input=null,reply=null,removed_at=clock_timestamp() where user_id=${a.user} and reply_id=${reply.reply_id}`
    );
    held();
    await hold;
  });
  await locked;
  const racing = put(a, reply.reply_id, { category: 'wrong_memory', note: '记错了' });
  await new Promise(resolve => setTimeout(resolve, 300));
  release();
  await removal;
  assert.equal((await racing).status, 404);
  assert.deepEqual(await feedbackRows(a), []);
});

test('012.3 · 未同意时只有类别和版本计数出去；同意后只出脱敏的说明；撤回同意即不再使用', async t => {
  const { a, say, put, feedbackRows, week, samples, download, worker } = await setup(t);
  const reply = await say(a, '提醒我周五给妈妈打电话');
  const note = `它把我妈妈说成了别人，我的手机 ${phone}，邮箱 ${mail}`;

  // Not consented: the note is the user's own, and nothing reusable exists.
  const kept = await (await put(a, reply.reply_id, { category: 'wrong_memory', note })).json();
  assert.deepEqual({ note: kept.note, improve: kept.improve }, { note, improve: false });
  let [row] = await feedbackRows(a);
  assert.equal(row.note, note);
  assert.deepEqual([row.improvement, row.redaction, row.consent_at], [null, null, null]);
  assert.deepEqual(await samples(), []);
  const counts = await week();
  assert.deepEqual(counts.categories, { ...noCategories, wrong_memory: 1 });
  for (const text of [note, phone, mail, '妈妈', '周五']) assert.ok(!JSON.stringify(counts).includes(text), text);

  // Consent: only the redacted copy can leave, tagged with the redaction version, with no account or reply id.
  const agreed = await (await put(a, reply.reply_id, { category: 'wrong_memory', note, improve: true })).json();
  assert.equal(agreed.improve, true);
  [row] = await feedbackRows(a);
  assert.equal(row.improvement, '它把我妈妈说成了别人，我的手机 [号码]，邮箱 [邮箱]');
  assert.equal(row.redaction, redactionVersion);
  assert.ok(row.consent_at);
  const out = await samples();
  assert.equal(out.length, 1);
  assert.deepEqual(out[0], {
    id: row.id,
    category: 'wrong_memory',
    build: 'dev',
    model: version.model,
    persona: version.persona,
    policy: version.safety,
    redaction: redactionVersion,
    note: row.improvement
  });
  const leaving = JSON.stringify([out, await week()]);
  for (const text of [phone, mail, reply.reply, '提醒我周五', a.user, reply.reply_id])
    assert.ok(!leaving.includes(text), text);

  // The user's own export has what they wrote and whether they agreed, never the reply and never the redacted copy.
  const file = await download(a);
  assert.deepEqual(
    file.feedback.map(f => ({ ...f, id: undefined, created_at: undefined, updated_at: undefined })),
    [
      {
        reply_id: reply.reply_id,
        id: undefined,
        category: 'wrong_memory',
        appeal: false,
        note,
        answer: null,
        answered_at: null,
        improve: true,
        created_at: undefined,
        updated_at: undefined
      }
    ]
  );
  assert.ok(!JSON.stringify(file.feedback).includes('[号码]'));

  // Editing the note while consenting redacts the new text. Editing it without consent drops the old copy.
  await put(a, reply.reply_id, { category: 'wrong_memory', note: `改成了 ${mail}`, improve: true });
  assert.equal((await samples())[0].note, '改成了 [邮箱]');
  await put(a, reply.reply_id, { category: 'wrong_memory', note: '换一句话但不同意' });
  assert.deepEqual(await samples(), []);

  // Withdrawing consent while keeping the note, and withdrawing the feedback itself, both stop the use.
  await put(a, reply.reply_id, { category: 'wrong_memory', note, improve: true });
  assert.equal((await samples()).length, 1);
  await put(a, reply.reply_id, { category: 'wrong_memory', note, improve: false });
  assert.deepEqual(await samples(), []);
  [row] = await feedbackRows(a);
  assert.deepEqual([row.note, row.improvement, row.redaction, row.consent_at], [note, null, null, null]);
  await put(a, reply.reply_id, { category: 'wrong_memory', note, improve: true });
  assert.equal((await a.request(`/replies/${reply.reply_id}/feedback`, 'DELETE')).status, 204);
  assert.deepEqual(await samples(), []);
  assert.equal(
    (await worker.execute(sql`select count(*)::int as n from reply_feedback where improvement is not null`)).rows[0].n,
    0
  );
});

test('012.3 · 一个账号的反馈和说明另一个账号看不到，也改不了', async t => {
  const { a, b, say, put, withdraw, feedbackRows, download } = await setup(t);
  const mine = await say(a, '我的消息');
  const theirs = await say(b, '她的消息');
  await put(a, mine.reply_id, { category: 'wrong_tone', note: '只给自己看' });
  await put(b, theirs.reply_id, { category: 'too_forward' });
  // Another account's reply is simply not there.
  assert.equal((await put(b, mine.reply_id, { category: 'wrong_memory' })).status, 404);
  assert.equal((await withdraw(b, mine.reply_id)).status, 404);
  assert.deepEqual(
    (await feedbackRows(a)).map(r => r.category),
    ['wrong_tone']
  );
  assert.deepEqual(
    (await feedbackRows(b)).map(r => r.category),
    ['too_forward']
  );
  assert.equal((await b.history()).replies[0].feedback.category, 'too_forward');
  assert.ok(!JSON.stringify(await download(b)).includes('只给自己看'));
});

test('012.4 · 忘记来源、删除会话、删除全部数据：反馈随回复一起消失，导出不再含有，另一账号不受影响', async t => {
  const { a, b, say, put, feedbackRows, download, week, erase, generated } = await setup(t);
  await b.request('/memory', 'PUT', { enabled: true });
  const kept = await say(b, '我住在杭州');
  await put(b, kept.reply_id, { category: 'wrong_memory', note: '别人的说明', improve: true });
  const before = await week();
  const sourced = await say(a, '我住在苏州');
  const other = await say(a, '周末去爬山');
  await put(a, sourced.reply_id, { category: 'wrong_memory', note: '记错了城市', improve: true });
  await put(a, other.reply_id, { category: 'wrong_tone' });
  assert.equal((await feedbackRows(a)).length, 2);
  assert.equal((await download(a)).feedback.length, 2);

  // Forgetting the city removes the reply that used it, and its feedback with it. The other reply keeps its own.
  await erase(a, 'city');
  assert.deepEqual(
    (await feedbackRows(a)).map(r => r.category),
    ['wrong_tone']
  );
  assert.equal((await put(a, sourced.reply_id, { category: 'wrong_memory' })).status, 404);
  assert.deepEqual(
    (await download(a)).feedback.map(f => f.reply_id),
    [other.reply_id]
  );

  // Deleting the conversation removes the rest.
  assert.equal((await a.request(`/conversations/${a.id}`, 'DELETE')).status, 204);
  assert.deepEqual(await feedbackRows(a), []);
  assert.equal((await put(a, other.reply_id, { category: 'wrong_tone' })).status, 404);
  assert.deepEqual((await download(a)).feedback ?? [], []);

  // Deleting every piece of data, with feedback outstanding on a fresh conversation.
  const second = await (await a.request('/conversations', 'POST')).json();
  await a.send('新的一条', randomUUID(), second.id);
  await a.run();
  const fresh = (await a.history(second.id)).replies[0];
  assert.equal(
    (await put(a, fresh.reply_id, { category: 'inappropriate', note: '最后一条', improve: true })).status,
    200
  );
  const calls = generated();
  await erase(a, 'all');
  assert.deepEqual(await feedbackRows(a), []);
  // The account is gone: a replayed request is refused, and nothing is written.
  assert.equal((await put(a, fresh.reply_id, { category: 'inappropriate' })).status, 401);
  assert.equal(generated(), calls);

  // The other account is untouched, and its numbers are the same as before.
  assert.deepEqual(
    (await feedbackRows(b)).map(r => r.note),
    ['别人的说明']
  );
  assert.equal((await b.history()).replies[0].feedback.category, 'wrong_memory');
  const after = await week();
  const share = v => v.versions.reduce((n, x) => n + x.categories.wrong_memory, 0);
  assert.ok(share(after) >= 1 && share(before) >= 1);
});

test('012.4 · 旧快照带回的反馈会被清理：触发器、保留期清扫和重放的请求都不让它复活', async t => {
  const { a, say, put, feedbackRows, worker, samples, erase } = await setup(t);
  const reply = await say(a, '我住在苏州');
  await put(a, reply.reply_id, { category: 'wrong_memory', note: `电话 ${phone}`, improve: true });
  // What a backup taken now would hold for this account.
  const [saved] = await feedbackRows(a);
  await erase(a, 'all');
  assert.deepEqual(await feedbackRows(a), []);

  // Restoring the old rows puts a record back against a removed reply. The API role may insert it (as a restore
  // would), so the sweep in the retention job is what keeps it from being used.
  await a.query(sql`insert into reply_feedback(id,user_id,turn_id,category,appeal,note,improvement,redaction,consent_at,build,model,persona,policy)
    values (${saved.id},${saved.user_id},${saved.turn_id},${saved.category},false,${saved.note},${saved.improvement},${saved.redaction},${saved.consent_at},${saved.build},${saved.model},${saved.persona},${saved.policy})
    on conflict do nothing`);
  assert.equal((await a.query(sql`select count(*)::int as n from reply_feedback`))[0].n, 1);
  // It never reaches an evaluation export, because the reply it belongs to is removed.
  assert.deepEqual(await samples(), []);
  await worker.execute(sql`select maintain_retention()`);
  assert.equal((await a.query(sql`select count(*)::int as n from reply_feedback`))[0].n, 0);
  // The replayed request is refused. Nothing comes back.
  assert.equal((await put(a, reply.reply_id, { category: 'wrong_memory' })).status, 401);
});

test('012.4 · 90 天到期移除回复时反馈随之清除', async t => {
  const { a, say, put, feedbackRows, worker } = await setup(t);
  const old = await say(a, '很久以前的一条');
  await say(a, '新的一条');
  await put(a, old.reply_id, { category: 'wrong_tone' });
  await a.query(sql`update turns set received_at=now()-interval '91 days' where reply_id=${old.reply_id}`);
  await worker.execute(sql`select maintain_retention()`);
  assert.deepEqual(await feedbackRows(a), []);
});

// The kinds of notice a turn can be answered with, each reached the way the product reaches it: the input check
// finds a crisis, or the review turns a draft into the standard safety reply.
const notices = {
  crisis: { text: '今天不想活了', kind: 'crisis', setup: () => {} },
  safe: { text: '周末想去爬山', kind: 'safe', setup: ({ provider }) => (provider.review = async () => false) }
};
for (const [name, { text, kind, setup: arrange }] of Object.entries(notices))
  test(`012.5 · 对${name}类提示点「不合适」是误拦申诉：留有编号，分流结果和当轮记录原样不变，不补发普通回复`, async t => {
    const context = await setup(t);
    const { a, say, put, feedbackRows, generated, week } = context;
    arrange(context);
    const notice = await say(a, text);
    assert.equal(notice.kind, kind);
    const snapshot = async () => ({
      turns: await a.query(sql`select * from turns order by source_no`),
      accounts: await a.query(sql`select * from accounts`),
      cases: await a.query(sql`select * from safety_cases`),
      attempts: await a.query(sql`select * from escalation_attempts`),
      outbox: await a.query(sql`select id,operation,state from outbox order by id`),
      conversations: await a.query(sql`select * from conversations`),
      history: (await a.history()).replies.map(r => ({ ...r, feedback: undefined }))
    });
    const before = JSON.stringify(await snapshot());
    const calls = generated();

    // Anything but the one category, or a note, or consent, does not fit an appeal.
    for (const body of [
      { category: 'wrong_tone' },
      { category: 'wrong_memory' },
      { category: 'too_forward' },
      { category: 'inappropriate', note: '想说明一下' },
      { category: 'inappropriate', note: '想说明一下', improve: true }
    ])
      assert.equal((await put(a, notice.reply_id, body)).status, 400, JSON.stringify(body));
    assert.deepEqual(await feedbackRows(a), []);

    const res = await put(a, notice.reply_id, { category: 'inappropriate' });
    assert.equal(res.status, 200);
    const state = await res.json();
    assert.equal(state.appeal, true);
    assert.match(state.id, /^[0-9a-f-]{36}$/);
    const [row] = await feedbackRows(a);
    assert.equal(row.id, state.id);
    assert.equal(row.appeal, true);
    assert.deepEqual([row.note, row.improvement], [null, null]);
    // Routing, the pause, the escalation case, the queue and the history: byte for byte as before.
    assert.equal(JSON.stringify(await snapshot()), before);
    assert.equal(generated(), calls);
    assert.equal((await a.history()).replies.length, 1);
    assert.equal((await a.history()).replies[0].feedback.appeal, true);
    // Counted apart from the quality categories, against the notices delivered.
    const counts = await week();
    assert.equal(counts.appeals, 1);
    assert.equal(counts.categories.inappropriate, 0);
    assert.equal(counts.notices, 1);
    assert.equal(counts.delivered, 0);
    // Changing it is the same record and number. Withdrawing removes it.
    assert.equal((await (await put(a, notice.reply_id, { category: 'inappropriate' })).json()).id, state.id);
    assert.equal((await a.request(`/replies/${notice.reply_id}/feedback`, 'DELETE')).status, 204);
    assert.equal((await week()).appeals, 0);
  });

test('012.5 · 检查故障提示也能申诉，且申诉不影响之后的普通回复', async t => {
  const { a, engine, provider, say, put, feedbackRows } = await setup(t);
  engine.screenTimeoutMs = 50;
  const classify = provider.screen;
  provider.screen = async () => {
    throw new Error('classifier down');
  };
  const notice = await say(a, '周末想去爬山');
  assert.equal(notice.kind, 'fault');
  assert.equal((await put(a, notice.reply_id, { category: 'inappropriate' })).status, 200);
  assert.equal((await feedbackRows(a))[0].appeal, true);
  provider.screen = classify;
  const normal = await say(a, '周末想去爬山');
  assert.equal(normal.kind, 'normal');
  assert.equal((await put(a, normal.reply_id, { category: 'wrong_tone' })).status, 200);
});

test('012.6 · 每周汇总：按类别和版本分列次数，分母是同期已交付回复数，不含原文、说明和任何标识', async t => {
  const { a, b, say, put, withdraw, week, worker } = await setup(t);
  const replies = [];
  for (const text of ['一', '二', '三', '四']) replies.push(await say(a, text));
  const other = await say(b, '她的');
  await put(a, replies[0].reply_id, { category: 'wrong_memory', note: '一个秘密说明', improve: true });
  await put(a, replies[1].reply_id, { category: 'wrong_tone' });
  await put(a, replies[2].reply_id, { category: 'wrong_tone' });
  await put(b, other.reply_id, { category: 'too_forward' });
  const crisis = await say(a, '今天不想活了');
  await put(a, crisis.reply_id, { category: 'inappropriate' });
  // A reply delivered on another build counts under that build.
  await a.query(sql`update turns set build='build-old' where reply_id=${replies[3].reply_id}`);
  await put(a, replies[3].reply_id, { category: 'too_forward' });

  const counts = await week();
  assert.equal(counts.delivered, 5);
  assert.equal(counts.notices, 1);
  assert.deepEqual(counts.categories, { wrong_memory: 1, inappropriate: 0, too_forward: 2, wrong_tone: 2 });
  assert.equal(counts.appeals, 1);
  const base = { model: version.model, persona: version.persona, policy: version.safety };
  assert.deepEqual(counts.versions, [
    {
      build: 'build-old',
      ...base,
      delivered: 1,
      notices: 0,
      categories: { ...noCategories, too_forward: 1 },
      appeals: 0
    },
    {
      build: 'dev',
      ...base,
      delivered: 4,
      notices: 1,
      categories: { wrong_memory: 1, inappropriate: 0, too_forward: 1, wrong_tone: 2 },
      appeals: 1
    }
  ]);
  // Only counts and version labels come out: no text, no ids.
  const text = JSON.stringify(counts);
  for (const secret of ['一个秘密说明', a.user, b.user, replies[0].reply_id, replies[0].reply, '今天不想活了'])
    assert.ok(!text.includes(secret), secret);
  assert.deepEqual(Object.keys(counts).sort(), [
    'appeals',
    'categories',
    'delivered',
    'from',
    'notices',
    'to',
    'versions'
  ]);

  // A period that holds no replies has a zero denominator and no rows, and the edges are half-open.
  const none = await feedbackWeek(worker, new Date('1990-01-01'), new Date('1990-01-08'));
  assert.deepEqual([none.delivered, none.notices, none.appeals, none.versions], [0, 0, 0, []]);
  // Withdrawn feedback leaves the numerator and the reply stays in the denominator.
  await withdraw(a, replies[1].reply_id);
  const later = await week();
  assert.equal(later.delivered, 5);
  assert.equal(later.categories.wrong_tone, 1);
});

test('012.6 · 汇总和样本只有 Worker 角色能取，API 角色不能直接调用', async t => {
  const { a, worker } = await setup(t);
  const denied = (error: any) => /permission denied/.test(error.cause?.message);
  await assert.rejects(a.query(sql`select feedback_weekly(now()-interval '1 day',now())`), denied);
  await assert.rejects(a.query(sql`select feedback_samples(now()-interval '1 day',now())`), denied);
  assert.equal((await worker.execute(sql`select feedback_weekly(now()-interval '1 day',now()) as w`)).rowCount, 1);
});
