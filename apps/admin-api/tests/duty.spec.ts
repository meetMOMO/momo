import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { nextStep, type Sent } from '../src/duty.js';
import { noticeText, switchText, testText } from '../src/notify.js';
import { costOf } from '../src/routes.js';

const start = Date.parse('2026-12-24T02:00:00Z');
const at = (seconds: number) => new Date(start + seconds * 1000).toISOString();
const plan = (offHours: any = { mode: 'next_shift' }) => ({
  version: 'p1',
  owner: '负责人',
  timezone: 'Asia/Shanghai',
  responseSeconds: 300,
  receivers: ['a', 'b'].map(id => ({ id, name: id, endpoint: 'https://example.com' })),
  // 02:00 UTC is 10:00 here.
  shifts: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '09:00', end: '18:00', chain: ['a', 'b'] }],
  offHours
});
const sent = (receiver: string, seconds: number, outcome = 'accepted'): Sent => ({
  receiver,
  plan: 'p1',
  shift: 'on',
  outcome,
  at: at(seconds)
});
const step = (notices: Sent[], seconds: number, from = start, roster: any = plan()) =>
  nextStep({ case: 'c', reason: 'r', at: new Date(from).toISOString(), notices }, roster, from + seconds * 1000);

describe('504 · 下一步找谁', () => {
  it('waits for the response time after a notice that arrived, then asks the next person', () => {
    expect(step([sent('a', 2)], 200)).toEqual({ act: 'wait' });
    expect(step([sent('a', 2)], 303)).toMatchObject({ act: 'send', receiver: { id: 'b' }, plan: 'p1', shift: 'on' });
    expect(step([sent('a', 2), sent('b', 303)], 500)).toEqual({ act: 'wait' });
    expect(step([sent('a', 2), sent('b', 303)], 604)).toEqual({ act: 'unattended' });
  });
  it('sends once more after a minute when nothing arrived', () => {
    const failed = [sent('a', 1, 'error'), sent('b', 2, 'timeout')];
    expect(step(failed, 59)).toEqual({ act: 'wait' });
    expect(step(failed, 61)).toMatchObject({ act: 'send', receiver: { id: 'a' } });
    expect(step([...failed, sent('a', 61, 'error')], 80)).toEqual({ act: 'wait' });
    expect(step([...failed, sent('a', 61, 'error')], 400)).toEqual({ act: 'unattended' });
  });
  it('tells the group itself without a plan or outside every shift', () => {
    expect(step([], 59)).toEqual({ act: 'wait' });
    const none = nextStep(
      { case: 'c', reason: 'r', at: at(0), notices: [sent('', 0, 'no_plan')] },
      undefined,
      start + 61_000
    );
    expect(none).toMatchObject({ act: 'send', receiver: { id: 'group' }, plan: 'none', shift: 'off' });
    const night = Date.parse('2026-12-24T16:00:00Z');
    expect(step([sent('', 0, 'deferred')], 61, night)).toMatchObject({ receiver: { id: 'group' }, shift: 'off' });
  });
});

describe('504 · 通知内容', () => {
  it('holds the case, the reason, the time, the person on duty and the address', () => {
    const text = noticeText({ case: 'c-1', reason: 'crisis', at: at(0), duty: '小王' }, 'https://admin.example.com');
    expect(text).toContain('值班：小王');
    expect(text).toContain('个案：c-1');
    expect(text).toContain('10:00:00');
    expect(text).toContain('https://admin.example.com/admin/cases');
    expect(noticeText({ case: 'c-1', reason: 'crisis', at: at(0) })).not.toContain('undefined');
  });
});

