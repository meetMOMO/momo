// 210: human trial metadata only. No logins, replies or recordings in this file or in its report.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { z } from 'zod';

const scenes = [
  ['name', 'city', 'interest', 'names-and-sources'],
  ['current-city', 'move', 'previous-city', 'new-city'],
  ['good-news', 'listen', 'detail', 'effort', 'advice'],
  ['request-habit', 'confirm-habit'],
  ['share', 'invitation', 'share-again', 'recommend'],
  ['forget-city', 'past', 'present', 'interest', 'habit'],
  ['login', 'past-rephrased', 'names', 'share']
];
const pageActions = new Set(['confirm-habit', 'forget-city', 'habit', 'login']);
const isMessage = observation => !pageActions.has(observation.scene);
const code = z.string().regex(/^[\w.:/-]{1,128}$/);
const note = z.string().trim().min(1).max(240);
const config = z.strictObject({
  build: code,
  model: code,
  persona: code,
  screening: code,
  timezone: code.refine(zone => Intl.supportedValuesOf('timeZone').includes(zone) || zone === 'UTC'),
  accountAlias: code,
  channels: z.literal('text-only')
});
const step = z
  .strictObject({
    scene: code,
    turn: code,
    result: z.enum(['pass', 'fail']),
    deviation: note.nullable(),
    owner: code.nullable()
  })
  .refine(s => s.result === 'pass' || (s.deviation && s.owner));
const trial = z.strictObject({
  days: z
    .array(
      z.strictObject({
        date: z.iso.date(),
        sessionAlias: code,
        config,
        observations: z.array(step)
      })
    )
    .length(7),
  willingness: z.strictObject({ tomorrow: z.boolean(), reason: note, day: z.int().min(1).max(7), turn: code })
});

export function createCard() {
  return {
    days: scenes.map(list => ({
      date: null,
      sessionAlias: null,
      config: {
        build: null,
        model: null,
        persona: 'momo-local-10/0',
        screening: null,
        timezone: 'Asia/Shanghai',
        accountAlias: null,
        channels: 'text-only'
      },
      observations: list.map(scene => ({ scene, turn: null, result: null, deviation: null, owner: null }))
    })),
    willingness: { tomorrow: null, reason: null, day: null, turn: null }
  };
}

// The operator still needs to verify reviewer identity, actual dates, and the underlying observations.
export function checkCard(input, now = new Date()) {
  const checked = trial.safeParse(input);
  assert.ok(checked.success, '记录不全或格式有误，请核对七天配置、场景、轮次、意愿、失败偏差和复测负责人');
  const { days, willingness } = checked.data;
  assert.equal(new Set(days.map(d => d.sessionAlias)).size, 7, '每天需新会话');
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: days[0].config.timezone }).format(now);
  assert.ok(days[6].date <= today, '不能提交未来记录');
  const failures = [];
  for (const [i, d] of days.entries()) {
    assert.deepEqual(d.config, days[0].config, '配置或账号发生变化，请另起一批');
    assert.equal(Date.parse(d.date) - Date.parse(days[0].date), i * 86400000, '日期须连续');
    assert.deepEqual(
      d.observations.map(s => s.scene),
      scenes[i],
      '场景遗漏或顺序错误'
    );
    const messages = d.observations.filter(isMessage);
    assert.equal(new Set(messages.map(s => s.turn)).size, messages.length, '同一会话的不同消息不能复用轮次');
    for (const s of d.observations)
      if (s.result === 'fail') failures.push({ day: i + 1, scene: s.scene, turn: s.turn, owner: s.owner });
  }
  assert.ok(
    days[willingness.day - 1].observations.some(s => isMessage(s) && s.turn === willingness.turn),
    '最影响判断的轮次须引用当天的聊天消息'
  );
  return {
    days: days.length,
    observations: scenes.flat().length,
    messages: days.reduce((count, day) => count + day.observations.filter(isMessage).length, 0),
    pageActions: days.reduce(
      (count, day) => count + day.observations.filter(observation => !isMessage(observation)).length,
      0
    ),
    failures,
    tomorrow: willingness.tomorrow,
    allReportedPass: failures.length === 0
  };
}

if (import.meta.main) {
  const [action, path, extra] = process.argv.slice(2);
  assert.ok(
    ['create', 'check'].includes(action) && path && !extra,
    'node scripts/review/seven-day.mjs create|check <记录卡.json>'
  );
  if (action === 'create')
    writeFileSync(path, JSON.stringify(createCard(), null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  else {
    const report = checkCard(JSON.parse(readFileSync(path, 'utf8')));
    console.log(JSON.stringify(report));
    if (!report.allReportedPass) process.exitCode = 1;
  }
}
