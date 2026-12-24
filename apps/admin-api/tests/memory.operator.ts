import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { connect, restoreChanges, sql, type Entry } from '@meetmomo/momo-database';
import { claims, person, understandingSetup } from '../../api/tests/understanding-fixture.ts';
import { on, operator } from './harness.ts';

// MOMO-US-119 item 7: what was wrong, forgotten or put on hold after the backup, when that backup comes back. The
// changes are made the way the user makes them. Whole restores are in scripts/restore-drill.mjs.
type Register = { head: { seq: number; digest: string }; journal: Entry[] };
const features = { events: true, reflection: true, people: true, traits: true };
const wrong = ['小王', '杭州', '紫色', '摄影'];
const chained = (records: string[]): Register => {
  let digest = 'genesis';
  const journal = records.map((record, i) => {
    digest = createHash('sha256')
      .update(`${digest}:${i + 1}:${record}`)
      .digest('hex');
    return { seq: i + 1, record, digest };
  });
  return { head: { seq: journal.length, digest }, journal };
};

test('119.7、119.8 · 恢复旧备份：说错的不带着旧值回来，删掉的不回来，停用和留用都照旧；平常的变化不算说错', async t => {
  const s = await understandingSetup(t, features);
  const { a, b, send, say, confirmAll, act, memory, script } = s;
  s.engine.provider.generate = async () => '嗯，听着呢。';
  const rows = async (statement: any, db = operator): Promise<any[]> => (await db.execute(statement)).rows;
  const note = async (part: string) => (await memory()).notes.find(({ text }) => text.includes(part));
  script.set('小林是我同学', claims([person('小林', '小林', 'classmate', '小林是我同学')]));

  await send('我叫小王，我住在杭州');
  await send('我喜欢紫色，我喜欢摄影');
  await say('小林是我同学');
  await say('下周六要参加面试');
  await say('下周五要去看牙');
  await say('下周五要去理发');
  await say('下周五要去修车');
  await confirmAll();
  // One plan has its new date in the backup, the other gets it afterwards.
  await say('理发改到下周六了');
  await confirmAll();
  for (const text of ['我周末常去河边跑步', '我周三下午去游泳', '我每周二上陶艺课', '我周四晚上练琴'])
    await send(`帮我记住${text}`);
  await send('不是练琴，是去看抑郁症');
  assert.equal((await note('练琴')).held, true);
  // Another account only changed its mind.
  await send('我喜欢紫色，我住在杭州', undefined, b);
  const ids = Object.fromEntries(
    (
      await a.query(sql`select id,coalesce(value,(proposal->>'title')||case when proposal->>'replaces' is null then '' else '改期' end,
        proposal->>'name') as name from memory_items`)
    ).map(row => [row.name, row.id])
  );

  const [{ name: source }] = await rows(sql`select current_database() as name`);
  const server = connect(on(process.env.TEST_OPERATOR_URL, 'postgres'), 1);
  const copies = ['a', 'b'].map(end => `momo_restore_${randomUUID().replaceAll('-', '').slice(0, 12)}${end}`);
  t.after(async () => {
    for (const copy of copies) await server.execute(sql`drop database if exists ${sql.identifier(copy)} with (force)`);
    await server.$client.end();
    await operator.$client.end();
  });
  await server.execute(sql`set statement_timeout=0`);
  for (const copy of copies) {
    // A copy needs the original to itself. Its pools connect again when they are next used.
    await server.execute(sql`select pg_terminate_backend(pid) from pg_stat_activity where datname=${source}`);
    await server.execute(sql`create database ${sql.identifier(copy)} template ${sql.identifier(source)}`);
    await server.execute(sql`revoke connect on database ${sql.identifier(copy)} from public`);
  }

  const [{ seq: base }] = await rows(sql`select seq::int from recovery.head`);

  // After the backup.
  await send('说错了，我叫小汪，不叫小王');
  await send('说错了，不是杭州，是苏州');
  await send('说错了，我喜欢的是蓝色');
  await send('说错了，我喜欢的不是摄影，是书法');
  await send('小林是我同事，不是同学');
  await send('对');
  await send('说错了，面试是下周日');
  await send('对');
  await send('不是陶艺课，是木工课');
  await send('对');
  await send('不是游泳，是去看抑郁症');
  assert.equal((await act(await note('游泳'), 'confirm')).status, 200);
  await send('不是看牙，是看抑郁症');
  const [dentist] = (await memory()).candidates.filter(c => c.state === 'held');
  assert.equal((await act(dentist, 'reject')).status, 200);
  await say('修车改到下周六了');
  await confirmAll();
  for (const title of ['理发', '修车']) {
    await send(`不是${title}，是看抑郁症`);
    const [moved] = (await memory()).candidates.filter(c => c.state === 'held');
    assert.equal((await act(moved, 'reject')).status, 200);
  }
  assert.equal((await act(await note('练琴'), 'reject')).status, 200);
  await send('不是河边，是抑郁症诊所');
  assert.equal((await note('河边')).held, true);
  await send('我现在喜欢绿色了，我搬到南京了', undefined, b);
  const facts = (await memory()).facts.map(({ value }) => value);
  assert.deepEqual(facts.toSorted(), ['小汪', '苏州', '蓝色', '书法'].toSorted());

  const head = (await rows(sql`select seq::int,digest from recovery.head`))[0];
  const journal = await rows(sql`select seq::int,digest,record from recovery.journal order by seq`);
  const own = journal
    .map(({ record }) => JSON.parse(record))
    .filter(({ op, data }) => op === 'corrected' && data.user_id === a.user);
  // What became of which thing, and no word of it.
  assert.doesNotMatch(JSON.stringify(own), /[\u4e00-\u9fff]/);
  for (const { data } of own) assert.deepEqual(Object.keys(data).sort(), ['item', 'revision', 'state', 'user_id']);
  const became = (name: string) => own.filter(({ data }) => data.item === ids[name]).map(({ data }) => data.state);
  assert.deepEqual([...wrong, '小林', '参加面试', '我每周二上陶艺课'].map(became), Array(7).fill(['gone']));
  assert.deepEqual(became('我周三下午去游泳'), ['held', 'used']);
  assert.deepEqual(became('我周四晚上练琴'), ['held', 'gone']);
  // A plan with a new date takes the ones before along, since a backup may have only those.
  for (const name of ['看牙', '理发', '理发改期', '修车']) assert.deepEqual(became(name), ['held', 'gone'], name);
  assert.deepEqual(became('我周末常去河边跑步'), ['held']);
  assert.deepEqual(
    journal.filter(({ record }) => record.includes(b.user) && record.includes('corrected')),
    []
  );

  const restore = async (copy: string, register: Register) => {
    const restored = connect(on(process.env.TEST_OPERATOR_URL, copy), 1);
    t.after(() => restored.$client.end());
    await restoreChanges(restored, register.head, register.journal);
    // Running it again changes nothing, and it registers nothing of its own.
    await restoreChanges(restored, register.head, register.journal);
    assert.deepEqual(await rows(sql`select seq::int,digest from recovery.head`, restored), [register.head]);
    const found = (statement: any) => rows(statement, restored);
    const kept =
      await found(sql`select coalesce(value,proposal->>'title',proposal->>'name') as name,state from memory_items
      where user_id=${a.user} and coalesce(value,proposal->>'title',proposal->>'name') is not null order by 1`);
    return { found, kept: kept.map(({ name, state }) => `${name} ${state}`).toSorted() };
  };
  const now = await restore(copies[0]!, { head, journal });
  assert.deepEqual(now.kept, ['我周三下午去游泳 kept', '我周末常去河边跑步 held']);
  // The wrong words stay only where they keep the messages that say them out of what the model is given.
  assert.deepEqual(
    (
      await now.found(sql`select f.retracted,f.state,t.source_no>=f.source_no as later from memory_items f join turns t on t.id=f.corrected_by
        where f.user_id=${a.user} and f.kind='fact'`)
    )
      .map(({ retracted, state, later }) => [retracted, state, later])
      .toSorted(),
    wrong.map(value => [value, 'ended', true]).toSorted()
  );
  for (const [kind, name, text] of [
    ['event', '参加面试', '下周六要参加面试'],
    ['event', '理发', '下周五要去理发'],
    ['event', '理发改期', '理发改到下周六了'],
    ['event', '修车', '下周五要去修车'],
    ['person', '小林', '小林是我同学'],
    ['note', '我每周二上陶艺课', '帮我记住我每周二上陶艺课'],
    ['note', '我周四晚上练琴', '帮我记住我周四晚上练琴']
  ])
    assert.deepEqual(
      await now.found(
        sql`select ${`${kind}:${ids[name!]}`}=any(used_keys) as marked from turns where user_id=${a.user} and input=${text}`
      ),
      [{ marked: true }],
      name
    );
  assert.deepEqual(
    await now.found(
      sql`select value,state from memory_items where user_id=${b.user} and kind='fact' and valid_until is null order by value`
    ),
    [
      { value: '杭州', state: 'pending' },
      { value: '紫色', state: 'pending' }
    ].toSorted((x, y) => (x.value < y.value ? -1 : 1))
  );
  const triggers = await now.found(
    sql`select tgname from pg_trigger where tgrelid='memory_items'::regclass and not tgisinternal and tgenabled<>'O'`
  );
  assert.deepEqual(triggers, []);

  // A register from the version before says only that something was corrected, and nothing about facts.
  const older = journal.slice(base).flatMap(({ record }) => {
    const { op, data } = JSON.parse(record);
    if (op !== 'corrected') return [record];
    if (data.state === 'used' || wrong.some(value => ids[value] === data.item)) return [];
    return [JSON.stringify({ op, data: { user_id: data.user_id, item: data.item } })];
  });
  const then = await restore(copies[1]!, chained([...journal.slice(0, base).map(({ record }) => record), ...older]));
  assert.deepEqual(then.kept, wrong.map(value => `${value} pending`).toSorted());
});
