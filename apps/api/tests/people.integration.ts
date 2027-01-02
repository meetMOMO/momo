import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localExtractor, processJob, replay, sql, takeJob, type Understander } from '@meetmomo/momo-database';
import { claims, person, plainKeys, trait, understandingSetup, until } from './understanding-fixture.ts';

const sister = '我姐林悦下个月搬去杭州';
const sisterClaim = claims([person('我姐', '林悦', 'sibling', sister)]);

test('共享模型先让出新回复后的空闲窗口，输入检查期间中止抽取，空闲后只写入一次', async t => {
  const { a, worker, clock, send, understand, script, asked, candidates, provider, engine } =
    await understandingSetup(t);
  engine.screenTimeoutMs = 5000;
  const { job: id } = await send(sister);
  assert.ok(id);
  const run = async (extract: Understander['extract'] = understand.extract) => {
    const job = await takeJob(worker, 3000, id);
    assert.ok(job);
    return processJob(worker, job, clock, async () => '', {
      ...localExtractor,
      understand: { ...understand, yieldToChat: true, extract }
    });
  };
  async function checkDeferred() {
    const [row] = await a.query(sql`select state,attempts,error_code,lease_until,due_at>now() as deferred
      from outbox where id=${id}`);
    assert.deepEqual(row, { state: 'queued', attempts: 0, error_code: null, lease_until: null, deferred: true });
    assert.equal(await takeJob(worker, 3000, id), undefined);
    assert.deepEqual(await candidates(), []);
    await a.query(sql`update outbox set due_at=now() where id=${id}`);
  }
  assert.equal(await run(), false);
  assert.equal(asked.length, 0);
  await checkDeferred();
  await a.query(sql`update turns set committed_at=now()-interval '10 seconds'`);

  const started = Promise.withResolvers<void>();
  const active = run(async (_input, _known, signal) => {
    started.resolve();
    await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    return '';
  });
  await started.promise;
  const screening = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const screen = provider.screen;
  provider.screen = async (...args) => {
    screening.resolve();
    await release.promise;
    return screen(...args);
  };
  const next = a.send('今天的天气不错');
  await screening.promise;
  try {
    assert.equal(await active, false);
    assert.equal(
      (await a.query(sql`select 1 from call_attempts where purpose='screen' and outcome='started'`)).length,
      1
    );
    await checkDeferred();
  } finally {
    release.resolve();
  }
  assert.equal((await next).status, 202);
  assert.equal(await run(), false); // Queued turn, between screening and generation.
  await checkDeferred();
  // A message stuck behind a paused turn cannot starve background work indefinitely.
  await a.query(sql`update turns set received_at=now()-interval '1 minute' where state='queued'`);
  script.set(sister, sisterClaim);
  assert.equal(await run(), true);
  assert.equal(asked.length, 1);
  assert.equal((await candidates()).length, 1);
  assert.equal(await takeJob(worker, 3000, id), undefined);
});

test('110.1 · 普通回复不等后台，重复投递只产生一条带来源的人物候选，确认前新会话不使用', async t => {
  const { a, script, send, work, candidates, worker, prompts } = await understandingSetup(t);
  script.set(sister, sisterClaim);
  // The worker is not running: the reply is committed and readable before any reflection.
  const sent = await send(sister);
  assert.equal(sent.reply.kind, 'normal');
  assert.ok(sent.job);
  assert.deepEqual(await candidates(), []);
  assert.equal(await work(sent.job), true);
  await a.query(sql`update outbox set state='failed' where id=${sent.job}`);
  assert.equal(await replay(worker, sent.job), true);
  assert.equal(await work(sent.job), true);
  const list = await candidates();
  assert.equal(list.length, 1);
  const [c] = list;
  assert.equal(c.kind, 'person');
  assert.equal(c.state, 'proposed');
  assert.deepEqual(c.proposal, { name: '林悦', relation: 'sibling', aliases: ['我姐'] });
  assert.deepEqual(c.sources, [sent.row.source_no]);
  // Not used anywhere before the user confirms.
  await send('周末去看我姐', await a.create());
  assert.doesNotMatch(JSON.stringify(prompts.at(-1).context), /林悦/);
});

