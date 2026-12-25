import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { protection } from '@meetmomo/momo-contract';
import { protectionCopy } from '../src/protection-copy.ts';
import { ProtectionNotice, RestReminder, StoppedNotice, fill } from '../src/protection-notice.tsx';
import { check, touch, type RestRecord } from '../src/rest-reminder.ts';

// MOMO-US-013 · wording and the rest-reminder rule. The reminder clock is checked here with plain timestamps; the
// page wiring (banner appears, draft survives, timer restarts) is in browser/protection.spec.ts.
const languages = ['zh-CN', 'en'] as const;
const minute = 60_000;
const hour = 60 * minute;
const strings = (value: unknown): string[] =>
  typeof value === 'string' ? [value] : Object.values(value as object).flatMap(strings);
const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
const shape = (value: unknown): unknown =>
  typeof value === 'string'
    ? placeholders(value)
    : Object.fromEntries(Object.entries(value as object).map(([key, inner]) => [key, shape(inner)]));

test('AC1 AC5 · both languages carry the same fields, the same placeholders and no empty text', () => {
  expect(shape(protectionCopy.en)).toEqual(shape(protectionCopy['zh-CN']));
  for (const language of languages)
    for (const text of strings(protectionCopy[language])) expect(text.trim()).not.toBe('');
});

test('AC1 · the standing notice says AI, not a person, no human on duty, and has one button to the panel', () => {
  expect(protectionCopy['zh-CN'].notice).toMatch(/AI/);
  expect(protectionCopy['zh-CN'].notice).toMatch(/不是真人/);
  expect(protectionCopy['zh-CN'].notice).toMatch(/没有人工值守/);
  expect(protectionCopy.en.notice).toMatch(/AI/);
  expect(protectionCopy.en.notice).toMatch(/not a person/);
  expect(protectionCopy.en.notice).toMatch(/No human is monitoring/);
  for (const language of languages) {
    const html = renderToStaticMarkup(
      createElement(ProtectionNotice, { language, text: protectionCopy[language].notice, open: () => {} })
    );
    expect(html).toContain(protectionCopy[language].notice);
    expect(html).toContain(protectionCopy[language].entry.replace('&', '&amp;'));
    expect((html.match(/<button/g) ?? []).length).toBe(1);
  }
});

test('AC3 · the reminder names the hours, offers a way on, and says the draft is still there', () => {
  for (const language of languages) {
    const html = renderToStaticMarkup(createElement(RestReminder, { language, hours: 4, dismiss: () => {} }));
    expect(html).toContain('role="status"');
    expect(html).toContain(fill(protectionCopy[language].rest.text, { hours: 4 }));
    expect(html).not.toMatch(/\{\w+\}/);
    expect(html).toContain(protectionCopy[language].rest.dismiss);
  }
  expect(protectionCopy['zh-CN'].rest.text).toMatch(/草稿/);
  expect(protectionCopy.en.rest.text).toMatch(/draft/);
});

test('AC6, 510.5 · while the replies are stopped the page says why, what still works and how to appeal', () => {
  for (const language of languages) {
    const copy = protectionCopy[language].stopped;
    for (const reason of ['minor', 'suspended', 'paused'] as const) {
      const html = renderToStaticMarkup(createElement(StoppedNotice, { language, reason, appeal: () => {} }));
      expect(html).toContain('role="status"');
      expect(html).toContain(copy[reason]);
      // Nobody decides about one user when everybody waits.
      expect(html.includes(copy.appeal)).toBe(reason !== 'paused');
    }
  }
  const { stopped } = protectionCopy['zh-CN'];
  expect(stopped.minor).toMatch(/未满 18 岁.*停止.*导出和删除/);
  expect(stopped.suspended).toMatch(/已停用.*导出、删除和申诉/);
  expect(stopped.paused).toMatch(/暂时停止.*导出、删除和投诉.*紧急服务/);
  expect(protectionCopy.en.stopped.minor).toMatch(/under 18.*no new replies.*export and delete/);
});

