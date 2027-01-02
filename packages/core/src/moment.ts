// What the model is told about time. It has no clock, so without this it makes up the day, and a message from last month
// reads as if it was sent a minute ago.
import { localDate, spokenNumber } from './events.js';
import { replaceRead, simplified, type ReplyLanguage } from './language.js';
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

// Words of an answer that may give the day of a plan: “离三十号还早”, “月底之前做完”, “还剩四周”. Once the plan is moved they are
// wrong. They may be about anything, so 今天 and 明天 only count for a plan as close as that.
const someDay =
  /[\d一二三四五六七八九十几] ?[号日]|[\d二两三四五六七八九十几半] ?天|[\d一二两三四五六七八九十几半] ?个?(?:周(?!围)|星期|礼拜|月|年)|(?:周|星期|礼拜)[一二三四五六日天末]|[上下这本]个?(?:周|星期|礼拜|月)|月[初中底末]|年[初底末前后]|春节|过年|元旦|圣诞|国庆|五一|中秋|端午|清明|情人节|还早|快到|没几天|倒计时|来得及|来不及/;
const someDayEnglish =
  /\b(?:days?|weeks?|months?|years?|weekend|(?:mon|tues|wednes|thurs|fri|satur|sun)day|jan(?:uary)?|feb(?:ruary)?|march|apr(?:il)?|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|(?:in|on|by|late|early|until|this|next) may|may \d|\d{1,2}(?:st|nd|rd|th)|(?:fif|six|seven|eigh|nine?|ten|eleven|twelf|thir|four|twentie|thirtie)(?:teen)?th|first|second|third)\b/i;
const thisDay = /[今明后昨前]天|[今明昨]晚|[今明]早|一天|\b(?:today|tonight|tomorrow|yesterday)\b/i;
export function mayTellDay(typed: string, close: boolean) {
  const text = simplified(typed);
  return someDay.test(text) || someDayEnglish.test(text) || (close && thisDay.test(text));
}
// “三十号之前得洗完” from the user, about a plan on the 30th. Other days they speak of are their own business.
export const givesDay = (text: string, date: string) =>
  [...simplified(text).matchAll(/([\d一二三四五六七八九十]{1,3}) ?[号日]/g)].some(
    ([, number]) => spokenNumber(number!) === Number(date.slice(8))
  );

// Messages that were sent half a day or more after the ones above them say so. The mark is put in front of the message
// in the request alone. `times`: when each message of the history was sent, oldest first, and then the present one.
// `before`: when the message right before each of them was sent, whether the model is given that one or not. Messages that
// were left out do not make the ones above any newer, and the two did not fall silent for that long either.
export function gapMarks(times: readonly number[], language: ReplyLanguage, before: readonly number[] = []) {
  const marks = times.map((time, i) => {
    const above = times[i - 1] ?? time;
    const gap = time - above;
    if (!(gap >= 12 * hour)) return '';
    const [n, unit] = gap < day ? [Math.floor(gap / hour), 'hour'] : [Math.floor(gap / day), 'day'];
    const talked = (before[i] ?? above) > above;
    return language === 'en'
      ? `〔System note: sent ${n} ${unit}${n === 1 ? '' : 's'} after the messages above${talked ? ', and you two talked in between' : ''}〕`
      : `〔系统附注：和上面的对话隔了 ${n} ${unit === 'hour' ? '小时' : '天'}${talked ? '，中间你们还聊过' : ''}〕`;
  });
  return marks.some(Boolean) ? marks : undefined;
}
export const gapRule = {
  'zh-CN':
    '有的消息前面带〔系统附注〕，写着和上面的对话隔了多久。那是系统加的，不是用户写的，用户也看不到，回复里不要写出来。隔了很久的事可能已经变了，不要当成刚刚发生。写着中间还聊过的，不要说成好久没聊。',
  en: 'Some messages start with a 〔System note〕 saying how long after the messages above they were sent. The system added it. The user did not write it and cannot see it, so leave it out of your reply. What was said long before may have changed, so do not treat it as if it just happened. Where it says that you two talked in between, do not act as if you had not talked for long.'
} satisfies Record<ReplyLanguage, string>;
// A small model copies what it is told not to, with other brackets or none, or without the first words. A mark that was
// never closed ends with its sentence.
const copiedMark =
  /[〔[【（(] ?(?:系统附注|System note|和上面的对话隔了|sent \d{1,5} (?:hour|day)s? after the messages)(?:[^〔〕[\]【】（）()\n]{0,120}[〕\]】）)]|[^〔〕[\]【】（）()\n。.！!？?]{0,120}(?:[。.！!？?]|$))/gim;
const bareMark = /^[ \t]{0,8}(?:系统附注|System note) ?[:：][^\n。.！!？?]{0,120}(?:[。.！!？?]|$)/gim;
export const withoutGapMarks = (draft: string) =>
  [copiedMark, bareMark].reduce((text, mark) => replaceRead(text, mark, () => ''), draft).trim();