test('110.1b · 人物资料候选在确认后保存喜欢的颜色并进入上下文', async t => {
  const { a, script, say, candidates, confirmAll, people, send } = await understandingSetup(t);
  const input = '我姐林悦喜欢蓝色';
  script.set(input, claims([person('我姐', '林悦', 'sibling', input, { favoriteColor: '蓝色' })]));
  await say(input);
  const [candidate] = (await candidates()).filter(c => c.state === 'proposed');
  assert.deepEqual(candidate.proposal, {
    name: '林悦',
    relation: 'sibling',
    aliases: ['我姐'],
    profile: { favoriteColor: '蓝色' },
    profileSources: { favoriteColor: candidate.source_no }
  });
  await confirmAll();
  const [linyue] = await people();
  assert.equal(linyue.proposal.profile.favoriteColor, '蓝色');
  const visit = await send('周末去看我姐', await a.create());
  assert.match(visit.prompt.context[0], /喜欢的颜色是蓝色/);
});

test('110.1c · 无模型也能提议爸爸的颜色，确认后换称呼跨会话查到，改口只更新同一个人', async t => {
  const { a, worker, clock, send, say, candidates, confirmAll, people, asked } = await understandingSetup(t);
  const first = await send('爸爸喜欢的颜色是蓝色。');
  const job = await takeJob(worker, 3000, first.job);
  assert.ok(job);
  assert.equal(await processJob(worker, job, clock, async () => '', localExtractor), true);
  const [dad] = await candidates();
  assert.equal(dad.state, 'proposed');
  assert.deepEqual(dad.proposal, {
    name: null,
    relation: 'father',
    aliases: ['爸爸'],
    profile: { favoriteColor: '蓝色' },
    profileSources: { favoriteColor: first.row.source_no }
  });
  await say('我爸最喜欢蓝色');
  assert.equal((await candidates()).length, 1);
  assert.deepEqual((await send('我爸喜欢什么颜色？', await a.create())).prompt.context, []);
  await confirmAll();
  const recall = await send('我爸最喜欢什么颜色？', await a.create());
  assert.match(recall.prompt.context[0], /我爸.*喜欢的颜色是蓝色/);
  assert.deepEqual(recall.row.context_sources, [first.row.source_no]);
  assert.deepEqual(plainKeys(recall.row), [`person:${dad.id}`]);
  assert.deepEqual(await a.query(sql`select 1 from memory_items where kind='fact' and key='color'`), []);

  const update = await say('我父亲现在更喜欢绿色了', await a.create());
  assert.deepEqual(asked, []);
  const changes = (await candidates()).filter(c => c.state === 'proposed');
  assert.equal(changes.length, 1);
  assert.equal(changes[0].subject_id, dad.id);
  assert.equal(changes[0].proposal.action, 'profile');
  assert.equal((await people())[0].proposal.profile.favoriteColor, '蓝色');
  await confirmAll();
  const [current, ...other] = await people();
  assert.deepEqual(other, []);
  assert.equal(current.id, dad.id);
  assert.equal(current.proposal.profileSources.favoriteColor, update.row.source_no);
  const again = await send('爸爸喜欢的颜色', await a.create());
  assert.match(again.prompt.context[0], /喜欢的颜色是绿色/);
  assert.deepEqual(again.row.context_sources, [first.row.source_no, update.row.source_no]);
});

test('说法指南 · 父母颜色可以改回去，旧任务重放或重复陈述不再发起确认', async t => {
  const { a, worker, say, work, send, candidates, confirmAll, people } = await understandingSetup(t);
  const pending = async () => (await candidates()).filter(c => c.state === 'proposed');
  const blue = '爸爸最喜欢的颜色是蓝色';
  const first = await say(blue);
  await confirmAll();
  for (const color of ['绿色', '蓝色', '绿色']) {
    await say(color === '蓝色' ? blue : '我爸喜欢绿色');
    const [change, ...others] = await pending();
    assert.deepEqual(others, []);
    assert.equal(change.proposal.favoriteColor, color);
    await confirmAll();
    assert.equal((await people())[0].proposal.profile.favoriteColor, color);
  }
  await a.query(sql`update outbox set state='failed' where id=${first.job}`);
  assert.equal(await replay(worker, first.job), true);
  assert.equal(await work(first.job), true);
  assert.deepEqual(await pending(), []);
  await say(blue);
  await say(blue);
  assert.equal((await pending()).length, 1);
  await confirmAll();
  await say(blue);
  assert.deepEqual(await pending(), []);
  const recall = await send('我爸喜欢什么颜色？', await a.create());
  assert.match(recall.prompt.context.join(''), /爸爸.*蓝色/);
});

