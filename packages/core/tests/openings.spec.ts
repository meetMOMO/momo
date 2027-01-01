import { describe, expect, test } from 'vitest';
import {
  agreedInTime,
  alreadyTold,
  knownZone,
  openingDay,
  openingLine,
  openingTemplate,
  openingTemplates,
  openingText
} from '../dist/index.js';

// MOMO-US-308. When Momo may speak first, and with which words.
const shanghai = 'Asia/Shanghai';
describe('308 · the day after, in the daytime of the user', () => {
  test.each([
    ['2027-01-03T00:59:59Z', 'early'],
    ['2027-01-03T01:00:00Z', 'open'],
    ['2027-01-03T11:59:59Z', 'open'],
    ['2027-01-03T12:00:00Z', 'late']
  ])('%s is %s in Shanghai', (at, phase) =>
    expect(openingDay(new Date(at), shanghai)).toEqual({ date: '2027-01-02', phase })
  );
  test('the same moment belongs to another day elsewhere', () => {
    const at = new Date('2027-01-03T02:00:00Z');
    expect(openingDay(at, shanghai)).toEqual({ date: '2027-01-02', phase: 'open' });
    expect(openingDay(at, 'America/New_York')).toEqual({ date: '2027-01-01', phase: 'late' });
    expect(openingDay(at, 'Pacific/Kiritimati')).toEqual({ date: '2027-01-02', phase: 'open' });
  });
  test('nothing is due where nobody knows the time', () => {
    for (const zone of [null, '', 'Nowhere/Nothing']) {
      expect(knownZone(zone)).toBe(false);
      expect(openingDay(new Date(), zone)).toBeUndefined();
    }
  });
  test('a switch turned on after nine is too late for that day', () => {
    const at = new Date('2027-01-03T04:00:00Z');
    expect(agreedInTime(new Date('2027-01-02T12:00:00Z'), at, shanghai)).toBe(true);
    expect(agreedInTime(new Date('2027-01-03T00:59:00Z'), at, shanghai)).toBe(true);
    expect(agreedInTime(new Date('2027-01-03T01:00:00Z'), at, shanghai)).toBe(false);
    expect(agreedInTime(undefined, at, shanghai)).toBe(false);
  });
});

describe('308 · the user said it already', () => {
  test.each(['面试挂了', '今天被拒了好难受', '面试过啦'])('%s', said => expect(alreadyTold('面试', [said])).toBe(true));
  // Known gaps: the words of the plan have to be there. One question too many is a nuisance, not harm.
  test.each(['早上好', '终于搬完了', '中午吃什么'])('not by %s', said =>
    expect(alreadyTold('搬家', [said])).toBe(false)
  );
});

describe('308 · what it says', () => {
  const on = { title: '面试', date: '2027-01-02' };
  test('two fixed sentences in the language of the plan', () => {
    expect(openingText({ ...on, template: openingTemplate('面试') })).toBe('昨天是你说的「面试」，顺利吗？');
    expect(openingText({ title: '交报告', date: on.date, template: openingTemplate('交报告') })).toBe(
      '昨天你要「交报告」，后来怎么样？'
    );
    expect(openingText({ title: 'job interview', date: on.date, template: openingTemplate('job interview') })).toBe(
      'You had “job interview” yesterday. Did it go well?'
    );
    expect(openingText({ title: 'move house', date: on.date, template: 'after' })).toBe(
      'You planned “move house” for yesterday. How did it turn out?'
    );
  });
  test('read later, it names the day', () => {
    expect(openingText({ ...on, template: 'smooth' }, '2027-01-03')).toMatch(/^昨天/);
    expect(openingText({ ...on, template: 'smooth' }, '2027-01-05')).toBe('1月2日是你说的「面试」，顺利吗？');
    expect(openingText({ title: 'move house', date: on.date, template: 'after' }, '2027-01-05')).toBe(
      'You planned “move house” for January 2. How did it turn out?'
    );
  });
  // Nothing that pulls somebody back or makes them feel they owe an answer.
  test('never urges and never says it was waiting', () => {
    const pressing =
      /想你|想念|怎么不|不理我|好久|别忘|忘了我|等你|快来|记得来|赶紧|一定要|miss|where have you|waiting|don.t forget|come back|hurry/i;
    for (const template of openingTemplates)
      for (const title of ['面试', 'job interview'])
        for (const today of ['2027-01-03', '2027-01-05']) {
          const text = openingText({ template, title, date: on.date }, today);
          expect(text).not.toMatch(pressing);
          expect(text.match(/[?？]/g)).toHaveLength(1);
          expect(text).toContain(title);
        }
  });
  test('the model learns the plan and the day, and nothing else', () => {
    expect(openingLine(on, 'zh-CN', true)).toBe(
      '你主动问过用户「面试」怎么样了。那是 2027-01-02 的安排，日子已经过了。用户这句话是在回答你。去没去、结果怎样，以用户说的为准。只知道安排和日期，不要编造其他细节。'
    );
    expect(openingLine(on, 'zh-CN', false)).not.toContain('在回答你');
    expect(openingLine(on, 'en', true)).toContain('This message is their answer.');
  });
});
