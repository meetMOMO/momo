import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sql } from 'drizzle-orm';
import { asUser, connect, enqueue } from '../dist/index.js';

test('同一连接轮换两个账号和无身份请求时，RLS 仍隔离读写', async t => {
  const db = connect(process.env.DATABASE_URL, 1);
  t.after(() => db.$client.end());
  const a = crypto.randomUUID();
  const b = crypto.randomUUID();
  await enqueue(db, 'synthetic-a', a);
  await enqueue(db, 'synthetic-b', b);
  const read = (tx?): Promise<{ rows: unknown[] }> =>
    tx.execute(sql`select id from dev_outbox where id in (${a}, ${b})`);
  assert.deepEqual((await asUser(db, 'synthetic-a', read)).rows, [{ id: a }]);
  assert.deepEqual((await asUser(db, 'synthetic-b', read)).rows, [{ id: b }]);
  assert.deepEqual((await read(db)).rows, []);
  const write = (tx?) => tx.execute(sql`insert into dev_outbox (owner_id) values ('synthetic-a')`);
  const denied = (error?) => error.cause?.code === '42501';
  await assert.rejects(asUser(db, 'synthetic-b', write), denied);
  await assert.rejects(write(db), denied);
  await assert.rejects(db.execute(sql`update dev_outbox set processed_at = now() where false`), denied);
});