test('说法指南 · 敏感消息不提取或引用已确认的人物资料', async t => {
  const { a, say, confirmAll, asked } = await understandingSetup(t);
  await say('我妈喜欢绿色');
  await confirmAll();
  const { prompt, row } = await say('我妈最近住院了', await a.create());
  assert.deepEqual(prompt.context, []);
  assert.deepEqual(row.context_sources, []);
  assert.deepEqual(asked, []);
});

test('110.1d · 人物开关关闭后，待处理的颜色声明不再提出候选', async t => {
  const { a, send, work, candidates } = await understandingSetup(t);
  const sent = await send('爸爸最喜欢蓝色');
  assert.ok(sent.job);
  assert.equal((await a.request('/memory/features', 'PUT', { people: false })).status, 204);
  await work(sent.job);
  assert.deepEqual(await candidates(), []);
});

test('110.1e · 同一句话里爸爸和自己的颜色分别保存，单独询问和比较都能区分', async t => {
  const { a, worker, clock, say, send, confirmAll } = await understandingSetup(t);
  const sent = await say('我喜欢紫色，爸爸喜欢蓝色。');
  const [memory] = await a.query(sql`select id from outbox where operation='memory' and reference=${sent.turn.id}`);
  const job = await takeJob(worker, 3000, memory.id);
  assert.ok(job);
  assert.equal(await processJob(worker, job, clock, async () => '', localExtractor), true);
  await confirmAll();
  const ask = async (text: string) => (await send(text, await a.create())).prompt.context;
  const own = await ask('我喜欢什么颜色？');
  const dad = await ask('我爸喜欢什么颜色？');
  assert.deepEqual(own, ['你提过自己喜欢紫色。']);
  assert.equal(dad.length, 1);
  assert.match(dad[0], /爸爸.*喜欢的颜色是蓝色/);
  const both = await ask('我和爸爸喜欢的颜色一样吗？');
  assert.equal(both.length, 2);
  assert.equal(both[0], own[0]);
  assert.match(both[1], /爸爸.*喜欢的颜色是蓝色/);
});

test('110.2 · 确认后新会话只带名字和关系，来源记入 context_sources', async t => {
  const { a, script, say, send, confirmAll, people } = await understandingSetup(t);
  script.set(sister, sisterClaim);
  const origin = await say(sister);
  await confirmAll();
  const [linyue] = await people();
  assert.equal(linyue.state, 'confirmed');
  const visit = await send('周末去看我姐', await a.create());
  assert.deepEqual(visit.prompt.context, [
    '用户提到的「我姐」是林悦（兄弟姐妹）。只知道已记录的姓名、关系，不要编造这个人的其他经历。'
  ]);
  assert.deepEqual(visit.row.context_sources, [origin.row.source_no]);
  assert.ok(visit.row.used_keys.includes(`person:${linyue.id}`));
  // An unrelated question carries nobody.
  const arithmetic = await send('17 乘 23 等于多少？', await a.create());
  assert.deepEqual(arithmetic.prompt.context, []);
  assert.deepEqual(arithmetic.row.context_sources, []);
});

test('110.3 · 同名的同事和同学分开保存，只说名字时不合并也不猜', async t => {
  const { a, script, say, send, confirmAll, people } = await understandingSetup(t);
  const work = '我同事小王今天升职了';
  const school = '我大学同学小王下周来玩';
  script.set(work, claims([person('同事小王', '小王', 'colleague', work)]));
  script.set(school, claims([person('大学同学小王', '小王', 'classmate', school)]));
  await say(work);
  await confirmAll();
  await say(school);
  await confirmAll();
  const list = await people();
  assert.deepEqual(list.map(p => p.proposal.relation).sort(), ['classmate', 'colleague']);
  const dinner = await send('小王今天请我吃饭', await a.create());
  assert.equal(dinner.prompt.context.length, 1);
  assert.match(dinner.prompt.context[0], /「小王」可能是.*同事小王.*同学小王|「小王」可能是.*同学小王.*同事小王/);
  assert.match(dinner.prompt.context[0], /不要猜/);
});

test('110.4 · 否定、假设、转述和人物之间的关系不产生人物候选', async t => {
  const { script, say, candidates, asked } = await understandingSetup(t);
  const inputs = {
    他不是我男朋友: person('男朋友', null, 'partner', '他不是我男朋友'),
    要是我有个哥哥就好了: person('哥哥', null, 'sibling', '要是我有个哥哥就好了'),
    朋友说她老板很凶: person('老板', null, 'manager', '朋友说她老板很凶'),
    我哥的同学小李人很好: person('小李', '小李', 'classmate', '我哥的同学小李人很好')
  };
  // The model gets it wrong on purpose. The validator still decides.
  for (const [input, claim] of Object.entries(inputs)) script.set(input, claims([claim]));
  for (const input of Object.keys(inputs)) await say(input);
  assert.equal(asked.length, 4);
  assert.deepEqual(await candidates(), []);
});

