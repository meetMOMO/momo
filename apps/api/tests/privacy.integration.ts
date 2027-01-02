import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import {
  asUser,
  buildExport,
  confirmFacts,
  finishJob,
  noteList,
  processJob,
  recallEntries,
  sql,
  takeJob
} from '@meetmomo/momo-database';
import { amendReply } from '@meetmomo/momo-core';
import { claims, person, trait, understandingSetup } from './understanding-fixture.ts';

// What stays behind after a deletion, an expiry or a change made elsewhere. Real database, engine, worker code and routes,
// a scripted model. What a restored backup does with the same things is in apps/admin-api/tests/memory.operator.ts.
const all = { events: true, reflection: true, people: true, traits: true };
const waits = '说错了，是下周日';

async function setup(t) {
  const s = await understandingSetup(t, all);
  s.engine.provider.generate = async prompt => {
    s.prompts.push(prompt);
    return '嗯，听着呢。';
  };
  const plan = async (text: string) => {
    const sent = await s.say(text);
    await s.confirmAll();
    return sent;
  };
  const waiting = () =>
    s.a.query(sql`select kind,state,proposal from memory_items where kind='correction' and state='collecting'`);
  const asked = async () => (await s.candidates()).filter(c => c.kind === 'correction');
  const rows = (kind: string) =>
    s.a.query(sql`select id,state,value,proposal,source_no from memory_items where kind=${kind} order by source_no`);
  const retain = () => s.worker.execute(sql`select maintain_retention()`);
  const notes = async () => (await s.memory()).notes as any[];
  const forget = async (body: { key: string; item?: string; extras?: number[] }) => {
    const target = { extras: [], ...body };
    const { revision, turns } = await (await s.a.request('/deletions/preview', 'POST', target)).json();
    const done = await s.a.request('/deletions', 'POST', { ...target, revision });
    assert.equal(done.status, 201);
    return { id: (await done.json()).id as string, turns: turns as number[] };
  };
  const expire = (source: number) =>
    s.a.query(sql`update turns set received_at=now()-interval '91 days' where source_no=${source}`);
  return { ...s, plan, waiting, asked, rows, retain, notes, forget, expire };
}
type Setup = Awaited<ReturnType<typeof setup>>;

test('119.7 · 没回答的更正和它的消息一起到期，不留新旧内容；确认过的那条还在', async t => {
  const { send, plan, waiting, retain, expire, rows } = await setup(t);
  const first = await plan('下周六要参加面试');
  const { row } = await send(waits);
  assert.equal((await waiting()).length, 1);
  await expire(first.row.source_no);
  await expire(row.source_no);
  await retain();
  assert.deepEqual(await waiting(), []);
  assert.deepEqual(
    (await rows('event')).map(e => e.state),
    ['confirmed']
  );
});

test('119.7 · 忘记别的资料后，再也决定不了的更正和候选都不留内容', async t => {
  const { a, send, say, plan, waiting, forget, candidates, rows } = await setup(t);
  await plan('下周六要参加面试');
  await say('下周五要去看牙');
  await send('我喜欢紫色');
  await send(waits);
  assert.equal((await waiting()).length, 1);
  await forget({ key: 'color' });
  assert.deepEqual(await waiting(), []);
  assert.deepEqual(
    (await candidates()).map(c => [c.kind, c.state]),
    [['event', 'confirmed']]
  );
  const left = JSON.stringify(await a.query(sql`select proposal from memory_items where state<>'confirmed'`));
  assert.doesNotMatch(left, /牙/);
  assert.equal((await rows('event')).length, 2, 'the job of that message cannot propose it again');
});

