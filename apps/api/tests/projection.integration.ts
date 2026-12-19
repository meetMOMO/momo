import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { renderProjection } from '@meetmomo/momo-database';
import { setup } from './projection-fixture.ts';

test('108.1 · 副本只含已确认的授权内容，逐条可回查来源和版本，跨账号不可见', async t => {
  const { a, b, record, project } = await setup(t);
  const source = await record('我叫夏雨，我喜欢摄影和跑步');
  await a.send('我住在杭州', randomUUID());
  await a.run();
  await record('我叫小舟', b);
  const mine = await project();
  assert.deepEqual(
    mine.entries.map(e => [e.kind, e.key, e.value, e.source === source.id]),
    [
      ['fact', 'name', '夏雨', true],
      ['fact', 'preference', '摄影', true],
      ['fact', 'preference', '跑步', true]
    ]
  );
  // The pending city has no worker confirmation yet, so it is not part of the copy.
  assert.doesNotMatch(renderProjection(mine), /杭州|小舟/);
  assert.match(renderProjection(mine), /name: 夏雨 \[#1\]/);
  const theirs = await project(b);
  assert.deepEqual(
    theirs.entries.map(e => e.value),
    ['小舟']
  );
  assert.notEqual(mine.version, theirs.version);
});

test('108.2,3 · 撤权或单项遗忘后旧副本立即失效，重建只含剩余授权，重新授权不恢复', async t => {
  const { a, b, record, project, current } = await setup(t);
  await record('我叫夏雨，我喜欢摄影和跑步');
  await record('我叫小舟', b);
  const before = await project();
  const other = await project(b);
  assert.equal(await current(before.version), true);
  // Withdraw one of two interests from the same source.
  await record('我不再喜欢摄影了');
  assert.equal(await current(before.version), false);
  const rebuilt = await project();
  assert.deepEqual(
    rebuilt.entries.map(e => e.value),
    ['夏雨', '跑步']
  );
  // Revoke memory: every copy is refused and the projection is empty.
  await a.request('/memory', 'PUT', { enabled: false });
  assert.equal(await current(rebuilt.version), false);
  assert.deepEqual((await project()).entries, []);
  // Forget the name while memory is off, then re-enable. The forgotten value does not come back.
  await a.request('/memory', 'PUT', { enabled: true });
  const { revision } = await (await a.request('/deletions/preview', 'POST', { key: 'name' })).json();
  assert.equal((await a.request('/deletions', 'POST', { key: 'name', revision })).status, 201);
  const after = await project();
  assert.deepEqual(
    after.entries.map(e => e.value),
    ['跑步']
  );
  assert.equal(await current(rebuilt.version), false);
  // The other account's copy is unaffected.
  assert.equal(await current(other.version, b), true);
});