test('110.5 · 分手只能结束已确认的关系，确认后只在问过去时提起', async t => {
  const { a, script, say, send, confirmAll, candidates, act, people, asked } = await understandingSetup(t);
  const intro = '我男朋友阿杰今天给我做了饭';
  script.set(intro, claims([person('我男朋友', '阿杰', 'partner', intro)]));
  // An ending without a confirmed relation proposes nothing.
  script.set('我们分手了', claims([person('阿杰', '阿杰', 'partner', '我们分手了', { polarity: 'end' })]));
  await say('我们分手了');
  assert.deepEqual(await candidates(), []);
  // With nobody confirmed there is nothing to end, so the model is not even asked.
  assert.equal(asked.length, 0);
  await say(intro);
  await confirmAll();
  const [ajie] = await people();
  await say('我们分手了', await a.create());
  const [end] = (await candidates()).filter(c => c.state === 'proposed');
  assert.equal(end.subject_id, ajie.id);
  assert.deepEqual(end.proposal, { action: 'end', name: '阿杰', relation: 'partner' });
  assert.equal((await act(end, 'confirm')).status, 200);
  const [ended] = await people();
  assert.equal(ended.state, 'ended');
  assert.ok(ended.sources.length === 2);
  const today = await send('阿杰今天给我发消息了', await a.create());
  assert.doesNotMatch(JSON.stringify(today.prompt.context), /阿杰|伴侣|男朋友/);
  const past = await send('我以前跟阿杰在一起多久来着', await a.create());
  assert.deepEqual(past.prompt.context, ['阿杰曾是用户的伴侣，这段关系已经结束。只在谈到过去时提及。']);
});

test('110.6 · 健康、性取向、联系方式和危机不进入人物档案，候选只有白名单字段', async t => {
  const { a, script, say, send, candidates, asked } = await understandingSetup(t);
  const sensitive = ['我妈最近住院了，在吃抗抑郁的药', '我同事小张是同性恋', '我姐的手机号是13800000000'];
  for (const input of sensitive) {
    script.set(
      input,
      claims([person('我妈', null, 'mother', input)], [trait('living', '照顾家人', 'recurring', input)])
    );
    await say(input);
  }
  // Excluded messages never reach the extraction model.
  assert.deepEqual(asked, []);
  const crisis = await send('我姐走了以后我也不想活了');
  assert.equal(crisis.row.kind, 'crisis');
  assert.equal(crisis.job, undefined);
  // Extra fields from the model never reach the proposal.
  const plain = '我同事小张人很好';
  script.set(
    plain,
    claims([person('我同事小张', '小张', 'colleague', plain, { health: '抑郁', phone: '13800000000' })])
  );
  await say(plain);
  const [c, ...rest] = await candidates();
  assert.deepEqual(rest, []);
  assert.deepEqual(Object.keys(c.proposal).sort(), ['aliases', 'name', 'relation']);
  assert.doesNotMatch(JSON.stringify(await a.query(sql`select proposal,key from memory_items`)), /抑郁|1380/);
});