// Whatever changes the thing, the open question about it is over: the page lists none that can only fail.
const about: [string, (s: Setup) => Promise<unknown>, (s: Setup) => Promise<unknown>][] = [
  [
    '改写让我记住的事',
    async s => {
      await s.send('帮我记住我周三下午去游泳');
      await s.send('不是周三，是周四下午');
    },
    async s => {
      const [note] = await s.notes();
      const done = await s.a.request(`/notes/${note.id}`, 'POST', {
        revision: note.revision,
        text: '我周五下午去游泳'
      });
      assert.equal(done.status, 200);
    }
  ],
  ...(['end', 'withdraw'] as const).map((action): (typeof about)[number] => [
    action === 'end' ? '结束安排' : '撤回安排',
    async s => {
      await s.plan('下周六要参加面试');
      await s.send(waits);
    },
    async s => {
      const [event] = (await s.candidates()).filter(c => c.kind === 'event');
      assert.equal((await s.act(event, action)).status, 200);
    }
  ]),
  [
    '停用安排',
    async s => {
      await s.plan('下周六要去看牙');
      await s.send(waits);
    },
    async s => {
      await s.send('不是看牙，是看抑郁症');
      assert.deepEqual(
        (await s.rows('event')).map(e => e.state),
        ['held']
      );
    }
  ],
  [
    '改期的安排确认后',
    async s => {
      await s.plan('下周六要参加面试');
      await s.say('面试改到下周五了');
      await s.send(waits);
    },
    async s => {
      const [moved] = (await s.candidates()).filter(c => c.kind === 'event' && c.state === 'proposed');
      assert.equal((await s.act(moved, 'confirm')).status, 200);
    }
  ],
  ...(
    [
      ['改名', (s, lin) => s.edit(lin.id, { action: 'rename', revision: lin.revision, name: '小琳' })],
      ['加称呼', (s, lin) => s.edit(lin.id, { action: 'add_alias', revision: lin.revision, alias: '林子' })],
      [
        '改资料',
        (s, lin) =>
          s.edit(lin.id, { action: 'update_profile', revision: lin.revision, profile: { favoriteColor: '蓝色' } })
      ],
      ['结束关系', (s, lin) => s.act(lin, 'end')],
      ['撤回', (s, lin) => s.act(lin, 'withdraw')],
      [
        '并入别人',
        (s, lin, other) =>
          s.edit(lin.id, {
            action: 'merge',
            revision: lin.revision,
            into: other.id,
            intoRevision: other.revision
          })
      ],
      [
        '并入别人后的那一位',
        (s, lin, other) =>
          s.edit(other.id, {
            action: 'merge',
            revision: other.revision,
            into: lin.id,
            intoRevision: lin.revision
          })
      ],
      ['删除', async (s, lin) => (await s.forget({ key: 'people', item: lin.id })) && { status: 200 }]
    ] as [string, (s: Setup, lin: any, other: any) => Promise<{ status: number }>][]
  ).map(([name, change]): (typeof about)[number] => [
    `身边的人${name}`,
    async s => {
      s.script.set('小林是我同学', claims([person('小林', '小林', 'classmate', '小林是我同学')]));
      s.script.set('阿杰是我同学', claims([person('阿杰', '阿杰', 'classmate', '阿杰是我同学')]));
      await s.say('小林是我同学');
      await s.say('阿杰是我同学');
      await s.confirmAll();
      await s.send('小林是我同事，不是同学');
    },
    async s => {
      const people = await s.people();
      const named = (name: string) => people.find(p => p.proposal.name === name);
      assert.equal((await change(s, named('小林'), named('阿杰'))).status, 200);
    }
  ])
];
// “对” right after the question is told that nothing was changed. On hold, the message before asks nothing any more, and
// with the person deleted it is gone.
const unasked = ['停用安排', '身边的人删除'];
for (const [name, ask, change] of about)
  test(`119.1 · ${name}，还没回答的更正随之取消，再说「对」也照常有答复`, async t => {
    const s = await setup(t);
    await ask(s);
    assert.equal((await s.asked()).length, 1);
    await change(s);
    assert.deepEqual(await s.waiting(), []);
    assert.deepEqual(await s.asked(), []);
    const answer = unasked.includes(name) ? '嗯，听着呢。' : amendReply('zh-CN', { kind: 'gone' });
    assert.equal((await s.send('对')).reply.reply, answer);
  });

test('119.1 · 别的版本改过那条以后，记忆页不再列出已经对不上的更正，随后清掉', async t => {
  const { a, plan, send, asked, waiting, retain } = await setup(t);
  await plan('下周六要参加面试');
  await send(waits);
  await a.query(sql`update memory_items set revision=revision+1 where kind='event'`);
  assert.deepEqual(await asked(), []);
  await retain();
  assert.deepEqual(await waiting(), []);
});

test('107、210 · 忘记住址后撤回留下的交流习惯，这次删除照样完成', async t => {
  const question = '以后我分享生活小事，别每次都用问题结尾。';
  for (const later of ['withdraw', 'replace']) {
    const { a, say, send, confirmAll, candidates, act, forget, worker, clock } = await setup(t);
    await send('我住在苏州');
    // The reply before it used the city, so the message with the habit goes too. The habit itself stays.
    await send('我住在哪里？');
    await say(question);
    await confirmAll();
    await a.query(sql`update turns set used_keys='{city}' where source_no=3`);
    const { id, turns } = await forget({ key: 'city' });
    assert.ok(turns.includes(3));
    const [habit] = (await candidates()).filter(c => c.kind === 'habit');
    assert.equal(habit.state, 'confirmed');
    if (later === 'withdraw') assert.equal((await act(habit, 'withdraw')).status, 200);
    else {
      await say(question);
      await confirmAll();
    }
    const [online] = await a.query(sql`select id from outbox where reference=${id} and operation='online'`);
    const job = await takeJob(worker, 3000, online.id);
    assert.ok(await processJob(worker, job!, clock, async () => ''), later);
    assert.deepEqual(await a.query(sql`select state from outbox where id=${online.id}`), [{ state: 'done' }]);
  }
});

