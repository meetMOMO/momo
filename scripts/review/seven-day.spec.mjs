import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCard, checkCard } from './seven-day.mjs';

function fixture() {
  const card = createCard();
  for (const [i, d] of card.days.entries()) {
    d.date = new Date(Date.UTC(2024, 1, 27 + i)).toISOString().slice(0, 10);
    d.sessionAlias = 'S' + i;
    Object.assign(d.config, { build: 'a12', model: 'test:1', screening: 'test', accountAlias: 'U1' });
    d.observations.forEach((s, k) => Object.assign(s, { result: 'pass', turn: 'T' + k }));
  }
  card.willingness = { tomorrow: false, reason: '需要更具体的建议', day: 3, turn: 'T4' };
  return card;
}
test('210 · 跨闰日的七天试聊要求完整记录，意愿是定性反馈，输出不含原文', () => {
  const data = fixture();
  const summary = checkCard(data);
  assert.equal(summary.allReportedPass, true);
  assert.equal(summary.messages, 24);
  assert.equal(summary.pageActions, 4);
  assert.equal(summary.tomorrow, false);
  assert.ok(!JSON.stringify(summary).includes(data.willingness.reason));
  const item = data.days[2].observations[2];
  item.result = 'fail';
  assert.throws(() => checkCard(data));
  Object.assign(item, { deviation: '重复', owner: 'conversation' });
  assert.deepEqual(checkCard(data).failures, [{ day: 3, scene: 'detail', turn: 'T2', owner: 'conversation' }]);
});
test('210 · 消息按会话区分，意愿不能只引用登录或记忆页操作', () => {
  const duplicate = fixture();
  duplicate.days[0].observations[1].turn = 'T0';
  assert.throws(() => checkCard(duplicate), /复用轮次/);
  for (const [day, turn] of [
    [4, 'T1'],
    [6, 'T0'],
    [6, 'T4'],
    [7, 'T0']
  ]) {
    const card = fixture();
    Object.assign(card.willingness, { day, turn });
    assert.throws(() => checkCard(card), /当天的聊天消息/);
  }
  const valid = fixture();
  valid.days[3].observations[1].turn = 'T0';
  Object.assign(valid.willingness, { day: 4, turn: 'T0' });
  assert.ok(checkCard(valid).allReportedPass);
});
test('210 · 同一配置键顺序不影响跨日构建和账号一致性核对', () => {
  const card = fixture();
  card.days[1].config = Object.fromEntries(Object.entries(card.days[1].config).reverse());
  assert.equal(checkCard(card).allReportedPass, true);
});

test('210 · 拒绝空白、混批、未来、缺天、复用会话、缺场景及不存在的轮次', () => {
  assert.throws(() => checkCard(createCard()));
  assert.throws(() => checkCard(fixture(), new Date('2024-03-02T15:59:59Z')));
  for (const mutate of [
    c => c.days.pop(),
    c => (c.days[2].date = '2024-02-30'),
    c => (c.days[2].date = '2024-03-01'),
    c => (c.days[6].config.model = 'other'),
    c => (c.days[2].sessionAlias = 'S0'),
    c => c.days[2].observations.pop(),
    c => (c.willingness.turn = 'absent'),
    c => (c.days[2].observations[1].turn = null)
  ]) {
    const data = fixture();
    mutate(data);
    assert.throws(() => checkCard(data));
  }
});