describe('206 · 测试通知', () => {
  it('206.5 · begins like a real one, says what it is and leads to the same page', () => {
    const origin = 'https://admin.example.com';
    const [first, when, page] = testText(new Date(start), origin).split('\n');
    const real = noticeText({ case: 'c-1', reason: 'crisis', at: at(0) }, origin);
    expect(first).toBe('Momo 值班通知：这是一条测试消息，没有个案，不用处理');
    expect(real.startsWith(first!.split('：')[0]!)).toBe(true);
    expect(when).toContain('10:00:00');
    expect(real.split('\n').at(-1)).toBe(page);
    expect(testText(new Date(start))).not.toContain('后台');
  });
});

describe('512 · 换了回复模型的通知', () => {
  it('512.1 · holds the region, both services, who did it, the time and the address', () => {
    const changes = [{ region: '中国大陆（CN）', from: '甲（m-1）', to: '乙（m-2）' }];
    const change = { changes, who: 'ops1', at: new Date(start) };
    const lines = switchText(change, 'https://admin.example.com').split('\n');
    expect(lines.slice(1, 5)).toEqual(['区域：中国大陆（CN）', '原来：甲（m-1）', '现在：乙（m-2）', '操作人：ops1']);
    expect(lines[5]).toContain('10:00:00');
    expect(lines[6]).toBe('后台：https://admin.example.com/admin/providers');
    expect(switchText(change)).not.toContain('后台');
  });
});

describe('507 · 花费', () => {
  const row = {
    day: '',
    speech: false,
    calls: 1,
    input_tokens: 1e6,
    output_tokens: 5e5,
    characters: 0,
    uncounted: 0,
    unknown: 0
  };
  it('has no cost without a price', () => {
    const prices = new Map([['m', { input: 2, output: 6 }]]);
    expect(costOf({ ...row, model: 'aliyun/m/primary' }, prices)).toBe(5);
    expect(costOf({ ...row, model: 'aliyun/n/primary' }, prices)).toBeNull();
  });
});

describe('501 · 后台的设置', () => {
  const problems = (env: Record<string, string>) => {
    try {
      loadConfig({ DATABASE_URL: 'postgres://x', ...env });
      return '';
    } catch (error) {
      return JSON.stringify(error) + String(error) + String((error as any).problems ?? '');
    }
  };
  it('names what is wrong without repeating a secret', () => {
    expect(problems({})).toBe('');
    expect(problems({ MOMO_ADMIN_NOTIFY_URL: 'http://group.example.com/secret-hook' })).toMatch(/https/);
    expect(problems({ MOMO_ADMIN_NOTIFY_URL: 'http://group.example.com/secret-hook' })).not.toContain('secret-hook');
    expect(problems({ MOMO_ADMIN_NOTIFY_URL: 'https://g.example.com/x' })).toMatch(/MOMO_ADMIN_NOTIFY_KIND/);
    expect(problems({ MOMO_ADMIN_PRICES: 'qwen=便宜' })).toMatch(/MOMO_ADMIN_PRICES/);
    expect(problems({ MOMO_ADMIN_ORIGIN: 'http://admin.example.com' })).toMatch(/MOMO_ADMIN_ORIGIN/);
    expect(problems({ MOMO_ADMIN_WATCH_CHAT: 'http://api:3000/health' })).toMatch(/MOMO_ADMIN_WATCH_CHAT/);
    expect(problems({ MOMO_ADMIN_WATCH_CHAT: 'http://api:3000', MOMO_ADMIN_WATCH_WORKER: 'http://worker:3000' })).toBe(
      ''
    );
    expect(loadConfig({ DATABASE_URL: 'x', MOMO_ADMIN_WATCH_WEB: 'http://web:8080' }).watch.programs.web).toBe(
      'http://web:8080'
    );
    expect(loadConfig({ DATABASE_URL: 'x', MOMO_ADMIN_PRICES: 'qwen3.5-plus=0.8/4.8, speech-2.8=2' }).prices).toEqual(
      new Map([
        ['qwen3.5-plus', { input: 0.8, output: 4.8 }],
        ['speech-2.8', { input: 2, output: 2 }]
      ])
    );
  });
});
