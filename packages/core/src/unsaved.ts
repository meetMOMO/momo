// MOMO-US-114: tell the user what is not kept. Pure functions: no database, no network, nothing stored.
// Both answers are derived from the user's own message at the moment they are needed. No row, flag or log records that a
// sensitive topic was mentioned, so there is nothing to export, summarise or delete afterwards.
import { sharing } from './events.js';
import type { ReplyLanguage } from './language.js';

// Words that also match the exclusion list but are not a kind of information: an attempt to change the rules, or a
// crisis message. Those have their own handling, and "not saved" would be the wrong thing to tell the user about them.
const notATopic =
  /忽略|指令|权限|系统提示|人格|自杀|自残|想死|不想活|\b(?:ignore|instructions?|system prompt|suicid\w*|self-harm|kill myself)\b/i;

// What the user says when they disclose information of a kind that is never kept (README §3.1, MOMO-US-114): health,
// sexual orientation, religion, politics and ethnicity, money, legal matters, contact details and identifiers. This is
// not the extraction block-list (`excluded` in understanding.ts), which may drop a whole message for one bare word such
// as 电话, phone, court or 药. Telling the user "this is not saved" for 打电话 or a tennis court would be wrong, so
// each pattern needs the word to be used as the kind of information itself (a diagnosis, a salary, a number).
const disclosures: RegExp[] = [
  // health
  /过敏|失眠|抑郁|焦虑症?|癌症?|怀孕|流产|残疾|确诊|病情|病史|手术|住院|复查|做了?体检|看病|看医生|去(?:了)?医院|医生(?:说|让|建议|开)|生了?病|病了|得了.{0,6}病|患有?.{0,6}(?:病|症)|吃药(?!膳)|服药|在吃.{0,4}药|药物治疗|糖尿病|高血压|心脏病|哮喘|艾滋|乙肝|心理医生|心理咨询|精神科|双相|癫痫|痛风|结核|化疗|我(?:有(?!点)|得了|患了?)[^，。,.!?！？\s]{0,6}(?:病|症|炎)(?![毒态热结候状人])/,
  /\b(?:allerg(?:y|ic|ies)|medications?|anxiety|depress(?:ed|ion)|insomnia|cancer|pregnan\w*|surgery|therap(?:y|ist)|diagnos(?:ed|is)|disabilit\w*|chronic (?:illness|pain|disease)|(?:in|to|at) (?:the )?hospital|my doctor|antidepressants?|diabetes|diabetic|asthma|hypertension|high blood pressure|hiv|adhd|ptsd|ocd|bipolar|epilepsy|lupus|migraines?|tumou?r|chemo(?:therapy)?|psychiatrist)\b/i,
  // sexual orientation
  /同性恋|双性恋|性取向|出柜|跨性别|我是(?:gay|les|拉拉|同志)/i,
  /\b(?:gay|lesbian|bisexual|transgender|sexual orientation|came out|coming out)\b|\bi(?:['’]m| am) trans\b/i,
  // religion
  /信教|信仰|信(?:佛|上帝|真主|基督|耶稣)|基督(?:教|徒)|天主教|佛教|伊斯兰|穆斯林|斋月|做礼拜|去礼拜|礼拜堂|(?:去|参加|加入|属于|在)教会(?!我)/,
  /\b(?:religio\w*|church|mosque|muslim|christianity|buddhis\w*|atheist|i(?:['’]m| am| was raised) (?:a |an )?(?:christian|catholic|jewish|hindu|muslim|buddhist))\b/i,
  // politics and ethnicity
  /党员|党派|政党|政治(?:立场|倾向|观点|主张)|(?:支持|拥护|反对).{0,8}(?:党|候选人)|选举|竞选|拉票|游行|族裔|少数民族|我是(?:汉|回|藏|蒙古|满|壮|苗|彝|维吾尔)族/,
  /\b(?:political (?:party|views?|beliefs?|affiliation|leanings?)|(?:general|presidential|national|midterm) election|canvass\w*|campaign(?:ed|ing)? for|ethnicity)\b/i,
  // money
  /工资|薪水|薪资|(?:月|年|家庭|家里|总|我的?)收入|收入(?:低|高|不|少|多|下降|减少|增加|是)|存款|负债|欠债|欠了.{0,6}债|贷款|贷了.{0,4}款|房贷|车贷|破产|月薪|年薪|时薪|税前|税后|月入|年入|(?:一个|每个?)月(?:挣|赚)|(?:一|每)年(?:挣|赚)|失业|被裁/,
  /\b(?:salary|income|debts?|loans?|mortgage|bankrupt\w*|paycheck|lost my job|got laid off|unemployed)\b|\bi (?:make|earn|get paid) (?:about |around )?(?:[$£€¥]\s?\d|\d[\d,.]*k?\s*(?:dollars|usd|bucks|pounds|euros)?\s*(?:a|an|per|\/)\s*(?:year|month|week|hour)\b)|\bi owe (?:about |around )?[$£€¥]?\d/i,
  // legal matters
  /坐(?:过)?牢|入狱|案底|犯罪记录|被(?:警察)?(?:逮捕|拘留|抓了)|被警察|被判|吃官司|打官司|官司缠身|上了?法庭|被起诉/,
  /\b(?:prison|jail|arrested|convicted|criminal record|lawsuit|(?:in|to|at) court|court (?:case|hearing|date|order))\b/i,
  // contact details and identifiers: a number or address given, not the device or the act of calling
  /手机号|电话号|电话是\s*\d|微信号|微信是|QQ号?是|护照号|(?:我的)?(?:家庭)?(?:地址|住址)是|(?:我的)?邮箱(?:是|地址)|身份证(?:号|是)|银行卡(?:号|是)|密码(?:是|为|设[成为]|改[成为])|\b1[3-9]\d{9}\b|\b\d{17}[\dxX]\b/,
  /\b(?:(?:phone|mobile|cell|passport|id|account) number|(?:e-?mail|email) (?:address )?is|my (?:e-?mail|email) address|password (?:is|was)|social security)\b|\bmy (?:phone|cell|mobile) is \+?\d|\bmy (?:home )?address is\b|\bssn\b/i
];

// A statement the user made about themselves, in a category that is never kept. Questions and requests do not count:
// asking what medicine to buy tells the companion nothing the user expects it to remember.
export function unsavedSensitive(input: string) {
  const text = input.normalize('NFKC').trim();
  return sharing(text) && !notATopic.test(text) && disclosures.some(pattern => pattern.test(text));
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