test('119.8 · 选了「删掉这条」，说过它的消息也不再给模型：安排、记下的事和「帮我记住这个」都一样', async t => {
  const { a, plan, send, notes, candidates, act, prompts } = await setup(t);
  await plan('下周六要去看牙');
  await send('不是看牙，是看抑郁症');
  await send('我把行李寄存在表哥家了');
  await send('帮我记住这个');
  await send('不是行李，是抑郁症的药');
  const [event] = (await candidates()).filter(c => c.kind === 'event');
  const [note] = await notes();
  assert.deepEqual([event.state, note.held], ['held', true]);
  for (const item of [event, note]) assert.equal((await act(item, 'reject')).status, 200);
  assert.deepEqual(await a.query(sql`select id from memory_items where kind<>'person'`), []);
  await send('今天天气不错');
  assert.doesNotMatch(JSON.stringify(prompts.at(-1)), /牙|行李/);
  // The user still reads them.
  assert.match(JSON.stringify((await a.history()).replies), /行李/);
});

test('119.8 · 改过期的安排停用后，改期前说过它的消息也不给模型；选「删掉这条」，改期前后的各条一起删', async t => {
  const { a, engine, plan, say, send, candidates, act, prompts, rows, confirmAll } = await setup(t);
  // Every message here is within reach, so one that is missing was left out.
  engine.historyTurns = 20;
  const [first, other] = ['下周六要去看牙', '下周六要参加面试'];
  const about = async () => (await candidates()).filter(c => c.proposal?.title.includes('看牙')).map(c => c.state);
  const decide = async (action: string) =>
    assert.equal(
      (
        await act(
          (await candidates()).find(c => c.state === 'held'),
          action
        )
      ).status,
      200
    );
  const given = async () => {
    await send('今天天气不错');
    return prompts.at(-1).history.map(({ input }) => input) as string[];
  };
  await plan(first);
  await plan(other);
  // Said twice and confirmed twice, so one of the two only stands beside the other. Nobody answers the last one.
  await say('看牙改到下周日了');
  const again = await say('看牙改到下周日了');
  // Said twice, each message added one of its own before 2027, and those are still there.
  await a.query(sql`insert into memory_items(user_id,turn_id,source_no,kind,key,state,proposal,consent_version,data_version,created_at)
    select user_id,${again.turn.id},${again.row.source_no},kind,key,state,proposal,consent_version,data_version,created_at from memory_items
    where kind='event' and state='proposed'`);
  await confirmAll();
  await plan('看牙改到下周五了');
  await say('看牙改到下周四了');
  const before = ['proposed', 'confirmed', 'superseded', 'superseded', 'superseded'];
  assert.deepEqual(await about(), before);

  await send('不是看牙，是看抑郁症');
  assert.deepEqual(await about(), ['proposed', 'held', 'superseded', 'superseded', 'superseded']);
  assert.deepEqual(await given(), [other]);
  // The user goes on using it, and nothing about it was lost.
  await decide('confirm');
  assert.deepEqual(await about(), before);
  // The message with the day that counts is given again, and the ones with the days before it are not (MOMO-US-016).
  assert.deepEqual((await given()).slice(0, 2), [other, '看牙改到下周五了']);

  await send('不是看牙，是看抑郁症');
  await decide('reject');
  assert.deepEqual(
    (await rows('event')).map(({ state, proposal }) => [state, proposal?.title]),
    [['confirmed', '参加面试']]
  );
  const left = await given();
  assert.equal(left[0], other);
  assert.ok(!left.includes(first));
  // The user still reads it.
  assert.ok((await a.history()).replies.some(({ input }) => input === first));
});

test('119.8 · 停用以后自己又确认了的改期，删掉停用的那条时还在', async t => {
  const { plan, say, send, candidates, act, rows } = await setup(t);
  await plan('下周六要去看牙');
  await say('看牙改到下周日了');
  await send('不是看牙，是看抑郁症');
  const [moved] = (await candidates()).filter(c => c.state === 'proposed');
  assert.equal((await act(moved, 'confirm')).status, 200);
  const [held] = (await candidates()).filter(c => c.state === 'held');
  assert.equal((await act(held, 'reject')).status, 200);
  assert.deepEqual(
    (await rows('event')).map(({ id, state }) => [id, state]),
    [[moved.id, 'confirmed']]
  );
});

test('118.5、119.8 · 停用的事不进交给自托管模型挑选的清单', async t => {
  const { a, db, send, clock } = await setup(t);
  await send('帮我记住我周三下午去游泳');
  await send('帮我记住我养了两盆茉莉');
  await send('不是游泳，是去看抑郁症');
  const list = await asUser(db, a.user, tx =>
    recallEntries(tx, { memory: true, events: true, timezone: 'Asia/Shanghai' }, '花怎么养', clock, 'zh-CN')
  );
  assert.deepEqual(
    list.map(({ title }) => title),
    ['我养了两盆茉莉']
  );
});

