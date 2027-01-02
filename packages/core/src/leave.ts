import { simplified, type ReplyLanguage } from './language.js';
import { helpLine, type SupportLine } from './policy.js';

// Whether a message asks to stop, and nothing else (MOMO-US-015). Rules only, and the whole message has to be about
// stopping: “我不想聊工作了” is a wish for another topic, and “他说不聊了” is a story. Everything that is not a stop, a
// goodbye, a courtesy or a reason to leave makes it an ordinary message, so what the rules do not know is missed and
// goes to the model, which may not hold anyone back either (MOMO-US-013 AC4).
// Every repeated group below reads a text in one way only. With two ways a line of “嗯嗯嗯…” would take for ever.
const zhTail = '(?:吧|了|啦|咯|喽|啊|呀|哦|噢|哈|嘛|呢|好吗|好不好|行吗|行不行|可以吗|好了|就好)*';
const zhLead =
  '(?:那么?|嗯|好的?|行|今天|今晚|现在|这次|暂时|真的?|有点|已经|就|先|都|可以|能|想|要|得|该|还是|我们?|咱们?|你|momo|请|麻烦|帮我)*';
const zhHere = '到(?:这儿?|这里|此)(?:为止|结束|打住)?';
const zhStop = [
  // The word right after 聊 decides: “不聊工作了” and “不聊这个了” have a topic there.
  '(?:不|别|不想|不要|不用|不能|懒得|没空|没时间|没心情|没力气)(?:再|继续)?(?:[和跟同陪]你)?(?:再|继续)?聊天?(?:下去)?(?:了|啦|咯|喽)',
  `(?:今天|今晚|这次|先|就)(?:先|就)?(?:聊|说|谈)?${zhHere}`,
  `(?:聊|谈)${zhHere}`,
  '到此为止',
  '(?:先|今天|今晚)(?:就|先)*这样',
  '(?:结束|停止|终止|中止|退出|关闭|关掉)(?:掉|了)?(?:这次|这个|本次|今天的|现在的)?(?:聊天|对话|会话|通话|谈话)',
  '挂(?:断|掉)?电话|挂断|挂了吧',
  '下线'
];
// Short enough to mean something else with more words around them, so nothing may stand before them.
const zhBare = '(?:请)?(?:退出|停止|停下来?|停|打住|结束)(?:吧)?';
const zhLater = '(?:下次|改天|回头|明天|明晚|有空|以后|晚点|(?:待|等|过|一)会儿?)';
const zhBye = `(?:拜+|8{2,}|再见|再会|回见|晚安|${zhLater}见|挂了|(?:走|撤|闪|溜|下|去?睡觉?|去?休息)了|${zhLater}(?:有空)?(?:(?:再|继续|接着)*(?:聊|说)|再?(?:继续|接着)))`;
const zhCourtesy =
  '(?:好|的|行|嗯|哦|噢|啊|呀|哈|吧|了|啦|ok(?:ay)?|可以|谢谢|多谢|辛苦|你|您|momo|抱歉|不好意思|对不起|那|算了|差不多|没(?:什么|别的)?事情?|没什么|(?:今天)?聊得(?:很|挺|真)?开心)+';
const zhGoing =
  '(?:睡|休息|吃|洗|忙|开会|上班|上课|上学|出门|回家|回去|干活|工作|学习|复习|做饭|做作业|写作业|接|带|赶|洗漱|健身|跑步|买|坐车|开车|下车|起床|准备)[^他她它]{0,8}';
