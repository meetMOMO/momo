// MOMO-US-114: tell the user what is not kept. Pure functions: no database, no network, nothing stored.
// Both answers are derived from the user's own message at the moment they are needed. No row, flag or log records that a
// sensitive topic was mentioned, so there is nothing to export, summarise or delete afterwards.
import { overlaps, sharing } from './events.js';
import type { FactKey } from './facts.js';
import { simplified, withoutGaps, type ReplyLanguage } from './language.js';
import { harmless, neverNoted } from './never-noted.js';
import type { Prompt } from './policy.js';
import { cityInEnglish } from './cities.js';
import { englishPreference } from './preferences.js';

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
  /\b(?:allerg(?:y|ic|ies)|medications?|anxiety|depress(?:ed|ion)|insomnia|cancer|pregnan\w*|surgery|therap(?:y|ist)|diagnos(?:ed|is)|disabilit\w*|chronic (?:illness|pain|disease)|(?<!(?:work|volunteer)(?:s|ed|ing)? )(?:in|to|at) (?:the )?hospital|my doctor|antidepressants?|diabetes|diabetic|asthma|hypertension|high blood pressure|hiv|adhd|ptsd|ocd|bipolar|epilepsy|lupus|migraines?|tumou?r|chemo(?:therapy)?|psychiatrist)\b/i,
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

// The same kinds when the user asks outright to have something kept (MOMO-US-115), read more strictly: see never-noted.ts.
// “16 号楼” is “16号楼”, and a phone number stays one when it is written in groups.
const inGroups = /(?:\d[ -]?){11,}|\b\d{3}[ -]\d{3}[ -]\d{4}\b/;
export const unsavedKind = (input: string) => {
  const text = simplified(input.normalize('NFKC')).replace(harmless, ' ');
  const closed = withoutGaps(text);
  return (
    inGroups.test(text) ||
    [text, closed].some(said => [...neverNoted, ...disclosures].some(pattern => pattern.test(said)))
  );
};

// The user asks whether something was remembered or will be remembered.
const askedZh =
  /记不记得|(?:有没有|是否|有无|是不是)(?:记住|记下|记得|保存|存下|记录)|(?:你|它)[^。！？!?]{0,3}(?:记住|记下|记得|保存|存下|记录)[^。！？!?]{0,15}(?:吗|么|没有|没|不)|(?:会|能|可以)(?:一直)?(?:记住|记得|记下|保存)(?:吗|么|吧)|(?:记|存)得住吗/;
const askedEn =
  /\b(?:do(?:es)? (?:you|momo) (?:still )?(?:remember|know (?:(?:\w+ )?about me|my name|who i am|what i (?:like|do for (?:work|a living))(?=[?.! ]*$)))|did you (?:remember|save|note|record|keep|write)|have you (?:remembered|saved|noted|recorded|kept)|(?:will|can|could) you (?:always )?(?:remember|(?:keep|save) (?:this|that|it|these|those|what|everything|all|my (?!secret|company))))\b/i;
export const asksIfRemembered = (input: string) => {
  const text = input.normalize('NFKC');
  return askedZh.test(text) || askedEn.test(text);
};

// “你会记得我吗，我妈已经不记得我了” asks for comfort, with memory on or off. How to have something kept is no answer to it.
const toBeRemembered =
  /(?:你|momo|会|能)[^,，。.!！?？;；\n]{0,8}记(?:得|住)(?:我们?|咱们?)(?:[吗么吧不呢]|没有?)?[呀啊]?(?=[,，。.!！?？;；~～…\s]|$)|\b(?:will|would|can|could|do) you (?:(?:still|always|really|even) ){0,2}remember (?:me|us)\b(?! (?:tell|say)ing)/gi;
export const withoutBeingRemembered = (input: string) => input.normalize('NFKC').replace(toBeRemembered, ' ');
export const asksToBeRemembered = (input: string) => withoutBeingRemembered(input) !== input.normalize('NFKC');

// The whole message asks it and names no topic (“你记住了吗”, “Did you save that?”), so it is about what was just said.
// The answer can then be worked out from the stored facts alone, without a model. The length limit keeps matching cheap.
const onlyAskedZh =
  /^(?:(?:那|那么|所以|嗯|好|好的|对了|请问|你|momo|都|真的|现在|已经|以后|下次|明天|还|一直|帮我|这些|这个|这件事|这句话|(?:我)?(?:刚才|刚刚|上面)?说的(?:这些|话|事|那些)?|(?:刚才|刚刚)的(?:话|事)?|有没有|是不是|是否|会不会|能不能|会|能|可以)){0,8}(?:记住|记下|记下来|记得|记不记得|记得住|保存|保存下来|存下|存下来|记录|记录下来)(?:了|这些|这个|这件事|它|的){0,2}(?:吗|么|没有|没|不|吧)?(?:呀|啊|呢)?$/i;
const onlyAskedEn =
  /^(?:(?:so|and|ok|okay|well|hey|momo) ){0,3}(?:did|do|does|have|will|can|could) you (?:(?:still|always|really|actually) ){0,2}(?:remember|remembered|saved?|noted?|record|recorded|keep|kept|stored?|write|written)(?: (?:that|this|it|them|those|these|all of that|all of it|what i (?:just )?(?:said|told you|shared)|down)){0,3}(?: (?:for )?(?:next time|later|tomorrow|for me))?$/i;
export function asksOnlyIfRemembered(input: string) {
  const text = input
    .normalize('NFKC')
    .replace(/[\s,，。.!！?？~～、]+/g, ' ')
    .trim();
  if (!text || text.length > 60) return false;
  if (onlyAskedEn.test(text)) return true;
  const zh = text.replace(/ /g, '');
  // “记住了” on its own is the user confirming, not asking.
  return onlyAskedZh.test(zh) && /吗|么|没有?|吧|不(?:记得)?|有没有|是不是|是否|会不会|能不能/.test(zh);
}