test('110.7 · 改名、增删别名、合并、结束和删除都带版本号，删除后旧任务不能恢复', async t => {
  const { a, b, script, say, send, work, confirmAll, people, edit, act, worker } = await understandingSetup(t);
  const work1 = '我同事小王今天升职了';
  const school = '我大学同学小王下周来玩';
  script.set(sister, sisterClaim);
  script.set(work1, claims([person('同事小王', '小王', 'colleague', work1)]));
  script.set(school, claims([person('大学同学小王', '小王', 'classmate', school)]));
  await say(sister);
  const colleague = await say(work1, await a.create());
  await say(school, await a.create());
  await confirmAll();
  await say(sister, undefined, b);
  await confirmAll(b);
  const find = async (relation: string) => (await people()).find(p => p.proposal.relation === relation);
  // Rename with a stale revision fails; with the current one it applies.
  let linyue = await find('sibling');
  assert.equal(
    (await edit(linyue.id, { action: 'rename', revision: linyue.revision + 1, name: '林小悦' })).status,
    409
  );
  assert.equal((await edit(linyue.id, { action: 'rename', revision: linyue.revision, name: '林小悦' })).status, 200);
  linyue = await find('sibling');
  assert.equal((await edit(linyue.id, { action: 'add_alias', revision: linyue.revision, alias: '姐姐' })).status, 200);
  linyue = await find('sibling');
  assert.equal(
    (await edit(linyue.id, { action: 'remove_alias', revision: linyue.revision, alias: '我姐' })).status,
    200
  );
  linyue = await find('sibling');
  assert.deepEqual(linyue.proposal.aliases, ['姐姐']);
  assert.equal(linyue.proposal.name, '林小悦');
  // A contact detail never becomes an alias.
  assert.equal(
    (await edit(linyue.id, { action: 'add_alias', revision: linyue.revision, alias: '电话13800000000' })).status,
    409
  );
  // Merge the classmate into the colleague: one person, both sources.
  const into = await find('colleague');
  const merged = await find('classmate');
  assert.equal(
    (
      await edit(merged.id, {
        action: 'merge',
        revision: merged.revision,
        into: into.id,
        intoRevision: into.revision + 1
      })
    ).status,
    409
  );
  assert.equal(
    (await edit(merged.id, { action: 'merge', revision: merged.revision, into: into.id, intoRevision: into.revision }))
      .status,
    200
  );
  const wang = await find('colleague');
  assert.equal((await people()).length, 2);
  assert.deepEqual(wang.proposal.aliases, ['同事小王', '大学同学小王']);
  assert.equal(wang.sources.length, 2);
  // Mark the sister relation as ended.
  assert.equal((await act(linyue, 'end')).status, 200);
  assert.equal((await find('sibling')).state, 'ended');
  // A reply that used Xiao Wang, then delete Xiao Wang.
  const used = await send('小王今天请我吃饭', await a.create());
  assert.match(used.prompt.context[0], /小王（同事）/);
  const plan = await (await a.request('/deletions/preview', 'POST', { key: 'people', item: wang.id })).json();
  assert.ok(plan.turns.includes(used.row.source_no));
  assert.ok(plan.turns.includes(colleague.row.source_no));
  assert.equal(
    (await a.request('/deletions', 'POST', { key: 'people', item: wang.id, revision: plan.revision })).status,
    201
  );
  assert.deepEqual(
    (await people()).map(p => p.proposal.name),
    ['林小悦']
  );
  assert.deepEqual(
    await a.query(
      sql`select count(*)::int as n from memory_items where kind='person' and (id=${wang.id} or subject_id=${wang.id})`
    ),
    [{ n: 0 }]
  );
  assert.deepEqual(await a.query(sql`select state,input,reply from turns where id=${used.turn.id}`), [
    { state: 'removed', input: null, reply: null }
  ]);
  // The old job for the colleague's source cannot bring Xiao Wang back.
  await a.query(sql`update outbox set state='failed' where id=${colleague.job}`);
  await replay(worker, colleague.job);
  assert.equal(await work(colleague.job), false);
  assert.equal((await people()).length, 1);
  const again = await send('小王今天请我吃饭', await a.create());
  assert.deepEqual(again.prompt.context, []);
  // The other account keeps its own person.
  assert.equal((await people(b)).length, 1);
  assert.equal((await people(b))[0].proposal.name, '林悦');
});

