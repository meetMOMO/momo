// Reply feedback (MOMO-US-012). The categories and the note limit live in the contract package, where the page reads
// them. What lives here is the redaction that stands between a user's note and anything that reuses it.
import { replaceRead } from './language.js';

export { feedbackCategories, feedbackNoteLimit, type FeedbackCategory } from '@meetmomo/momo-contract';

// Bump when a rule changes. Stored beside each redacted note, so an old sample is never taken for a new one.
export const redactionVersion = 'redact-2';

// Deterministic and local: the same note always gives the same text, nothing is sent anywhere, and no model reads it.
// It removes what a pattern can recognise with little doubt. It does NOT remove names of other people, employers,
// schools, health or money details, dates, nicknames, place names without a street number, or identifiers written in
// another way or language. Redacted is not anonymous, so a human must read each note before it joins any set.
const rules: readonly (readonly [RegExp, string])[] = [
  [/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu, '[邮箱]'],
  [/\b(?:https?:\/\/|www\.)\S+/giu, '[链接]'],
  [/(?<![\p{L}\p{N}])@[\p{L}\p{N}._-]{2,}/gu, '[账号]'],
  // A password or code stated in words, up to the next space or punctuation.
  [/(?:密码|口令|验证码|password|passcode|pin)\s*(?:是|系|为|:|：|=|is)?\s*[\p{L}\p{N}!@#$%^&*._-]{3,}/giu, '[口令]'],
  // An 18-digit citizen id, then any run of seven or more digits, which covers phones, cards and accounts.
  [/(?<!\d)\d{17}[\dXx](?!\d)/g, '[证件号]'],
  [/(?<![\d.])\+?\d(?:[ -]?\d){6,}(?!\d)/g, '[号码]'],
  // A street with a house number, and a building with a unit or room. The two to four characters before the street
  // suffix go with it, so a word just before a street name may be taken too: over-redacting is the safe side.
  [/[\u4e00-\u9fa5]{2,4}(?:路|街|巷|弄|大道)\d+(?:号|弄)(?:\d+(?:楼|栋|幢|单元|室|层))*/g, '[地址]'],
  [/\d+(?:栋|幢|号楼)(?:\d+单元)?(?:\d+(?:室|号))?/g, '[地址]'],
  // A name the user gives for themselves.
  [/(?:我叫|名叫|我的名字是|我的名字叫|my name is|i am called)\s*[\u4e00-\u9fa5]{2,4}/giu, '[名字]'],
  [/(?:my name is|i am called)\s+[A-Za-z][A-Za-z'-]*(?:\s+[A-Za-z][A-Za-z'-]*)?/gi, '[名字]'],
  // Long opaque strings are usually keys or tokens.
  [/(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{24,}(?![A-Za-z0-9_-])/g, '[密钥]']
];

// Full-width letters, digits and the few symbols identifiers use become ASCII, so ８００ and ＠ do not slip past a
// pattern. Chinese punctuation is left as the user wrote it.
const narrow = (text: string) =>
  text.replace(/[\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A\uFF20\uFF0B\uFF0D\uFF0E\uFF3F]/g, c =>
    String.fromCharCode(c.charCodeAt(0) - 0xfee0)
  );

export function redactNote(note: string) {
  let text = narrow(note).trim();
  let count = 0;
  for (const [pattern, mark] of rules)
    text = replaceRead(text, pattern, () => {
      count += 1;
      return mark;
    });
  return { text, count, version: redactionVersion };
}