// The version before this one runs on the same database after a rollback. It knows neither notes nor corrections, so
// what it deletes leaves them behind. These are its statements.
const before = {
  conversation: async ({ a }: Setup, id: string) => {
    await a.query(
      sql`delete from memory_items where kind in ('fact','event','habit','told') and turn_id in (select id from turns where conversation_id=${id})`
    );
    await a.query(sql`update conversations set revoked_at=clock_timestamp() where id=${id}`);
    await a.query(
      sql`update turns set state='removed',input=null,reply=null,removed_at=clock_timestamp() where conversation_id=${id}`
    );
  },
  message: async ({ a }: Setup, source: number) => {
    await a.query(sql`insert into deletions(id,user_id,fact_key,cutoff,version,proof_hash,sources,extras)
      select ${randomUUID()},user_id,'job',source_no,data_version+1,'x',array[${source}::int],array[${source}::int] from accounts`);
    await a.query(sql`update accounts set data_version=data_version+1`);
    await a.query(sql`delete from memory_items where source_no=${source} and kind in ('fact','event','habit','told')`);
    await a.query(
      sql`update turns set state='removed',input=null,reply=null,removed_at=clock_timestamp() where source_no=${source}`
    );
  }
};

test('115.7 · 回退期间旧版本删掉的消息和会话，记下的事不再出现；只是到期清掉原文的还在', async t => {
  const s = await setup(t);
  const { a, db, send, notes, retain, expire, prompts, memory, clock } = s;
  const thread = await a.create();
  await send('帮我记住我养了两盆茉莉', thread);
  const spoken = await send('帮我记住我每周四练吉他');
  const old = await send('帮我记住我周末常去河边跑步');
  const other = await a.create();
  const quoted = await send('我养了几盆茉莉来着？', other);
  assert.match(quoted.row.used_keys.join(), /note:/);
  await before.conversation(s, thread);
  await before.message(s, spoken.row.source_no);
  await expire(old.row.source_no);

  // At once, before anything was cleaned up, on the page, in the export and in replies.
  assert.deepEqual(
    (await notes()).map(note => note.text),
    ['我周末常去河边跑步']
  );
  assert.deepEqual(
    (await asUser(db, a.user, tx => noteList(tx))).map(note => note.text),
    ['我周末常去河边跑步']
  );
  const { id } = await (await a.request('/exports', 'POST')).json();
  await asUser(db, a.user, tx => buildExport(tx, id, clock));
  const file = await (await a.request(`/exports/${id}`)).json();
  assert.deepEqual(
    file.notes.map(note => note.text),
    ['我周末常去河边跑步']
  );
  await send('我养了几盆茉莉，周四练什么来着？', await a.create());
  assert.deepEqual(prompts.at(-1).context, []);

  await retain();
  await retain();
  assert.deepEqual(await a.query(sql`select value from memory_items where kind='note'`), [
    { value: '我周末常去河边跑步' }
  ]);
  assert.deepEqual(await a.query(sql`select state from turns where source_no=${quoted.row.source_no}`), [
    { state: 'removed' }
  ]);
  assert.equal((await memory()).notes.length, 1);
});

test('119.7 · 回退期间旧版本删掉了说更正的消息，被它改过的那条也删掉；只是到期的还在', async t => {
  const s = await setup(t);
  const { a, plan, send, rows, retain, notes, expire } = s;
  await plan('下周六要参加面试');
  await send('帮我记住我周末常去河边跑步');
  await send('帮我记住我养了两盆茉莉');
  const thread = await a.create();
  await send(waits, thread);
  await send('对', thread);
  const [river, jasmine] = [await send('不是河边，是公园'), (await send('对'), await send('不是两盆，是三盆'))];
  await send('对');
  await before.conversation(s, thread);
  await before.message(s, river.row.source_no);
  await expire(jasmine.row.source_no);
  assert.deepEqual(
    (await notes()).map(note => note.text),
    ['我养了三盆茉莉']
  );
  await retain();
  assert.deepEqual(await rows('event'), []);
  assert.deepEqual(
    (await rows('note')).map(note => note.value),
    ['我养了三盆茉莉']
  );
  assert.equal((await rows('correction')).length, 1);
});