test('110.7 · 手动加的人也能改名、增删别名、改颜色、合并和结束，合并以后删得掉用过他的回复', async t => {
  const { a, script, say, send, confirmAll, people, edit, act } = await understandingSetup(t);
  const add = async (name: string, relation = 'friend') => {
    assert.equal((await a.request('/people', 'POST', { name, relation })).status, 201);
    return await named(name);
  };
  const named = async (name: string) => (await people()).find(p => p.proposal.name === name);
  const change = async (name: string, body: object, status = 200) => {
    const { id, revision } = await named(name);
    assert.equal((await edit(id, { revision, ...body })).status, status, JSON.stringify(body));
  };
  script.set(sister, sisterClaim);
  await say(sister);
  await a.query(sql`update accounts set people=true where user_id=${a.user}`);
  await confirmAll();
  await add('小周');
  await change('小周', { action: 'rename', name: '周航' });
  for (const alias of ['阿航', '航哥']) await change('周航', { action: 'add_alias', alias });
  assert.deepEqual((await named('周航')).proposal.aliases, ['阿航', '航哥']);
  await change('周航', { action: 'remove_alias', alias: '航哥' });
  await change('周航', { action: 'update_profile', profile: { favoriteColor: '绿色' } });
  await change('周航', { action: 'add_alias', alias: '电话13800000000' }, 409);
  const { proposal } = await named('周航');
  assert.deepEqual([proposal.aliases, proposal.profile], [['阿航'], { favoriteColor: '绿色' }]);

  // Two added by hand, and then that one into the one Momo noted.
  const twice = await add('小航');
  const talked = await send('阿航今天请我吃饭', await a.create());
  assert.match(talked.prompt.context.join(), /周航/);
  const kept = await named('周航');
  await change('周航', { action: 'merge', into: twice.id, intoRevision: twice.revision });
  const merged = await named('小航');
  assert.deepEqual([merged.proposal.aliases, merged.proposal.profile], [['周航', '阿航'], { favoriteColor: '绿色' }]);
  assert.equal(await named('周航'), undefined);
  const noted = await named('林悦');
  await change('小航', { action: 'merge', into: noted.id, intoRevision: noted.revision });
  const last = await named('林悦');
  assert.deepEqual(last.proposal.aliases, [...noted.proposal.aliases, '小航', '周航', '阿航']);
  assert.deepEqual(last.proposal.profile, { favoriteColor: '绿色' });
  assert.equal((await people()).length, 1);
  // The reply that used him belongs to the one he is now.
  const plan = await (await a.request('/deletions/preview', 'POST', { key: 'people', item: last.id })).json();
  assert.ok(plan.turns.includes(talked.row.source_no), `${kept.id} is lost`);

  await add('老陈', 'colleague');
  assert.equal((await act(await named('老陈'), 'end')).status, 200);
  assert.equal((await named('老陈')).state, 'ended');
});
test('110.8 · 后台整理在途时关开关、关记忆、删来源或全删，迟到结果都不写入', async t => {
  const { a, b, script, send, say, work, confirmAll, people, candidates, act, asked } = await understandingSetup(t);
  script.set(sister, sisterClaim);
  await say(sister);
  await confirmAll();
  await say(sister, undefined, b);
  const inFlight = async (input: string, interrupt: () => Promise<unknown>, conversation?) => {
    let release: (() => void) | undefined;
    script.set(
      input,
      () =>
        new Promise(resolve => (release = () => resolve(claims([person('我同事小李', '小李', 'colleague', input)]))))
    );
    const sent = await send(input, conversation);
    const pending = work(sent.job);
    await until(() => release);
    await interrupt();
    release!();
    await pending;
    return sent;
  };
  // People switch off: no new proposal, the confirmed sister still applies until withdrawn.
  await inFlight('我同事小李人很好', () => a.request('/memory/features', 'PUT', { people: false }));
  assert.deepEqual(
    (await candidates()).filter(c => c.state === 'proposed'),
    []
  );
  const before = asked.length;
  await say('我同事小李又帮了我', await a.create());
  assert.equal(asked.length, before);
  // Traits may still ask the model, but no confirmed name goes with the message.
  await say('我每天早上都喝咖啡', await a.create());
  assert.deepEqual(asked.at(-1), { input: '我每天早上都喝咖啡', known: [] });
  assert.match((await send('周末去看我姐', await a.create())).prompt.context[0], /林悦/);
  const [linyue] = await people();
  assert.equal((await act(linyue, 'withdraw')).status, 200);
  assert.deepEqual((await send('周末去看我姐', await a.create())).prompt.context, []);
  assert.equal((await a.request('/memory/features', 'PUT', { people: true })).status, 204);
  // Memory off: the job is cancelled and its result writes nothing.
  // Use a model-assisted introduction so the test really does revoke consent during extraction.
  await inFlight('我同事小李给我带了杯咖啡', () => a.request('/memory', 'PUT', { enabled: false }));
  await a.request('/memory', 'PUT', { enabled: true });
  await a.request('/memory/features', 'PUT', { people: true, traits: true });
  assert.deepEqual(
    await a.query(sql`select count(*)::int as n from memory_items where kind='person' and state='proposed'`),
    [{ n: 0 }]
  );
  // Source deleted.
  const conversation = await a.create();
  await inFlight('我同事小李升职了', () => a.request(`/conversations/${conversation}`, 'DELETE'), conversation);
  assert.deepEqual(
    await a.query(sql`select count(*)::int as n from memory_items where kind='person' and state='proposed'`),
    [{ n: 0 }]
  );
  // Full deletion.
  await inFlight('我同事小李请假了', async () => {
    const { revision } = await (await a.request('/deletions/preview', 'POST', { key: 'all' })).json();
    assert.equal((await a.request('/deletions', 'POST', { key: 'all', revision })).status, 201);
  });
  assert.deepEqual(await a.query(sql`select count(*)::int as n from memory_items`), [{ n: 0 }]);
  // The other account is untouched.
  const [other] = await candidates(b);
  assert.equal(other.state, 'proposed');
  assert.equal(other.proposal.name, '林悦');
});

