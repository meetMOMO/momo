import { expect, test, vi } from 'vitest';
import { when } from '../src/index.ts';

// The list of conversations is drawn again with each letter somebody types (MOMO-US-001): with 200 of them that was slow.
test('001 · 会话的时间用同一个格式化工具写，跨年带年份，换了时区照样对', () => {
  const zone = process.env.TZ;
  const made = vi.spyOn(Intl, 'DateTimeFormat');
  vi.useFakeTimers({ now: new Date('2027-01-01T12:00:00Z') });
  try {
    process.env.TZ = 'Asia/Shanghai';
    const times = Array.from({ length: 200 }, (_, i) => new Date(Date.UTC(2027, 0, 1, 1) - i * 86400e3).toISOString());
    const said = times.map(time => when('zh-CN', time));
    expect(said.slice(0, 2)).toEqual(['1/1 09:00', '2026/12/31 09:00']);
    expect(made.mock.calls.length).toBeLessThanOrEqual(2);
    process.env.TZ = 'Europe/Berlin';
    expect(when('zh-CN', times[0]!)).toBe('1/1 02:00');
    expect(when('en', times[1]!)).toBe('12/31/2026, 02:00 AM');
  } finally {
    vi.useRealTimers();
    made.mockRestore();
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});

test('001 · 时间读不懂时照样有字，不会让整页打不开', () => {
  for (const time of ['', 'x', undefined as unknown as string]) expect(when('zh-CN', time)).toBe('Invalid Date');
});