// Everything the memory page shows, one line for each thing it calls by the same words.
const line = (kind: string, name: string | null, date = '', state = '') => [kind, name, date, state].join('|');
async function listed(s: Setup) {
  const { facts, candidates, notes } = await s.memory();
  return [
    ...new Set<string>([
      ...facts.flatMap(({ fact_key, value, item }) => (value || item ? [line(fact_key, value ?? item)] : [])),
      ...candidates
        .filter(({ state }) => state !== 'proposed')
        .map(({ kind, state, proposal }) =>
          line(
            kind,
            kind === 'habit' ? null : (proposal.title ?? proposal.name ?? proposal.value),
            proposal.date,
            /^(ended|superseded|withdrawn)$/.test(state) ? state : ''
          )
        ),
      ...notes.map(({ text }) => line('note', text))
    ])
  ].sort();
}
const named = (plan): string[] => plan.named.map(({ kind, name, date, state }) => line(kind, name, date, state));
// What is forgotten is said first, in a conversation of its own, and the plan is made there afterwards. A fact is passed on
// from reply to reply, so it takes a plan along that has nothing to do with it. A note or a person takes one that names it.
type Target = { key: string; item?: string; extras?: number[] };
const habit = '以后分享小事别总用问题结尾';
const firsts: [string, string, string, (s: Setup) => Promise<Target>][] = [
  ['称呼', '我叫小雨', '下周六要参加面试', async () => ({ key: 'name' })],
  [
    '称呼，再补选说交流习惯的那条消息',
    '我叫小雨',
    '下周六要参加面试',
    async s => ({ key: 'name', extras: [(await s.candidates()).find(c => c.kind === 'habit').source_no] })
  ],
  ['喜欢的颜色', '我最喜欢的颜色是紫色', '下周六要参加面试', async () => ({ key: 'color' })],
  [
    '一件记下的事',
    '帮我记住我养了两盆茉莉',
    '下周六要带茉莉参加展览',
    async s => ({ key: 'notes', item: (await s.notes()).find(n => n.text.includes('茉莉')).id })
  ],
  [
    '一个人',
    '我同事小周今天升职了',
    '下周六要和小周参加面试',
    async s => ({ key: 'people', item: (await s.people()).find(p => p.proposal.name === '小周').id })
  ],
  ['全部数据', '我叫小雨', '下周六要参加面试', async () => ({ key: 'all' })]
];
for (const [what, first, made, target] of firsts)
  test(`103.1 · 忘记${what}前列出的，正好是删完以后记忆页上少了的那些`, async t => {
    const s = await setup(t);
    const sister = '我姐林悦今天来看我';
    const night = '我上夜班三年了';
    s.script.set('我同事小周今天升职了', claims([person('同事小周', '小周', 'colleague', '同事小周')]));
    s.script.set(sister, claims([person('我姐林悦', '林悦', 'sibling', '我姐林悦')]));
    s.script.set(night, claims([], [trait('routine', '夜班', 'stated_stable', night)]));
    // Said before, elsewhere: nothing of it rests on what goes.
    await s.plan('下周日要去看牙');
    for (const text of ['帮我记住我周末常去河边跑步', '我住在北京', habit]) await s.say(text);
    await s.confirmAll();
    const added = await s.a.request('/people', 'POST', { name: '陈晨', relation: 'friend' });
    assert.equal(added.status, 201);
    const conversation = await s.a.create();
    // The city was said elsewhere and goes with the message that corrected it.
    for (const text of [first, sister, night, made, '帮我记住我周三下午去游泳', '说错了，不是北京，是上海']) {
      await s.say(text, conversation);
      await s.confirmAll();
    }
    const before = await listed(s);
    const scope = { extras: [], ...(await target(s)) };
    const plan = await (await s.a.request('/deletions/preview', 'POST', scope)).json();
    const [asked] = plan.named;
    assert.equal(asked.kind, { people: 'person', notes: 'note', all: 'city' }[scope.key] ?? scope.key);
    const gone = named(plan).sort();
    const done = await s.a.request('/deletions', 'POST', { ...scope, revision: plan.revision });
    assert.equal(done.status, 201);
    if (scope.key === 'all') {
      const [left] = await s.a.query(sql`select (select count(*) from memory_items)
        +(select count(*) from manual_people) as n`);
      assert.equal(Number(left.n), 0);
      assert.deepEqual(gone, before);
      assert.match(gone.join(), /habit/);
      return;
    }
    const after = await listed(s);
    assert.deepEqual(
      gone,
      before.filter(line => !after.includes(line))
    );
    // The plan goes although only something else was to be forgotten, and the one made before stays.
    assert.match(gone.join(), /参加/);
    assert.match(after.join(), /看牙/);
    assert.match(after.join(), /陈晨/);
    assert.equal(/habit/.test(gone.join()), !!scope.extras.length);
    if (scope.key === 'name') assert.match(gone.join(), /city\|上海/);
  });

test('103.1 · 预览以后改了名字，要重新看过才能删', async t => {
  const s = await setup(t);
  const input = '我同事小周今天升职了';
  s.script.set(input, claims([person('同事小周', '小周', 'colleague', '同事小周')]));
  await s.plan(input);
  const [{ id, revision }] = await s.people();
  const scope = { key: 'people', item: id, extras: [] };
  const plan = await (await s.a.request('/deletions/preview', 'POST', scope)).json();
  assert.deepEqual(plan.named, [{ kind: 'person', name: '小周' }]);
  assert.equal((await s.edit(id, { action: 'rename', revision, name: '小邹' })).status, 200);
  const late = await s.a.request('/deletions', 'POST', { ...scope, revision: plan.revision });
  assert.equal(late.status, 409);
});

