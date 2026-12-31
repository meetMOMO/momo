import { describe, expect, it } from 'vitest';
import type { StepHealth } from '@meetmomo/momo-database';
import {
  answered,
  away,
  backupReadings,
  due,
  faultText,
  follow,
  numberReadings,
  type Fault,
  type Numbers,
  type Readings
} from '../src/faults.js';

const minute = 60_000;
const start = Date.parse('2026-12-31T02:00:00Z');
const at = (minutes: number) => start + minutes * minute;
const origin = 'https://admin.example.com';

// Rounds every half minute, as in watch.ts. `see` says what a minute looks like, `group` whether the group answers.
function run(minutes: number, see: (minute: number) => Readings, group: (minute: number) => boolean = () => true) {
  const sent: { minute: number; text: string; arrived: boolean }[] = [];
  let faults: Fault[] = [];
  for (let half = 0; half <= minutes * 2; half++) {
    const now = at(half / 2);
    const readings = see(half / 2);
    faults = follow(faults, readings, now);
    const news = due(faults, readings, now);
    if (!news.length) continue;
    const arrived = group(half / 2);
    sent.push({ minute: half / 2, text: faultText(news, origin), arrived });
    faults = answered(faults, news, arrived, now);
  }
  return { sent, faults };
}
const chat = (down: (minute: number) => boolean) => (minute: number) =>
  new Map([['chat', away('chat', !down(minute))]]);
const quiet: Numbers = {
  queue: { waiting: 0, oldest: 0, failed: 0, external: 0, online: 0, corrections: 0, unknown: 0, escalations: 0 },
  screening: { total: 0, timeout: 0, error: 0, indeterminate: 0, budget: 0, blocked: 0, keywordOnly: 0, other: 0 },
  steps: [],
  answers: 0
};
const step = (failures: number, more: Partial<StepHealth> = {}): StepHealth => ({
  step: 'generation',
  service: 'aliyun',
  failures,
  fault: failures ? 'timeout' : null,
  since: failures ? new Date(at(-2)).toISOString() : null,
  at: new Date(start).toISOString(),
  ...more
});

describe('412 · 什么时候通知', () => {
  it('412.1 · 停了 5 分钟以内通知一次；重启一下不通知', () => {
    const { sent } = run(
      30,
      chat(minute => minute >= 1)
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]!.minute).toBeLessThanOrEqual(6);
    expect(sent[0]!.text).toBe(
      'Momo 故障通知\n- 聊天服务：停了，或者没有就绪。从 2026/12/31 10:01:00 开始\n在服务器上看：./momo.sh status'
    );
    expect(
      run(
        30,
        chat(minute => minute >= 1 && minute < 3)
      ).sent
    ).toEqual([]);
  });
  it('412.2 · 2 小时里每小时最多提醒一次，恢复时写明停了多久', () => {
    const { sent, faults } = run(
      150,
      chat(minute => minute >= 0 && minute < 125)
    );
    expect(sent.map(({ text }) => text.split('\n')[0])).toEqual([
      'Momo 故障通知',
      'Momo 故障提醒，还没有恢复',
      'Momo 故障提醒，还没有恢复',
      'Momo 恢复通知'
    ]);
    for (const [index, { minute }] of sent.slice(1, 3).entries())
      expect(minute - sent[index]!.minute).toBeGreaterThanOrEqual(60);
    expect(sent.at(-1)!.text).toContain('聊天服务：恢复了，停了 2 小时 5 分钟。从 2026/12/31 10:00:00 开始');
    expect(faults).toEqual([]);
  });
  it('412.2 · 时好时坏算同一次故障', () => {
    const { sent } = run(
      50,
      chat(minute => minute % 5 < 3 || minute < 5)
    );
    expect(sent).toHaveLength(1);
  });
  it('412.6 · 群地址坏了的时候不刷屏，好了以后补发一次', () => {
    const { sent } = run(
      40,
      chat(minute => minute >= 0),
      minute => minute >= 20
    );
    expect(sent.filter(({ arrived }) => arrived)).toHaveLength(1);
    expect(sent.filter(({ arrived }) => !arrived).length).toBeLessThanOrEqual(4);
    // Over by the time the address works: one message about all of it.
    const late = run(
      60,
      chat(minute => minute < 10),
      minute => minute >= 20
    ).sent.filter(({ arrived }) => arrived);
    expect(late.map(({ text }) => text.split('\n')[1])).toEqual([
      '- 聊天服务：恢复了，停了 10 分钟。从 2026/12/31 10:00:00 开始'
    ]);
  });
  it('一条消息说完同时坏掉的几项，不知道的事不当成恢复', () => {
    const both = new Map([
      ['chat', away('chat', false)],
      ['worker', away('worker', false)]
    ]);
    const { sent, faults } = run(70, minute => (minute < 5 ? both : new Map()));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toMatch(/聊天服务[^]*后台任务/);
    expect(faults).toHaveLength(2);
  });
});

