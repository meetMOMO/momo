import { describe, expect, it } from 'vitest';
import type { StepHealth } from '@meetmomo/momo-database';
import {
  certificateReading,
  answered,
  away,
  backupReadings,
  diskReading,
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
const chat = (down: (minute: number) => boolean) => (minute: number) => new Map([['chat', away(!down(minute))]]);
const quiet: Numbers = {
  queue: { waiting: 0, oldest: 0, failed: 0, external: 0, online: 0, corrections: 0, unknown: 0, escalations: 0 },
  screening: {
    total: 0,
    timeout: 0,
    error: 0,
    indeterminate: 0,
    budget: 0,
    blocked: 0,
    keywordOnly: 0,
    other: 0,
    failing: 0
  },
  steps: [],
  regions: 1,
  overdue: false,
  unanswered: { waiting: 0, oldest: 0, lost: 0, lostOldest: 0 },
  answers: 0
};
const step = (failures: number, more: Partial<StepHealth> = {}): StepHealth => ({
  step: 'generation',
  service: 'aliyun',
  region: 'CN',
  closed: false,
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
  it('412.1 · 一直停停开开也算停了，从第一次停的时候算起；偶尔断一下不通知', () => {
    const { sent } = run(
      60,
      chat(minute => minute % 3 < 2.5)
    );
    expect(sent.map(({ text }) => text.split('\n')[0])).toEqual(['Momo 故障通知']);
    expect(sent[0]!.minute).toBeLessThanOrEqual(5);
    expect(sent[0]!.text).toContain('从 2026/12/31 10:00:00 开始');
    // Two looks that went wrong within minutes, and a restart every ten minutes.
    for (const down of [(minute: number) => minute === 0 || minute === 3, (minute: number) => minute % 10 < 2])
      expect(run(59, chat(down))).toEqual({ sent: [], faults: [] });
  });
  it('排队的任务清空过一次就重新算，聊得多的时候一阵一阵地排队不通知', () => {
    const queue = (busy: (minute: number) => boolean) => (minute: number) =>
      numberReadings({ ...quiet, queue: { ...quiet.queue, waiting: busy(minute) ? 6 : 0, oldest: 5 } }, at(minute));
    expect(
      run(
        120,
        queue(minute => minute % 2 < 1.5)
      ).sent
    ).toEqual([]);
    const { sent } = run(
      20,
      queue(() => true)
    );
    expect(sent.map(({ minute }) => minute)).toEqual([15]);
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
      ['chat', away(false)],
      ['worker', away(false)]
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
  it('412.4 · 两家朗读里坏的那一家没人再用，另一家好着，不算恢复；换掉一天以后才算', () => {
    const speech = (service: string, failures: number, minute: number) =>
      step(failures, { step: 'speech', service, at: new Date(at(minute)).toISOString() });
    const later = (now: number, ...steps: StepHealth[]) => found({ steps }, at(now)).get('step_speech');
    expect(later(21, speech('aliyun', 3, 5), speech('minimax', 0, 20))).toBeUndefined();
    expect(later(21, speech('aliyun', 0, 20), speech('minimax', 0, 18))).toBe('fine');
    // Once is not broken.
    expect(later(21, speech('aliyun', 1, 5), speech('minimax', 0, 20))).toBe('fine');
    expect(later(1500, speech('aliyun', 3, 5), speech('minimax', 0, 1499))).toBe('fine');
    expect(later(1500, speech('aliyun', 3, 5), speech('minimax', 0, 1))).toBeUndefined();
  });
  it('412.4、414 · 有几个区域时写明是哪几个，一个区域好着不算别的区域恢复；只有一个区域时不写', () => {
    const steps = [
      step(5, { region: 'SG', fault: 'error' }),
      step(4, { region: 'CN' }),
      step(0, { region: 'JP', at: new Date(at(1)).toISOString() })
    ];
    expect(found({ steps, regions: 3 }).get('step_generation')).toMatchObject({
      says: '连续失败（对方返回错误，先看密钥和余额；超时），区域：CN、SG'
    });
    expect(found({ steps: steps.slice(1), regions: 3 }).get('step_generation')).toMatchObject({
      says: '连续失败（超时），区域：CN'
    });
    expect(found({ steps: steps.slice(1) }).get('step_generation')).toMatchObject({ says: '连续失败（超时）' });
    // The region of the server was never set, or the version before this wrote the row.
    for (const [region, says] of [
      ['unknown', '连续失败（超时），区域：服务器自己的'],
      ['', '连续失败（超时）']
    ])
      expect(found({ steps: [step(3, { region })], regions: 2 }).get('step_generation')).toMatchObject({ says });
    // Twenty minutes later the region that works is no news about the others.
    const now = new Date(at(20)).toISOString();
    const later = [...steps.slice(0, 2), step(0, { region: 'JP', at: now })];
    expect(found({ steps: later, regions: 3 }, at(20)).has('step_generation')).toBe(false);
    // The database keeps 200 characters of it.
    const faults = ['unreachable', 'timeout', 'indeterminate', 'error'] as const;
    const many = Array.from({ length: 26 }, (_, i) =>
      step(3, { region: `A${String.fromCharCode(65 + i)}`, fault: faults[i % 4], closed: i === 4 })
    );
    const { says } = found({ steps: many, regions: 26 }).get('step_generation') as { says: string };
    expect(says.length).toBeLessThanOrEqual(200);
  });
  it('412.2、414 · 一个区域坏了没人再试，后来另一个也坏了：写明这个区域自己从什么时候开始，恢复要等都好了', () => {
    // Nobody in SG tries again after minute 4 until minute 420. CN breaks at minute 300 for ten minutes.
    const row = (region: string, failures: number, since: number, last: number, fault: StepHealth['fault']) =>
      step(failures, {
        region,
        fault: failures ? fault : null,
        since: failures ? new Date(at(since)).toISOString() : null,
        at: new Date(at(last)).toISOString()
      });
    const { sent } = run(430, minute => {
      const sg = minute < 420 ? row('SG', 5, 0, Math.min(minute, 4), 'error') : row('SG', 0, 0, minute, null);
      const broken = minute >= 300 && minute < 310;
      return found({ steps: [sg, row('CN', broken ? 4 : 0, 300, minute, 'timeout')], regions: 2 }, at(minute));
    });
    expect(sent.map(({ text }) => text.split('\n').slice(0, 2))).toEqual([
      ['Momo 故障通知', '- 生成回复：连续失败（对方返回错误，先看密钥和余额），区域：SG。从 2026/12/31 10:00:00 开始'],
      [
        'Momo 故障提醒，还没有恢复',
        '- 生成回复：连续失败（超时），区域：CN。从 2026/12/31 15:00:00 开始，这一项最早从 2026/12/31 10:00:00 开始'
      ],
      ['Momo 恢复通知', '- 生成回复：恢复了，持续了 7 小时。从 2026/12/31 10:00:00 开始']
    ]);
  });
  it('412.4 · 我们自己的模型各个区域的失败加在一起算，别家的各算各的', () => {
    const own = (region: string, failures: number, minute = 0) =>
      step(failures, { region, service: 'own', at: new Date(at(minute)).toISOString() });
    const says = '连续失败（超时），区域：CN、JP';
    expect(found({ steps: [own('CN', 1), own('JP', 1)], regions: 2 }).has('step_generation')).toBe(false);
    expect(found({ steps: [own('CN', 2), own('JP', 1)], regions: 2 }).get('step_generation')).toMatchObject({ says });
    // The last of them counts, whichever region it was in.
    expect(found({ steps: [own('CN', 2), own('JP', 1, 20)], regions: 2 }, at(20)).get('step_generation')).toMatchObject(
      { says }
    );
    for (const other of [step(1, { region: 'JP' }), own('JP', 0), step(1, { step: 'review', service: 'own' })])
      expect(found({ steps: [own('CN', 2), other], regions: 2 }).has('step_generation')).toBe(false);
  });
  it('412.4 · 根本没有发出去的写明是密钥或者域名', () => {
    const steps = [step(3, { fault: 'error', closed: true })];
    expect(found({ steps }).get('step_generation')).toMatchObject({
      says: '连续失败（密钥解不开，或者域名不再允许）'
    });
  });
  it('412.4、511 · 有意停用的环节没有记录了，已经通知过的故障就不再提', () => {
    const open = follow([], found({ steps: [step(3)] }), start);
    expect(open).toHaveLength(1);
    expect(follow(answered(open, due(open, found({}), at(4)), true, at(4)), found({}), at(5))).toEqual([]);
  });
  it('412.9 · 消息等了两分钟还没有回复才算，写明几条、最久多久、去哪里看原因', () => {
    const waiting = (oldest: number, waiting = 1, lost = 0, lostOldest = 0) =>
      found({ unanswered: { waiting, oldest, lost, lostOldest } }).get('unanswered');
    expect(found({}).get('unanswered')).toBe('fine');
    expect(waiting(119.9, 30)).toBe('fine');
    expect(waiting(120)).toEqual({ says: '有 1 条，最久的等了 2 分钟，用 ./momo.sh logs api 看原因', since: at(-2) });
    expect(waiting(93_700, 4)).toMatchObject({ says: expect.stringContaining('有 4 条，最久的等了 1 天 2 小时，') });
    // One that an error ended counts at once, whoever else has just begun to wait.
    expect(waiting(5, 1, 2, 300)).toEqual({
      says: '有 2 条出错以后没能回复，用 ./momo.sh logs api 看原因',
      since: at(-5)
    });
    expect(waiting(180, 3, 1, 136)).toMatchObject({
      says: expect.stringMatching(/^有 3 条，最久的等了 3 分钟，有 1 条出错以后没能回复，/),
      since: at(-3)
    });
    // The database keeps whole milliseconds and refuses anything else.
    const [fault] = follow(
      [],
      found({ unanswered: { waiting: 1, oldest: 130.123456, lost: 0, lostOldest: 0 } }),
      start
    );
    expect([fault!.since, fault!.calm].every(Number.isInteger)).toBe(true);
  });
  it('412.9 · 一条消息没人答，等满三分钟就通知，答完以后写恢复；大家轮着等一小会儿不通知', () => {
    const since = (from: number, to: number) => (minute: number) =>
      found(
        minute >= from && minute < to ? { unanswered: { ...none, waiting: 1, oldest: (minute - from) * 60 } } : {},
        at(minute)
      );
    const none = quiet.unanswered;
    // From when the person wrote until there was an answer, whatever was noticed when.
    const from = '从 2026/12/31 10:01:00 开始';
    expect(run(60, since(1, 20)).sent.map(({ minute, text }) => [minute, ...text.split('\n').slice(0, 2)])).toEqual([
      [4, 'Momo 故障通知', `- 等回复的消息：有 1 条，最久的等了 3 分钟，用 ./momo.sh logs api 看原因。${from}`],
      [23, 'Momo 恢复通知', `- 等回复的消息：恢复了，持续了 19 分钟。${from}`]
    ]);
    // Somebody always waits, and nobody for long.
    expect(
      run(60, minute => found({ unanswered: { ...none, waiting: 3, oldest: (minute % 2) * 60 } }, at(minute))).sent
    ).toEqual([]);
    // The server was off for an hour. What waited since then is answered in the first minute, and if not, it rings.
    expect(run(20, since(-60, 0.5)).sent).toEqual([]);
    expect(run(20, since(-60, 9)).sent.map(({ minute }) => minute)).toEqual([1, 12]);
  });
  it('412.9 · 付费的模型答过以后才出错，消息两分多钟就结束，值班群照样收到，后来有人答了才算恢复', () => {
    const { sent } = run(40, minute => {
      const waited = minute * 60;
      if (minute >= 10) return found({}, at(minute));
      const unanswered =
        waited < 136
          ? { waiting: 1, oldest: waited, lost: 0, lostOldest: 0 }
          : { waiting: 0, oldest: 0, lost: 1, lostOldest: waited };
      return found({ unanswered }, at(minute));
    });
    expect(sent.map(({ minute, text }) => [minute, text.split('\n')[1]])).toEqual([
      [3, '- 等回复的消息：有 1 条出错以后没能回复，用 ./momo.sh logs api 看原因。从 2026/12/31 10:00:00 开始'],
      [13, '- 等回复的消息：恢复了，持续了 10 分钟。从 2026/12/31 10:00:00 开始']
    ]);
  });
  it('412 · 过期的内容没有清掉，写明去哪里看原因；清掉了就好', () => {
    expect(found({}).get('retention')).toBe('fine');
    const text = faultText(follow([], found({ overdue: true }), start), origin);
    expect(text).toContain('到期清理：有内容过期超过 1 小时还没有清掉，用 ./momo.sh logs worker 看原因');
    expect(text).toContain('/admin/status');
  });
  it('412.4 · 人少的时候输入检查次次超时也算，不用凑够 20 次；偶尔超时不算', () => {
    const checks = (total: number, timeout: number, failing: number) =>
      found({ screening: { ...quiet.screening, total, timeout, failing } }).get('screen_timeouts');
    expect(checks(3, 3, 3)).toEqual({ says: '15 分钟里有 3 次超时' });
    expect(checks(8, 5, 3)).toEqual({ says: '15 分钟里有 5 次超时' });
    expect(checks(2, 2, 2)).toBeUndefined();
    expect(checks(8, 3, 0)).toBe('fine');
    expect(checks(60, 1, 1)).toBeUndefined();
    expect(checks(40, 2, 0)).toEqual({ says: '15 分钟里有 2 次超时' });
  });
  it('412.4 · 输入检查坏了以后没人再聊，旧的失败过了 15 分钟也不算恢复，检查成功一次才算', () => {
    // One went well between the failures, and it drops out of the window after the first of them.
    const checks = [
      { minute: 0, ok: false },
      { minute: 1, ok: true },
      { minute: 2, ok: false },
      { minute: 3, ok: false },
      { minute: 40, ok: true }
    ];
    const { sent } = run(60, minute => {
      const seen = checks.filter(check => check.minute <= minute && check.minute > minute - 15);
      const error = seen.filter(({ ok }) => !ok).length;
      const failing = seen.length - 1 - seen.findLastIndex(({ ok }) => ok);
      return numberReadings(
        { ...quiet, screening: { ...quiet.screening, total: seen.length, error, failing } },
        at(minute)
      );
    });
    expect(sent.map(({ minute, text }) => [minute, text.split('\n')[0]])).toEqual([
      [6, 'Momo 故障通知'],
      [43, 'Momo 恢复通知']
    ]);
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
  it('412.10 · 磁盘剩不到 5 GB 就算，和部署前查的一样', () => {
    expect(diskReading(5)).toBe('fine');
    expect(faultText(follow([], new Map([['disk', diskReading(4)]]), start), origin)).toBe(
      'Momo 故障通知\n- 磁盘：只剩 4 GB，写满以后聊天会停。先删不用的旧镜像和旧备份。从 2026/12/31 10:00:00 开始\n在服务器上看：./momo.sh status'
    );
  });
  it('412.11 · 证书剩不到六分之一才说，域名的剩半个月，IP 的剩一天；一天以上时每天提醒一次，最后一天起每小时', () => {
    const day = 24 * 60;
    // When the group hears of it, in days before the end.
    const told = (life: number, until: number) => {
      const span = { from: at(0), until: at(life * day) };
      let faults: Fault[] = [];
      const days: number[] = [];
      for (let minute = 0; minute <= until * day; minute += 5) {
        const now = at(minute);
        const readings = new Map([['certificate', certificateReading(span, now)]]);
        faults = follow(faults, readings, now);
        const news = due(faults, readings, now);
        if (news.length) days.push(life - minute / day);
        faults = answered(faults, news, true, now);
      }
      return days.map(left => Math.round(left * 24));
    };
    const name = told(90, 90);
    expect(name.slice(0, 3)).toEqual([360, 336, 312]);
    expect(name.length).toBe(15 + 24);
    expect(name.slice(-3)).toEqual([2, 1, 0]);
    expect(told(6, 5)).toEqual([]);
    expect(told(6, 5.1)).toEqual([24, 23, 22]);
    const expired = certificateReading({ from: at(0), until: at(6 * day) }, at(7 * day));
    expect(faultText(follow([], new Map([['certificate', expired]]), at(7 * day)), origin)).toBe(
      'Momo 故障通知\n- 网页的证书：2027/1/6 10:00:00 已经过期，浏览器和手机 App 都打不开。服务器管理员先看 80 端口有没有放行，域名或 IP 是不是指向这台服务器，再用 ./momo.sh logs web 看原因。从 2027/1/5 10:00:00 开始\n在服务器上看：./momo.sh status'
    );
    // The database keeps lines of up to 200 characters.
    expect(typeof expired === 'object' && expired.says.length).toBeLessThan(200);
  });
  it('412.11 · 关了几天再开，旧证书还在的那一小会儿不发；三分钟后还没换上新的才发', () => {
    const day = 24 * 60;
    // How many minutes after the start the group hears of it, when the new one is there after `renewed`.
    const told = (renewed: number) => {
      const start = 6.5 * day;
      let faults: Fault[] = [];
      const minutes: number[] = [];
      for (let minute = 0; minute <= 15; minute += 0.5) {
        const now = at(start + minute);
        const span =
          minute < renewed ? { from: at(0), until: at(6 * day) } : { from: now, until: now + 6 * day * 60_000 };
        const readings = new Map([['certificate', certificateReading(span, now)]]);
        faults = follow(faults, readings, now);
        const news = due(faults, readings, now);
        if (news.length) minutes.push(minute);
        faults = answered(faults, news, true, now);
      }
      return minutes;
    };
    expect(told(1.5)).toEqual([]);
    expect(told(60)).toEqual([3]);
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