test('103.1 · 改过期又撤回的安排写明哪一条已经不在用；过了一天还没确认的事实，页面不写内容，预览也不写', async t => {
  const s = await setup(t);
  const ask = async () => (await s.a.request('/deletions/preview', 'POST', { key: 'name', extras: [] })).json();
  for (const text of ['我叫小雨', '下周六要参加面试', '面试改到下周五了']) await s.plan(text);
  await s.act(
    (await s.candidates()).find(c => c.state === 'confirmed'),
    'withdraw'
  );
  const plan = await ask();
  assert.deepEqual(
    plan.named.map(({ kind, state }) => [kind, state]),
    [
      ['name', undefined],
      ['event', 'withdrawn'],
      ['event', 'superseded']
    ]
  );
  assert.deepEqual(named(plan).sort(), await listed(s));
  s.clock.setTime(s.clock.getTime() + 25 * 3_600_000);
  const later = await ask();
  assert.equal(later.facts, 1);
  assert.doesNotMatch(JSON.stringify(later.named), /小雨/);
  assert.deepEqual(named(later).sort(), await listed(s));
});

test('103.1 · 还有别的消息一起删掉时才说明，不论在哪个会话里，也不论那个人是说出来的还是手动添加的', async t => {
  const s = await setup(t);
  const ask = async (scope: Target) => {
    const plan = await (await s.a.request('/deletions/preview', 'POST', { extras: [], ...scope })).json();
    return [plan.turns.length, plan.others];
  };
  // Said, and corrected: both are about the name itself.
  for (const text of ['我叫小雨', '说错了，我叫小雪']) await s.say(text);
  assert.deepEqual(await ask({ key: 'name' }), [2, false]);
  const elsewhere = await s.a.create();
  const { row: picked } = await s.say('今天去公园走了走', elsewhere);
  assert.deepEqual(await ask({ key: 'name', extras: [picked.source_no] }), [3, false]);
  await s.say('我叫什么名字', elsewhere);
  assert.deepEqual(await ask({ key: 'name' }), [3, true]);
  assert.deepEqual(await ask({ key: 'all' }), [4, false]);

  assert.equal((await s.a.request('/people', 'POST', { name: '陈晨', relation: 'friend' })).status, 201);
  const [{ id: item }] = await s.people();
  assert.deepEqual(await ask({ key: 'people', item }), [0, false]);
  await s.say('今天和陈晨喝了咖啡', await s.a.create());
  assert.deepEqual(await ask({ key: 'people', item }), [1, true]);
});

test('103.7 · 几千条消息的账号也能全部删除：清空它们超过平时的两秒也照样完成，另一账号不受影响', async t => {
  const { db, a, b, send } = await setup(t);
  await send('我叫小雨', undefined, b);
  const other = () => b.query(sql`select input,reply,state from turns order by source_no`);
  const before = await other();
  for (let from = 1; from <= 3000; from += 1000)
    await a.query(sql`insert into turns(user_id,conversation_id,client_message_id,source_no,input,kind,data_version,memory_version,state,reply_id,reply,cursor,committed_at)
      select user_id,${a.id},gen_random_uuid(),n,'今天去公园走了走','normal',data_version,memory_version,'committed',gen_random_uuid(),'听起来不错',n,now()
      from accounts,generate_series(${from}::int,${from + 999}::int) n`);
  await a.query(sql`update accounts set source_no=3000`);
  const scope = { key: 'all', extras: [] };
  const { revision, turns } = await (await a.request('/deletions/preview', 'POST', scope)).json();
  assert.equal(turns.length, 3000);
  // One message held by somebody else makes emptying them slow on any machine.
  const held = Promise.withResolvers<void>();
  const done = Promise.withResolvers<void>();
  const holder = asUser(db, a.user, async tx => {
    await tx.execute(sql`select 1 from turns where source_no=1500 for update`);
    held.resolve();
    await done.promise;
  });
  await held.promise;
  const deletion = a.request('/deletions', 'POST', { ...scope, revision });
  try {
    const end = Date.now() + 20_000;
    while (
      !(
        await a.query(
          sql`select 1 from pg_stat_activity where wait_event_type='Lock' and query like 'update turns set input=null%'`
        )
      ).length
    ) {
      assert.ok(Date.now() < end, 'the deletion never came to the messages');
      await wait(20);
    }
    await wait(2200);
  } finally {
    done.resolve();
    await holder;
  }
  assert.equal((await deletion).status, 201);
  assert.deepEqual(
    await a.query(sql`select state,count(*)::int as n,count(input)::int as texts from turns group by 1`),
    [{ state: 'removed', n: 3000, texts: 0 }]
  );
  assert.deepEqual(await other(), before);
  assert.equal((await b.request('/memory')).status, 200);
});

