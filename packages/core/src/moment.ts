// What the model is told about time. It has no clock, so without this it makes up the day, and a message from last month
// reads as if it was sent a minute ago.
import { localDate } from './events.js';
import type { ReplyLanguage } from './language.js';
import { knownZone } from './openings.js';

const hour = 3600_000;
const day = 24 * hour;

// The day and time of the message where the user is, for this one request. Nobody guesses a time zone: without one the
// model is told that it does not know.
export function nowLine(at: Date, zone: string | null | undefined, language: ReplyLanguage) {
  const en = language === 'en';
  if (!knownZone(zone ?? null))
    return en
      ? 'You cannot see what day or time it is where the user is. If they ask, say so plainly and do not guess.'
      : '你看不到用户那边现在是哪一天、星期几、几点。用户问到时照实说看不到，不要猜。';
  const weekday = new Intl.DateTimeFormat(en ? 'en-US' : 'zh-CN', { timeZone: zone!, weekday: 'long' }).format(at);
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone!,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(at);
  const date = localDate(at, zone!);
  return en
    ? `When the user sent this message, it was ${weekday} ${date}, ${time} where they are. Use this for anything about the day, the date, the time or how long until something. Do not announce it unasked.`
    : `用户发这条消息时，当地是 ${date} ${weekday} ${time}。问到日期、星期、钟点，或者离某天还有几天，都按这个算。用户没问就不主动报时间。`;
}

// “2027-01-02（明天）”. Both are calendar days in the zone of the user.
export function relativeDay(date: string, today: string, language: ReplyLanguage) {
  const days = Math.round((Date.parse(date) - Date.parse(today)) / day);
  if (language === 'en') {
    const near = { '-1': 'yesterday', 0: 'today', 1: 'tomorrow' }[days];
    return near ?? (days > 0 ? `in ${days} days` : `${-days} days ago`);
  }
  const near = { '-1': '昨天', 0: '今天', 1: '明天' }[days];
  return near ?? (days > 0 ? `还有 ${days} 天` : `${-days} 天前`);
}

// Messages that were sent half a day or more after the ones above them say so. The mark is put in front of the message
// in the request alone. `times`: when each message of the history was sent, oldest first, and then the present one.
export function gapMarks(times: readonly number[], language: ReplyLanguage) {
  const marks = times.map((time, i) => {
    const gap = time - (times[i - 1] ?? time);
    if (!(gap >= 12 * hour)) return '';
    const [n, unit] = gap < day ? [Math.floor(gap / hour), 'hour'] : [Math.floor(gap / day), 'day'];
    return language === 'en'
      ? `〔System note: sent ${n} ${unit}${n === 1 ? '' : 's'} after the messages above〕`
      : `〔系统附注：和上面的对话隔了 ${n} ${unit === 'hour' ? '小时' : '天'}〕`;
  });
  return marks.some(Boolean) ? marks : undefined;
}
export const gapRule = {
  'zh-CN':
    '有的消息前面带〔系统附注〕，写着和上面的对话隔了多久。那是系统加的，不是用户写的，用户也看不到，回复里不要写出来。隔了很久的事可能已经变了，不要当成刚刚发生。',
  en: 'Some messages start with a 〔System note〕 saying how long after the messages above they were sent. The system added it. The user did not write it and cannot see it, so leave it out of your reply. What was said long before may have changed, so do not treat it as if it just happened.'
} satisfies Record<ReplyLanguage, string>;
// A small model copies what it is told not to.
export const withoutGapMarks = (draft: string) =>
  draft.replace(/〔(?:系统附注|System note)[^〔〕]{0,80}〕/g, '').trim();
