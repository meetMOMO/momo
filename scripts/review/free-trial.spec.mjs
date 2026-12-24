import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRecord, createRules, summarize } from './free-trial.mjs';

const now = new Date('2026-12-31T04:00:00Z');
const day = i => new Date(Date.UTC(2026, 11, 24 + i)).toISOString().slice(0, 10);

function rules() {
  const sheet = createRules();
  Object.assign(sheet, { batch: 'free-1', registeredOn: '2026-12-23', firstDay: day(0) });
  sheet.participants = [
    { alias: 'P1', outsideDevelopment: false },
    { alias: 'P2', outsideDevelopment: false },
    { alias: 'P3', outsideDevelopment: true }
  ];
  Object.assign(sheet.config, { build: 'a12', model: 'test:1', persona: 'momo-local-10/0' });
  sheet.config.switches.memory = 'on';
  Object.assign(sheet.rules, { continue: '多数人主动回来', adjust: '只有一两人回来', stop: '无人主动回来' });
  return sheet;
}
function person(alias, plan = ['self', 'self', 'self', 'prompted', 'no', 'self', 'self']) {
  const r = createRecord(alias);
  Object.assign(r, { batch: 'free-1' });
  Object.assign(r.config, { build: 'a12', model: 'test:1', persona: 'momo-local-10/0' });
  r.rows.forEach((d, i) => {
    const opened = plan[i];
    Object.assign(d, {
      date: day(i),
      opened,
      turns: opened === 'no' ? 0 : 4 + i,
      tomorrow: i < 4 ? 'yes' : i === 4 ? 'no' : 'unsure',
      reason: opened === 'no' ? '没想起来' : '聊得下去'
    });
  });
  r.decisive = { day: 3, turn: 2, effect: 'toward', reason: '接住了细节' };
  return r;
}
const all = () => [person('P1'), person('P2'), person('P3')];

test('211 · 空白规则表和记录卡不能直接汇总，提交的只有次数、意愿和短原因', () => {
  assert.throws(() => summarize(createRules(), all(), now), /规则表不全/);
  assert.throws(() => summarize(rules(), [createRecord('P1'), person('P2'), person('P3')], now), /记录不全/);
  const record = createRecord('P1');
  assert.equal(record.rows.length, 7);
  assert.deepEqual(Object.keys(record.rows[0]), ['day', 'date', 'opened', 'turns', 'tomorrow', 'reason']);
});

test('211 · 汇总按人给出回来的天数、总轮数、意愿变化和决定性一轮，且不含原因文字', () => {
  const summary = summarize(rules(), all(), now);
  assert.deepEqual(summary.denominator, { participants: 3, personDays: 21 });
  assert.deepEqual(summary.advice, { atLeastThree: true, someoneOutsideDevelopment: true });
  const [p1] = summary.people;
  assert.equal(p1.selfReturnDays, 5);
  assert.equal(p1.promptedDays, 1);
  assert.equal(p1.notOpenedDays, 1);
  assert.equal(p1.totalTurns, 4 + 5 + 6 + 7 + 0 + 9 + 10);
  assert.deepEqual(p1.intent, {
    sequence: ['yes', 'yes', 'yes', 'yes', 'no', 'unsure', 'unsure'],
    yes: 4,
    unsure: 2,
    no: 1,
    change: 'down'
  });
  assert.deepEqual(p1.decisive, { day: 3, turn: 2, effect: 'toward', reason: '接住了细节' });
  assert.equal(summary.totals.selfReturnDays, 15);
  assert.equal(summary.conclusion, null);
  const text = JSON.stringify(summary);
  assert.ok(!text.includes('聊得下去') && !text.includes('没想起来'));
  assert.ok(/^[0-9a-f]{16}$/.test(summary.rulesDigest));
  assert.equal(summarize(rules(), all(), now).rulesDigest, summary.rulesDigest);
  const changed = rules();
  changed.rules.stop = '改过的规则';
  assert.notEqual(summarize(changed, all(), now).rulesDigest, summary.rulesDigest);
});