test('103.1 · 连着要五次导出只做一份；做好以后再要一份，旧的那份作废，新的里有后来改的，另一账号不受影响', async t => {
  const { a, b, db, send, work } = await setup(t);
  await send('我叫小雨');
  const ask = async (who = a) => {
    const res = await who.request('/exports', 'POST');
    assert.equal(res.status, 202);
    return (await res.json()) as { id: string; expires: string };
  };
  const make = async (id: string, who = a) => {
    const [job] = await who.query(sql`select id from outbox where operation='export' and reference=${id}`);
    assert.equal(await work(job.id), true);
  };
  const names = async (id: string) =>
    (await (await a.request(`/exports/${id}`)).json()).facts.flatMap(({ active, value }) => (active ? [value] : []));
  const other = await ask(b);
  await make(other.id, b);
  const asked: { id: string; expires: string }[] = [];
  for (let i = 0; i < 5; i++) asked.push(await ask());
  assert.deepEqual(asked, Array(5).fill(asked[0]));
  assert.deepEqual(await a.query(sql`select reference from outbox where operation='export'`), [
    { reference: asked[0].id }
  ]);
  // Said while it waits, so it is in the file.
  await send('我改名了，现在叫小雪');
  await make(asked[0].id);
  assert.deepEqual(await names(asked[0].id), ['小雪']);

  await send('我改名了，现在叫小雷');
  const next = await ask();
  assert.notEqual(next.id, asked[0].id);
  assert.equal((await a.request(`/exports/${asked[0].id}`)).status, 404);
  // What the page asks when its link is pressed.
  assert.equal((await a.request(`/exports/${asked[0].id}`, 'HEAD')).status, 404);
  await make(next.id);
  assert.equal((await a.request(`/exports/${next.id}`, 'HEAD')).status, 200);
  assert.deepEqual(await names(next.id), ['小雷']);
  const files = () =>
    a.query(sql`select id,body is not null as held from exports where revoked_at is null or body is not null`);
  assert.deepEqual(await files(), [{ id: next.id, held: true }]);

  // One whose making was given up is not waited for.
  const lost = await ask();
  await asUser(db, a.user, tx => tx.execute(sql`update outbox set state='failed' where reference=${lost.id}`));
  const again = await ask();
  assert.notEqual(again.id, lost.id);
  assert.deepEqual(await files(), [{ id: again.id, held: false }]);
  assert.equal((await b.request(`/exports/${other.id}`)).status, 200);
});