describe('412 · 从数字看出故障', () => {
  const found = (numbers: Partial<Numbers>, now = start) => numberReadings({ ...quiet, ...numbers }, now);
  it('412.4 · 连着失败才算，写明环节和类型', () => {
    expect(found({ steps: [step(1)] }).has('step_generation')).toBe(false);
    expect(found({ steps: [step(2)] }).has('step_generation')).toBe(false);
    expect(found({ steps: [step(0)] }).get('step_generation')).toBe('fine');
    const readings = found({ steps: [step(3), step(5, { step: 'speech', service: 'minimax', fault: 'error' })] });
    const text = faultText(follow([], readings, start), origin);
    expect(text).toContain('生成回复：连续失败（超时）。从');
    expect(text).toContain('朗读：连续失败（对方返回错误，先看密钥和余额）。从');
    expect(text).toContain('后台：https://admin.example.com/admin/status');
    // Nobody has tried for twenty minutes. That is neither a fault nor a recovery.
    expect(found({ steps: [step(3)] }, at(20)).has('step_generation')).toBe(false);
  });
  it('412.4 · 输入检查用的是状态页的同一套限值，没人聊天不算恢复', () => {
    const screening = { ...quiet.screening, total: 3, error: 3 };
    expect(found({ screening }).get('screen_errors')).toMatchObject({ says: '15 分钟里有 3 次出错，0 次被对方拦截' });
    expect(found({ screening: { ...screening, error: 1 } }).get('screen_errors')).toBe('fine');
    expect(found({}).has('screen_errors')).toBe(false);
  });
  it('412.5 · 删除和申诉只写条数和后台链接', () => {
    const text = faultText(follow([], found({ queue: { ...quiet.queue, online: 2 }, answers: 3 }), start), origin);
    expect(text).toContain('删除请求：有 2 条超过 24 小时还没有清完');
    expect(text).toContain('投诉和申诉：有 3 条离答复期限不到 1 天，或者已经过期');
    expect(text).toContain('/admin/status');
    expect(text).toContain('/admin/complaints');
  });
  it('412.3 · 备份的三种问题分开写，没开每日备份就不管', () => {
    const now = at(0);
    const last = now / 1000 - 3600;
    const seen = (more: object) => [...backupReadings({ daily: true, last, problem: null, since: null, ...more }, now)];
    const bad = (more: object) => seen(more).flatMap(([item, reading]) => (typeof reading === 'object' ? [item] : []));
    expect(bad({})).toEqual([]);
    expect(bad({ problem: 'failed', since: last })).toEqual(['backup_failed']);
    expect(bad({ problem: 'offsite', since: last })).toEqual(['backup_offsite']);
    expect(bad({ last: now / 1000 - 36 * 3600 + 60 })).toEqual([]);
    expect(bad({ last: now / 1000 - 36 * 3600 })).toEqual(['backup_stale']);
    expect(seen({ daily: false, problem: 'failed' }).every(([, reading]) => reading === 'off')).toBe(true);
  });
});
