import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { checklist, kinds, report, secretIn, walk } from './device-check.mjs';
import { root } from './workspace.mjs';

// The lists serve the rows of MOMO-US-609, 612 and 627 that need a real device.
const list = {
  title: '试一试',
  before: [],
  about: [['firmware', '固件版本']],
  items: [
    { id: 'one', ac: '627.9', do: '做一', expect: '看到一', note: '几秒' },
    { id: 'two', ac: '627.7', do: '做二', expect: '看到 | 二' }
  ]
};
const start = () => ({ started: '2027-01-02', commit: 'abc1234', about: {}, answers: {} });
async function answer(round, ...lines) {
  const said = [];
  const done = await walk(list, round, {
    next: async () => lines.shift(),
    say: text => said.push(text),
    save: () => {}
  });
  return { done, said: said.join('\n') };
}

test('627.9 · 真机清单停下以后再开，从下一项接着问，问过的不再问', async () => {
  const round = start();
  assert.equal((await answer(round, '0.11.0', '1', '12 秒', 'q')).done, false);
  assert.deepEqual(round.answers, { one: { result: '通过', note: '12 秒' } });
  const { done, said } = await answer(round, '1', '');
  assert.equal(done, true);
  assert.doesNotMatch(said, /做一|固件版本/);
  assert.match(report(list, round), /\*\*全部通过。\*\*/);
});

test('627.9 · 没测和测不了要写原因，也不算通过；没轮到的写明没测', async () => {
  const round = start();
  const { done, said } = await answer(round, '0.11.0', '9', '4', '', '手边没有安卓手机');
  assert.equal(done, false);
  assert.match(said, /请输入 1 到 4/);
  assert.match(said, /请写一句/);
  const text = report(list, round);
  assert.match(text, /没有全部通过。\*\* 通过 0，失败 0，没测 1，测不了 1。/);
  assert.match(text, /\| 627\.9 \| 做一 \| 看到一 \| 测不了 \| 手边没有安卓手机 \|/);
  assert.match(text, /看到 \\\| 二 \| 没测 \| 还没轮到/);
  await answer(round, '3', '今天没带来');
  assert.match((await answer(round, '1', '')).said, /做二/);
  assert.equal(round.answers.two.result, '通过');
});

test('627.4 · 备注里像是密码、编号或联系方式的，请人换个说法，不写进报告', async () => {
  const round = start();
  const private_ = [
    'a0:b1:c2:d3:e4:f5',
    '192.168.1.20',
    'someone@example.com',
    '13800138000',
    'x'.repeat(24),
    '密码：hello'
  ];
  const { said } = await answer(round, '0.11.0', '2', ...private_, '连不上路由器');
  assert.equal(said.match(/换个说法/g).length, private_.length);
  assert.equal(round.answers.one.note, '连不上路由器');
  for (const fine of ['0.11.0', 'iPhone 18，iOS 27.2', '最低 41 KB，断音 0 次', '忘了密码也能进'])
    assert.equal(secretIn(fine), undefined);
});

test('627.9 · 清单里的每一项都对得上需求里的一条', () => {
  const rows = new Set(
    globSync('requirements/stories/*/MOMO-US-*.md', { cwd: root }).flatMap(file =>
      [...readFileSync(join(root, file), 'utf8').matchAll(/^\| (\d+) +\|/gm)].map(
        ([, row]) => `${file.match(/US-(\d+)/)[1]}.${row}`
      )
    )
  );
  for (const kind of kinds) {
    const { items } = checklist(kind);
    assert.equal(new Set(items.map(item => item.id)).size, items.length);
    for (const row of items.flatMap(item => item.ac.split(' '))) assert.ok(rows.has(row), `${kind} ${row}`);
  }
});