test('211 · 缺天数或缺参与者的批次被拒绝，中途放弃的人留在分母里', () => {
  const short = all();
  short[1].rows.pop();
  assert.throws(() => summarize(rules(), short, now), /记录不全/);
  assert.throws(() => summarize(rules(), all().slice(0, 2), now), /P3.*不能剔除/);
  assert.throws(() => summarize(rules(), [...all(), person('P4')], now), /未登记/);
  assert.throws(() => summarize(rules(), [person('P1'), person('P1'), person('P3')], now), /多份/);
  assert.throws(() => summarize(rules(), [], now), /没有任何参与者记录/);

  const quit = all();
  quit[2] = person('P3', ['self', 'self', 'no', 'no', 'no', 'no', 'no']);
  quit[2].withdrewAfterDay = 2;
  quit[2].decisive = { day: 2, turn: 3, effect: 'away', reason: '回答太长' };
  const summary = summarize(rules(), quit, now);
  assert.equal(summary.denominator.participants, 3);
  assert.equal(summary.totals.withdrew, 1);
  assert.equal(summary.people[2].notOpenedDays, 5);
  quit[2].rows[5].opened = 'self';
  quit[2].rows[5].turns = 2;
  assert.throws(() => summarize(rules(), quit, now), /放弃之后/);
});

test('211 · 没打开的日子必须零轮并写原因，决定性一轮须是实际聊过的轮次', () => {
  const zero = all();
  zero[0].rows[4].turns = 3;
  assert.throws(() => summarize(rules(), zero, now), /记录不全/);
  const blank = all();
  blank[0].rows[4].reason = ' ';
  assert.throws(() => summarize(rules(), blank, now), /记录不全/);
  const far = all();
  far[0].decisive = { day: 1, turn: 5, effect: 'toward', reason: '多聊了' };
  assert.throws(() => summarize(rules(), far, now), /实际聊过/);
  const none = all();
  none[0].decisive = null;
  assert.throws(() => summarize(rules(), none, now), /指出最影响/);
  const silent = all();
  silent[0] = person('P1', Array(7).fill('no'));
  silent[0].decisive = { day: 1, turn: 1, effect: 'away', reason: '没聊' };
  assert.throws(() => summarize(rules(), silent, now), /不应填写/);
  silent[0].decisive = null;
  assert.equal(summarize(rules(), silent, now).people[0].totalTurns, 0);
});

test('211 · 规则必须在第一天之前登记，记录日期不得早于登记、不得是未来，也不得夹带原文或账号', () => {
  assert.throws(() => summarize(null, all(), now), /缺少判定规则/);
  const late = rules();
  late.registeredOn = day(0);
  assert.throws(() => summarize(late, all(), now), /早于第一天/);
  const future = rules();
  future.registeredOn = '2027-01-05';
  future.firstDay = '2027-01-06';
  assert.throws(() => summarize(future, all(), now), /不能晚于今天/);
  const early = all();
  early[0].rows.forEach((d, i) => (d.date = new Date(Date.UTC(2026, 11, 20 + i)).toISOString().slice(0, 10)));
  assert.throws(() => summarize(rules(), early, now), /连续/);
  assert.throws(() => summarize(rules(), all(), new Date('2026-12-26T00:00:00Z')), /未来/);
  const gap = all();
  gap[1].rows[3].date = day(5);
  assert.throws(() => summarize(rules(), gap, now), /连续/);
  const extra = all();
  extra[0].rows[0].transcript = '聊天原文';
  assert.throws(() => summarize(rules(), extra, now), /记录不全/);
  const account = all();
  account[0].account = 'someone';
  assert.throws(() => summarize(rules(), account, now), /记录不全/);
});

test('211 · 构建、模型或角色与规则表不同，或记录属于另一批时拒绝', () => {
  const build = all();
  build[1].config.build = 'a13';
  assert.throws(() => summarize(rules(), build, now), /另起一批/);
  const batch = all();
  batch[2].batch = 'free-0';
  assert.throws(() => summarize(rules(), batch, now), /另一批/);
  const open = rules();
  open.config.switches.voice = 'on';
  assert.throws(() => summarize(open, all(), now), /规则表不全/);
});

test('211 · 少于三人或无人在项目之外时只标记建议未满足，不拒绝', () => {
  const small = rules();
  small.participants = [{ alias: 'P1', outsideDevelopment: false }];
  const summary = summarize(small, [person('P1')], now);
  assert.deepEqual(summary.advice, { atLeastThree: false, someoneOutsideDevelopment: false });
});
