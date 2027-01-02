import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  asUser,
  connect,
  erase,
  preview,
  restoreChanges,
  sql,
  verifyCleanup,
  type Entry,
  type Job
} from '@meetmomo/momo-database';
import { on, operator, rows } from './harness.ts';

// What may be left of an account that deleted everything, online and after a backup came back, and why (MOMO-US-103).
// Every table that is not here has to be without a row of it. Here only the named columns may hold anything, and `ended`
// has to be true of every row. A new table or column with something of the user in it belongs into erase(), into
// restoreChanges() and into verifyCleanup(), or here with its reason.
const stays: Record<string, { why: string; columns: string; ended?: string }> = {
  accounts: {
    why: 'The name cannot be registered again, and the versions keep old work from being written back.',
    columns:
      'user_id created_at deleted_at data_version memory_version speech_version greeting_version source_no region',
    ended: `deleted_at is not null and region='unknown' and least(data_version,memory_version,speech_version,greeting_version)>1`
  },
  conversations: {
    why: 'The messages hang on them, and their links have to stay closed.',
    columns: 'id user_id created_at revoked_at cursor revision',
    ended: 'revoked_at is not null'
  },
  turns: {
    why: 'A message that is sent again is refused instead of answered. Labels, times and versions, no text.',
    columns: `id user_id conversation_id client_message_id external_target source_no received_at removed_at committed_at
      failed_at failures state kind claim_no data_version memory_version reply_id cursor persona policy build model screen
      screen_keyword screen_version timings recall remember`,
    ended: `state='removed' and removed_at is not null`
  },
  deletions: {
    why: 'The register that a restore and the receipt read.',
    columns: 'id user_id fact_key cutoff sources extras version created_at proof_hash'
  },
  outbox: {
    why: 'How far the deletion has come. Identifiers, times and error codes.',
    columns: `id user_id operation reference data_version consent_version schema_version state claim_no attempts due_at
      received_at completed_at error_code receipt`,
    ended: `state='cancelled' or operation in ('online','external','backup')`
  },
  call_attempts: {
    why: 'What was spent, and which outside services hold something that they have to delete.',
    columns: `id user_id operation purpose version reserved_at timezone day estimate amount outcome receipt input_tokens
      output_tokens characters`
  },
  exports: {
    why: 'The link has to stay closed. The file is gone.',
    columns: 'id user_id data_version expires_at revoked_at',
    ended: 'revoked_at is not null'
  },
  audio_requests: {
    why: 'The link has to stay closed. Gone within minutes of its end.',
    columns: 'id user_id turn_id consent_version config voice created_at expires_at revoked_at state',
    ended: 'revoked_at is not null'
  },
  complaints: {
    why: 'That one was filed and answered. Not what it said.',
    columns: 'id user_id kind category state created_at due_at answered_at answered_by'
  },
  safety_cases: {
    why: 'What was done about a crisis has to be accounted for. No text.',
    columns: 'turn_id user_id protocol region status reason created_at'
  },
  escalation_attempts: {
    why: 'Who was told about the crisis, and when. No text.',
    columns: 'id user_id turn_id plan_version receiver shift outcome started_at finished_at'
  }
};