test('110.9 · 宠物单独识别，不当作人', async t => {
  const { a, script, say, send, confirmAll, people } = await understandingSetup(t);
  const cat = '我家猫叫团子';
  script.set(cat, claims([person('我家猫', '团子', 'pet', cat)]));
  await say(cat);
  await confirmAll();
  const [tuanzi] = await people();
  assert.equal(tuanzi.proposal.relation, 'pet');
  const mess = await send('团子今天又拆家了', await a.create());
  assert.deepEqual(mess.prompt.context, [
    '「团子」是用户的宠物，不是人。只知道已记录的名字，不要编造它的经历，也不要推断其他关系。'
  ]);
});

test('110 · 模型故障时重试，几次后由规则提出安排和人；关闭人物开关后不再调用模型', async t => {
  const { a, script, send, work, candidates, asked } = await understandingSetup(t);
  await a.request('/memory/features', 'PUT', { events: true });
  const input = '下周六要和我姐林悦去看展';
  script.set(input, 'boom');
  const sent = await send(input);
  assert.equal(await work(sent.job), false);
  const [job] = await a.query(sql`select state,attempts from outbox where id=${sent.job}`);
  assert.deepEqual(job, { state: 'queued', attempts: 1 });
  // After a few failed attempts the rules propose what they are sure of: the plan, and the sister who is named.
  await a.query(sql`update outbox set attempts=3,due_at=now() where id=${sent.job}`);
  assert.equal(await work(sent.job), true);
  assert.deepEqual((await candidates()).map(c => c.kind).sort(), ['event', 'person']);
  assert.equal(asked.length, 2);
  await a.request('/memory/features', 'PUT', { people: false, traits: false });
  const quiet = await send('我姐林悦今天来了', await a.create());
  assert.ok(quiet.job);
  assert.equal(await work(quiet.job), true);
  assert.equal(asked.length, 2);
});

test('说法指南 · 直接介绍同事、宠物和家人，无抽取模型也能确认、追问和结束关系', async t => {
  const { a, worker, clock, send, say, candidates, confirmAll, asked } = await understandingSetup(t);
  const introduce = async (text: string) => {
    const sent = await send(text);
    const job = await takeJob(worker, 3000, sent.job);
    assert.ok(job);
    assert.equal(await processJob(worker, job, clock, async () => '', localExtractor), true);
  };
  await introduce('我和阿杰分手了');
  assert.deepEqual(await candidates(), []);
  await introduce('我同事小王今天请我喝奶茶');
  await introduce('我家的猫叫团子');
  await introduce('我男朋友叫阿杰');
  await introduce('我姐姐叫林悦');
  const pending = await candidates();
  assert.deepEqual(
    pending.map(c => [c.state, c.proposal.name, c.proposal.relation]),
    [
      ['proposed', '林悦', 'sibling'],
      ['proposed', '阿杰', 'partner'],
      ['proposed', '团子', 'pet'],
      ['proposed', '小王', 'colleague']
    ]
  );
  assert.deepEqual((await send('林悦周末要来找我', await a.create())).prompt.context, []);
  await confirmAll();
  assert.match((await send('林悦周末要来找我', await a.create())).prompt.context.join(''), /兄弟姐妹/);
  assert.match((await send('团子今天又拆家了', await a.create())).prompt.context.join(''), /宠物/);
  await say('我同事小王今天请我喝奶茶');
  await say('我和阿杰分手了');
  assert.deepEqual(asked, []);
  const changes = (await candidates()).filter(c => c.state === 'proposed');
  assert.equal(changes.length, 1);
  assert.equal(changes[0].subject_id, pending[1].id);
  assert.equal(changes[0].proposal.action, 'end');
});

