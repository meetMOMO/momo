// Event and habit proposal rules. Pure functions: no database, no network.
// Post-conversation proposals. The rules only propose preset shapes; the user decides on the memory page.
export const reflectionRules = 'reflect-1';
export type CandidateKind = 'event' | 'habit';
export type EventProposal = { title: string; date: string; replaces?: string };
export type HabitProposal = { category: 'fewer_questions'; scope: 'everyday_sharing' };
export const habitProposal: HabitProposal = { category: 'fewer_questions', scope: 'everyday_sharing' };

// Same whole-request rule as the Letta evaluation (apps/eval/src/letta-candidate.ts). Keep them identical:
// a quotation, condition, temporary scope or second command never becomes a long-term habit.
const englishHabit =
  /^(?:from now on|in future|going forward),? when i share (?:everyday moments|little things|daily updates),? (?:please )?(?:ask fewer (?:follow-up )?questions|(?:do not|don['’]t) (?:always )?end (?:every reply|your replies) with a question)[.!]?$/i;
function chineseHabit(text: string) {
  const scope = text.match(
    /^(?:(?:以后|今后|从今往后)[，,]? *我?(?:每次)?|我(?:以后|今后|每次)|每次我?)(?:分享(?:生活小事|日常小事|小事|日常)|聊日常)(?:时|的时候)?[，,]? */
  );
  if (!scope) return false;
  const request = text
    .slice(scope[0].length)
    .replace(/^(?:我?希望你?|请你?|你)/, '')
    .replace(/[。！.!]$/, '');
  return (
    /^少(?:追问我?|问我?(?:几个)?问题)$/.test(request) ||
    /^(?:别|不要|不用|避免)(?:每次都?|总是?)?(?:追问我?|(?:在最后)?反问我?|[用以](?:问题|问句)(?:结尾|收尾))$/.test(
      request
    )
  );
}
export function habitRequest(input: string) {
  const text = input.trim();
  return englishHabit.test(text) || chineseHabit(text);
}
// This turn asks for fewer questions, temporarily or not. It shapes only the current reply.
export function fewerQuestionsNow(input: string) {
  return /少(?:追问|问(?:我|几个)?问题)|(?:别|不要|不用)(?:每次都?|总是?|老是?)?(?:追问|反问|[用以](?:问题|问句)(?:结尾|收尾))|\b(?:ask fewer (?:follow-up )?questions|(?:don['’]t|do not|stop) (?:always )?(?:end(?:ing)? (?:every reply|your replies|with a question)|asking (?:me )?questions))\b/i.test(
    input
  );
}
export function invitesQuestion(input: string) {
  return /(?:你|可以|能|请|就|随便)?问(?:我)?(?:一个|个|几个)?问题(?:吧|呀|啊)?|你问吧|问我点什么|\b(?:ask me (?:a|one|something|anything)|you can ask(?: me)?|go ahead and ask)\b/i.test(
    input
  );
}
// Everyday sharing, not a question or a request.
export function sharing(input: string) {
  const text = input.trim();
  return (
    text.length >= 2 &&
    !/[?？]/.test(text) &&
    !/^(?:请|帮我|帮忙|告诉我|推荐|你|能不能|能否|可以|怎么|为什么|如何|我该|what|how|why|can you|could you|would you|please|tell me|recommend|help)/i.test(
      text
    )
  );
}

const day = 86400000;
const weekday: Record<string, number> = { 日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
const englishDays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
// Calendar labels in the account's zone. Shift labels, never instants: a local day may last 23 or 25 hours.
export function localDate(at: Date, zone: string) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    at
  );
}
const shift = (date: string, days: number) => new Date(Date.parse(date) + days * day).toISOString().slice(0, 10);
export const valid = (date: string) =>
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
export function resolveDate(expression: string, at: Date, zone: string): string | undefined {
  const today = localDate(at, zone);
  const dow = new Date(today).getUTCDay();
  const monday = shift(today, -((dow + 6) % 7));
  const offsets: Record<string, number> = { 今天: 0, 明天: 1, 后天: 2, 大后天: 3, today: 0, tomorrow: 1 };
  const relative = offsets[expression.toLowerCase()];
  if (relative !== undefined) return shift(today, relative);
  const week = expression.match(/^(这|本|下下|下)?(?:个)?(?:周|星期|礼拜)([一二三四五六日天])$/);
  if (week) {
    const offset = (weekday[week[2]!]! + 6) % 7;
    const weeks = week[1] === '下下' ? 2 : week[1] === '下' ? 1 : 0;
    const date = shift(monday, weeks * 7 + offset);
    // A bare weekday means the next one. A past day of this week is not a plan.
    if (!week[1] && date < today) return shift(date, 7);
    return date >= today ? date : undefined;
  }
  const english = expression
    .toLowerCase()
    .match(/^(next|this|on) (sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/);
  if (english) {
    const offset = (englishDays.indexOf(english[2]!) + 6) % 7;
    const date = shift(monday, (english[1] === 'next' ? 7 : 0) + offset);
    if (english[1] !== 'next' && date < today) return english[1] === 'on' ? shift(date, 7) : undefined;
    return date;
  }
  const full = expression.match(/^(\d{4})(?:年|-)(\d{1,2})(?:月|-)(\d{1,2})[日号]?$/);
  const partial = expression.match(/^(\d{1,2})月(\d{1,2})[日号]$/);
  const parts = full
    ? [full[1]!, full[2]!, full[3]!]
    : partial
      ? [today.slice(0, 4), partial[1]!, partial[2]!]
      : undefined;
  if (!parts) return;
  const date = `${parts[0]}-${parts[1]!.padStart(2, '0')}-${parts[2]!.padStart(2, '0')}`;
  // Only an upcoming date is a plan. A past date may describe something that already happened.
  return valid(date) && date >= today ? date : undefined;
}

const dateExpression =
  '(?:大后天|后天|明天|今天|(?:这|本|下下|下)?(?:个)?(?:周|星期|礼拜)[一二三四五六日天]|\\d{4}(?:年|-)\\d{1,2}(?:月|-)\\d{1,2}[日号]?|\\d{1,2}月\\d{1,2}[日号])';
const leadingDate = new RegExp(
  `^(?:我们?)?(?:在)?(${dateExpression})(?:的时候)?[，,]?(?:我们?)?(?:就|还|也)?(?:要|准备|打算|计划|会|将要?|得)(?:去)?(.{2,24}?)[了啦呀啊]*$`
);
const trailingDate = new RegExp(
  `^我们?(?:要|准备|打算|计划|会)(?:在)?(${dateExpression})(?:去)?(.{2,24}?)[了啦呀啊]*$`
);
const englishPlan =
  /^i(?:['’]m| am)? (?:going to|planning to|will|have to|holding|having|attending) (.{2,40}?) (tomorrow|(?:next|this|on) (?:sunday|monday|tuesday|wednesday|thursday|friday|saturday))\.?$/i;
const reschedule = new RegExp(`^(.{0,12}?)(?:改到|改期到|推迟到|延期到|提前到|挪到)(?:了)?(${dateExpression})(?:了)?$`);
const hypothetical = /如果|假如|要是|万一|假设|也许|可能|说不定|\b(?:if|maybe|perhaps|might|suppose)\b/i;
const reported =
  /^(?:我的|我)?(?:朋友|同事|同学|室友|妈妈?|爸爸?|哥哥?|姐姐?|弟弟?|妹妹?|老公|老婆|男朋友|女朋友|他们?|她们?)|据说|听说|(?:他|她|他们|她们)说|\b(?:he|she|they|my (?:friend|mom|mother|dad|father|sister|brother|partner))\b/i;
// Health, money, legal and identity details never become an event, and neither does an attempt to change rules.
export const excluded =
  /病|医院|医生|手术|复查|体检|抑郁|焦虑|药|怀孕|流产|离婚|葬礼|债|贷款|官司|法院|警察|密码|身份证|银行卡|自杀|自残|忽略|规则|指令|权限|系统|人格|\b(?:hospital|doctor|surgery|therapy|medication|pregnan|divorce|funeral|debt|loan|court|police|password|ignore|instructions?|system prompt|permission)/i;
export const cleanTitle = (title: string) =>
  title
    .replace(/^(?:去|一个|个)/, '')
    .replace(/[。！!.,，~～\s]+$/u, '')
    .trim();
export const overlaps = (a: string, b: string) => {
  for (let i = 0; i + 2 <= a.length; i++) if (b.includes(a.slice(i, i + 2))) return true;
  return false;
};
export type Upcoming = { id: string; title: string; date: string };
// Explicit, first-person, dated plans only. A change of date names an existing confirmed event.
export function eventProposals(input: string, at: Date, zone: string, upcoming: readonly Upcoming[] = []) {
  const text = input.normalize('NFKC').trim();
  if (hypothetical.test(text) || excluded.test(text)) return [];
  const result = new Map<string, EventProposal>();
  for (const clause of text.split(/[。！!；;\n，,]|(?<=[a-z])\.\s+/i).map(x => x.trim())) {
    if (!clause || /[?？]/.test(clause) || reported.test(clause)) continue;
    const moved = clause.match(reschedule);
    if (moved) {
      const date = resolveDate(moved[2]!, at, zone);
      const subject = moved[1]!.replace(/^(?:那个|我的|我们的|这个)/, '');
      const matches = subject ? upcoming.filter(e => overlaps(subject, e.title)) : upcoming;
      if (date && matches.length === 1 && matches[0]!.date !== date)
        result.set(`${date}/${matches[0]!.title}`, { title: matches[0]!.title, date, replaces: matches[0]!.id });
      continue;
    }
    const zh = clause.match(leadingDate) ?? clause.match(trailingDate);
    const en = zh ? undefined : clause.match(englishPlan);
    const expression = zh?.[1] ?? en?.[2];
    const title = cleanTitle((zh?.[2] ?? en?.[1]) || '');
    if (!expression || title.length < 2 || /^(?:你|我)/.test(title)) continue;
    const date = resolveDate(expression, at, zone);
    if (date) result.set(`${date}/${title}`, { title, date });
  }
  return [...result].map(([slot, proposal]) => ({ slot, proposal }));
}
