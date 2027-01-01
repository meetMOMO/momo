import { expect, test } from 'vitest';
import { filedText, untold, type Filed } from '../src/complaints.js';

const start = Date.parse('2027-01-01T02:00:00Z');
const at = (minutes: number) => start + minutes * 60_000;
const iso = (minutes: number) => new Date(at(minutes)).toISOString();
const row = (id: string, came: number, more: Partial<Filed> = {}): Filed => ({
  id,
  kind: 'complaint',
  created_at: iso(came),
  due_at: iso(came + 7 * 1440),
  told_at: null,
  failed_at: null,
  heard_at: null,
  ...more
});
const ids = (filed: Filed[], minute: number) => untold(filed, at(minute)).map(({ id }) => id);

test('505.6 · 第一条等满 3 分钟才发，这段时间来的几条合成一条；说过的不再说', () => {
  expect(ids([], 60)).toEqual([]);
  const filed = [row('a', 0), row('b', 2)];
  expect(ids(filed, 2.9)).toEqual([]);
  expect(ids(filed, 3)).toEqual(['a', 'b']);
  const told = filed.map(each => ({ ...each, told_at: iso(3) }));
  expect(ids(told, 60 * 24)).toEqual([]);
  // One that comes later has its own three minutes.
  expect(ids([...told, row('c', 4)], 6.5)).toEqual([]);
  expect(ids([...told, row('c', 4)], 7)).toEqual(['c']);
});

test('505.6 · 同一个人撤回以后再对回复申诉，离上次通知满一小时才再说，别人的照常', () => {
  const again = row('a', 5, { kind: 'appeal', heard_at: iso(3) });
  expect(ids([again], 62.9)).toEqual([]);
  expect(ids([again], 63)).toEqual(['a']);
  expect(ids([again, row('b', 6)], 9)).toEqual(['b']);
});

test('505.6 · 没有送到的隔 5 分钟再发，后来的跟着一起发', () => {
  const filed = [row('a', 0, { failed_at: iso(3) }), row('b', 4)];
  expect(ids(filed, 7.9)).toEqual([]);
  expect(ids(filed, 8)).toEqual(['a', 'b']);
});

test('505.6 · 只写类型、条数、最早的期限和后台链接', () => {
  const age = { kind: 'appeal', due_at: iso(3 * 1440) } as const;
  const fresh = [row('a', 0), row('b', 1, age), row('c', 2, { kind: 'appeal' })];
  expect(filedText(fresh, 5, 'https://admin.example.com')).toBe(
    [
      'Momo 值班通知：有新的投诉或申诉',
      '新收到：投诉 1 条，申诉 2 条',
      '等答复：一共 5 条',
      '最早的答复期限：2027/1/4 10:00:00',
      '后台：https://admin.example.com/admin/complaints'
    ].join('\n')
  );
  expect(filedText(fresh.slice(1, 2), 1)).toBe(
    'Momo 值班通知：有新的投诉或申诉\n新收到：申诉 1 条\n等答复：一共 1 条\n答复期限：2027/1/4 10:00:00'
  );
});