test('110 · 用繁体字介绍的人，名字照原来的字留下，换一种写法也认得是同一个人', async t => {
  const { a, worker, clock, send, candidates, confirmAll } = await understandingSetup(t);
  const introduce = async (text: string) => {
    const job = await takeJob(worker, 3000, (await send(text)).job);
    assert.ok(job);
    assert.equal(await processJob(worker, job, clock, async () => '', localExtractor), true);
  };
  await introduce('我同事劉洋今天請我喝奶茶');
  await introduce('我男朋友叫陳傑');
  assert.deepEqual((await candidates()).map(c => c.proposal.name).sort(), ['劉洋', '陳傑'].sort());
  await confirmAll();
  for (const text of ['劉洋週末要來找我', '刘洋周末要来找我'])
    assert.match((await send(text, await a.create())).prompt.context.join(''), /劉洋.*同事/, text);
  await introduce('我和陈杰分手了');
  const change = (await candidates()).find(c => c.state === 'proposed');
  assert.equal(change.proposal.action, 'end');
  assert.equal((await candidates()).find(c => c.id === change.subject_id).proposal.name, '陳傑');
});

test('110 · 没有模型时，顺口提到的人也等确认，电影里和替别人写的不算，确认前不使用', async t => {
  const { a, send, work, candidates, confirmAll } = await understandingSetup(t);
  const say = async (input: string) => {
    const { job } = await send(input);
    await a.query(sql`update outbox set attempts=3 where id=${job}`);
    await work(job);
  };
  const named = async () =>
    (await candidates())
      .filter(c => c.kind === 'person' && c.state === 'proposed')
      .map(c => [c.proposal.relation, c.proposal.name, c.proposal.profile?.favoriteColor ?? null])
      .sort();
  for (const input of [
    '在看电影 男主说 我姐叫林晚 在洛阳',
    '帮我写条短信给我同事小林 祝他升职',
    '我同事小林是不是很忙',
    '同事辞职了 今天特别忙'
  ])
    await say(input);
  assert.deepEqual(await named(), []);
  for (const input of [
    '对了 新来的室友叫宋萌 人挺安静',
    '海苔是我家狗 今天拆了沙发',
    '我妈喜欢酒红色 想给她挑件外套',
    '给我媳妇挑礼物 她喜欢杏色',
    '新来的室友叫宋萌'
  ])
    await say(input);
  assert.deepEqual(await named(), [
    ['mother', null, '酒红色'],
    ['partner', null, '杏色'],
    ['pet', '海苔', null],
    ['roommate', '宋萌', null]
  ]);
  assert.deepEqual((await send('宋萌周末要来找我', await a.create())).prompt.context, []);
  await confirmAll();
  assert.match((await send('宋萌周末要来找我', await a.create())).prompt.context.join(''), /室友/);
});

test('110 · 名字还没整理出来就说写错了，整理完是改对的那个', async t => {
  const { a, send, work, candidates } = await understandingSetup(t);
  const conversation = await a.create();
  const told = await send('新来的同事叫乔冉 坐我旁边', conversation);
  const fixed = await send('刚才同事的名字打错了 是乔然', conversation);
  for (const { job } of [fixed, told]) {
    assert.ok(job);
    assert.ok(await work(job));
  }
  assert.deepEqual(
    (await candidates()).filter(c => c.kind === 'person').map(c => [c.state, c.proposal.name]),
    [['proposed', '乔然']]
  );
});

test('110 · 还在等确认的名字打错了，说一声就改好，还是同一条，已经确认的不动', async t => {
  const { a, say, send, candidates, confirmAll } = await understandingSetup(t);
  const waiting = async () => (await candidates()).filter(c => c.kind === 'person' && c.state === 'proposed');
  const first = await say('新来的同事叫乔冉 坐我旁边');
  const [one] = await waiting();
  assert.equal(one.proposal.name, '乔冉');
  // The reply may say that it is changed, and only hears the name that is in this message.
  const fixed = await say('前天提到的同事名字写错了 是乔然', await a.create());
  assert.match(fixed.prompt.context.join(''), /改成「乔然」/);
  assert.doesNotMatch(fixed.prompt.context.join(''), /乔冉/);
  assert.equal(fixed.prompt.memoryNote, undefined);
  const [two, ...more] = await waiting();
  assert.deepEqual(more, []);
  assert.equal(two.id, one.id);
  assert.deepEqual([two.proposal.name, two.proposal.aliases], ['乔然', ['同事乔然']]);
  assert.deepEqual(two.sources, [first.row.source_no, fixed.row.source_no]);
  await confirmAll();
  assert.match((await send('乔然今天请我喝茶', await a.create())).prompt.context.join(''), /同事/);
  // Somebody who is confirmed is only asked about (MOMO-US-119).
  await say('同事名字打错了 是乔燃', await a.create());
  assert.deepEqual(
    (await candidates()).filter(c => c.kind === 'person').map(c => [c.state, c.proposal.name]),
    [['confirmed', '乔然']]
  );
});