type Column = { table: string; name: string; type: string };
// A row with something in every column, so that a column somebody adds is filled as well. Only what a rule of the table
// asks for is written down. null: it is not there yet at that time. One conversation was closed before, so the register
// of a later deletion does not say so again.
const filled = (user: string): Record<string, object[]> => {
  const [turn, chat, login, item, person, asked, earlier, closed] = Array.from({ length: 8 }, () => randomUUID());
  const here = { turn_id: turn, conversation_id: chat, login_id: login, item_id: item, greeting_id: asked };
  const row = (values: object = {}) => ({ user_id: user, ...here, ...values });
  const before = { turn_id: earlier, conversation_id: closed, source_no: 2 };
  const said = {
    state: 'committed',
    kind: 'normal',
    remember: 'auto',
    reply_tone: 'warm',
    intent: 'share',
    intent_source: 'rule',
    intent_conflict: 'vent',
    removed_at: null
  };
  return {
    '': [row()],
    accounts: [row({ region: 'CN', source_no: 2, onboarding: 'chosen', deleted_at: null, disabled_at: null })],
    local_credentials: [row({ temporary: 'used' })],
    registrations: [row({ origin: 'open' })],
    login_sessions: [row({ id: login, client: 'ios' })],
    devices: [row({ id: login, display: randomUUID().replaceAll('-', '').slice(0, 16) })],
    conversations: [row({ id: chat, revoked_at: null }), row({ id: closed })],
    relations: [row({ agent_profile: { name: '小满', favoriteColor: '孔雀绿', companionFavoriteColorSource: 1 } })],
    turns: [row({ ...said, id: turn }), row({ ...said, ...before, id: earlier, greeting_id: null })],
    memory_items: [
      row({ id: item, kind: 'fact', state: 'confirmed', subject_id: null }),
      row({ id: person, kind: 'person', state: 'confirmed', subject_id: person }),
      row({ ...before, kind: 'fact', state: 'confirmed', subject_id: null })
    ],
    manual_people: [row({ state: 'confirmed', relation: 'friend' })],
    greetings: [row({ id: asked, trigger: 'silence', template: 'smooth', result: 'answered' })],
    reply_feedback: [row({ category: 'wrong_memory', appeal: false, answer: null })],
    complaints: [row({ kind: 'complaint', category: 'other', state: 'resolved' })],
    escalation_attempts: [row({ shift: 'on', outcome: 'accepted' })],
    call_attempts: [row({ outcome: 'success' })],
    outbox: ['memory', 'reflect', 'export'].map(operation => row({ operation, state: 'queued' })),
    exports: [row({ revoked_at: null })],
    audio_requests: [row({ revoked_at: null })]
  };
};
const something = (type: string, name: string) => {
  const text = `${name}的字${randomUUID().slice(0, 8)}`;
  if (type === 'timestamp with time zone') return new Date(Date.now() + (/^expires/.test(name) ? 3_600_000 : 0));
  const values: Record<string, unknown> = {
    text,
    uuid: randomUUID(),
    jsonb: { said: text },
    boolean: true,
    _text: [text],
    _int4: [1],
    integer: 1,
    bigint: 1,
    real: 1
  };
  assert.ok(type in values, `nothing to put into ${name}, which is ${type}`);
  return values[type];
};
const empty = (value: unknown) =>
  value === null || value === false || value === 0 || value === '' || ['[]', '{}'].includes(JSON.stringify(value));

