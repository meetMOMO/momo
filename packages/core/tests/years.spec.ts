import { expect, test } from 'vitest';
import { cityDate, corrections, pastDay, proposals } from '../dist/index.js';

const at = (date: string) => new Date(`${date}T12:00:00+08:00`);
const moves = (input: string, today: string) => corrections(input, at(today), 'Asia/Shanghai');
const moved = (date: string) => [{ kind: 'dated', value: '杭州', date, declaration: true }];

test.each([
  ['去年5月1日我住在哪', '2027-05-01'],
  ['去年我5月1日住在哪', '2027-05-01'],
  ['去年的 5 月 1 日我住在哪', '2027-05-01'],
  ['去年五月一号我住在哪', '2027-05-01'],
  ['去年十二月二十五日我住在哪', '2027-12-25'],
  ['前年5月1日我住在哪', '2026-05-01'],
  ['大前年5月1日我住在哪', '2025-05-01'],
  ['今年5月1日我住在哪', '2028-05-01'],
  ['5月1日我住在哪', '2028-05-01'],
  ['2026年12月25日我住在哪', '2026-12-25'],
  ['12月25日我住在哪', '2027-12-25'],
  ['7月1日那天我住在哪来着', '2027-07-01'],
  ['7月1日我住在哪', '2028-07-01'],
  ['今年12月25日我住在哪', '2028-12-25'],
  ['明年5月1日我会住在哪', '2029-05-01'],
  ['12月25日我要住在哪', '2028-12-25'],
  ['昨天我住在哪', '2028-06-09'],
  ['明天我住在哪', '2028-06-11'],
  ['去年国庆我住在哪', undefined],
  ['去年十月我住在哪', undefined]
])('105.9 · 问某一天住在哪，按说的那一年 · %s', (input, date) => {
  expect(pastDay(input, '2028-06-10')).toBe(date);
});

test('105.9 · 一月里说的十二月是上个月，没说年份时不把计划往回推', () => {
  expect(pastDay('12月25日我住在哪', '2028-01-03')).toBe('2027-12-25');
  expect(pastDay('1月2日我住在哪', '2028-01-03')).toBe('2028-01-02');
  expect(cityDate('12月25日我住在哪', '2028-01-03')).toBe('2028-12-25');
  expect(moves('我12月28日搬到杭州了', '2028-01-03')).toEqual(moved('2027-12-28'));
  expect(moves('我12月28日刚搬到杭州', '2028-01-03')).toEqual(moved('2027-12-28'));
  expect(moves('第二次搬家其实是12月1日', '2028-01-03')).toEqual([{ kind: 'ordinal', move: 2, date: '2027-12-01' }]);
  // Still to come, or perhaps: nothing is kept as done.
  for (const [input, today] of [
    ['我12月28日搬到杭州', '2028-01-03'],
    ['我5月1日搬到杭州', '2028-06-10'],
    ['我7月1日搬到杭州', '2028-06-10'],
    ['我7月1日搬到杭州了', '2028-06-10'],
    ['我5月1日就搬到杭州了', '2028-01-03'],
    ['我明年5月1日搬到杭州', '2028-06-10'],
    ['我今年12月1日搬到杭州了', '2028-06-10']
  ] as const) {
    expect(moves(input, today), input).toEqual([]);
    expect(proposals(input, at(today)), input).toEqual([]);
  }
});

test.each([
  ['我去年5月1日搬到杭州了', moved('2027-05-01')],
  ['我去年5月1日搬到杭州的', moved('2027-05-01')],
  ['去年5月1日我搬到杭州了', moved('2027-05-01')],
  ['我前年12月1日搬到杭州了', moved('2026-12-01')],
  ['我5月1日搬到杭州了', moved('2028-05-01')],
  ['我其实是去年5月1日搬到杭州的', [{ kind: 'dated', value: '杭州', date: '2027-05-01' }]],
  ['我搬到杭州其实是去年5月1日', [{ kind: 'dated', value: '杭州', date: '2027-05-01' }]],
  ['第二次搬家其实是去年12月1日', [{ kind: 'ordinal', move: 2, date: '2027-12-01' }]]
])('105.9 · 说哪一年搬的家，就记在哪一年 · %s', (input, expected) => {
  expect(moves(input, '2028-06-10')).toEqual(expected);
});