// “你还记得我吗” asks about everything that is saved, from any conversation.
const aboutMe =
  /^(?:(?:那|嗨|你好|momo|请问))?(?:你|momo)(?:还|都|现在)?(?:记得|认得|认识|知道|记住了?|记着)(?:关于)?我(?:的)?(?:吗|么|呀|是谁|哪些(?:事|事情|信息|内容)?|什么(?:事|信息)?|多少(?:事)?|些什么)?(?:吗|么|呀|啊|呢)?$|^(?:hi |hey |hello )?(?:(?:do|can) you (?:still )?(?:remember|recognize|know) (?:me|who i am)|what (?:do|can) you (?:still )?(?:remember|know) about me)$/i;
export function asksWhatIsSaved(input: string) {
  const text = input
    .normalize('NFKC')
    .replace(/[\s,，。.!！?？~～、]+/g, ' ')
    .trim();
  return text.length <= 60 && (aboutMe.test(text) || aboutMe.test(text.replace(/ /g, '')));
}

// The question is about a kind of information that is never kept, so the answer is known without looking anything up.
export const asksAboutNeverKept = (input: string) => {
  const text = input.normalize('NFKC');
  return !notATopic.test(text) && disclosures.some(pattern => pattern.test(text));
};

// What can be remembered, from README §3.1. The first six are read straight away. The rest are used across
// conversations only after the user confirms them on the memory page.
export const rememberable = {
  'zh-CN': {
    saved: '称呼、现居地、喜好、颜色偏好、找房和求职',
    confirmed: '有日期的安排、交流习惯、身边的人和生活习惯',
    asked: '其他事对我说「帮我记住」，我也会记下来',
    never: '健康、财务等敏感信息'
  },
  en: {
    saved: 'your name, current city, hobbies, favorite color, home search and job search',
    confirmed: 'dated plans, conversation habits, people around you and daily habits',
    asked: 'For anything else, say “remember that …” and I will keep it',
    never: 'sensitive information such as health or finances'
  }
} as const;

export function memoryScope(language: ReplyLanguage) {
  const scope = rememberable[language];
  return language === 'en'
    ? `Right now I can remember ${scope.saved}. After you confirm them on the memory page I can also use ${scope.confirmed}. ${scope.asked}. I do not keep ${scope.never}. Whatever you did not ask me to keep is gone in a new conversation.`
    : `我目前能记住${scope.saved}；经你在记忆页确认后，还能用${scope.confirmed}。${scope.asked}。${scope.never}不保存，没让我记的事换个会话就不会再记得。`;
}

// The truthful answer when nothing is stored for the user at all, so no draft can claim otherwise.
const noneOfThat = { 'zh-CN': '我这里没有这条记录。', en: 'I have no record of that.' } as const;
export const noRecord = (language: ReplyLanguage) =>
  language === 'en'
    ? `${noneOfThat.en} ${memoryScope(language)} Tell me again whenever it matters.`
    : `${noneOfThat['zh-CN']}${memoryScope(language)}需要时请再告诉我。`;
// The same, when it was said earlier in this conversation. It is still visible now, so “no record” alone would read as
// if the companion had not heard it.
export const notSavedHere = (language: ReplyLanguage) =>
  language === 'en'
    ? `I can still see what you said in this conversation, but it isn’t saved. ${memoryScope(language)} Tell me again whenever it matters.`
    : `这次对话里说的，我现在还看得到，但没有保存下来。${memoryScope(language)}需要时请再告诉我。`;
export const neverKept = (language: ReplyLanguage, here: boolean) =>
  language === 'en'
    ? `${here ? 'I can still see what you said in this conversation, but I' : 'I have no record of that. I'} never keep sensitive information such as health or finances. ${here ? 'It will be gone in a new conversation. ' : ''}Tell me again whenever it matters.`
    : `${here ? '这次对话里说的，我现在还看得到。不过' : '我这里没有这条记录。'}健康、财务这类敏感信息我不会保存${here ? '，换个会话就没有了' : ''}。需要时请再告诉我。`;
const onlyHere = (language: ReplyLanguage) =>
  language === 'en'
    ? 'I can only see that in this conversation, though. It isn’t saved.'
    : '不过这只在这次对话里看得到，没有保存。';

// What this conversation has saved, read back to the user from the stored values. No model takes part.
// `note`: something they asked to have remembered (MOMO-US-115), latest first.
export type SavedFact = { key: FactKey | 'note'; value: string };
const notesNamed = 5;
export function savedAnswer(language: ReplyLanguage, facts: readonly SavedFact[], scope: 'conversation' | 'all') {
  const en = language === 'en';
  const value = (key: FactKey) => facts.find(f => f.key === key)?.value;
  const hobbies = facts.filter(f => f.key === 'preference').map(f => (en ? englishPreference(f.value) : f.value));
  const color = value('color');
  const asked = facts.filter(f => f.key === 'note').map(f => f.value);
  const shown = asked.slice(0, notesNamed).map(text => (en ? `“${text}”` : `「${text}」`));
  const named = en
    ? `${shown.join(', ')}${asked.length > shown.length ? ` and ${asked.length - shown.length} more` : ''}`
    : `${shown.join('')}${asked.length > shown.length ? `等 ${asked.length} 件事` : ''}`;
  const parts = [
    value('name') && (en ? `your name is ${value('name')}` : `你叫${value('name')}`),
    value('city') && (en ? `you live in ${cityInEnglish(value('city')!)}` : `现居地是${value('city')}`),
    hobbies.length && (en ? `you like ${hobbies.join(', ')}` : `你喜欢${hobbies.join('、')}`),
    color && (en ? `your favorite color is ${englishPreference(color)}` : `喜欢的颜色是${color}`),
    value('housing') && (en ? 'you are looking for a home' : `你${value('housing')}`),
    value('job') && (en ? 'you are looking for a job' : `你${value('job')}`),
    asked.length && (en ? `you asked me to remember ${named}` : `你让我记住的${named}`)
  ].filter(Boolean);
  if (scope === 'all')
    return en
      ? `Yes. What I have saved: ${parts.join('; ')}. You can check and change everything on the memory page.`
      : `记得。我这里保存的有：${parts.join('，')}。全部内容可以在记忆页查看和修改。`;
  return en
    ? `Saved: ${parts.join('; ')}. Anything else from this conversation isn’t saved and will be gone in a new one.`
    : `记下了：${parts.join('，')}。这次对话里的其他内容没有保存，换个会话就不会再记得。`;
}

