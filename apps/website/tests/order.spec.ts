import { expect, test } from 'vitest';
import {
  editions,
  emptyOrder,
  firstWords,
  natures,
  photoProblem,
  screens,
  shownAs,
  summary
} from '../src/custom/order.ts';
import { looks } from '../src/home/looks.ts';

test('清单只写所选版本用得上的内容', () => {
  const rows = (change: object) => summary({ ...emptyOrder, ...change }, {}).map(([name]) => name);
  expect(rows({ edition: 'figure' })).toEqual(['形象', '照片', '版本']);
  expect(rows({ edition: 'voice' })).toEqual(['形象', '照片', '版本', '性格', '怎么叫你']);
  expect(rows({ edition: 'live', notes: '白手套' })).toEqual([
    '形象',
    '照片',
    '版本',
    '屏幕',
    '性格',
    '怎么叫你',
    '补充'
  ]);
});
test('知道怎么叫你以后，第一句话带上称呼', () => {
  expect(firstWords(emptyOrder)).toBe(natures[1].sample);
  expect(firstWords({ ...emptyOrder, nature: 'soft', callMe: '老板' })).toBe(`老板，${natures[0].sample}`);
});
test('照片的格式和大小', () => {
  expect(photoProblem({ type: 'image/png', size: 1000 })).toBeUndefined();
  expect(photoProblem({ type: 'image/heic', size: 1000 })).toMatch('JPG');
  expect(photoProblem({ type: 'image/png', size: 11 * 1024 * 1024 })).toMatch('10 MB');
});
test('每种选择和每套衣服都有图片', async () => {
  const { existsSync } = await import('node:fs');
  const file = (name: string) => new URL(`../src/assets/${name}.webp`, import.meta.url);
  const names = [
    ...editions.flatMap(({ id: edition }) =>
      screens.map(({ id: screen }) => shownAs({ ...emptyOrder, edition, screen }))
    ),
    ...looks.map(({ id }) => `looks/${id}`)
  ];
  expect(names.filter(name => !existsSync(file(name)))).toEqual([]);
  expect(looks).toHaveLength(20);
});
