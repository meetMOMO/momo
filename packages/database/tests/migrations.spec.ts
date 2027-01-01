import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const folder = new URL('../drizzle/', import.meta.url);
const read = (path: string) => JSON.parse(readFileSync(new URL(path, folder), 'utf8'));
const { entries } = read('meta/_journal.json') as { entries: { idx: number; when: number; tag: string }[] };

// A server that is already running skips a migration that is older than the last one it has, and `momo.sh deploy` stops
// there (MOMO-US-402). A new database takes them all, so no other test sees it. It happens when two branches each add one
// and the second is only renamed: generate it again on top of the first.
test('402 · 数据库迁移按编号排好，后一条总比前一条晚，没有漏登记的', () => {
  expect(entries.map(entry => entry.idx)).toEqual(entries.map((_, i) => i));
  expect(entries.filter((entry, i) => i && entry.when <= entries[i - 1]!.when)).toEqual([]);
  expect(
    readdirSync(folder)
      .filter(file => file.endsWith('.sql'))
      .sort()
  ).toEqual(entries.map(entry => entry.tag + '.sql'));
  const numbers = entries.map(entry => entry.tag.slice(0, 4));
  expect(numbers).toEqual(numbers.map((_, i) => String(i).padStart(4, '0')));
});

test('402 · 每份结构快照接着前一份', () => {
  const snapshots = entries.map(entry => read(`meta/${entry.tag.slice(0, 4)}_snapshot.json`) as Record<string, string>);
  expect(snapshots.filter((snapshot, i) => i && snapshot.prevId !== snapshots[i - 1]!.id).map(s => s.id)).toEqual([]);
});