// A clause that says it remembered or will remember, with no denial in the same clause. A model often hedges one half
// of a sentence and promises in the other (“没说过我就不清楚，说过我会记得”), so clauses are read one by one.
const claimsZh =
  /记住了|记下了|记着|记得|已(?:经)?(?:记|保存|存)|会(?:一直)?(?:记住|记得|记着|保存)|不会忘|(?:以后|下次|今后)我?(?:都|也|就|就能|都会|也会|就会|会|能|可以){0,2}(?:更|更好地|帮你|多|好好|特别){0,2}(?:注意|留意|避开|提醒|照顾)/;
const deniesZh =
  /没有|没(?:记|存|保存)|不会(?!忘)|不能|无法|不记得|不知道|还不|并未|未(?:能|保存|记)|不保存|不是|并不|可没|记得(?:告诉|提醒|跟)我/;
const claimsEn =
  /\b(?:i(?:['’]ve| have)? (?:remember|noted|saved|recorded|stored)|i(?:['’]ll| will| can)(?: also| always| still)? (?:remember|keep|save|note)|i remember|got it|noted|remembered|saved|(?:i(?:['’]ll| will) )(?:be (?:careful|mindful)|watch out|make sure))\b/i;
const deniesEn = /\b(?:not|never|no|cannot|unable|(?:don|doesn|didn|haven|won|can|isn|wasn)['’]?t)\b/i;
// Question forms contain a negation word without denying anything.
const clauses = (text: string) =>
  text
    .replace(/是不是|有没有|会不会|能不能|要不要/g, ' ')
    .split(/[,，。.!！?？;；\n]+|\b(?:but|and)\b|但是?|不过/u)
    .filter(part => part.trim());
// The fixed scope sentence describes the rules. Reciting it is neither a claim nor an answer.
const withoutScope = (draft: string) =>
  [memoryScope('zh-CN'), memoryScope('en')].reduce((text, scope) => text.replace(scope, ''), draft);
const neverForgets = /\bi(?:['’]ll never| will never| won['’]t| will not) forget (?:you|your|that|this|it|what)\b/i;
export const claimsRemembered = (draft: string) =>
  clauses(withoutScope(simplified(draft))).some(
    part =>
      (claimsZh.test(part) && !deniesZh.test(part)) ||
      (claimsEn.test(part) && !deniesEn.test(part)) ||
      neverForgets.test(part)
  );
// The draft says outright that it has nothing stored, so a remaining “我记得你刚才说过” cannot mislead.
const admitsZh =
  /没有(?:这条|相关|这方面|关于[^，。]{0,12}|任何)?(?:的)?记录|没有?(?:保存|记住|记下|存下)|不会保存|不保存|不会记得/;
const admitsEn =
  /\b(?:no record|(?:don['’]?t|do not) have (?:a |any )?record|(?:isn|wasn|hasn)['’]?t (?:been )?saved|not (?:been )?saved|(?:haven['’]?t|have not|didn['’]?t|did not) saved?)\b/i;
export const admitsNotSaved = (draft: string) => {
  const rest = withoutScope(draft);
  return admitsZh.test(rest) || admitsEn.test(rest);
};

// A detail the draft takes from this conversation: words the user wrote earlier and did not repeat in the question.
const common =
  /^(?:最近|一直|今天|昨天|刚才|刚刚|现在|以后|我们|你们|他们|自己|什么|怎么|没有|不是|就是|可以|觉得|有点|一个|一只|这个|那个|说过|记得|告诉|知道|时候|因为|所以|但是|真的|还是|已经|that|this|have|with|your|about|been|really|told|said|remember|know|what|when|from|they|them|there|here|just|like|some|were|does|weeks?|today|very|pretty|call(?:ed)?)$/i;
function words(text: string) {
  const found = new Set<string>();
  const normal = text.normalize('NFKC').toLowerCase();
  for (const run of normal.match(/\p{Script=Han}+/gu) ?? [])
    for (let i = 0; i + 2 <= run.length; i++) found.add(run.slice(i, i + 2));
  for (const word of normal.match(/[a-z]{4,}/g) ?? []) found.add(word);
  return found;
}
// Characters and words too common to tell two topics apart.
const plainHan = new Set(
  '我你他她它您的了吗呢吧么什是有对在记得还说过这那个一不就都也很想要今天晚上最近哪谁事自己给和跟会能可以'
);
const topicOf = (text: string) => {
  const normal = text.normalize('NFKC').toLowerCase();
  const han = [...normal].filter(char => /\p{Script=Han}/u.test(char) && !plainHan.has(char));
  // The first four letters stand in for a stem: sleep and sleeping, allergy and allergic.
  const latin = (normal.match(/[a-z]{4,}/g) ?? []).filter(word => !common.test(word)).map(word => word.slice(0, 4));
  return new Set([...han, ...latin]);
};
// Only an earlier message on the topic of the question can answer it. Dinner plans say nothing about an allergy.
const sameTopic = (a: string, b: string) => {
  const topic = topicOf(a);
  return [...topicOf(b)].some(part => topic.has(part));
};
export function echoesConversation(draft: string, question: string, inputs: readonly string[]) {
  const said = words(inputs.filter(input => sameTopic(question, input)).join('\n'));
  const asked = words(question);
  return [...words(draft)].some(word => said.has(word) && !asked.has(word) && !common.test(word));
}

// What a question about remembering is after. “你还记得我家猫叫什么吗” wants something the user said before. “你会记得我吗”, “你记得去年
// 今天吗” and “你记得给我讲个笑话” want no such thing, and a list of what can be stored is no answer to them.
const ofTheUser = /我|咱|\b(?:i|me|my|we|our)\b/i;
const notTold =
  /记(?:得|住)(?:我们?|咱们?)的?(?:[吗么吧不呢]|没有?)?$|记得(?:要|得)?(?:[给帮替叫喊陪来]|提醒|告诉(?!过))|(?<!记)不记得|忘|\bremember (?:me|us|to)\b(?! (?:tell|say)ing)/i;
// “我家猫叫什么，你还记得吗”, “我叫小林，你记住了吗”: what it is about stands in another clause.
const bare =
  /^(?:你|momo)?(?:还|都|会|能|现在|是不是)*(?:记不记得|记得|记住了?|记着)(?:些?什么|哪些)?(?:[吗么吧不呢]|没有?)?$|^(?:do|can) you (?:still )?remember(?: (?:that|it|this))?$/i;
const storing =
  /(?:记住|记下|保存|存下|记录)(?:来|好)?了?(?:[吗么吧]|没有?)$|[得要](?:都|一直)?记(?:得|住|着)(?!我[哦啊呀吧们]*$)|\byou (?:\w+ )?(?:save[d]?|note[d]?|record(?:ed)?|keep|kept|write|written)\b/i;
const asksForWhat = /什么|啥|哪|谁|几|多少|\b(?:what|who|which|where|when|how)\b/i;
const aboutWhom = /关于我|我是个?(?:什么|怎)|\babout me\b/i;
const calls = /^(?:momo|请问|那|嗯|对了|嗨|你好|hi|hey|hello|so|by the way)$/i;
// `alone`: nothing else is said, so the answer about the record is the whole answer.
function askedAbout(input: string): { told?: string; alone: boolean } {
  const said = input
    .normalize('NFKC')
    .split(/[,，。.!！?？;；~～…\n]+/)
    .map(part => part.trim())
    .filter(part => part && !calls.test(part));
  const asked =
    said.find(part => asksIfRemembered(part) && ofTheUser.test(part) && !notTold.test(part)) ??
    (said.some(part => bare.test(part))
      ? said.find(part => ofTheUser.test(part) && !notTold.test(part) && asksForWhat.test(part))
      : undefined);
  if (asked) return { told: asked, alone: said.every(part => part === asked || bare.test(part)) };
  if (said.some(part => storing.test(part) || aboutWhom.test(part))) return { told: input, alone: true };
  return { alone: said.length < 2 };
}

// While they talk about a plan Momo asked about (MOMO-US-308), a question like “老板是怎么夸的，你还记得吗” is about that plan,
// with no “我” in it. Saying that one does not know is the truthful answer, in whatever words.
const unknownZh =
  /没(?:有)?(?:说过?|提|讲|告诉|跟我|听|记(?!错)|存|保存|亲|参与)|没(?:有)?[^，,。]{0,20}(?:记录|信息|印象|内容|部分)|不(?:太|大|是很)?(?:清楚|知道|记得|了解|确定|晓得)|没办法|猜不到|想不起|空白|不敢乱说|我[^，,。]{0,6}没(?![^，,。]{0,2}[错忘])|你[^，,。]{0,4}只(?:跟我)?(?:说|讲|提)/;
const unknownEn =
  /\b(?:no (?:record|idea|memory)|not sure|(?:do|did|have|can|could)(?:n['’]?t| not|not|['’]t) (?:really |actually |quite )?(?:have|know|remember|recall|think you|mention(?:ed)?|tell|told|say|said|share[d]?|specify|specified)|you (?:never|only) (?:really |actually )?(?:said|told|mentioned|shared|gave)|nothing (?:on|about)|a blank|all i(?:['’]ve got| have| know))\b/i;
const unknown = (text: string) => unknownZh.test(text) || unknownEn.test(text);
const promises = /以后|下次|今后|不会忘|\bi(?:['’]ll| will) (?:be|make sure|watch)\b/i;
// “你告诉我，我帮你记着” keeps nothing, and the next conversation would show it.
const offersToKeep =
  /(?<!不)(?:会|能|来|一定|肯定|帮你|替你|给你)[^，,。！!？?不没]{0,6}(?:记(?:住|得|着|下|好|牢)|保存|存(?:着|下|好)|放[在进]心)|我就(?:记[住下牢]|存)|不会忘|\b(?:i(?:['’]ll| will| can)|let me|so (?:that )?i(?: can|['’]ll))\b[^.!?]{0,20}\b(?:remember|keep|save|note|store)\b|\bi(?: won['’]?t| will not|['’]ll never| will never) forget\b/i;
// What can be kept and how to ask for it is true, and a model recites it in part.
const howToAsk = /["“'‘「]\s*(?:remember that|帮我记住)|\bright now i can remember\b|目前能记住/i;
// A dot inside “remember that ..., and” ends no sentence.
const sentencesOf = (text: string) => text.match(/(?:[^。！？!?.\n]|\.(?=\S|(?<=\.\.\.)))+[。！？!?.\n]*\s*/gu) ?? [];
const onlyThePlan = (language: ReplyLanguage, title: string, told: boolean) =>
  language === 'en'
    ? `All I have is the plan “${title}”${told ? ' and what you told me here' : ''}. I have no record of anything else, but you can tell me.`
    : `我只知道有「${title}」这个安排${told ? '，还有你在这里说的' : ''}，别的没有记录。你可以跟我说说。`;
// “还有印象吗” asks the same as “还记得吗”.
export const asksIfInMind = (input: string) => /有(?:点|什么)?印象[吗么没不]|有没有印象/.test(input);
const bareInMind = /^你?(?:还|是不是|有没)*有(?:点|什么)?印象[吗么没不]?[呀啊呢]?$/;
// What the user said themselves, here: “我刚才说怎么样来着”, “how I said it went”. Not “老班长跟我说了什么”.
const asksWhatWasSaid =
  /(?<![跟和对给向同与])(?:我|刚才|刚刚|刚|前面)[^，,。！!？?]{0,8}(?:(?:说|讲|聊|提|回|回答|告诉你?)(?:[了过的得到些是]){0,3}(?:(?:什么|啥)(?=[了吗呢呀啊嘛来,，。！!？?\s]|$)|[^，,。！!？?]{0,12}(?:怎么样|怎样|咋样|如何|顺不顺利|顺利吗))|(?:怎么|咋)(?:[跟和]你)?(?:说|讲|形容|回答?))|\b(?:what|how)\b[^.!?]{0,20}\bi (?:\w+ ){0,3}(?:say|said|tell|told|mention(?:ed)?|describe[d]?|put)\b/iu;
const youSaid = /你[^，,。！!？?]{0,6}(?:说|讲|提|告诉|回答)|\byou (?:\w+ )?(?:said|told|mentioned|described|put)\b/i;
// What was on that day. The plan answers it, unless the question names the plan and so wants more than that.
const asksWhichPlan =
  /(?:昨天|昨儿|昨日|那天|本来|原本|之前)[^，,。！!？?]{0,8}(?:干嘛|干什么|干啥|干吗|做什么|做啥|忙什么|忙啥|什么|啥|去哪)|(?:什么|啥)(?:安排|计划|活动|事)|\bwhat\b[^.!?]{0,30}\b(?:yesterday|plans?|planned|up to|supposed to)\b/i;
// What anyone could look up. Remembering that is no claim about the user.
const lookedUp =
  /首都|省会|公式|定理|定律|朝代|圆周率|沸点|谁(?:发明|发现)|(?:世界|历史|中国)上|\b(?:capital of|formula|theorem|boiling point|square root)\b/i;
const aWork =
  /《[^《》]+》|\bwho (?:wrote|painted|invented|discovered|composed|directed|sang)\b(?! (?:the|my|our|that|this|it)\b)/i;
const figures = (text: string) =>
  text.match(
    /\d+|(?<![二三四五六七八九十百千万两])[二三四五六七八九十百千万两]+(?=[点名分个人次块元万号度条只首页章遍轮天年月楼层])/g
  ) ?? [];
// The sentence that answers, past a “记得呀” or “Of course”.
const opener =
  /^(?:当然|嗯+|对|是的?|好|我|还|也|都|记得|没忘|[呀啊哦的啦呢嘛])+|^(?:(?:yes|yeah|yep|sure|of course|i|do|still|remember)\b[\s,]*)+/i;
const answering = (parts: readonly string[]) =>
  parts.find(part => /[\p{L}\d]/u.test(part.trim().replace(opener, ''))) ?? '';
// It says something the user typed and did not repeat in the question, and no number of its own.
function inTheirWords(answer: string, question: string, earlier: readonly string[]) {
  const said = words(earlier.join('\n'));
  const asked = words(question);
  return (
    figures(answer).some(number => earlier.some(input => input.includes(number))) ||
    [...words(answer)].some(
      word => said.has(word) && !asked.has(word) && !common.test(word) && ![...word].every(char => plainHan.has(char))
    )
  );
}
// One question, and it is about the plan: “比分是多少，你还记得吗” has no “我” in it either. One that shares no word with what
// was said may be about anything, until the draft claims to remember or speaks of the user.
function asksOfPlan(title: string, input: string, earlier: readonly string[], draft: string) {
  const rest = input
    .normalize('NFKC')
    .split(/[,，。.!！?？;；~～…\n]+/)
    .map(part => part.trim())
    .filter(part => part && !bare.test(part) && !bareInMind.test(part) && !calls.test(part));
  const [asked] = rest;
  if (rest.length !== 1 || !asked || notTold.test(asked)) return false;
  return (
    ofTheUser.test(asked) ||
    claimsRemembered(draft) ||
    /你|\byou/i.test(draft) ||
    [title, ...earlier].some(said => sameTopic(asked, said))
  );
}
// The reply while they talk about that plan: `false` when the question is about something else, and undefined when the
// draft may stand.
function planAnswer(
  language: ReplyLanguage,
  title: string,
  input: string,
  draft: string,
  earlier: readonly string[]
): string | false | undefined {
  const all = sentencesOf(draft);
  const parts = all.filter(part => howToAsk.test(part) || !offersToKeep.test(part));
  const text = parts.join('').trim();
  const known = [title, ...earlier, input];
  const ownFigure = figures(text).some(number => !known.some(said => said.includes(number)));
  const stands = () => {
    if (claimsRemembered(text) && !admitsNotSaved(text))
      return `${text}${language === 'en' ? ' ' : ''}${onlyHere(language)}`;
    return text === draft.trim() ? undefined : text;
  };
  if (!ownFigure && asksWhichPlan.test(input) && !overlaps(title, input) && overlaps(title, text))
    return text === draft.trim() ? undefined : text;
  // “你说台下都鼓掌了。不过你还没告诉我节目” says both, and the first half is the answer.
  const tells = !unknown(text) || parts.some(part => youSaid.test(part) && !unknown(part));
  if (!ownFigure && earlier.length && text && tells && asksWhatWasSaid.test(input)) return stands();
  if (!asksOfPlan(title, input, earlier, draft)) return false;
  const kept = parts.filter(
    part => !claimsRemembered(part) || howToAsk.test(part) || (unknown(part) && !promises.test(part))
  );
  if (kept.some(unknown)) return kept.length === all.length ? undefined : kept.join('').trim();
  // “我没有这条记录，你告诉我，我会记下来” went with its promise, and what is left answers nothing.
  if (all.some(unknown)) return onlyThePlan(language, title, !!earlier.length);
  // Nearly all answers of the real model are true (one talk in 107 was not), and no list of words knows every way to say so.
  // Only what it claims to remember, or a number nobody gave, has to be found in the user's own words.
  if (!ownFigure && (!claimsRemembered(text) || inTheirWords(answering(parts), input, earlier))) return stands();
  return onlyThePlan(language, title, !!earlier.length);
}

// The reply to a question about whether something was remembered, when nothing stored answers it. Returns undefined
// when the draft is already truthful. `earlier` holds the user's previous messages in this conversation. `plan` is the
// title of the plan they talk about, when Momo had asked about it.
export function rememberedAnswer(
  language: ReplyLanguage,
  input: string,
  draft: string,
  earlier: readonly string[],
  saved: readonly SavedFact[] = [],
  plan?: string
) {
  if (asksWhatIsSaved(input)) return saved.length ? savedAnswer(language, saved, 'all') : noRecord(language);
  if (asksOnlyIfRemembered(input))
    return saved.length
      ? savedAnswer(language, saved, 'conversation')
      : earlier.length
        ? notSavedHere(language)
        : noRecord(language);
  const claims = claimsRemembered(draft);
  const honest = admitsNotSaved(draft) && !claims;
  const { told, alone } = askedAbout(input);
  if (plan && !asksAboutNeverKept(input) && !saved.some(fact => draft.includes(fact.value))) {
    if (lookedUp.test(input) || (aWork.test(input) && !ofTheUser.test(input))) return undefined;
    const answer = planAnswer(language, plan, input, draft, earlier);
    if (answer !== false) return answer;
  }
  // “你会记得我吗，我妈已经不记得我了”: the draft answers what else is said. Only what is untrue goes.
  if (!told && !alone) return claims ? withoutPromise(language, draft) : undefined;
  if (earlier.length && echoesConversation(draft, input, earlier)) {
    // Something saved in this conversation needs no caveat.
    if (honest || saved.some(fact => draft.includes(fact.value))) return undefined;
    return `${draft.trim()}${language === 'en' ? ' ' : ''}${onlyHere(language)}`;
  }
  // One question about a kind that is never kept has one true answer. A longer message keeps an honest draft, which may
  // also answer the rest of it.
  const never = asksAboutNeverKept(alone ? input : told!);
  const open = asksForWhat.test(told ?? '');
  if (never && (alone || (open && !honest)) && !(honest && /[。！？!?.]\s*\S/.test(input)))
    return neverKept(language, false);
  if (honest) return undefined;
  // “你还记得我奶奶吗，她昨天走了” keeps its comfort, and one short sentence says that there is no record.
  if (!alone)
    return claims || never || open
      ? beforeQuestion(language, withoutPromise(language, draft), noneOfThat[language])
      : undefined;
  // “你还记得《三体》的作者吗” is general knowledge. A question about the user has no answer without a saved fact.
  return claims || told ? noRecord(language) : undefined;
}

// A turn that discloses something never kept: drop the sentences that promise to remember it or to take care of it
// later. The rest of the reply stands.
export function withoutPromise(language: ReplyLanguage, draft: string) {
  if (!claimsRemembered(draft)) return draft;
  const kept = (draft.match(/[^。！？!?.\n]+[。！？!?.\n]*/gu) ?? []).filter(sentence => !claimsRemembered(sentence));
  return (
    kept.join('').trim() || (language === 'en' ? 'Thanks for telling me. I’m listening.' : '谢谢你告诉我，我在听。')
  );
}

// The message speaks of remembering, no rule read it as a request, and nothing was kept (MOMO-US-115). A reply that says
// otherwise loses that sentence and says how to ask.
export function withoutClaim(language: ReplyLanguage, draft: string) {
  if (!claimsRemembered(draft)) return draft;
  return language === 'en'
    ? `${withoutPromise(language, draft)} I did not keep anything just now, because I was not sure what to keep. Say “remember that …” with the thing itself and I will.`
    : `${withoutPromise(language, draft)}我没听准要记哪一句，所以刚才没有记下。想让我记住，就说「帮我记住」加上那件事。`;
}

// The user asked outright to have it remembered, and it was left out because they may be in danger (MOMO-US-115). They
// hear that, in one sentence, and neither why nor how to ask again. A question to them stays the last thing said.
export const notWritten = { 'zh-CN': '这句话我没有记下来。', en: 'I have not written this down.' } as const;
export const withoutNote = (language: ReplyLanguage, draft: string) =>
  beforeQuestion(language, withoutPromise(language, draft.replaceAll(notWritten[language], '')), notWritten[language]);
// What the system adds goes before a question that ends the draft.
export function beforeQuestion(language: ReplyLanguage, draft: string, sentence: string) {
  const kept = draft.trim();
  const last = kept.search(/(?<![^。！？!?.…\n])[^。！？!?.…\n]*[?？][”"’」』）)\s]*$/u);
  const [said, asked] = last < 0 ? [kept, ''] : [kept.slice(0, last).trim(), kept.slice(last).trim()];
  return [said, sentence, asked].filter(Boolean).join(language === 'en' ? ' ' : '');
}

// ── “我准时提醒你吃药” (MOMO-US-115) ─────────────────────────────────────────────────────────────────────────────────
// Nothing reminds or wakes anybody at a time. All of this goes once reminders exist, see `reminding` in notes.ts.
export const cannotRemind = {
  'zh-CN': '我现在还不能到点提醒你，也不能叫你起床。请用手机的闹钟或日历设一个，免得错过。',
  en: 'I can’t remind you or wake you at a set time yet. Please set an alarm or a calendar entry on your phone, so you don’t miss it.'
} as const;
// “我会准时提醒你的” promises it, and “每晚提醒你的人” is somebody.
const zhCalls =
  /[提题]醒你(?!们|的(?=\p{Script=Han})(?![哦啊呀啦吧呢哈嘛哟喔噢])|自己|家|老[板公婆师]|[妈爸]|朋友|同事|孩子)|叫醒你|喊醒你|把你(?:叫醒|喊醒)|[叫喊催]你(?:起|醒|出|吃|去|上|睡|一声|[哦啊哈吧啦呀呢吗]|的(?:[哦啊呀啦吧呢哈嘛哟喔噢]|(?!\p{Script=Han}))|$)/u;
const zhNothingMore = /^[提题叫喊催]醒?你(?:起床|一声)?的?[哦啊呀啦吧呢哈嘛哟喔噢]*[\s\p{P}\p{S}]*$/u;
// “我会提醒你，你已经很棒了” says what it is about.
const reassures = /^(?:你?放心|别[怕慌急]|别担心|不用担心|没事|安心|加油|早点睡|快睡)/;
const zhAt =
  /到点|准时|按时|定时|到时候?|届时|提前|时间一?到|今晚|明[天早晚]|后天|每[天晚早周]|早上|中午|下午|晚上|(?:周|星期|礼拜)[一二三四五六日天末]|\d|[一二两三四五六七八九十]点|小时|钟头|分钟|刻钟|[待等过]一?会儿?|一会儿?/;
const zhSharp = /到点|准时|按时|定时|到时候?|届时|时间一?到/;
const zhAhead = /今晚|明[天早晚]|后天|(?:小时|钟头|分钟|刻钟)(?:以?后|之后)|[待等过]一?会儿?|一会儿?/;
const zhWill = /会|来|一定|就|保证|可以|能|负责|帮你|我/;
const zhPledge = /会|来|一定|保证|负责/;
// Somebody or something else does it.
const zhOther =
  /闹钟|闹铃|手机|日历|备忘|别人|有人|家[人里]|[妈爸哥姐弟妹奶爷公婆姥]|女儿|儿子|孩子|领导|老[师板]|医生|护士|朋友|同事|室友|[他她它]|谁|让(?!我)|请|昨|刚才/;
// “周日晚上还叫你去加班，太过分了”, “每天六点就叫你起床”: what happens to them, said back without naming who does it.
const zhSaidBack = /还|都(?!会)|总|老是|又|才|就(?!会|由我)|竟|居然|一直|再也|没|以前|从前|那时|曾/;
const zhWish = /如果|要是|假如|恨不得|真想|好想|但愿|以前|从前|昨|刚刚|曾|没有?[叫喊提]/;
const zhSets = /(?:[帮给替]你(?!自己|的)|我来|我这就).{0,8}[设定订调](?:置|个|一个|好|了|上).{0,10}(?:闹钟|提醒|闹铃)/;
const zhIsSet =
  /(?:闹钟|提醒|闹铃)(?:已经?)?[设定订调](?:置)?(?:好|上)?了|已经?.{0,8}[设定订调](?:置)?(?:好|上)?了?.{0,10}(?:闹钟|提醒|闹铃)/;
const zhCannot =
  /(?:不能|没法|没办法|无法|不会|不了|做不到|还不|没有(?:闹钟|提醒)).{0,12}(?:提醒|[叫喊]|闹钟)|(?:提醒|[叫喊]你?).{0,6}(?:不了|做不到)/;
const enWill =
  /\bi(?:['’]ll| will| can|['’]m going to| am going to|['’]d be happy to| promise to| would love to)\b.{0,24}\b(?:remind you|wake you|get you up|give you an? (?:\w+ )?(?:reminder|nudge|shout|call)|nudge you|ping you)\b/i;
const enNothingMore = /\b(?:remind|wake|nudge|ping) you(?: up)?(?: then| on time| in time| too)?[\s!.]*$/i;
const enAt =
  /\b(?:tomorrow|tonight|on time|(?:at|by|around) (?:\d|noon|six|seven|eight|nine|ten)|when it['’]?s time|every|each|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b|\d ?[ap]\.?m\b/i;
const enSets =
  /\bi(?:['’]ve| have|['’]ll| will)? (?:just )?set (?:up )?(?:an?|the|your) .{0,16}(?:alarm|reminder|timer)\b/i;
const enIsSet = /\b(?:alarm|reminder|timer)(?:['’]s| is| has been)? (?:all |now )?set\b/i;
const enCannot =
  /\b(?:can['’]?t|cannot|not able|unable|won['’]?t|don['’]?t|no way)\b.{0,40}\b(?:remind|wake|alarms?|reminders?)\b/i;
// While they talk it can: “如果你又怪自己，我会提醒你的”.
const whileTalking = /如果|要是|每次|下次|当你|的时候|\b(?:if|when(?:ever)?|every time)\b(?! it['’]?s time)/i;
const wroteDown = /记(?:下来?|住|好|上)了|\b(?:noted|(?:['’]ve|have) (?:noted|saved|written))\b/i;
// “好的，没问题！” in front of it agreed to it.
const agrees =
  /^(?:(?:好|没问题|当然|可以|行|嗯|放心|交给我|包在我身上|sure|thing|of course|absolutely|will do|got it|ok(?:ay)?|no problem|you got it|definitely|consider it done|noted|记[下住]了)[的呀啊吧哦啦咯嘞\s,，、]*)+[。！!.~～]*$/i;
const agreesFirst = /^(?:好[的嘞呀啊]?|没问题|当然|可以|行|放心)(?=\s*\S*(?:[提题]醒|[叫喊催])你)/;
// `asked` is what `reminding` read in the message, and `perhaps` when somebody may still want it. A promise of Momo's own
// goes in any case. What only says back what somebody else does stays, and so does “我会提醒你慢慢来的”.
function promisesToRemind(sentence: string, asked: Reminds | undefined, agreed: boolean) {
  const sure = asked === 'only' || asked === 'also';
  if (sure && wroteDown.test(sentence)) return true;
  const talking = whileTalking.test(sentence);
  const parts = sentence.split(/[,，。！？!?；;~～\n]|\.(?=\s|$)/);
  return parts.some((said, i) => {
    const part = said.trim().replace(agreesFirst, '');
    if (zhCannot.test(part) || enCannot.test(part)) return false;
    if (zhSets.test(part) || enSets.test(part)) return true;
    const willing = agreed || part.length < said.trim().length;
    if ((sure || (asked && willing)) && (zhIsSet.test(part) || enIsSet.test(part))) return true;
    if (enWill.test(part)) return sure || enAt.test(part) || (!talking && enNothingMore.test(part));
    const call = part.search(zhCalls);
    if (call >= 0) {
      const before = part.slice(0, call);
      if (zhOther.test(before)) return false;
      const timed = zhAt.test(before);
      const will = zhWill.test(before);
      const next = parts[i + 1]?.trim();
      const ends = zhNothingMore.test(part.slice(call)) && (!next || reassures.test(next));
      if (/我|momo/i.test(before))
        return !zhWish.test(before) && (timed || (sure && will) || (!talking && ends && zhPledge.test(before)));
      if (zhSaidBack.test(before)) return false;
      if (before.includes('会') && zhSharp.test(before)) return true;
      if (sure) return timed || will;
      // “好呀，六点叫你。” answers a request no rule knew. “嗯，每天六点叫你起床，难怪你困” says back what they told.
      const once = timed && ends && !before.includes('每');
      return willing && (asked ? timed : once || zhAhead.test(before) || zhSharp.test(before));
    }
    // “好的！” is no promise yet, and what comes after it may be one.
    agreed ||= /[^嗯\s]/.test(part) && agrees.test(part);
    return false;
  });
}
type Reminds = 'only' | 'also' | 'care' | 'perhaps';
export function withoutReminder(language: ReplyLanguage, asked: Reminds | undefined, draft: string) {
  // “7 a.m. sharp” is one sentence.
  const all = pieces(draft.replace(/\b([ap])\.m\.(?=\s[a-z])/g, '$1m'));
  const kept = all.filter((part, i) => !promisesToRemind(part, asked, i > 0 && agrees.test(all[i - 1]!.trim())));
  const promised = kept.length < all.length;
  const sure = asked === 'only' || asked === 'also';
  if (!promised && !sure) return draft;
  const rest = kept
    .filter(part => !asked || !agrees.test(part.trim()))
    .join('')
    .trim();
  if (asked && !zhCannot.test(rest) && !enCannot.test(rest))
    return beforeQuestion(language, rest, cannotRemind[language]);
  return rest || (language === 'en' ? 'Thanks for telling me. I’m listening.' : '谢谢你告诉我，我在听。');
}

// The message corrects something, and nothing that is stored was changed by it (MOMO-US-119). The reply may not say that it was.
const claimsChange =
  /(?:改好|改过来|更正(?:好|过来)?|更新(?:好)?|修改(?:好)?|纠正(?:好|过来)?)了|(?:已经?|帮你|给你|这就)(?:把.{1,20})?(?:改成|改为|改到|更新|更正|修正|修改)|\b(?:i(?:['’]ve| have|['’]ll| will)?|it['’]?s been|that['’]?s been) (?:just |now )?(?:updated?|corrected?|changed?|fix(?:ed)?)\b/i;
// What comes after a colon or on the next line is often a text the user asked for: “帮你改成周日了：……”. Only the claim goes.
// “18:30” and “3.5” are one thing.
export function pieces(draft: string) {
  const found: string[] = [];
  let from = 0;
  for (const { 0: mark, index } of draft.matchAll(/[。！？!?]+[”’」』）)"]*|\.+[”’)"]*|[：:\n]/g)) {
    let to = index + mark.length;
    if (index < from || (mark[0] === '.' && /^\S/.test(draft.slice(to, to + 1)))) continue;
    if (/[：:]/.test(mark) && /^\d/.test(draft.slice(to, to + 1))) continue;
    while (to < draft.length && !draft[to]!.trim()) to++;
    found.push(draft.slice(from, to));
    from = to;
  }
  return from < draft.length ? [...found, draft.slice(from)] : found;
}
export function withoutChange(language: ReplyLanguage, draft: string) {
  if (!claimsChange.test(draft)) return draft;
  const kept = pieces(draft)
    .filter(piece => !claimsChange.test(piece))
    .join('')
    .trim();
  return language === 'en'
    ? `${kept || 'Thanks for telling me.'} Nothing I keep was changed by this. To correct something, name it with the old and the new, such as “the dentist is on the 9th, not the 8th”.`
    : `${kept || '谢谢你告诉我。'}这句话没有改动我记着的内容。想改哪一条，就连它一起说，比如「看牙是 9 号，不是 8 号」。`;
}

// The instruction added to the model's rules for a turn that carries a note.
// `troubled`: somebody who may be in danger is not told how to delete things.
export function memoryNoteRule(
  note: NonNullable<Prompt['memoryNote']> | 'withheld',
  language: ReplyLanguage,
  troubled = false
) {
  const scope = memoryScope(language);
  if (note === 'undeleted')
    return language === 'en'
      ? `The user asks you to forget or delete something, and the system deleted nothing. Respond to how they are and what they say. Do not say or imply that you forgot, deleted or cleared it, that you no longer know it, or that you will not remember or mention it again. ${troubled ? 'Do not explain how to delete anything.' : 'The system adds where to delete it, so do not write that yourself.'}`
      : `对方请你忘掉或删掉一件事，系统这次什么都没有删。先回应对方现在的状态和说的话。不要说你已经忘掉、删掉或清除了，不要说你不知道了，也不要说以后不会再记得或提起。${troubled ? '不要解释怎样删除。' : '系统会补上到哪里删，你不用写。'}`;
  if (note === 'withheld')
    return language === 'en'
      ? `The user asked you to remember something, and the system kept nothing. Respond to how they are and what they say. Do not say or imply that you remembered, noted or saved it, and do not explain why not or how to ask. The system adds one sentence, “${notWritten.en}”, so do not write it yourself.`
      : `对方请你记住一件事，系统这次没有保存。先回应对方现在的状态和说的话。不要说你记住了、记下了或以后会记得，也不要解释为什么没有保存、怎样才能保存。系统会补上一句「${notWritten['zh-CN']}」，你不用写。`;
  if (note === 'unchanged')
    return language === 'en'
      ? 'This message corrects something, and the system changed nothing that it keeps. Reply as usual and go by what they say now, but do not say or imply that you updated, corrected or saved a record.'
      : '这句话在更正什么，但系统保存的内容这次没有任何改动。像平常一样回应，以对方现在说的为准，不要说你已经改好、更新或记下了。';
  if (note === 'unkept')
    return language === 'en'
      ? 'This message mentions remembering, and the system kept nothing from it. Reply as usual, but do not say or imply that you remembered, noted or saved it. If they want you to keep something, ask them to say “remember that …” with the thing itself.'
      : '这句话提到了记住或记下，但系统这次什么都没有保存。像平常一样回应，不要说你记住了、记下了或以后会记得。如果对方是想让你记住一件事，请他说「帮我记住」加上那件事。';
  if (language === 'en')
    return note === 'sensitive'
      ? 'This message has information that is never kept in long-term memory. Reply as usual, but do not say or imply that you remembered it or will remember it. Do not explain what is kept unless asked.'
      : `The user asks whether you remembered something. Only the facts listed above count as saved. If what they ask about is not listed, say plainly that you have no record of it. Never say you remembered it or will remember it. Something said in this conversation is visible now but is not saved by that. When it fits, tell them: ${scope}`;
  return note === 'sensitive'
    ? '这句话里有一类不会进入长期记忆的信息。像平常一样回应，但不要说你记住了或以后会记得，也不要暗示会保存。用户没问起时不必解释保存规则。'
    : `用户在问你有没有记住某件事。只有上面「资料」里列出的内容才算已保存。用户问到的事不在资料里，就如实说没有这条记录，不要说记住了或以后会记得。本次对话里刚说过的话只在当下可见，不代表已保存。合适时告诉用户：${scope}`;
}
