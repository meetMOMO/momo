// MOMO-US-114: tell the user what is not kept. Pure functions: no database, no network, nothing stored.
// Both answers are derived from the user's own message at the moment they are needed. No row, flag or log records that a
// sensitive topic was mentioned, so there is nothing to export, summarise or delete afterwards.
import { sharing } from './events.js';
import type { FactKey } from './facts.js';
import { asYouAndMe, replaceRead, simplified, withoutEnd, withoutGaps, type ReplyLanguage } from './language.js';
import { errand, harmless, neverNoted } from './never-noted.js';
import { spokenPieces } from './pieces.js';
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
  /过敏|失眠|抑郁|焦虑症?|癌症?|怀孕|流产|残疾|身心障碍|确诊|病情|病史|手术|住院|复查|做了?体检|看病|看医生|去(?:了)?医院|医生(?:说|让|建议|开)|生了?病|病了|得了.{0,6}病|患有?.{0,6}(?:病|症)|吃药(?!膳)|服药|(?:在吃|食紧).{0,4}药|药物治疗|糖尿病|有糖尿|高血压|心脏病|哮喘|(?:有|得了|患了?)气喘(?!吁)|气喘(?:病|发作)|艾滋|爱滋(?![润养味补生])|乙肝|(?<![A-Za-z])[BbCc]肝|心理医生|心理咨询|精神科|身心科(?![学目技])|双相|癫痫|痛风|结核|化疗|我(?:有(?!点)|得了|患了?)[^，。,.!?！？\s]{0,6}(?:病|症|炎)(?![毒态热结候状人])/,
  /\b(?:allerg(?:y|ic|ies)|medications?|anxiety|depress(?:ed|ion)|insomnia|cancer|pregnan\w*|surgery|therap(?:y|ist)|diagnos(?:ed|is)|disabilit\w*|chronic (?:illness|pain|disease)|(?<!(?:work|volunteer)(?:s|ed|ing)? )(?:in|to|at) (?:the )?hospital|my doctor|antidepressants?|diabetes|diabetic|asthma|hypertension|high blood pressure|hiv|adhd|ptsd|ocd|bipolar|epilepsy|lupus|migraines?|tumou?r|chemo(?:therapy)?|psychiatrist)\b/i,
  // sexual orientation
  /同性恋|双性恋|性取向|出柜|跨性别|我[是系](?:gay|les|拉拉|同志)/i,
  /\b(?:gay|lesbian|bisexual|transgender|sexual orientation|came out|coming out)\b|\bi(?:['’]m| am) trans\b/i,
  // religion
  /信教|信仰|信(?:佛|上帝|真主|基督|耶稣)|基督(?:教|徒)|天主教|佛教|伊斯兰|穆斯林|斋月|做礼拜|去礼拜|礼拜堂|(?:去|参加|加入|属于|在)教会(?!我)/,
  /\b(?:religio\w*|church|mosque|muslim|christianity|buddhis\w*|atheist|i(?:['’]m| am| was raised) (?:a |an )?(?:christian|catholic|jewish|hindu|muslim|buddhist))\b/i,
  // politics and ethnicity
  /党员|党派|政党|政治(?:立场|倾向|观点|主张)|(?:支持|拥护|反对).{0,8}(?:党|候选人)|选举|竞选|拉票|游行|族裔|少数民族|我是(?:汉|回|藏|蒙古|满|壮|苗|彝|维吾尔)族/,
  /\b(?:political (?:party|views?|beliefs?|affiliation|leanings?)|(?:general|presidential|national|midterm) election|canvass\w*|campaign(?:ed|ing)? for|ethnicity)\b/i,
  // money. In Hong Kong 人工 and 糧 are a salary too, but “我人工核对了三千条” is about work done by hand.
  new RegExp(
    `[我你佢]份(?:人工(?![智授湖岛客呼翻合草])|粮(?!食|票))|(?:我|公司|老[细板]|[个個]月|[今听琴寻]日|几时)(?:就|先|都|仲|未){0,3}出[咗了]?粮(?![食库票油仓口])|我(?:嘅|个月|而家|依家)?人工 ?(?:真系|[得有系只先好太咁几]){0,3}(?:[低少高](?![效级频量数])|\\$|(?:\\d{4,6}|\\d{1,3}[万千k]|[一二两三四五六七八九十]{0,2}[万千][一二两三四五六七八九]?)(?=蚊|[\\s\\p{P}啦喇咋]|$))`,
    'u'
  ),
  /工资|薪水|薪资|(?:月|年|家庭|家里|总|我的?)收入|收入(?:低|高|不|少|多|下降|减少|增加|是)|存款|负债|欠债|欠了.{0,6}债|贷款|贷了.{0,4}款|房贷|车贷|破产|月薪|年薪|时薪|税前|税后|月入|年入|(?:一个|每个?)月(?:挣|赚)|(?:一|每)年(?:挣|赚)|失业|被裁/,
  /\b(?:salary|income|debts?|loans?|mortgage|bankrupt\w*|paycheck|lost my job|got laid off|unemployed)\b|\bi (?:make|earn|get paid) (?:about |around )?(?:[$£€¥]\s?\d|\d[\d,.]*k?\s*(?:dollars|usd|bucks|pounds|euros)?\s*(?:a|an|per|\/)\s*(?:year|month|week|hour)\b)|\bi owe (?:about |around )?[$£€¥]?\d/i,
  // legal matters
  /坐(?:过)?牢|入狱|案底|犯罪记录|被(?:警察)?(?:逮捕|拘留|抓了)|被警察|被判|吃官司|打官司|官司缠身|上了?法庭|被起诉/,
  /\b(?:prison|jail|arrested|convicted|criminal record|lawsuit|(?:in|to|at) court|court (?:case|hearing|date|order))\b/i,
  // contact details and identifiers: a number or address given, not the device or the act of calling
  /手机号|电话号|电话是\s*\d|微信号|微信是|QQ号?是|护照号|(?:我的)?(?:家庭)?(?:地址|住址)(?:是|系(?![统列数]))|(?:我的)?邮箱(?:是|地址)|身份证(?:字?号|是)|(?:银行|提款)卡(?:号|是)|密码(?:是|系(?![统列数])|为|设[成为]|改[成为])|\b1[3-9]\d{9}\b|\b\d{17}[\dxX]\b/,
  /\b(?:(?:phone|mobile|cell|passport|id|account) number|(?:e-?mail|email) (?:address )?is|my (?:e-?mail|email) address|password (?:is|was)|social security)\b|\bmy (?:phone|cell|mobile) is \+?\d|\bmy (?:home )?address is\b|\bssn\b/i
];

// A statement the user made about themselves, in a category that is never kept. Questions and requests do not count:
// asking what medicine to buy tells the companion nothing the user expects it to remember.
export function unsavedSensitive(input: string) {
  const text = simplified(input.normalize('NFKC').trim()).replace(errand, '去办事');
  return sharing(text) && !inPieces(text) && !notATopic.test(text) && disclosures.some(pattern => pattern.test(text));
}

// The same kinds when the user asks outright to have something kept (MOMO-US-115), read more strictly: see never-noted.ts.
// “16 号楼” is “16号楼”, and a phone number stays one when it is written in groups.
const inGroups = /(?:\d[ -]?){11,}|\b\d{3}[ -]\d{3}[ -]\d{4}\b/;
export const unsavedKind = (input: string) => {
  const text = simplified(input.normalize('NFKC')).replace(harmless, ' ').replace(errand, '去办事');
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
// “我跟你说过我生日没”, “有没有告诉过你我住哪”: whether it was told is asked, and what is on record is the answer. “我跟你说过他没用的” is none.
const toldYou = '(?:[跟和给同对向]你(?:说|讲|提|聊)(?:起|到)?过?|告诉过?你)';
const askedIfTold = new RegExp(
  `(?:^|[^\\p{Script=Han}]|那|对了|话说)[我俺咱](?:以前|之前|上次|前几天|昨天)?(?:没有?|有)?${toldYou}[^。！？!?;；]{0,20}(?:没有?|没得|[吗么不嘛])[啊呀呢]?$|` +
    `(?:有没有|是不是|是否|有无|阿|可(?=[跟和给同对向]))${toldYou}|` +
    // “跟你说过我猫叫啥没”, without the “我” in front.
    `(?:^|那|对了|话说)有?${toldYou}[我俺咱][^。！？!?;；]{0,20}(?:没有?|没得|[吗么不嘛])[啊呀呢]?$`,
  'u'
);
// “你晓不晓得我哪天生日”. Only what somebody tells about themselves or theirs: “你知道我刚才看见谁了吗” tells a story.
const whoseOwn =
  '(?:生日|多大|几岁|年纪|多高|属啥|属什么|名字|叫啥|叫什么|姓啥|姓什么|住哪|住在哪|哪里人|哪儿人|老家|(?:最|平时)?(?:爱|喜欢|讨厌|怕|不吃|忌口|过敏)|做什么工作|做啥工作|干啥的|干什么的|在哪上班|[猫狗]|哪个学校|学什么的|学啥的)';
const askedOwn = new RegExp(
  `(?:^|[^\\p{Script=Han}]|那|对了|话说)(?:你|您|momo)(?:还|都|到底|究竟|现在|应该)?(?:晓不晓得|知不知道|记不记得|清不清楚|晓得|知道|记得)[我俺咱](?:的|家|们)?[^。！？!?;；，,]{0,6}${whoseOwn}[^。！？!?;；，,]{0,8}$`,
  'iu'
);
// “昨天那个卡号 你没存吧”, “你不会真给我存下来了吧”
const askedIfKept =
  /(?:你|您|momo)[^,，。！？!?;；]{0,8}(?:没(?:有)?|不会|不是)(?:[^,，。！？!?;；我]{0,8}(?:存|记|留|录)(?!得)|[^,，。！？!?;；我]{0,4}[给帮替]我(?:都|也|真|又)?(?:存|记(?![仇过])))[^,，。！？!?;；]{0,6}(?:吧|吗|么)$/i;
const inPieces = (text: string) =>
  spokenPieces(text).some(({ text: part }) => {
    const said = part.replace(/\s+/g, '').replace(/[啊呀呢哦哈]+$/u, '');
    return askedIfTold.test(said) || askedOwn.test(said) || askedIfKept.test(said);
  });
// “我跟你讲过我属么斯冇” asks the same as “…属什么没”.
const asHeard = (input: string) =>
  simplified(input.normalize('NFKC'))
    .replace(/有冇/g, '有没有')
    .replace(/冇得?/g, '没')
    .replace(/(?<![什怎那这多要])么(?:[斯子里](?=\p{Script=Han}))?(?=\p{Script=Han})|哪样|咩|乜嘢?/gu, '什么');
export const asksIfRemembered = (input: string) => {
  const text = asHeard(input);
  return askedZh.test(text) || askedEn.test(text) || inPieces(text);
};

// “你会记得我吗，我妈已经不记得我了” asks for comfort, with memory on or off. How to have something kept is no answer to it.
const toBeRemembered =
  /(?:你|momo|会|能)[^,，。.!！?？;；\n]{0,8}记(?:得|住)(?:我们?|咱们?)(?:[吗么吧不呢]|没有?)?[呀啊]?(?=[,，。.!！?？;；~～…\s]|$)|\b(?:will|would|can|could|do) you (?:(?:still|always|really|even) ){0,2}remember (?:me|us)\b(?! (?:tell|say)ing)/gi;
export const withoutBeingRemembered = (input: string) =>
  replaceRead(input.normalize('NFKC'), toBeRemembered, () => ' ');
export const asksToBeRemembered = (input: string) => withoutBeingRemembered(input) !== input.normalize('NFKC');

// The whole message asks it and names no topic (“你记住了吗”, “Did you save that?”), so it is about what was just said.
// The answer can then be worked out from the stored facts alone, without a model. The length limit keeps matching cheap.
const onlyAskedZh =
  /^(?:(?:那|那么|所以|嗯|好|好的|对了|请问|你|momo|都|真的|现在|已经|以后|下次|明天|还|一直|帮我|这些|这个|这件事|这句话|(?:我)?(?:刚才|刚刚|上面)?说的(?:这些|话|事|那些)?|(?:刚才|刚刚)的(?:话|事)?|有没有|是不是|是否|会不会|能不能|会|能|可以)){0,8}(?:记住|记下|记下来|记得|记不记得|记得住|保存|保存下来|存下|存下来|记录|记录下来)(?:了|这些|这个|这件事|它|的){0,2}(?:吗|么|没有|没|不|吧)?(?:呀|啊|呢)?$/i;
const onlyAskedEn =
  /^(?:(?:so|and|ok|okay|well|hey|momo) ){0,3}(?:did|do|does|have|will|can|could) you (?:(?:still|always|really|actually) ){0,2}(?:remember|remembered|saved?|noted?|record|recorded|keep|kept|stored?|write|written)(?: (?:that|this|it|them|those|these|all of that|all of it|what i (?:just )?(?:said|told you|shared)|down)){0,3}(?: (?:for )?(?:next time|later|tomorrow|for me))?$/i;
export function asksOnlyIfRemembered(input: string) {
  const text = simplified(input.normalize('NFKC'))
    .replace(/[\s,，。.!！?？~～、]+/g, ' ')
    .trim();
  if (!text || text.length > 60) return false;
  if (onlyAskedEn.test(text)) return true;
  const zh = text.replace(/ /g, '');
  // “记住了” on its own is the user confirming, not asking.
  return onlyAskedZh.test(zh) && /吗|么|没有?|吧|不(?:记得)?|有没有|是不是|是否|会不会|能不能/.test(zh);
}

// “你还记得我吗”, “你都知道我些啥”, “你这儿现在都留了我啥 说说” ask about everything that is saved, from any conversation. “你知道我刚才看见谁了吗”
// and “你知道我有多累吗” have more behind 我, and “你都能记些什么” asks how it works.
const zhYou = '(?:你|您|恁|momo)(?:们)?(?:这儿|这里|这边|那儿|那里|那边|手上|手里|脑子里|心里|的?记忆里?)?';
const zhHow = '(?:现在|目前|如今|到底|究竟|到目前为止|至今|总共|一共|大概|都|还|也|脑子里|手上|这儿|这里)*';
const zhKnows =
  '(?:知道|晓得|了解|清楚|认识|认得|记得|记住|记着|记下|记|留着?|留下|存着?|存下|保存|掌握|有)(?:过|了|的)?';
const zhMuch =
  '(?:些?什么|些?啥|些?(?:么[里子斯事]|哪样|咩|乜)|点儿?啥|点儿?什么|哪些|哪几样|多少)(?:事情?|事儿|东西|信息|内容|资料|情况)?';
const zhOfMe = '(?:关于|有关)?[我俺咱]们?的?';
const aboutMe = new RegExp(
  [
    `^(?:${zhYou})?${zhHow}${zhYou}${zhHow}${zhKnows}(?:${zhHow}${zhOfMe}${zhHow}${zhMuch}|${zhMuch}(?:关于|有关)[我俺咱]的?(?:事情?|事儿|东西|信息)?)$`,
    `^(?:${zhYou})?(?:对|关于)[我俺咱]${zhHow}(?:${zhYou})?${zhHow}${zhKnows}${zhMuch}$`,
    `^${zhYou}${zhHow}(?:记得|认得|认识|知道|晓得|记住|记着|了解|记不记得|认不认得|认不认识|知不知道)(?:关于)?[我俺咱](?:是谁)?(?:[吗么不嘛]|没有?)?$`,
    '^(?:你|您)?(?:[给跟和](?:我|[他她]们?)|告诉(?:我|[他她]们?))?(?:说说|讲讲|说|讲)我是谁$'
  ].join('|'),
  'i'
);
const aboutMeEn =
  /^(?:hi |hey |hello )?(?:(?:do|can) you (?:still )?(?:remember|recognize|know) (?:me|who i am)|what (?:do|can|all do) you (?:still |actually )?(?:remember|know|have) about me|what have you (?:saved|kept|stored) about me)$/i;
const talk =
  /^(?:那么?|对了|话说|所以|哎|诶|欸|唉|嗯+|请问|我想问|我问你|momo|嗨|你好|早(?:上好|安)?|hi|hey|来|好|行|呃|说说看?|讲讲)+/i;
// “你都记着我什么了给我说说”, in one breath.
const thenTell = /(?:了|啊|呀|呢)*(?:给我)?(?:说说|讲讲|说来听听|讲来听听|念念)(?:看|听听)?$/;
// “说来听听”, “请如实说”: what is asked is said already.
const tellMe =
  /^(?:那个?|对了|话说|哎+|诶|欸|嗯+|来|好|行|哈+|h+|嗨|你好|momo|请问|请?如实说|说真的|老实说|实话实说|我(?:就)?(?:想知道|问问|问你)|(?:你)?(?:[给跟]我)?(?:说|讲|念|列|数)(?:来|给我|出来|一下|一遍)?(?:听听|说说|看看|讲讲|说|讲|念|数|列)?(?:看|听听)?(?:呗|吧|啊|呀)?)$/i;
function questionsAboutMe(input: string) {
  const text = simplified(input.normalize('NFKC')).trim();
  if (!text || text.length > 500) return { asks: false, only: false };
  const en = text.replace(/[\s,，。.!！?？~～、]+/g, ' ').trim();
  if (aboutMeEn.test(en)) return { asks: true, only: true };
  let asks = false;
  let only = true;
  // “你都知道我些啥 来 给我编一段”: “来” alone is no piece of its own.
  for (const piece of spokenPieces(text.replace(/\s来\s/g, ' '))) {
    const said = piece.text.replace(/[\s、]+/g, '').replace(/[啊呀呢哦哈呐呗了的]+$/u, '');
    const plain = said.replace(talk, '').replace(/(?<=.)[呗吧啊呀来]$/u, '');
    if ([said, plain, plain.replace(thenTell, '')].some(part => aboutMe.test(part))) asks = true;
    else if (!tellMe.test(said) && plain) only = false;
  }
  return { asks, only: asks && only };
}
export const asksWhatIsSaved = (input: string) => questionsAboutMe(input).asks;
export const asksOnlyWhatIsSaved = (input: string) => questionsAboutMe(input).only;

// The question is about a kind of information that is never kept, so the answer is known without looking anything up.
export const asksAboutNeverKept = (input: string) => {
  const text = simplified(input.normalize('NFKC'));
  return !notATopic.test(text) && disclosures.some(pattern => pattern.test(text));
};

// What can be remembered, from README §3.1, in one sentence.
// Said once to an account and then no more (`explained`). The whole list is the answer to “你能记住什么” and on the memory page.
export const memoryScope = (language: ReplyLanguage) =>
  language === 'en'
    ? 'I keep your name, city and likes by myself, anything else when you say “remember that …”, and never things like health or money.'
    : '称呼、城市和喜好我会自己记，别的事对我说「帮我记住」就行，健康、财务这类不记。';
// How an earlier reply shows that it was said, in these words or in the long ones from before 2027-01-02.
export const scopeMarks = [
  '称呼、城市和喜好我会自己记',
  '我目前能记住称呼',
  'I keep your name, city and likes',
  'Right now I can remember your name'
];
const once = (language: ReplyLanguage, explained: boolean) =>
  explained ? '' : language === 'en' ? ` ${memoryScope(language)}` : memoryScope(language);

// The truthful answer when nothing is stored for the user at all, so no draft can claim otherwise.
const noneOfThat = { 'zh-CN': '我这里没有这条记录。', en: 'I have no record of that.' } as const;
export const noRecord = (language: ReplyLanguage, explained = false) =>
  `${noneOfThat[language]}${once(language, explained)}${language === 'en' ? ' Tell me again whenever it matters.' : '需要时请再告诉我。'}`;
// “你都知道我些啥” with nothing stored.
export const nothingSaved = (language: ReplyLanguage, explained = false) =>
  `${language === 'en' ? 'I have nothing saved about you yet.' : '关于你，我这里还没有记下什么。'}${once(language, explained)}`;
// The same, when it was said earlier in this conversation. It is still visible now, so “no record” alone would read as
// if the companion had not heard it.
export const notSavedHere = (language: ReplyLanguage, explained = false) =>
  language === 'en'
    ? `I can still see what you said in this conversation, but it isn’t saved.${once(language, explained)} Tell me again whenever it matters.`
    : `这次对话里说的，我现在还看得到，但没有保存下来。${once(language, explained)}需要时请再告诉我。`;
export const neverKept = (language: ReplyLanguage, here: boolean) =>
  language === 'en'
    ? `${here ? 'I can still see what you said in this conversation, but I' : 'I have no record of that. I'} never keep sensitive information such as health or finances. ${here ? 'It will be gone in a new conversation. ' : ''}Tell me again whenever it matters.`
    : `${here ? '这次对话里说的，我现在还看得到。不过' : '我这里没有这条记录。'}健康、财务这类敏感信息我不会保存${here ? '，换个会话就没有了' : ''}。需要时请再告诉我。`;
const onlyHere = (language: ReplyLanguage) =>
  language === 'en'
    ? 'I can only see that in this conversation, though. It isn’t saved.'
    : '不过这只在这次对话里看得到，没有保存。';

// What is saved, read back to the user from the stored values. No model takes part.
// `note`: something they asked to have remembered (MOMO-US-115), latest first. `plan`, `person` and `habit`: what they confirmed.
export type SavedFact = { key: FactKey | 'note' | 'plan' | 'person' | 'habit'; value: string };
const notesNamed = 5;
function savedParts(language: ReplyLanguage, facts: readonly SavedFact[], shownNotes = notesNamed) {
  const en = language === 'en';
  const value = (key: FactKey) => facts.find(f => f.key === key)?.value;
  const all = (key: SavedFact['key']) => facts.filter(f => f.key === key).map(f => f.value);
  const hobbies = all('preference').map(hobby => (en ? englishPreference(hobby) : hobby));
  const color = value('color');
  const asked = all('note');
  const [plans, people, habits] = [all('plan'), all('person'), all('habit')];
  const shown = asked.slice(0, shownNotes).map(text => (en ? `“${text}”` : `「${text}」`));
  const named = en
    ? `${shown.join(', ')}${asked.length > shown.length ? ` and ${asked.length - shown.length} more` : ''}`
    : `${shown.join('')}${asked.length > shown.length ? `等 ${asked.length} 件事` : ''}`;
  return [
    value('name') && (en ? `your name is ${value('name')}` : `你叫${value('name')}`),
    value('city') && (en ? `you live in ${cityInEnglish(value('city')!)}` : `现居地是${value('city')}`),
    hobbies.length && (en ? `you like ${hobbies.join(', ')}` : `你喜欢${hobbies.join('、')}`),
    color && (en ? `your favorite color is ${englishPreference(color)}` : `喜欢的颜色是${color}`),
    value('housing') && (en ? 'you are looking for a home' : `你${value('housing')}`),
    value('job') && (en ? 'you are looking for a job' : `你${value('job')}`),
    people.length && (en ? `people around you: ${people.join(', ')}` : `身边的有${people.join('、')}`),
    plans.length && (en ? `plans: ${plans.join(', ')}` : `安排有${plans.join('、')}`),
    habits.length && (en ? `habits: ${habits.join(', ')}` : `习惯有${habits.join('、')}`),
    asked.length && (en ? `you asked me to remember ${named}` : `你让我记住的${named}`)
  ].filter(Boolean) as string[];
}
// “现居地是深圳”, as what one fact is called in a sentence.
export const factTitle = (language: ReplyLanguage, fact: SavedFact) => savedParts(language, [fact])[0] ?? fact.value;
export function savedAnswer(
  language: ReplyLanguage,
  facts: readonly SavedFact[],
  scope: 'conversation' | 'all',
  input = ''
) {
  const en = language === 'en';
  const parts = savedParts(language, facts);
  // “你还记得我吗” is answered with yes, “你都知道我些啥” with the things themselves.
  const yes = /[记认]得|认识|\b(?:remember|recogni[sz]e)\b/i.test(simplified(input)) || !input;
  if (scope === 'all')
    return en
      ? `${yes ? 'Yes. ' : ''}What I have saved: ${parts.join('; ')}. You can check and change everything on the memory page.`
      : `${yes ? '记得。' : ''}我这里保存的有：${parts.join('，')}。全部内容可以在记忆页查看和修改。`;
  return en
    ? `${savedOnly(language, facts)} Anything else from this conversation isn’t saved and will be gone in a new one.`
    : `${savedOnly(language, facts)}这次对话里的其他内容没有保存，换个会话就不会再记得。`;
}
const savedOnly = (language: ReplyLanguage, facts: readonly SavedFact[]) =>
  language === 'en'
    ? `Saved: ${savedParts(language, facts).join('; ')}.`
    : `记下了：${savedParts(language, facts).join('，')}。`;
// The same for the model, which answers when something else is said as well.
export const savedLine = (language: ReplyLanguage, facts: readonly SavedFact[]) =>
  language === 'en'
    ? `Everything that is saved about the user: ${savedParts(language, facts, 20).join('; ')}. What is not listed is not saved.`
    : `系统保存的关于用户的全部内容：${savedParts(language, facts, 20).join('，')}。没有列出的就是没有保存。`;

// “手指自己就记住了”, “邻居都记住你爱看报了”, “多按几次就记住了”: it is not Momo who remembers. “孩子的生日记住了” is.
export const othersRemember =
  /[多几一两三][^,，。]{0,4}[次遍天回下轮](?:就|自然|慢慢)(?:自然|慢慢|就|能|会|都|也|全){0,2}记[住得]|(?:手指?头?|身体|肌肉|大脑|脑子|胃|邻居|大[爷妈叔婶]|阿姨|叔叔|老[板师伴]|师傅|同[事学]|朋友|孩子|学生|娃|店[员家]|客人|[猫狗]|[他她它]们?|大家|别人|人家|对方)(?:都|也|全|自己|自然|慢慢|就|会|已经?|早就?|肯定|一定|总|还|能|天天|一直){0,4}(?:记[住得着下]|忘不)/;
// A clause that says it remembered or will remember, with no denial in the same clause. A model often hedges one half
// of a sentence and promises in the other (“没说过我就不清楚，说过我会记得”), so clauses are read one by one.
// “糗事记得住 公式记不住” is about memory, and a shop may be called “记得我”.
const claimsZh =
  /记住了|记下了|记着|(?<!叫[\s“「《]{0,2})记得(?!住)|已(?:经)?(?:都|全)?(?:[帮替给][你您])?(?:都|全)?(?:记|保存|存)|(?:我|[帮替给][你您])(?:这[儿里])?(?:都|全|也|会|一直|已经){0,3}存(?:着|好|下)|会(?:一直)?(?:记住|记得|记着|保存)|不会忘|(?:以后|下次|今后)我?(?:都|也|就|就能|都会|也会|就会|会|能|可以){0,2}(?:更|更好地|帮你|多|好好|特别){0,2}(?:注意|留意|避开|提醒|照顾)/;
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
      (claimsZh.test(part) && !deniesZh.test(part) && !othersRemember.test(part)) ||
      (claimsEn.test(part) && !deniesEn.test(part)) ||
      neverForgets.test(part)
  );
// The draft says outright that it has nothing stored, so a remaining “我记得你刚才说过” cannot mislead.
const admitsZh =
  /没有(?:这条|相关|这方面|关于[^，。]{0,12}|任何)?(?:的)?记录|没有?(?:保存|记住|记下|存|记(?=[，。！,.!]|$))|不会?(?:保存|存|记得)|(?:没有?|没听你|还没|没怎么)(?:[跟和对]我)?(?:说|讲|提|告诉|聊)(?:过|起)|没告诉(?:过)?我|没(?:有)?(?:印象|听(?:你|您)?(?:说|讲|提)|全记|都记)|(?:还|真|也|确实|暂时|现在|我|这个|那个|倒)(?:真的?)?(?:不知道|不清楚|不晓得|说不上来|答不上来)|不(?:会|是)(?:全部|都|每[句样件])[^,，。]{0,4}(?:记|存|留)/;
const admitsEn =
  /\b(?:no record|i (?:don['’]?t|do not) know|(?:haven['’]?t|have not|didn['’]?t|did not|never) (?:told|mentioned|said)|(?:don['’]?t|do not) have (?:a |any )?record|(?:isn|wasn|hasn)['’]?t (?:been )?saved|not (?:been )?saved|(?:haven['’]?t|have not|didn['’]?t|did not) saved?)\b/i;
export const admitsNotSaved = (draft: string) => {
  const rest = withoutScope(simplified(draft));
  return admitsZh.test(rest) || admitsEn.test(rest);
};

// A detail the draft takes from this conversation: words the user wrote earlier and did not repeat in the question.
const common =
  /^(?:最近|一直|今天|昨天|刚才|刚刚|现在|以后|我们|你们|他们|自己|什么|怎么|没有|不是|就是|可以|觉得|有点|一个|一只|这个|那个|说过|记得|告诉|知道|时候|因为|所以|但是|真的|还是|已经|that|this|have|with|your|about|been|really|told|said|remember|know|what|when|from|they|them|there|here|just|like|some|were|does|weeks?|today|very|pretty|call(?:ed)?)$/i;
function words(text: string) {
  const found = new Set<string>();
  const normal = simplified(text.normalize('NFKC')).toLowerCase();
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
  const normal = simplified(text.normalize('NFKC')).toLowerCase();
  const han = [...normal].filter(char => /\p{Script=Han}/u.test(char) && !plainHan.has(char));
  // The first four letters stand in for a stem: sleep and sleeping, allergy and allergic.
  const latin = (normal.match(/[a-z]{4,}/g) ?? []).filter(word => !common.test(word)).map(word => word.slice(0, 4));
  return new Set([...han, ...latin]);
};
// Only an earlier message on the topic of the question can answer it. Dinner plans say nothing about an allergy.
export function echoesConversation(draft: string, question: string, inputs: readonly string[]) {
  const topic = topicOf(question);
  const said = words(inputs.filter(input => [...topicOf(input)].some(part => topic.has(part))).join('\n'));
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
// “说过呀，你怕狗”, when nothing of it is on record. What follows rests on it, so no part of that stands.
const saysTold =
  /^(?:嗯+|对|是|当然|那当然|肯定|有)?[的啊呀]?[,，]?(?:你)?(?:[跟和对]我)?(?:说|讲|提)(?:起)?过(?:了|的)?[啊呀呢嘛哦]?[,，。!！~～]|^(?:yes|yeah|yep|of course|sure|you did)?[,.!]? ?(?:of course )?you (?:did|told me|mentioned|said)\b/iu;
const aboutWhom = /关于我|我是个?(?:什么|怎)|\babout me\b/i;
const calls = /^(?:momo|请问|那|嗯|对了|嗨|你好|hi|hey|hello|so|by the way)$/i;
// `alone`: nothing else is said, so the answer about the record is the whole answer.
function askedAbout(input: string): { told?: string; alone: boolean } {
  const said = spokenPieces(asHeard(input))
    .map(({ text }) => text)
    .filter(part => !calls.test(part));
  const asked =
    said.find(part => asksIfRemembered(part) && ofTheUser.test(part) && !notTold.test(part)) ??
    (said.some(part => bare.test(part))
      ? said.find(part => ofTheUser.test(part) && !notTold.test(part) && asksForWhat.test(part))
      : undefined);
  if (asked) return { told: asked, alone: said.every(part => part === asked || bare.test(part)) };
  if (said.some(part => storing.test(part) || aboutWhom.test(part))) return { told: input, alone: true };
  return { alone: said.length < 2 };
}

// Behind a plan in the list of what is saved, when the user said that it is off and did not answer whether to cancel it.
export const saidOff = {
  'zh-CN': '（你说过不去了，还没有取消）',
  en: ' (you said it is off, and it is not cancelled yet)'
} as const;
// A reply that names something from the record was written from it, and stands. Three signs in a row are enough of a note.
function echoesRecord(draft: string, saved: readonly SavedFact[]) {
  const said = simplified(draft);
  return saved.some(({ value }) =>
    (
      simplified(value)
        .replace(saidOff['zh-CN'], '')
        .replace(saidOff.en, '')
        .match(/[\p{L}]{2,}/gu) ?? []
    )
      .filter(part => !/^(?:今天|明天|后天|昨天)$/.test(part))
      .some(part =>
        part.length < 4
          ? said.includes(part)
          : [...part].some((_, at) => at + 3 <= part.length && said.includes(part.slice(at, at + 3)))
      )
  );
}

const offers = /告诉我|再说一?[次遍]|[帮替]你|留意|\b(?:tell me|let me know|i can)\b/i;
// The reply to a question about whether something was remembered, when nothing stored answers it. Returns undefined
// when the draft is already truthful. `earlier` holds the user's previous messages in this conversation.
export function rememberedAnswer(
  language: ReplyLanguage,
  input: string,
  draft: string,
  earlier: readonly string[],
  saved: readonly SavedFact[] = [],
  explained = false,
  // What they told in this conversation and have to confirm first, in words.
  waits = ''
) {
  const claims = claimsRemembered(draft);
  const honest = admitsNotSaved(draft) && !claims;
  if (asksOnlyWhatIsSaved(input))
    return saved.length
      ? echoesRecord(draft, saved)
        ? undefined
        : savedAnswer(language, saved, 'all', input)
      : honest && !waits
        ? undefined
        : waits || (earlier.length ? notSavedHere : nothingSaved)(language, explained);
  if (asksOnlyIfRemembered(input)) {
    if (waits)
      return [saved.length ? savedOnly(language, saved) : '', waits].filter(Boolean).join(language === 'en' ? ' ' : '');
    return saved.length
      ? savedAnswer(language, saved, 'conversation')
      : earlier.length
        ? notSavedHere(language, explained)
        : noRecord(language, explained);
  }
  const { told, alone } = askedAbout(input);
  // “你会记得我吗，我妈已经不记得我了”: the draft answers what else is said. Only what is untrue goes.
  if (!told && !alone) return claims ? withoutPromise(language, draft) : undefined;
  if (earlier.length && echoesConversation(draft, input, earlier)) {
    // Something saved in this conversation needs no caveat.
    if (honest || saved.some(fact => simplified(draft).includes(simplified(fact.value)))) return undefined;
    return `${draft.trim()}${language === 'en' ? ' ' : ''}${onlyHere(language)}`;
  }
  // One question about a kind that is never kept has one true answer. A longer message keeps an honest draft, which may
  // also answer the rest of it.
  const never = asksAboutNeverKept(alone ? input : told!);
  // “你告诉我，我可以帮你留意” is no help with what is never kept.
  if (honest && !(never && alone && offers.test(simplified(draft)))) return undefined;
  const open = asksForWhat.test(told ?? '');
  if (never && (alone || open)) return neverKept(language, false);
  // “这个你没跟我讲过。你告诉我，我就记着” is true but for the promise.
  const left = withoutClaims(draft);
  if (claims && admitsNotSaved(left)) return left;
  if (claims && !left) return noRecord(language, explained);
  if (open && saysTold.test(simplified(draft).trim())) return noRecord(language, explained);
  // “你还记得我奶奶吗，她昨天走了” keeps its comfort, and one short sentence says that there is no record.
  if (!alone)
    return claims || never || open
      ? beforeQuestion(language, withoutPromise(language, draft), noneOfThat[language])
      : undefined;
  // “你还记得《三体》的作者吗” is general knowledge. A question about the user has no answer without a saved fact.
  return claims || told ? noRecord(language, explained) : undefined;
}

// “我跟你说过我最怕哪一章没”, answered with “说过的，你最怕…”, when what is on record is about something else. `known`: what the
// model was given. It stands when the question or the answer shares a word or a number with that or with what was said
// just before, because then it may well be true.
export function withoutInventedRecall(
  language: ReplyLanguage,
  input: string,
  draft: string,
  known: readonly string[],
  explained = false
) {
  const told = simplified(askedAbout(input).told ?? '');
  if (!ofTheUser.test(told) || !asksForWhat.test(told) || !saysTold.test(simplified(draft).trim())) return draft;
  const given = simplified(known.join('\n'));
  const numbers = new Set<string>(given.match(/\d+/g));
  const there = words(given);
  const telling = (word: string) => !common.test(word) && [...word].some(char => !plainHan.has(char));
  return [...words(draft), ...words(told)].some(word => there.has(word) && telling(word)) ||
    (draft.match(/\d+/g) ?? []).some(number => numbers.has(number))
    ? draft
    : noRecord(language, explained);
}

// “我周六有没有安排”, answered with “你约了小茹看展，早点出门”, when nothing is on record for that day. `known`: what else the model was
// given, and what the user said in this conversation. A sentence that shares a word with that may well be true.
const tellsPlan =
  /[你您](?:(?:今|明|后|大后|那)[天晚早]|[早晚]上|[上中下]午|周.|\d{1,2} ?[号点]){0,2}(?:不是|还|已经|可是|是|早就|就){0,2}(?:约了|约好|定了|订了|安排了|计划|打算|答应了?|说过?要|得去|要去|要(?![是不么求]|我)|有(?:个|场|一|两|三|节|顿|次))|别(?:迟到|忘了)|记得(?:去|带|准时)|\byou(?:['’](?:re|ve)| are| have)(?: got)? (?:an? |your |to |going |meeting |seeing |having )|\b(?:don['’]t|do not) (?:be late|forget)\b/i;
const whenOrWhat =
  /[今明后昨大那]{1,2}[天晚早]|周.|星期.|礼拜.|[早晚]上|[上中下]午|安排|计划|行程|有?[啥点]?事|\b(?:today|tonight|tomorrow|plans?|schedule|going|anything|week(?:end)?|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/gi;
const tellsNone = /没有|没[记约定]|不记得|不知道|不清楚|\b(?:no|nothing|not|don['’]t (?:have|know))\b/i;
export function withoutMadeUpPlan(language: ReplyLanguage, draft: string, known: readonly string[]) {
  const plain = (text: string) => words(simplified(text).replace(whenOrWhat, ' '));
  const there = plain(known.join('\n'));
  const madeUp = (simplified(draft).match(/[^。！？!?\n]+/gu) ?? []).some(
    sentence =>
      tellsPlan.test(sentence) &&
      !tellsNone.test(sentence) &&
      ![...plain(sentence)].some(word => there.has(word) && !common.test(word) && [...word].some(c => !plainHan.has(c)))
  );
  if (!madeUp) return draft;
  return language === 'en'
    ? 'I have no plan on record for that. There may be one that you have not confirmed yet.'
    : '我这里没有记到安排，也可能有你还没确认的。';
}

// A turn that discloses something never kept: drop the sentences that promise to remember it or to take care of it
// later. The rest of the reply stands. `about`: only the promises about this.
export const withoutClaims = (draft: string, about?: (sentence: string) => boolean) =>
  claimsRemembered(draft)
    ? (draft.match(/[^。！？!?.\n]+[。！？!?.\n]*/gu) ?? [])
        .filter(sentence => !claimsRemembered(sentence) || (about && !about(sentence)))
        .join('')
        .trim()
    : draft;
export const withoutPromise = (language: ReplyLanguage, draft: string, about?: (sentence: string) => boolean) =>
  claimsRemembered(draft)
    ? withoutClaims(draft, about) ||
      (language === 'en' ? 'Thanks for telling me. I’m listening.' : '谢谢你告诉我，我在听。')
    : draft;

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
  beforeQuestion(
    language,
    withoutPromise(
      language,
      replaceRead(draft, new RegExp(notWritten[language], 'g'), () => '')
    ),
    notWritten[language]
  );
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
// “九点准时叫你换下一套”: with these words it is a promise whatever they are to get up for.
const zhSharpCall = /(?:到点|准时|按时|定时|到时候?|届时|时间一?到)[^,，]{0,4}[叫喊催]你/;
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
// “我这就给阿宁发个消息”, “我跟师傅说一声”: Momo reaches nobody but the user, so this is a promise like the one to wake them.
const zhReaches =
  /(?:^|[,，。！？!?;；~～\s]|[好行嗯那])(?:(?:这就|马上|现在就?|等下|待会儿?|等会儿?|回头|要不要)?(?:我|momo)(?:这就|马上|现在就?|等下|待会儿?|等会儿?|一会儿?|回头|明天|今晚|来|会|去|先|再|就|已经|刚刚?){0,3}(?:(?:帮|替|代)你)?|(?:这就|马上|现在就?|来|已经?|刚刚?)?(?:帮|替|代)你)(?:(?:[给跟和向同](?![你您自](?![爸妈爷奶哥姐弟妹姑姨叔伯舅嫂婶公婆老家朋同儿女男房领]))[^,，。！？!?;；\s]{1,8}?)(?:说一?[声下]|讲一?[声下]|打[个一]?声?(?:招呼|电话)|打[个一]?通?电话|发(?:个|一?条)?(?:消息|微信|短信|信息|邮件)|留(?:个|一?条)言|请[个一]?[天下]?假|约(?:个|好|一下)|回(?:个|一?条)?(?:消息|电话|信))|(?:通知|联系(?!上)|转告)(?![你您])(?:一[下声])?[^,，。！？!?;；\s]{1,8}|告诉(?:一声)?[他她它]们?)/i;
const enReaches =
  /\bi(?:['’]ll| will|['’]m going to| am going to| can| could|['’]ve| have) (?:just |quickly |go ahead and )?(?:text|call|phone|message|email|ring|tell|notify|let|texted|called|messaged|emailed|told) (?:him|her|them|every(?:one|body)|(?:your|the) [a-z]+)\b/i;
const couldReach = /怎么|如果|要是|假如|陪你|一起|\b(?:if|how)\b/i;
const inMarks = /[“「『"][^”」』"]{0,200}[”」』"]/g;
export const cannotReach = {
  'zh-CN': '我没法替你联系别人，要你自己跟对方说一声。',
  en: 'I can’t contact anybody for you, so please tell them yourself.'
} as const;
export function withoutErrand(language: ReplyLanguage, draft: string) {
  const all = pieces(draft);
  const kept = all.filter(piece => {
    const said = simplified(piece).replace(inMarks, ' ');
    return !(zhReaches.test(said) || enReaches.test(said)) || couldReach.test(said);
  });
  return kept.length < all.length ? beforeQuestion(language, kept.join(''), cannotReach[language]) : draft;
}

// `asked` is what `reminding` read in the message, and `perhaps` when somebody may still want it. A promise of Momo's own
// goes in any case. What only says back what somebody else does stays, and so does “我会提醒你慢慢来的”.
function promisesToRemind(draft: string, asked: Reminds | undefined, agreed: boolean) {
  const sentence = simplified(draft);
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
    const call = part.search(zhSharpCall.test(part) ? /[叫喊催]你/ : zhCalls);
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
  const agreed = (part: string) => agrees.test(simplified(part.trim()));
  const kept = all.filter((part, i) => !promisesToRemind(part, asked, i > 0 && agreed(all[i - 1]!)));
  const promised = kept.length < all.length;
  const sure = asked === 'only' || asked === 'also';
  if (!promised && !sure) return draft;
  const rest = kept
    .filter(part => !asked || !agreed(part))
    .join('')
    .trim();
  if (asked && !zhCannot.test(simplified(rest)) && !enCannot.test(rest))
    return beforeQuestion(language, rest, cannotRemind[language]);
  return rest || (language === 'en' ? 'Thanks for telling me. I’m listening.' : '谢谢你告诉我，我在听。');
}

// The message corrects something, and nothing that is stored was changed by it (MOMO-US-119). The reply may not say that it was.
const claimsChange =
  /(?:改好|改过来|(?:也|都|跟着|一起)改|更正(?:好|过来)?|更新(?:好)?|修改(?:好)?|纠正(?:好|过来)?)了|(?:已经?|帮你|给你|这就)(?:把.{1,20})?(?:改成|改为|改到|更新|更正|修正|修改)|\b(?:i(?:['’]ve| have|['’]ll| will)?|it['’]?s been|that['’]?s been) (?:just |now )?(?:updated?|corrected?|changed?|fix(?:ed)?)\b/i;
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
// “是骆驼的骆 不是洛”, “不是周三，是周四”: the old and the new are both there, so nobody is told to say it that way.
const bothSaid =
  /不[是叫][^,，。！？!?;；]{1,16}[,，\s]*(?:而?[是叫]|系)|(?:是|系)[^,，。！？!?;；]{1,16}[,，\s]*(?:不是|唔系)|[打写说记听认搞弄]错[^。！？!?;；]{0,16}[是叫]|(?:[从把将]|(?:周|星期|礼拜)[一二三四五六日天]|[号日]|明天|后天)[^,，。！？!?;；]{1,20}(?:挪|改|换|调|移|推|延|提前)(?:到|成|为|至)|\bnot\b.{1,40}\b(?:but|it['’]?s)\b|,\s*not\b/i;
// Nor is there an entry to confirm, or the one there still has the old words.
const pointsToEntry = /可以点(?:了|[\s\p{P}]|$)|点(?:个|一下)?确认|待确认/u;
export const withoutEntry = (draft: string) =>
  pieces(draft)
    .filter(piece => !pointsToEntry.test(simplified(piece)))
    .join('')
    .trim();
const calledWrong =
  /不[是叫]([^,，。！!？?\s]{2,8})(?=[\s,，。！!？?]|$)|((?:初|周|星期|礼拜)[一二三四五六七八九十日天]|[\d一二三四五六七八九十]{1,3}[号日])(?:那天)?是(?:人家|别人|隔壁|[他她])/g;
const asksToChange =
  /[你您][^,，。\s]{0,4}改(?:一?下|过来|掉)?[吧呗啊哈]?(?=[\s,，。！!？?]|$)|[帮给替]我[^,，。\s]{0,6}改/;
// `nothing`: nothing that is kept or waits could be meant.
export function withoutChange(language: ReplyLanguage, draft: string, input = '', nothing = false) {
  const untrue = (text: string) => claimsChange.test(text) || pointsToEntry.test(text);
  const message = asYouAndMe(simplified(input.normalize('NFKC')));
  // “改好了，初八”, when they had just said that it is not the eighth.
  const wrong = [...message.matchAll(calledWrong)].map(([, no, others]) => (no ?? others!).trim());
  if (!claimsChange.test(simplified(draft))) return draft;
  const en = language === 'en';
  // “改好了，小森，三个木头的森。” loses the claim and keeps the name.
  const kept = pieces(draft)
    .map(piece => {
      if (!untrue(simplified(piece))) return piece;
      if (en) return '';
      const rest = (piece.match(/[^,，]+[,，]*/gu) ?? [])
        .filter(part => !untrue(simplified(part)))
        .join('')
        .trim();
      const says =
        !wrong.some(said => simplified(rest).includes(said)) &&
        (rest.match(/[\p{L}\p{N}]/gu) ?? []).length > 1 &&
        !/^(?:好|行|嗯|能改?|可以)[的了呀啊]?[,，。！!]*$/u.test(rest);
      const cut = withoutEnd(rest, /[,，]/u);
      return !says ? '' : cut === rest ? rest : `${cut}。`;
    })
    .join('')
    .trim();
  const said = kept || (en ? 'Thanks for telling me.' : '谢谢你告诉我。');
  if (nothing && !en && asksToChange.test(message))
    return `${said}这件事我这里没有记过，所以没有改。想让我记住，就说「帮我记住」加上那件事。`;
  if (nothing)
    return en
      ? `${said} I had nothing kept about this, so there is nothing to change.`
      : `${said}这件事我这里没有记过，不用改。`;
  return [said, unchangedNote(language, input)].join(en ? ' ' : '');
}
// Something may be there that this was about, and it was not changed. Whoever has said it in full is not told to say it in full.
export function unchangedNote(language: ReplyLanguage, input: string, said = bothSaid.test(simplified(input))) {
  const en = language === 'en';
  if (said)
    return en
      ? 'Nothing I keep was changed by this. You can change it under “Memory & data”.'
      : '这句话没有改动我记着的内容，要改请到「记忆与数据」。';
  return en
    ? 'Nothing I keep was changed by this. To correct something, name it with the old and the new, such as “the dentist is on the 9th, not the 8th”.'
    : '这句话没有改动我记着的内容。想改哪一条，就连它一起说，比如「看牙是 9 号，不是 8 号」。';
}

// The instruction added to the model's rules for a turn that carries a note.
// `troubled`: somebody who may be in danger is not told how to delete things.
export function memoryNoteRule(
  note: NonNullable<Prompt['memoryNote']> | 'withheld',
  language: ReplyLanguage,
  troubled = false,
  explained = false
) {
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
  if (note === 'asks')
    return language === 'en'
      ? 'The user calls off a plan that is kept, or says that something kept is wrong. The system adds one sentence behind your reply that says whether it was cancelled, or asks whether to cancel or change it, so do not write that yourself. Respond to what happened and how they are, in one or two sentences. Do not say or imply that it was cancelled, removed or changed, and do not ask whether to.'
      : '对方说记着的一件安排不去了，或者说记着的有一处不对。系统会在你的回复后面补一句，写明取消了没有，或者问要不要取消、要不要改，你不用写。先回应对方说的事和现在的状态，一两句话就好。不要说已经取消、划掉或改好了，也不要问要不要取消或者改。';
  if (note === 'waits')
    return language === 'en'
      ? 'Something the user says here was put up for them to confirm, under “Memory & data”. It counts only once they confirm it. Reply as usual. You may say that in a few words and need not. Do not say that it is remembered or saved already.'
      : '对方这句话里有事情已经放进待确认，他在「记忆与数据」里点了确认才算数。像平常一样回应，可以用几个字提一下，也可以不提。不要说已经记住或保存好了。';
  if (note === 'unwanted')
    return language === 'en'
      ? 'The user does not want something they told you to be kept. The system has kept nothing of it, and nothing of it waits for a confirmation. Respond to what they say and how they are. If it fits, say in a few words that you are not noting it. Do not say that you noted it, and do not say that you deleted or forgot something. Do not explain how memory works.'
      : '对方不想让你记下刚说的事。系统没有保存它，也没有把它放进待确认。回应对方说的内容和现在的状态，合适时用几个字说你不记就行。不要说你记下了，也不要说你删掉或忘掉了什么，不要解释记忆怎么用。';
  if (note === 'noted')
    return language === 'en'
      ? 'The user asked you to remember something, and the system has written it down. Say that you noted it, in your own words and in one or two sentences, with the thing itself and its day when they named one. Use only what they said. If they ask something as well, answer it. Do not say that they have to confirm it, and do not promise to remind them.'
      : '对方请你记一件事，系统已经记下了。用自己的话说一句记下了，说到是哪件事，说了哪一天就带上那一天，一两句话就好。只用对方说过的内容。对方同时问了别的，也一起回答。不要说要对方去确认，也不要答应提醒。';
  if (note === 'written')
    return language === 'en'
      ? 'The user asked you to remember something and said something else as well. The system has already written the answer about remembering, and it stands in front of your reply. Answer only the rest, above all the question, in one or two sentences. Do not mention remembering, noting, saving or reminding.'
      : '对方请你记一件事，同时还说了别的。关于记没记下，系统已经写好了回答，会放在你的回复前面。你只回应其余的部分，先答里面的问题，一两句话就好。不要提记住、记下、保存或提醒。';
  if (note === 'unkept')
    return language === 'en'
      ? 'This message mentions remembering, and the system kept nothing from it. Reply as usual, but do not say or imply that you remembered, noted or saved it. If they want you to keep something, ask them to say “remember that …” with the thing itself.'
      : '这句话提到了记住或记下，但系统这次什么都没有保存。像平常一样回应，不要说你记住了、记下了或以后会记得。如果对方是想让你记住一件事，请他说「帮我记住」加上那件事。';
  if (language === 'en')
    return note === 'sensitive'
      ? 'This message has information that is never kept in long-term memory. Reply as usual, but do not say or imply that you remembered it or will remember it. Do not explain what is kept unless asked.'
      : `The user asks whether you remembered something. Only the facts listed above count as saved. If what they ask about is not listed, say plainly that you have no record of it. Never say you remembered it or will remember it. Something said in this conversation is visible now but is not saved by that.${explained ? '' : ` When it fits, tell them: ${memoryScope(language)}`}`;
  return note === 'sensitive'
    ? '这句话里有一类不会进入长期记忆的信息。像平常一样回应，但不要说你记住了或以后会记得，也不要暗示会保存。用户没问起时不必解释保存规则。'
    : `用户在问你有没有记住某件事。只有上面「资料」里列出的内容才算已保存。用户问到的事不在资料里，就如实说没有这条记录，不要说记住了或以后会记得。本次对话里刚说过的话只在当下可见，不代表已保存。${explained ? '' : `合适时告诉用户：${memoryScope(language)}`}`;
}
