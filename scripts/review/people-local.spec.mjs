import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reviewCard } from './people-local.mjs';

const entries = Array.from({ length: 4 }, (_, i) => ({ input: 'input' + i, reply: 'reply' + i, private: 'secret' }));

test('110/111 · 独立未评分材料只显示四轮问答，算术对照和周末安排归入同一验收项', () => {
  const a = reviewCard(entries, 'A');
  const b = reviewCard(entries, 'B');
  assert.deepEqual(a.rows, b.rows);
  assert.deepEqual(
    a.rows.map(r => [r.id, r.conversations.length]),
    [
      ['110.2', 1],
      ['110.3', 1],
      ['111.3', 2]
    ]
  );
  assert.ok(a.rows.every(r => r.pass === null && r.reason === null));
  assert.ok(!JSON.stringify(a).includes('secret'));
  a.rows[0].pass = true;
  assert.equal(b.rows[0].pass, null);
});

test('110/111 · 缺轮、重复题和空回复不能进入评审', () => {
  assert.throws(() => reviewCard(entries.slice(0, 3), 'A'));
  assert.throws(() => reviewCard(entries.with(2, entries[0]), 'A'));
  assert.throws(() => reviewCard(entries.with(2, { ...entries[2], reply: ' ' }), 'A'));
});
