// Only called with an isolated lab. No application or worker connects to a
// restored database until the operator has verified the independent register.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import {
  buildProjection,
  connect,
  failJob,
  finishJob,
  processJob,
  renderProjection,
  restoreChanges,
  sql,
  takeJob
} from '@meetmomo/momo-database';
import { setup } from './projection-fixture.ts';

export async function projectionDrill(t, { address, compose }) {
  const { a, b, worker, record, project, current, clock } = await setup(t, {
    api: 'postgres://momo_api:local-api@' + address + '/momo',
    worker: 'postgres://momo_worker:local-worker@' + address + '/momo'
  });
  clock.setTime(Date.now());
  const pg = (...args: string[]) => compose('exec', '-T', 'postgres', ...args);
  const read = (statement: string) =>
    JSON.parse(pg('psql', '-XAt', '-U', 'postgres', '-d', 'momo', '-v', 'ON_ERROR_STOP=1', '-c', statement));
  await record('我叫夏雨，我喜欢摄影和跑步');
  await record('我叫小舟，我喜欢画画', b);
  const mine = await project();
  const peer = await project(b);
  assert.deepEqual(
    mine.entries.map(e => e.value),
    ['夏雨', '摄影', '跑步']
  );
  assert.deepEqual(
    peer.entries.map(e => e.value),
    ['小舟', '画画']
  );
  // The source for this pending task survives a name-only erasure. Its old
  // authorization still must not survive the change in data version.
  async function pending(actor) {
    assert.equal((await actor.request('/memory/features', 'PUT', { reflection: true })).status, 204);
    assert.equal((await actor.send('傍晚去散步了。', randomUUID())).status, 202);
    const turn = await actor.run();
    const [item] = await actor.query(sql`select id from outbox where operation='reflect' and reference=${turn.id}`);
    return item.id;
  }
  const job = await takeJob(worker, 120000, await pending(a));
  assert.equal(job.operation, 'reflect');
  const control = await pending(b);
  const archive = '/tmp/projection-before.dump';
  pg('pg_dump', '-U', 'postgres', '-Fc', '-d', 'momo', '-f', archive);
  const receipts = [];
  async function erase(key: 'name' | 'all') {
    const { revision } = await (await a.request('/deletions/preview', 'POST', { key })).json();
    const res = await a.request('/deletions', 'POST', { key, revision });
    assert.equal(res.status, 201);
    const receipt = await res.json();
    assert.ok(receipt.id && receipt.proof);
    receipts.push(receipt);
    if (key === 'all') {
      assert.equal((await a.request('/memory')).status, 401);
      assert.equal((await a.request('/exports', 'POST')).status, 401);
    }
    assert.equal(await current(mine.version), false);
    assert.equal(await current(peer.version, b), true);
    assert.equal(await finishJob(worker, job, async () => assert.fail('Stale reflection')), false);
    const after = await project();
    assert.deepEqual(
      after.entries.map(e => e.value),
      key === 'name' ? ['摄影', '跑步'] : []
    );
    return after;
  }
  async function recover(key: 'name' | 'all', expected) {
    const target = 'momo_restore_' + key;
    const head = read("select json_build_object('seq',seq,'digest',digest) from recovery.head");
    const journal = read('select json_agg(j order by seq) from recovery.journal j');
    pg('createdb', '-U', 'postgres', target);
    pg(
      'psql',
      '-U',
      'postgres',
      '-d',
      target,
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      'revoke connect on database ' + target + ' from public'
    );
    pg('pg_restore', '-U', 'postgres', '--exit-on-error', '--single-transaction', '-d', target, archive);
    const db = connect('postgres://postgres:local-admin@' + address + '/' + target, 1);
    try {
      const rows = async statement => (await db.execute(statement)).rows;
      const state = async () =>
        (await rows(sql`select state,lease_until is null as released from outbox where id=${job.id}`))[0];
      assert.equal((await state()).state, 'processing');
      await assert.rejects(restoreChanges(db, head, journal.slice(0, -1)), /tail/);
      assert.equal((await state()).state, 'processing');
      await restoreChanges(db, head, journal);
      await restoreChanges(db, head, journal);
      assert.deepEqual(await state(), { state: 'cancelled', released: true });
      assert.equal(await takeJob(db, 3000, job.id), undefined);
      assert.deepEqual(await rows(sql`select state from outbox where id=${control}`), [{ state: 'queued' }]);
      const cleanup = await rows(
        sql`select reference,operation from outbox where operation in ('online','external','backup') and user_id=${a.user}`
      );
      for (const { id } of receipts)
        assert.deepEqual(
          cleanup
            .filter(row => row.reference === id)
            .map(row => row.operation)
            .sort(),
          ['backup', 'external', 'online']
        );
      // buildProjection relies on RLS. Use the API role inside the operator's
      // transaction, keeping CONNECT revoked for all ordinary clients.
      let restored;
      for (const [actor, source] of [
        [a, expected],
        [b, peer]
      ]) {
        await db.transaction(async tx => {
          await tx.execute(sql`set local role momo_api`);
          await tx.execute(sql`select set_config('momo.user_id',${actor.user},true)`);
          const [account] = (await tx.execute<any>(sql`select * from accounts`)).rows;
          assert.equal(!!account.deleted_at, actor === a && key === 'all');
          const rebuilt = await buildProjection(tx, account, clock);
          assert.ok(JSON.stringify(rebuilt) === JSON.stringify(source), 'Incorrect recovered projection');
          if (actor === a) {
            restored = rebuilt;
            assert.doesNotMatch(renderProjection(rebuilt), /夏雨/);
          }
        });
      }
      return restored;
    } finally {
      await db.$client.end();
      pg('dropdb', '-U', 'postgres', target);
    }
  }
  // No cleanup receipt until both the active copy and the quarantined
  // snapshots have been independently checked and removed by the caller.
  // The companion replica is the external copy here. Its external cleanup job is refused while any
  // reply session is uncleaned, so the receipt cannot close until the replica repairs that session.
  async function closeReceipts(
    sdkInventory: string,
    replicas: { open: () => number; repair: () => Promise<void> } = { open: () => 0, repair: async () => {} }
  ) {
    let refused = 0;
    const uncleaned = replicas.open();
    const operator = connect('postgres://postgres:local-admin@' + address + '/momo', 1);
    try {
      const head = read("select json_build_object('seq',seq,'digest',digest) from recovery.head");
      const inventory = createHash('sha256').update(pg('sha256sum', archive)).update(sdkInventory).digest('hex');
      pg('rm', archive);
      pg('test', '!', '-e', archive);
      assert.equal(receipts.length, 2);
      for (const { id, proof } of receipts) {
        async function status() {
          const result = await a.request('/deletions/' + id + '/status', 'POST', { user: a.user, proof });
          assert.equal(result.status, 200);
          return result.json();
        }
        const finish = async () =>
          (
            await operator.execute(
              sql`select recovery.finish_archive(${id},${head.seq},${head.digest},${inventory}) as ok`
            )
          ).rows[0].ok;
        assert.equal((await status()).complete, false);
        assert.equal(await finish(), false);
        const tasks = await a.query(
          sql`select id,operation from outbox where reference=${id} and operation in ('online','external')`
        );
        assert.equal(tasks.length, 2);
        const replica = async (ref: string) => {
          if (replicas.open()) throw new Error('replica_cleanup_incomplete');
          return 'synthetic/' + ref;
        };
        for (const task of tasks) {
          let cleanup = await takeJob(worker, 5000, task.id);
          if (task.operation === 'external' && replicas.open()) {
            // Uncleaned reply session: the job fails, stays pending and the receipt does not close.
            await assert.rejects(processJob(worker, cleanup, clock, replica), /replica_cleanup_incomplete/);
            refused += 1;
            assert.ok(await failJob(worker, cleanup));
            assert.equal((await status()).complete, false);
            assert.equal((await status()).stages.find(row => row.operation === 'external').state !== 'done', true);
            assert.equal(await finish(), false);
            await replicas.repair();
            await new Promise(resolve => setTimeout(resolve, 1500));
            cleanup = await takeJob(worker, 5000, task.id);
          }
          assert.ok(await processJob(worker, cleanup, clock, replica));
        }
        assert.deepEqual(
          (await status()).stages.filter(row => row.state !== 'done').map(row => row.operation),
          ['backup']
        );
        assert.equal(await finish(), true);
        assert.equal((await status()).complete, true);
        assert.equal(await finish(), false);
      }
      // The refusal must really have fired for the uncleaned session, once, before any receipt closed.
      assert.equal(refused, uncleaned ? 1 : 0);
    } finally {
      await operator.$client.end();
    }
  }
  return {
    mine,
    peer,
    erase,
    recover,
    async render(projection) {
      const authorized = await project(projection.user === b.user ? b : a);
      if (authorized.version !== projection.version || !authorized.entries.length) throw new Error('Stale projection');
      return renderProjection(authorized);
    },
    current: (version: string, other = false) => current(version, other ? b : a),
    closeReceipts
  };
}
