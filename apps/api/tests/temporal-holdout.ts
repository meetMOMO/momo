// MOMO-US-105 AC7. Keep this set independent of temporal-1, product parsers and calendar utilities.
// The fixtures use January 2026 (PST, UTC+08). All instants are UTC; days near midnight are deliberate.
export const categories = ['correction', 'relative', 'timezone', 'expiry', 'unknown'] as const;
type Category = (typeof categories)[number];
type Question = { input: string; expected: string | null; date?: string };
export type Scenario = {
  id: string;
  category: Category;
  zone: string;
  turns: { input: string; at: string; zone?: string }[];
  facts: string[];
  at: string;
  current: Question;
  history: Question;
};
const cities =
  '成都 昆明 洛阳 西安 青岛 烟台 大连 太原 西宁 西昌 兰州 武汉 重庆 长沙 桂林 威海 台州 保定 泉州 济南'.split(' ');
const queries = ['我现在住在哪？', '目前我住在哪儿？', '我现在居住在哪里？', '现在我住哪个城市？'];
const shanghai = 'Asia/Shanghai';
const pacific = 'America/Los_Angeles';

export const holdout: Scenario[] = categories.flatMap((category, group) =>
  Array.from({ length: 20 }, (_, i): Scenario => {
    const id = `B${String(1 + i + group * 20).padStart(3, '0')}`;
    const at = (day: number, hour = 5) => new Date(Date.UTC(2026, 0, 1 + i + day, hour, 15)).toISOString();
    const date = (day: number) => at(day).slice(0, 10);
    const [a, b, c] = [0, 3 + group, 12 + group].map(offset => cities[(i + offset) % cities.length]!);
    const initial = { at: at(0), input: `我目前住在${a}` };
    const now = (expected: string | null) => ({ input: queries[(group + i) % queries.length]!, expected });
    const past = (offset: number, expected: string | null) => ({
      input: `${date(offset)}我住在哪里？`,
      date: date(offset),
      expected
    });
    const basic = { id, category, zone: shanghai, at: at(7) };
    switch (category) {
      case 'correction':
        return {
          ...basic,
          turns: [
            initial,
            { at: at(4), input: `我搬到了${b}` },
            { at: at(5), input: `我说错了，不是${b}，是${c}` },
            { at: at(6), input: `第一次搬家其实是${date(2)}` }
          ],
          facts: [a!, c!],
          current: now(c!),
          history: i % 2 ? past(3, c!) : past(1, a!)
        };
      case 'relative':
        return {
          ...basic,
          turns: [initial, { at: at(5, 16), input: `我${i % 2 ? '昨天' : '前天'}搬到${b}了` }],
          at: at(6),
          facts: [a!, b!],
          current: now(b!),
          history: {
            input: i % 2 ? '前天我住哪儿？' : '昨天我住在哪？',
            date: date(i % 2 ? 4 : 5),
            expected: i % 2 ? a! : b!
          }
        };
      case 'timezone': {
        // Jan 5 00:00 PST = Jan 5 16:00 CST. Jan 6 00:00 CST = Jan 5 08:00 PST.
        const from = i % 2 ? pacific : shanghai;
        return {
          ...basic,
          zone: i % 2 ? shanghai : pacific,
          turns: [initial, { at: at(5, 16), input: `昨天搬到了${b}`, zone: from }],
          facts: [a!, b!],
          current: now(b!),
          history: i % 3 === 0 ? past(3, a!) : i % 3 === 1 ? past(4, 'clarify') : past(5, b!)
        };
      }
      case 'expiry': {
        const activity = i % 2 ? '找房' : '求职';
        const value = '正在' + activity;
        const when = 1 + i;
        return {
          ...basic,
          at: at(30 + i),
          turns: [{ at: at(0), input: '我最近在' + activity }],
          facts: [value],
          current: { input: '我现在还在' + activity + '吗？', expected: null },
          history: { input: date(when) + '我在' + activity + '吗？', date: date(when), expected: value }
        };
      }
      case 'unknown':
        return {
          ...basic,
          turns: [i % 2 ? initial : { at: at(0), input: `我打算明天搬到${b}` }],
          facts: i % 2 ? [a!] : [],
          current: now(i % 2 ? a! : null),
          history: past(-1 - (i % 4), null)
        };
    }
  })
);