test('103.2、103.5 · 删除全部数据以后，每张有账号的表都对照清单，在线和恢复备份后一样，多出一张没写明的表就不过', async t => {
  const api = connect(process.env.DATABASE_URL, 1);
  const worker = connect(process.env.TEST_WORKER_URL, 1);
  const live = connect(process.env.TEST_OPERATOR_URL, 1);
  const [{ name: source }] = await rows(sql`select current_database() as name`);
  const server = connect(on(process.env.TEST_OPERATOR_URL, 'postgres'), 1);
  const copy = `momo_restore_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const opened = [api, worker, live];
  t.after(async () => {
    await Promise.all(opened.map(db => db.$client.end()));
    await server.execute(sql`drop database if exists ${sql.identifier(copy)} with (force)`);
    await server.$client.end();
  });

  const columns =
    await rows(sql`select case table_schema when 'public' then '' else table_schema||'.' end||table_name as table,
      column_name as name,case data_type when 'ARRAY' then udt_name else data_type end as type
    from information_schema.columns join information_schema.tables using (table_schema,table_name)
    where table_type='BASE TABLE' and (table_schema,table_name) in (select table_schema,table_name from information_schema.columns where column_name='user_id')
    order by 1,2`);
  const tables = [...new Set<string>((columns as Column[]).map(({ table }) => table))];
  for (const table of Object.keys(stays)) assert.ok(tables.includes(table), `there is no ${table}`);
  const named = (table: string) => sql.raw(table);
  // Without the rules between tables and without their triggers, so that the order does not matter and the register only
  // holds what comes after the backup.
  const fill = (db: typeof live, user: string, only = tables, values = filled(user)) =>
    db.transaction(async tx => {
      await tx.execute(sql`set local session_replication_role=replica`);
      for (const table of only)
        for (const given of values[table] ?? values[''])
          await tx.execute(
            sql`insert into ${named(table)} select * from jsonb_populate_record(null::${named(table)},${JSON.stringify({
              ...Object.fromEntries(
                (columns as Column[]).filter(c => c.table === table).map(c => [c.name, something(c.type, c.name)])
              ),
              ...given
            })}::jsonb)`
          );
    });
  const held = async (db: typeof live, user: string, table: string) =>
    (
      await db.execute<{ row: Record<string, unknown> }>(
        sql`select to_jsonb(held) as row from ${named(table)} held where user_id=${user} order by 1`
      )
    ).rows.map(({ row }) => row);
  const all = async (db: typeof live, user: string) =>
    Object.fromEntries(await Promise.all(tables.map(async table => [table, await held(db, user, table)])));

  const [gone, kept] = [`local:${randomUUID()}`, `local:${randomUUID()}`];
  for (const user of [gone, kept]) await fill(live, user);
  for (const table of tables) assert.ok((await held(live, gone, table)).length, `${table} was not filled`);
  const before = await all(live, kept);
  await server.execute(sql`set statement_timeout=0`);
  await Promise.all([operator.$client.end(), live.$client.end()]);
  opened.splice(opened.indexOf(live), 1);
  await server.execute(sql`create database ${sql.identifier(copy)} template ${sql.identifier(source)}`);

  const after = connect(process.env.TEST_OPERATOR_URL, 1);
  opened.push(after);
  await asUser(api, gone, async tx => {
    const [account] = (await tx.execute<any>(sql`select * from accounts for update`)).rows;
    const plan = await preview(tx, account, 'all');
    assert.ok(plan && (await erase(tx, account, 'all', plan.revision)));
  });

  const compare = async (db: typeof live, when: string) => {
    for (const table of tables) {
      const left = await held(db, gone, table);
      const may = stays[table];
      if (!may) {
        assert.deepEqual(left, [], `${when}: something is left in ${table}`);
        continue;
      }
      const allowed = may.columns.split(/\s+/);
      for (const row of left)
        assert.deepEqual(
          Object.keys(row).filter(name => !allowed.includes(name) && !empty(row[name])),
          [],
          `${when}: something is left in these columns of ${table}`
        );
      const open = sql`select 1 from ${named(table)} where user_id=${gone} and not coalesce(${sql.raw(may.ended ?? 'true')},false)`;
      assert.equal((await db.execute(open)).rowCount, 0, `${when}: ${table} is not closed`);
    }
  };
  await compare(after, 'online');
  assert.deepEqual(await all(after, kept), before);

  // The worker reports the deletion as complete only if it has looked at every table that has to be empty.
  const tasks = async (db: typeof live) =>
    (
      await db.execute<Job>(
        sql`select id,user_id,operation,reference,data_version,consent_version from outbox where user_id=${gone} and operation in ('online','external','backup') and state='queued' order by operation desc`
      )
    ).rows;
  const [job, ...others] = await tasks(after);
  assert.deepEqual([job.operation, ...others.map(({ operation }) => operation)], ['online', 'external', 'backup']);
  const check = (db: typeof live) => asUser(db, gone, tx => verifyCleanup(tx, job));
  await check(worker);
  const clear = async (table: string) => {
    await after.execute(sql`delete from ${named(table)} where user_id=${gone}`);
  };
  for (const table of tables.filter(table => !stays[table])) {
    await fill(after, gone, [table]);
    await assert.rejects(check(worker), /cleanup_incomplete/, `the worker does not look at ${table}`);
    await clear(table);
    await check(worker);
  }
  for (const [table, left] of [
    ['conversations', `client_name='我的手机'`],
    ['conversations', `login_id=gen_random_uuid()`],
    ['complaints', `body='投诉的内容'`],
    ['complaints', `answer='答复的内容'`],
    ['exports', `body='{}'`],
    ['turns', `input='说过的话'`]
  ]) {
    await after.execute(sql.raw(`update ${table} set ${left} where user_id='${gone}'`));
    await assert.rejects(check(worker), /cleanup_incomplete/, `the worker does not see ${left} in ${table}`);
    await after.execute(sql.raw(`update ${table} set ${left.split('=')[0]}=null where user_id='${gone}'`));
  }
  // Somebody answers a complaint that was still waiting. That is no leftover.
  await after.execute(
    sql`update complaints set answer='答复的内容',answered_at=clock_timestamp()+interval '1 second' where user_id=${gone}`
  );
  await check(worker);

  // The same from a backup that still has everything.
  const head = (await after.execute<any>(sql`select seq::int,digest from recovery.head`)).rows[0];
  const journal = (await after.execute<Entry>(sql`select seq::int,digest,record from recovery.journal order by seq`))
    .rows;
  const restored = connect(on(process.env.TEST_OPERATOR_URL, copy), 1);
  opened.push(restored);
  await server.execute(sql`revoke connect on database ${sql.identifier(copy)} from public`);
  await restoreChanges(restored, head, journal);
  await compare(restored, 'replay');
  // The other one lost nothing but the login: after a restore everybody has to log in again.
  assert.deepEqual(await all(restored, kept), { ...before, login_sessions: [], devices: [] });
  const again = (await tasks(restored)).map(({ operation, reference }) => [operation, reference]);
  assert.deepEqual(
    again,
    [job, ...others].map(({ operation, reference }) => [operation, reference])
  );
  await server.execute(sql`grant connect on database ${sql.identifier(copy)} to momo_worker`);
  const later = connect(on(process.env.TEST_WORKER_URL, copy), 1);
  opened.push(later);
  await check(later);

  // A program from before 0040 only hides what Momo asked first. It can run on this database again after a rollback, and
  // what it deletes has to end as completely (MOMO-US-402).
  await after.execute(sql`update greetings set hidden_at=clock_timestamp(),body=null where user_id=${kept}`);
  await after.execute(sql`update accounts set deleted_at=clock_timestamp() where user_id=${kept}`);
  assert.deepEqual(await held(after, kept, 'greetings'), []);
});