test('103.1 · 关着长期记忆导出，存着的和开着时一样多，写明只是存着不用；自己写的设定和设备名也在，另一账号的不在', async t => {
  const s = await setup(t);
  const { a, b, work } = s;
  const made = async (who = a) => {
    const { id } = await (await who.request('/exports', 'POST')).json();
    const [job] = await who.query(sql`select id from outbox where operation='export' and reference=${id}`);
    assert.equal(await work(job.id), true);
    return await (await who.request(`/exports/${id}`)).json();
  };
  const fill = async (who: typeof a, mark: string, city: string, sister: string) => {
    const text = `我姐${sister}今天来看我`;
    s.script.set(text, claims([person(`我姐${sister}`, sister, 'sibling', `我姐${sister}`)]));
    for (const said of [`我住在${city}`, `下周六要去${mark}面试`, `下周日要去${mark}看牙`, text])
      await s.say(said, undefined, who);
    await s.say(`帮我记住我在${mark}养了两盆茉莉`, undefined, who);
    for (const { id } of await who.query(sql`select id from outbox where operation='memory' and state='queued'`)) {
      const job = (await takeJob(s.worker, 3000, id))!;
      assert.ok(await finishJob(s.worker, job, tx => confirmFacts(tx, job, s.clock)));
    }
    await s.confirmAll(who);
    const dentist = (await s.candidates(who)).find(c => c.proposal.title?.includes('看牙'));
    assert.equal((await s.act(dentist, 'end', {}, who)).status, 200);
    assert.equal((await who.request('/people', 'POST', { name: `陈${mark}`, relation: 'friend' })).status, 201);
    const agent = { name: `小${mark}`, description: `在${mark}认识的老同学`, style: `像${mark}人那样说话` };
    await who.query(
      sql`update relations set agent_profile=${JSON.stringify({ ...agent, favoriteColor: `${mark}绿` })}`
    );
    await who.query(sql`update login_sessions set name=${`${mark}的手机`}`);
    await who.query(sql`update conversations set client='device',client_name=${`${mark}的圆屏`}`);
  };
  await fill(a, '海棠', '苏州', '林悦');
  await fill(b, '山茶', '杭州', '周宁');

  const on = await made();
  assert.equal((await a.request('/memory', 'PUT', { enabled: false })).status, 204);
  const off = await made();
  const stored = ['facts', 'notes', 'candidates', 'about', 'openings', 'agent', 'logins'] as const;
  for (const part of stored) assert.deepEqual(off[part], on[part], part);

  assert.deepEqual(
    [
      off.about.facts.map(f => f.value),
      off.about.events.map(e => e.proposal.title),
      off.about.people.map(p => p.proposal.name),
      off.notes.map(n => n.text),
      off.candidates.map(c => c.state)
    ],
    [['苏州'], ['海棠面试'], ['林悦', '陈海棠'], ['我在海棠养了两盆茉莉'], ['confirmed', 'ended']]
  );
  assert.deepEqual(on.switches, { memory: true, reflection: true, events: true, people: true, traits: true });
  const { notice, ...switches } = off.switches;
  assert.deepEqual(switches, { ...on.switches, memory: false });
  assert.match(notice['zh-CN'], /还存着/);
  assert.match(notice.en, /still stored/);
  assert.deepEqual(off.agent, {
    name: '小海棠',
    description: '在海棠认识的老同学',
    style: '像海棠人那样说话',
    favorite_color: '海棠绿'
  });
  assert.deepEqual(
    off.logins.map(({ client, name }) => [client, name]),
    [
      ['web', '海棠的手机'],
      ['device', '海棠的圆屏']
    ]
  );

  // Nobody else's, and nothing that opens a door.
  assert.doesNotMatch(JSON.stringify([on, off]), /山茶|杭州|周宁/);
  const [{ id: login }] = await a.query(sql`select id from login_sessions`);
  assert.ok(!JSON.stringify(off).includes(login));
  // Only the file says so. The page and the prompts go on without them.
  const page = await s.memory();
  assert.deepEqual([page.facts, page.notes, page.candidates, page.about.people], [[], [], [], []]);
  await s.send('我住在哪里？', await a.create());
  assert.doesNotMatch(JSON.stringify(s.prompts.at(-1)), /苏州|海棠面试|林悦|茉莉/);
});

test('103.1 · 停下的和还没回的消息、还没决定的更正都在导出里；忘了别的以后，撤回和停用的安排也还在', async t => {
  const s = await setup(t);
  const { a, plan, send, act, candidates, forget, work } = s;
  const made = async () => {
    const { id } = await (await a.request('/exports', 'POST')).json();
    const [job] = await a.query(sql`select id from outbox where operation='export' and reference=${id}`);
    assert.equal(await work(job.id), true);
    return await (await a.request(`/exports/${id}`)).json();
  };
  for (const text of ['下周六要参加面试', '下周日要去看牙', '下周六要看演唱会']) await plan(text);
  const about = async (word: string) => (await candidates()).find(c => c.proposal?.title?.includes(word));
  assert.equal((await act(await about('面试'), 'withdraw')).status, 200);
  assert.equal((await act(await about('看牙'), 'end')).status, 200);
  const decided = async () =>
    (await made()).candidates
      .filter(c => c.kind === 'event')
      .map(c => [c.proposal.title, c.state])
      .sort();
  const before = await decided();
  assert.deepEqual(before.map(([, state]) => state).sort(), ['confirmed', 'ended', 'withdrawn']);

  // Something else is forgotten, and none of these rest on it.
  const other = await a.create();
  await send('帮我记住我养了两盆茉莉', other);
  const [note] = await s.notes();
  await forget({ key: 'notes', item: note.id });
  assert.deepEqual(await decided(), before);

  // A correction that waits for an answer has the old words and the new ones.
  await send('说错了，是下周四', a.id);
  const [correction] = await s.asked();
  // One message is stopped before its answer, and one still waits.
  const [stopped, waits] = [randomUUID(), randomUUID()];
  assert.equal((await a.send('我昨天梦见了外婆', stopped, a.id)).status, 202);
  assert.ok((await a.request(`/conversations/${a.id}/turns/${stopped}`, 'DELETE')).ok);
  assert.equal((await a.send('她在院子里晒被子', waits, a.id)).status, 202);
  const file = await made();
  const [asked] = file.candidates.filter(c => c.kind === 'correction');
  assert.deepEqual([asked.state, asked.proposal], ['proposed', correction.proposal]);
  assert.deepEqual(
    file.turns.slice(-2).map(({ received_at, ...turn }) => [Date.parse(received_at) > 0, turn]),
    [
      [true, { input: '我昨天梦见了外婆', state: 'cancelled' }],
      [true, { input: '她在院子里晒被子', state: 'waiting' }]
    ]
  );
  assert.ok(file.turns.slice(0, -2).every(turn => turn.reply_ai_generated && !('state' in turn)));
});
