// MOMO-US-114: tell the user what is not kept. Pure functions: no database, no network, nothing stored.
// Both answers are derived from the user's own message at the moment they are needed. No row, flag or log records that a
// sensitive topic was mentioned, so there is nothing to export, summarise or delete afterwards.
import { sharing } from './events.js';
import { sensitiveInput } from './understanding.js';
import type { ReplyLanguage } from './language.js';

// Words that also match the exclusion list but are not a kind of information: an attempt to change the rules, or a
// crisis message. Those have their own handling, and "not saved" would be the wrong thing to tell the user about them.
const notATopic =
  /忽略|指令|权限|系统提示|人格|自杀|自残|想死|不想活|\b(?:ignore|instructions?|system prompt|suicid\w*|self-harm|kill myself)\b/i;

// A statement the user made about themselves, in a category that is never kept (health, sexual orientation, religion,
// politics, money, legal matters, contact details and identifiers). Questions and requests do not count: asking what
// medicine to buy tells the companion nothing the user expects it to remember.
export function unsavedSensitive(input: string) {
  const text = input.normalize('NFKC').trim();
  return sharing(text) && sensitiveInput.test(text) && !notATopic.test(text);
}

// The user asks whether something was remembered or will be remembered.
const askedZh =
  /记不记得|(?:有没有|是否|有无|是不是)(?:记住|记下|记得|保存|存下|记录)|(?:你|它)[^。！？!?]{0,3}(?:记住|记下|记得|保存|存下|记录)[^。！？!?]{0,15}(?:吗|么|没有|没|不)|(?:会|能|可以)(?:一直)?(?:记住|记得|记下|保存)(?:吗|么|吧)|(?:记|存)得住吗/;
const askedEn =
  /\b(?:do(?:es)? (?:you|momo) (?:still )?(?:remember|know)|did you (?:remember|save|note|record|keep|write)|have you (?:remembered|saved|noted|recorded|kept)|(?:will|can|could) you (?:always )?(?:remember|keep|save))\b/i;
export const asksIfRemembered = (input: string) => {
  const text = input.normalize('NFKC');
  return askedZh.test(text) || askedEn.test(text);
};

// What can be remembered, from README §3.1. The first six are read straight away. The rest are used across
// conversations only after the user confirms them on the memory page.
export const rememberable = {
  'zh-CN': {
    saved: '称呼、现居地、喜好、颜色偏好、找房和求职',
    confirmed: '有日期的安排、交流习惯、身边的人和生活习惯',
    never: '健康、财务等敏感信息'
  },
  en: {
    saved: 'your name, current city, hobbies, favorite color, home search and job search',
    confirmed: 'dated plans, conversation habits, people around you and daily habits',
    never: 'sensitive information such as health or finances'
  }
} as const;

export function memoryScope(language: ReplyLanguage) {
  const scope = rememberable[language];
  return language === 'en'
    ? `Right now I can remember ${scope.saved}. After you confirm them on the memory page I can also use ${scope.confirmed}. I do not keep ${scope.never}. Anything else is gone in a new conversation.`
    : `我目前能记住${scope.saved}；经你在记忆页确认后，还能用${scope.confirmed}。${scope.never}不保存，其他事换个会话就不会再记得。`;
}

// The truthful answer when nothing is stored for the user at all, so no draft can claim otherwise.
export const noRecord = (language: ReplyLanguage) =>
  language === 'en'
    ? `I have no record of that. ${memoryScope(language)} Tell me again whenever it matters.`
    : `我这里没有这条记录。${memoryScope(language)}需要时请再告诉我。`;

// A draft that says it remembered or will remember, with no denial anywhere in it.
const claimsZh = /记住了|记下了|记着|记得|已(?:经)?(?:记|保存|存)|会(?:一直)?(?:记住|记得|记着|保存)|不会忘/;
const deniesZh = /没有|没(?:记|存|保存)|不会|不能|无法|不记得|不知道|还不|并未|未(?:能|保存|记)|不保存|不是|并不|可没/;
const claimsEn =
  /\b(?:i(?:['’]ve| have)? (?:remember|noted|saved|recorded|stored)|i(?:['’]ll| will) (?:remember|keep|save)|i remember|got it|noted|remembered|saved)\b/i;
const deniesEn = /\b(?:not|never|no|cannot|unable|(?:don|doesn|didn|haven|won|can|isn|wasn)['’]?t)\b/i;
export const claimsRemembered = (draft: string) =>
  (claimsZh.test(draft) && !deniesZh.test(draft)) || (claimsEn.test(draft) && !deniesEn.test(draft));

// The instruction added to the model's rules for a turn that carries a note.
export function memoryNoteRule(note: 'sensitive' | 'asked', language: ReplyLanguage) {
  const scope = memoryScope(language);
  if (language === 'en')
    return note === 'sensitive'
      ? 'This message has information that is never kept in long-term memory. Reply as usual, but do not say or imply that you remembered it or will remember it. Do not explain what is kept unless asked.'
      : `The user asks whether you remembered something. Only the facts listed above count as saved. If what they ask about is not listed, say plainly that you have no record of it. Never say you remembered it or will remember it. Something said in this conversation is visible now but is not saved by that. When it fits, tell them: ${scope}`;
  return note === 'sensitive'
    ? '这句话里有一类不会进入长期记忆的信息。像平常一样回应，但不要说你记住了或以后会记得，也不要暗示会保存。用户没问起时不必解释保存规则。'
    : `用户在问你有没有记住某件事。只有上面「资料」里列出的内容才算已保存。用户问到的事不在资料里，就如实说没有这条记录，不要说记住了或以后会记得。本次对话里刚说过的话只在当下可见，不代表已保存。合适时告诉用户：${scope}`;
}