test('AC5 · the panel promises no more than the parameters, and says plainly when nobody is on duty', () => {
  expect(protectionCopy['zh-CN'].panel.localNote).toMatch(/没有人值守/);
  expect(protectionCopy.en.panel.localNote).toMatch(/nobody is on duty/);
  expect(fill(protectionCopy['zh-CN'].panel.due, { days: protection.complaintResponseDays, date: 'D' })).toBe(
    `处理时限：${protection.complaintResponseDays} 天内（D 前）。请记下编号。`
  );
  expect(fill(protectionCopy.en.panel.errors.limited, { limit: protection.complaintDailyLimit })).toContain(
    String(protection.complaintDailyLimit)
  );
});

// A user who touches the page every `step` minutes for `total` minutes, with a timer looking after each touch.
function session(user: string, start: number, total: number, step: number) {
  let record: RestRecord | undefined;
  const reminders: number[] = [];
  for (let t = 0; t <= total * minute; t += step * minute) {
    record = touch(record, user, start + t);
    const seen = check(record, user, start + t);
    record = seen.record;
    if (seen.hours !== undefined) reminders.push(seen.hours);
  }
  return { record, reminders };
}

test('AC3 · continuous use is reminded once at 2 hours and once more at 4, never in between', () => {
  const { reminders } = session('u', 0, 5 * 60, 10);
  expect(reminders).toEqual([2, 4]);
  expect(protection.restIntervalMinutes).toBe(120);
});

test('AC3 · before the 2 hours are up there is no reminder, and the first one comes at the boundary', () => {
  expect(session('u', 0, 119, 1).reminders).toEqual([]);
  expect(session('u', 0, 120, 1).reminders).toEqual([2]);
});

test('AC3 · a short pause does not restart the timer, a long one does', () => {
  // 100 minutes of use, then 25 minutes away (inside the gap): still one stretch, and the 2-hour mark has passed.
  let record = session('u', 0, 100, 10).record;
  record = touch(record, 'u', 125 * minute);
  expect(record.start).toBe(0);
  expect(check(record, 'u', 125 * minute).hours).toBe(2);
  // 100 minutes of use, then 45 minutes away: the stretch ended, and this is a new one.
  record = session('u', 0, 100, 10).record;
  record = touch(record, 'u', 145 * minute);
  expect(record.start).toBe(145 * minute);
  expect(check(record, 'u', 145 * minute).hours).toBeUndefined();
  // Used continuously from the return, the next reminder is 2 hours after the return, not after the first start.
  const resumed = session('u', 145 * minute, 125, 10);
  expect(resumed.reminders).toEqual([2]);
  expect(session('u', 145 * minute, 119, 1).reminders).toEqual([]);
  expect(protection.restGapMinutes).toBe(30);
});

test('AC3 · nobody is reminded while away, and a reminder missed while away is not made up on return', () => {
  const away = session('u', 0, 100, 10).record;
  // Gone since minute 100: at minute 120 that is 20 minutes, still inside the gap, so the mark is announced.
  expect(check(away, 'u', 120 * minute).hours).toBe(2);
  // Gone for three hours: the timer looks and says nothing.
  expect(check(away, 'u', 280 * minute)).toEqual({ record: away });
  // Back at minute 280: a new stretch, reminded 2 hours after the return and not at once.
  const back = touch(away, 'u', 280 * minute);
  expect(check(back, 'u', 280 * minute).hours).toBeUndefined();
  expect(session('u', 280 * minute, 125, 10).reminders).toEqual([2]);
});

test('AC3 · a reminder is announced once per boundary even when the timer looks again', () => {
  let record = touch(undefined, 'u', 0);
  for (let t = 10; t <= 120; t += 10) record = touch(record, 'u', t * minute);
  const first = check(record, 'u', 120 * minute);
  expect(first.hours).toBe(2);
  expect(check(first.record, 'u', 121 * minute).hours).toBeUndefined();
  expect(first.record!.next).toBe(4 * hour);
});

test('AC3 · another account or a clock that went backwards starts a new stretch', () => {
  const before = touch(undefined, 'a', 1000 * minute);
  expect(touch(before, 'b', 1001 * minute)).toEqual({
    user: 'b',
    start: 1001 * minute,
    last: 1001 * minute,
    next: 1001 * minute + 2 * hour
  });
  expect(touch(before, 'a', 900 * minute).start).toBe(900 * minute);
  expect(check(before, 'b', 1002 * minute)).toEqual({ record: before });
});
