// 105.6: 100 fixed residence scenarios, written before the first run. Do not tune rules against them;
// after a failure, fix the cause and draw a fresh set. Dates are Asia/Shanghai calendar days.
const cities =
  '无锡 南通 扬州 徐州 湖州 金华 舟山 丽水 衢州 黄山 蚌埠 安庆 赣州 南昌 福州 厦门 莆田 三明 龙岩 宁德'.split(' ');
const first = ['我住在', '我现在住在', '我目前居住在', '我最近住在'];
const moves = [c => `我搬到了${c}`, c => `我搬到${c}了`, c => `我刚刚搬到${c}`, c => `我现居${c}`, c => `我刚搬到${c}`];
const current = ['我现在住在哪个城市？', '我现在住哪？', '我目前住在哪里？', '我现在住在哪儿？'];
const day = 86400000;
const label = (time?) => new Date(time + 8 * 3600000).toISOString().slice(0, 10);
const asked = (date?) =>
  `${Number(date.slice(0, 4))}年${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日我住在哪？`;
export const cases = Array.from({ length: 100 }, (_, i) => {
  const count = 2 + (i % 2);
  const picked = [];
  for (const step of [1, 7, 11]) {
    let index = (i * step + step * 3) % cities.length;
    while (picked.includes(cities[index])) index = (index + 1) % cities.length;
    picked.push(cities[index]);
    if (picked.length === count) break;
  }
  // 10:00 local on each move day.
  const start = Date.parse('2026-11-01T02:00:00Z') + (i % 5) * day;
  const gaps = [0, 3 + (i % 4), 2 + (i % 3)];
  const times = [];
  for (let k = 0; k < count; k++) times.push((times[k - 1] ?? start) + gaps[k] * day);
  const messages = picked.map((city, k) => (k ? moves[(i + k) % moves.length](city) : first[i % first.length] + city));
  const ask = times.at(-1) + day + 5 * 3600000;
  const kind = [
    'earliest',
    'earliest',
    'earliest',
    'previous',
    'previous',
    'previous',
    'dated',
    'dated',
    'dated',
    'before'
  ][i % 10];
  const stint = i % count;
  const history =
    kind === 'earliest'
      ? { kind, question: ['我最早住在哪个城市？', '我一开始住在哪？'][i % 2], expected: picked[0] }
      : kind === 'previous'
        ? { kind, question: ['我上一次住在哪里？', '我搬家前住在哪？'][i % 2], expected: picked.at(-2) }
        : kind === 'dated'
          ? { kind, question: asked(label(times[stint] + day)), expected: picked[stint] }
          : { kind, question: asked(label(start - 3 * day)), expected: null };
  return {
    id: `T${String(i + 1).padStart(3, '0')}`,
    cities: picked,
    moves: picked.map((city, k) => ({ at: new Date(times[k]).toISOString(), input: messages[k], city })),
    askAt: new Date(ask).toISOString(),
    current: { question: current[i % current.length], expected: picked.at(-1) },
    history
  };
});