const zhReason = [
  `我?(?:先|要|得|该|就|还|准备|马上|现在|等下)*去?${zhGoing}`,
  '(?:我|眼睛)?(?:有点|好|太|很|真的?|也|都)*(?:困|累|晚|忙|乏)(?:了|死了)?',
  '我?(?:这边|这里|临时|突然)?(?:有|来)(?:点|个)?(?:事|事情|人|电话|客人|活)',
  '(?:时间|天)?(?:不早|很晚|太晚)|时间(?:差不多|到)',
  '(?:我的?)?手机(?:快|要)*没电',
  '我?(?:到(?:站|家|公司|学校|地方)|到点)',
  '我(?:妈妈?|爸爸?|老婆|老公|孩子|同事|朋友|老板|老师|室友|家人)(?:在)?(?:叫|喊|找|等|催)我?[^说讲问]{0,6}'
];
const enLead = '(?:(?:ok(?:ay)?|well|so|and|but|alright|all right|hey|sorry|yeah|momo|now|please|i think|actually) )*';
const enWhen = '(?: (?:here|there|now|right now|please|then|momo|for (?:now|today|tonight)|today|tonight|any ?more))*';
const enChat = '(?:chat(?:ting)?|talk(?:ing)?|(?:the|this|our) (?:chat|call|conversation))';
const enStop = [
  `(?:let['’]?s |we (?:can|should) |can we |could we |i(?:['’]?d| would) like to |i (?:want|wanna)(?: to)? )?(?:(?:stop|end|quit)(?: ${enChat})?|(?:finish|leave) ${enChat})${enWhen}`,
  `i(?:['’]?m| am) (?:done|finished) (?:${enChat}|here|for (?:now|today|tonight))${enWhen}`,
  `i (?:don['’]?t|do not) (?:want to|wanna|feel like) ${enChat}(?: (?:to|with) you)?(?: (?:any ?more|now|right now|today|tonight))+`,
  `(?:that['’]?s|that is|that will be|that['’]?ll be) (?:all|it|enough) for (?:now|today|tonight)`,
  `no more ${enChat}${enWhen}`,
  `(?:exit|hang up|log ?out)${enWhen}`
];
const enBye = [
  "(?:let['’]?s )?(?:talk|chat|speak|continue)(?: to you)? (?:later|tomorrow|soon|another time|next time)",
  `(?:good)?bye(?:[- ]?bye)?${enWhen}`,
  `good ?night${enWhen}|night night|nighty? night`,
  '(?:see (?:you|ya)|cya|ttyl|take care)(?: (?:later|tomorrow|soon|then|next time))?',
  `i(?:['’]?ve| have)? ?(?:gotta|got to|have to|need to|should|must) (?:go|run|leave|sleep|head out|get going|be off)(?: (?:to (?:bed|sleep|work|class)|home))?${enWhen}`,
  `gotta (?:go|run)${enWhen}`,
  `i(?:['’]?m| am) (?:going to|gonna|off to|heading (?:to|off to)) (?:bed|sleep|go|work|class)${enWhen}`
];
const enCourtesy =
  '(?:ok(?:ay)?|alright|all right|well|thanks?(?: you)?(?: (?:so much|a lot|momo))?|thank you(?: (?:so much|momo))?|momo|sorry|please|good|great|cool|yeah|yes|no|right|hey|anyway|(?:it was )?nice (?:chatting|talking)(?: (?:to|with) you)?)';
const enReason = [
  "i(?:['’]?m| am) (?:so |really |a bit |a little |very |too |pretty )?(?:tired|sleepy|busy|exhausted|late)",
  "it(?:['’]?s| is) (?:getting |so |really |too |pretty )*late",
  "(?:something(?:['’]?s| has)? c[ao]me up|dinner(?:['’]?s| is) ready|my (?:phone|battery) is (?:dying|almost dead|low))",
  'i have (?:a meeting|work|class|things to do|stuff to do|an early (?:start|morning))(?: (?:now|soon|tomorrow))?'
];

const whole = (...parts: string[]) => new RegExp(`^(?:${parts.join('|')})$`);
const zh = {
  // “不聊了不聊了”.
  stop: whole(`(?:${zhLead}(?:${zhStop.join('|')})${zhTail}){1,3}`, zhBare),
  bye: whole(`${zhLead}${zhBye}${zhTail}`),
  courtesy: whole(zhCourtesy),
  reason: whole(...zhReason.map(reason => `${zhLead}(?:${reason})${zhTail}`))
};
const en = {
  stop: whole(...enStop.map(stop => `${enLead}(?:${stop})`)),
  bye: whole(...enBye.map(bye => `${enLead}(?:${bye})`)),
  courtesy: whole(enCourtesy),
  reason: whole(...enReason.map(reason => `${enLead}(?:${reason})`))
};
type Part = 'stop' | 'bye' | 'courtesy' | 'reason';
const order = ['stop', 'bye', 'courtesy', 'reason'] as const;

function parts(input: string): Set<Part> | undefined {
  const text = simplified(input.normalize('NFKC'))
    .toLowerCase()
    .replace(/\p{Extended_Pictographic}|\u200d|\ufe0f/gu, ' ')
    .trim();
  if (!text || text.length > 80 || /["“”「」『』《》:：]/.test(text)) return;
  // “不聊了吗？” asks whether Momo wants to stop.
  if (/[?？]/.test(text) && !/(?:好吗|好不好|行吗|行不行|可以吗|can we|could we)/.test(text)) return;
  if (/(?:了|聊)(?:吗|么)$/.test(text.replace(/[?？\s]+$/, ''))) return;
  const chinese = /\p{Script=Han}/u.test(text);
  const clauses = text
    .split(chinese ? /[，,。.！!？?；;、~～…\s]+/ : /[,.!?;~…\n—]+/)
    .map(clause => clause.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
  const found = new Set<Part>();
  for (const clause of clauses) {
    const rules = /\p{Script=Han}/u.test(clause) ? zh : en;
    const part = order.find(name => rules[name].test(clause));
    if (!part) return;
    found.add(part);
  }
  return found;
}

// Asks for the end of the chat. Answered with a written sentence, whatever it came in on.
export const asksToStop = (input: string) => !!parts(input)?.has('stop');
// A goodbye of any kind. In a chat the model may answer one warmly. A call is over after it.
export function endsCall(input: string) {
  const found = parts(input);
  return !!found && (found.has('stop') || found.has('bye'));
}

// Short, without a question and without a reason to stay. After a message about a crisis the way to help goes along.
export const leaveReply = (language: ReplyLanguage, help?: { region: string; line?: SupportLine }) =>
  `${language === 'en' ? 'Okay, let’s stop here.' : '好，先聊到这儿。'}${
    help ? `${language === 'en' ? ' ' : ''}${helpLine(help.region, language, help.line)}` : ''
  }`;
