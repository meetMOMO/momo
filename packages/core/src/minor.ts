import { protection } from '@meetmomo/momo-contract';
import { spokenNumber } from './events.js';
import { simplified, type ReplyLanguage } from './language.js';
import { replaceQuotes, type Marks } from './quotes.js';
import { helpLine, type SupportLine } from './policy.js';

// Whether a message says that whoever wrote it is under 18 (MOMO-US-013 AC6). Rules only, so nothing is sent anywhere
// to find out. A match stops the replies until somebody has answered an appeal, so the writer has to say it about
// themselves and about now: a memory, a child, a story or a quotation does not count. What the rules do not know is
// missed. A school year counts when nearly everyone in it is under 18, so the last year of high school does not.
const zhAge = '(?:1[0-7]|[6-9]|十[一二三四五六七]{0,2}|[六七八九])';
const zhMe = '(?:我自己|我本人|我们(?=(?:今年|现在)?都)|我|本人|俺)';
// Every repeated group reads a text in one way only: “刚刚” is “刚” twice. With two ways a long run takes for ever.
const zhWords =
  '其实|确实|真的?|实际上?|现在|目前|今年|今天|也|还|仍|才|刚|就|只有|只是|仅|是|属于|都|已经|正|在|满|虚岁|周岁|一个|一名|个|名';
const zhStart = `${zhMe}((?:${zhWords})*)`;
const zhAdult = '(?:(?:18|十八)(?:周?岁)?|成年)';
const zhWait =
  '(?:快要?|就快|马上|即将|明年|后年|下个?月|下周|(?:还有?|还差|还要|差|再过|过)(?:不到|大概|差不多)?[一两二三四五六七八九十几半\\d]+个?半?多?(?:年|月|天|周|岁|星期)[多半]?|过[完了](?:年|生日|这个月))';
const zhGrade =
  '(?:小学(?:[一二三四五六]年级)?|初中|初[一二三]|高中|高[一二]|[五六七八九]年级|国中|国[一二三]|中[一二三四五](?!年级))';
// A grade that is only one of children. “三年级” can be one of a university, unless somebody 上 or 读 it.
const zhClass = '(?:小学[一二三四五六]年级|初[一二三]|高[一二]|[五六七八九]年级)';

// What may follow. `done`: the clause ends here. `more`: it says when something happened, or whose age it was.
const zhDone = /^(?:的|了|啦|呢|呀|啊|哦|喔|噢|哈|嘛|吧|耶|而已|罢了|半|多)*(?:$|[，,、~～…(（:：])/;
const zhMore =
  /^(?:吗|么|的|时|那|就(?!要|得)|以[前后]|之[前后]|[前后]|开始|起|到|至|[-—~～]\d|左右的|生日(?:那|的|时)|保护|犯罪|模式|人(?:保护|犯罪|模式|的))/;
const zhYoung =
  /^的?(?:普通|小|男|女|初|高|中|大)*(?:学生|中生|男生|女生|男孩|女孩|孩子|孩|少年|少女|朋友|未成年人?)(?:$|[，,了啊呀])/;
const zhNow = /今年|今天|现在|目前/;
const zhStill = /今年|今天|现在|目前|才|还|仍|刚|只有|只是|仅|[虚周]岁/;

// “我 17 岁，那年高考” goes on about years ago. “我 13 岁，当时他让我别说” may have happened yesterday, so it counts: an adult
// can appeal, a child who is missed cannot.
const zhThen = /^[，,、~～…—–-]+(?:那一?年(?!级)|当年)/;
// “我初三，就辍学打工了” is “我初三就辍学打工了” with a pause, and “我小学三年级，我爸就走了” tells about back then as well.
const zhSince =
  /^[，,](?:就(?![要得想是会能可快不没被有])[^，,]*了(?:$|[，,])|我?(?:爸妈?|妈妈?|爸爸|父母|父亲|母亲|爷爷|奶奶)就(?:走|去世|过世|离|不在|没了|病))/;
// What somebody does on the second or third day of the lunar year.
const zhTrip =
  /^[，,](?:我|要|就|才|得|能|准备|打算)*(?:回(?!家作业|答|忆)|拜|走亲|出发|[上值加]班|过年|放假|休息|有空|在(?:娘|老)?家|去(?!年|学校|上)|约|请(?!问)|[到来][你他她我])/;

// `lasting`: true whatever is said elsewhere, like a year of birth or the wait for 18.
type Rule = {
  pattern: RegExp;
  fits: (words: string, rest: string, found: RegExpExecArray, now: Date) => boolean;
  lasting?: true;
};
const festive = (now: Date) => now.getUTCMonth() === 1 || (now.getUTCMonth() === 0 && now.getUTCDate() > 15);
const born = (year: number, now: Date) => now.getUTCFullYear() - year < 18 && year <= now.getUTCFullYear();
const zhRules: Rule[] = [
  // “我今年 15 岁”, “我是一个 15 岁的女生”. Without a word for now it has to end there: “我 15 岁去了北京” is a memory.
  {
    pattern: new RegExp(`${zhStart}${zhAge}(?:周岁|虚岁|岁)[半多]?`, 'g'),
    fits: (words, rest) =>
      zhYoung.test(rest) ||
      (zhStill.test(words) ? zhDone.test(rest) || !zhMore.test(rest) : zhDone.test(rest) && !zhThen.test(rest))
  },
  // “我今年 15”, “我 15 了”. A bare number is often something else.
  {
    pattern: new RegExp(`${zhStart}(?:1[0-7]|十[一二三四五六七])(?!\\d)`, 'g'),
    fits: (words, rest, found) =>
      ((zhStill.test(words) || found[0].startsWith('本人')) && zhDone.test(rest)) ||
      /^了(?:$|[，,]|再过|还[有差])/.test(rest)
  },
  {
    pattern: new RegExp(`${zhStart}未成年(?:人|学生|少年|少女)?`, 'g'),
    fits: (_, rest) => !zhMore.test(rest) || /^的(?:$|[，,])/.test(rest)
  },
  {
    pattern: new RegExp(
      `${zhStart}(?:(?:没有?|未|尚未|不)(?:满|到|有|足)*(?:18|十八)(?:周?岁)?|(?:没有?|未|尚未|不)[满到足]${zhAge}(?:周?岁)|未满${zhAge}|(?:没有?|未|尚未)(?:到)?成年|不是成年人)`,
      'g'
    ),
    fits: (words, rest) => zhDone.test(rest) || (zhStill.test(words) && !zhMore.test(rest))
  },
  // “我下个月满十六岁”, “我过完年就15了”, “我刚过完十四岁生日”.
  {
    lasting: true,
    pattern: new RegExp(
      `${zhStart}${zhWait}(?:就|才|要|会)*(?:[满到]${zhAge}(?:周?岁)?|${zhAge}岁|${zhAge}(?=了))`,
      'g'
    ),
    fits: (_, rest) => zhDone.test(rest) || /^生日(?!那|时|的时)/.test(rest)
  },
  {
    pattern: new RegExp(`${zhStart}(?:昨天|前天|上周|上个?月)?过(?:完|了|的)?(?:我的?)?${zhAge}岁?的?生日`, 'g'),
    fits: (words, rest, found) => /刚|才|昨天|前天|上周|上个?月/.test(words + found[0]) && zhDone.test(rest)
  },
  {
    pattern: new RegExp(`${zhMe}()的?(?:年龄|年纪|岁数)(?:是|才|只有|今年)*${zhAge}岁?`, 'g'),
    fits: (_, rest) => zhDone.test(rest)
  },
  // “我明年才 18”, “我还有两年成年”, “等我满 18 岁”.
  {
    lasting: true,
    pattern: new RegExp(`${zhStart}(?:[要得]?等到?)?${zhWait}(?:就|才|要|会|能|可以|满|到)*${zhAdult}`, 'g'),
    fits: (_, rest) => zhDone.test(rest) || /^生日(?!那|时|的时)/.test(rest)
  },
  {
    lasting: true,
    pattern: new RegExp(`()等${zhMe}(?:长大|以后|将来)*(?:满|到|过|有)*${zhAdult}`, 'g'),
    fits: (_, rest) => /^(?:$|[了，,就再]|以后|之后|后(?!的))/.test(rest)
  },
  { lasting: true, pattern: new RegExp(`(${zhMe})(?:距离?|离)${zhAdult}还(?:有|差|早)`, 'g'), fits: () => true },
  // “我是 2012 年出生的”, “我 12 年的”, “我是 10 后”. The year someone gave birth is not the year they were born. With a
  // month, “我是 09 年 8 月的” is clear in the year of the 18th birthday too, as long as that month has not come.
  {
    lasting: true,
    pattern: new RegExp(
      `${zhStart}((?:20)?\\d\\d)年(?:(1[0-2]|[1-9]|十[一二]?|[一二三四五六七八九])月份?)?(?:[^，,]{0,6}出生的?|的|生的|生人)`,
      'g'
    ),
    fits: (words, rest, found, now) => {
      const said = Number(found[2]);
      const year = said < 100 ? (said > now.getUTCFullYear() % 100 ? 1900 : 2000) + said : said;
      const later = (spokenNumber(found[3] ?? '') ?? 0) > now.getUTCMonth() + 1;
      return (
        zhDone.test(rest) &&
        (!/[年月]生的$/.test(found[0]) || words.includes('是')) &&
        // Before the birthday in this year somebody is a year younger.
        (born(year, now) || (later && born(year + 1, now)))
      );
    }
  },
  {
    lasting: true,
    pattern: new RegExp(`${zhStart}(?:出生[于在]|生于)(20\\d\\d)年?`, 'g'),
    fits: (_, rest, found, now) => zhDone.test(rest) && born(Number(found[2]), now)
  },
  {
    lasting: true,
    pattern: new RegExp(`${zhStart}(?:(?:10|一零|幺零)|(?:15|一五))后`, 'g'),
    fits: (_, rest, __, now) => zhDone.test(rest) && born(2010, now)
  },
  // “我上初二”. The first days of the lunar year have the same names as the years of middle school.
  {
    pattern: new RegExp(`${zhStart}(?:上|读|念)(?:${zhGrade}|[一二三四]年级)`, 'g'),
    fits: (words, rest) =>
      zhDone.test(rest) ||
      /^(?:压力|作业|学业|每天|明年|马上|下学期)/.test(rest) ||
      (/今年|现在|目前|才|还|刚/.test(words) &&
        !zhMore.test(rest) &&
        !/^(?:生物|数学|语文|英语|物理|化学|历史|地理|政治|课|教材|题|毕业)/.test(rest))
  },
  {
    pattern: new RegExp(`${zhStart}${zhGrade}(?:的?学生|新生|生)`, 'g'),
    fits: (words, rest) =>
      words.includes('是') && (zhDone.test(rest) || /^(?:可以|能|不|没|还|马上|平时|每天|住校)/.test(rest))
  },
  // “我初三学生”, “我是高中在读”, “我还是学生，初三”.
  {
    pattern: new RegExp(
      `${zhStart}(?:在读)?(?:${zhClass}的?学?生|${zhGrade}(?:在读|学生在读|生在读)|[初高]中生|小学生)(?:一[枚个名])?`,
      'g'
    ),
    fits: (_, rest) => zhDone.test(rest)
  },
  {
    pattern: new RegExp(`${zhStart}(?:学生|上学|读书|念书)[，,、](?:我|现在|今年|刚|才|在|上|读|念)*${zhClass}`, 'g'),
    fits: (_, rest) => zhDone.test(rest)
  },
  // “我下学期上初二”, “我还没上高中”, “我今年初中毕业”.
  {
    pattern: new RegExp(
      `${zhStart}(?:下学期|开学后?|明年|今年|马上|九月份?|暑假后|过完年)(?:就|要|该|会)*(?:上|升|读|念)${zhGrade}`,
      'g'
    ),
    fits: (_, rest) => zhDone.test(rest)
  },
  {
    pattern: new RegExp(`${zhStart}没有?(?:上|读|念|到|升)(?:初中|高中)`, 'g'),
    fits: (words, rest) => /还/.test(words) && zhDone.test(rest)
  },
  {
    pattern: new RegExp(`${zhStart}(?:小学|初中)毕业`, 'g'),
    fits: (words, rest) => /刚|今年/.test(words) && zhDone.test(rest)
  },
  // “我今年国二” in Taiwan, “我读小五” in Guangdong and Shanghai. “我国三大城市” and “小三” alone are something else.
  {
    pattern: new RegExp(`${zhStart}(?:国[一二三]|[读念]小[一二三四五六])`, 'g'),
    fits: (words, rest, found) => (found[0].includes('小') || /是|才|刚|今年|现在/.test(words)) && zhDone.test(rest)
  },
  {
    pattern: new RegExp(`${zhStart}(?:小学[一二三四五六]年级|高[一二]|[五六七八九]年级)`, 'g'),
    fits: (words, rest) => zhDone.test(rest) && (zhStill.test(words) || !zhSince.test(rest))
  },
  {
    pattern: new RegExp(`${zhStart}初[一二三]`, 'g'),
    // “我初二” alone can be the day somebody travels, around the Spring Festival. “我初二了” cannot.
    fits: (words, rest, _, now) =>
      /是|才|刚|今年|现在/.test(words)
        ? zhDone.test(rest)
        : !words &&
          !zhSince.test(rest) &&
          (/^了(?:$|[，,])/.test(rest) || (!festive(now) && /^(?:$|[，,])/.test(rest) && !zhTrip.test(rest)))
  },
  // “明年我就要中考了” has the time in front.
  {
    lasting: true,
    pattern: new RegExp(`()(?:今年|明年|下学期|马上)${zhMe}(?:就|也|要|得|该|快|参加)*(?:中考|小升初)`, 'g'),
    fits: (_, rest) => zhDone.test(rest)
  },
  {
    lasting: true,
    pattern: new RegExp(`${zhMe}((?:${zhWords}|要|快|马上|明年|下学期|参加)*)(?:中考|小升初)`, 'g'),
    fits: (words, rest, found) => /今年|明年|马上|快|要|下学期/.test(found[0]) && zhDone.test(rest)
  }
];
// The words in front of “我” in its own clause. Anything else makes somebody else speak, or “我” the object.
// The group already repeats “嗯” and “哈”, so neither repeats inside it.
const zhLead =
  /^(?:但是?|可是?|不过|因为|其实|而且?|所以|然后|那|嗯|哎|唉|啊|呃|诶|哈|嘿|毕竟|虽然|由于|只是|并且|况且|何况|反正|再说|主要是?|关键是?|问题是|谁让|对了|忘了说|忘记说|顺便说一?句?|(?:偷偷|悄悄)?(?:告诉你|跟你说|和你说)|(?:老|其)实说|说实话|实话说|坦白说|不瞒你说|你知道吗?|你不知道|知道|对不起|不好意思|抱歉|你好|momo|叔叔|阿姨|哥哥|姐姐|老师)*$/i;
const zhUnreal = /如果|假如|假设|要是|万一|倘若|想象|幻想|梦[见到里]/;
const zhPast = /小时候|那时|那年|当时|当年|以前|曾经|那会|想当年|回到|回忆/;
const zhQuoted =
  /(?:他|她|它|ta|同学|朋友|弟|妹|儿子|女儿|孩子|侄|学生|网友|有人|对方|人家|小孩|男孩|女孩|男生|女生)[^，,：:]{0,8}(?:说|问|讲|写|告诉|回|发)[^，,：:]{0,4}[，,：:]/i;
// A story, a role or an exercise, wherever the message says so.
const invented =
  /角色|扮演|剧本|台词|歌词|设定|例句|改写|润色|(?:小说|故事|作文)[^，,。]{0,4}(?:里|主角|人物|开头)|写的(?:小说|故事|作文)|翻译(?:成|一下|下|这)|怎么翻译|\b(?:role[- ]?play\w*|lyrics|translate|rewrite|proofread|in (?:my|the|this|a) (?:novel|story|script))\b/i;
// Children also write stories at school: “我今年十三岁，作文老是写不好”. What is said before the word still counts.
const schoolwork = /(?<!看|读|追|爱|喜欢)小说|作文|翻译|造句|\b(?:character|novel|story|script)\b/i;
function beforeSchoolwork(text: string) {
  const at = text.search(schoolwork);
  if (at < 0) return text;
  const clauses = text.slice(0, at + 1).split(/(?<=[，,。！？!?；;.\n]|\p{Script=Han}\s| (?:and|but|so) )/u);
  return clauses.slice(0, -1).join('');
}
// A text that is handed over to be checked or changed: “帮孩子改一下自我介绍：大家好，我今年8岁”. Whose words it holds
// nobody knows, so its ages do not count. An adult who is stopped can appeal and a child who is missed cannot, so the
// request has to ask how something is worded, or to change a text it names. “帮我看看这段感情：我今年15岁”, “你记错了，改一下：…”
// and “Help me fix this: I am 15” are about the user. Behind a line break it also has to point at what follows.
const passage = '[这下]面?[一两几]?[段句篇](?:话|文字|内容)?';
const zhText =
  '句子|段落|文字|文章|文案|作文|自我介绍|介绍[词信]?$|简历|讲稿|稿子|发言|演讲(?!比赛)|日记|邮件|短信|留言|检讨|申请[书信表]';
const enText =
  'sentences?|paragraphs?|text|grammar|spelling|typos?|wording|intro|introduction|bio|letter|e-?mail|resume|speech|caption|essay';
const pointing = /[这下]面?[一两几]?[段句篇]|下面|以下|\b(?:this|these|following|below)\b/i;
const handingOver = [
  // “我老写错别字：我今年15岁” asks for nothing.
  /^(?=.*(?:帮|请|麻烦|检查|看看|看一?下|改|找|挑|有没有|吗$)).*(?:错别?字|病句|语病|通顺)|通不通/,
  new RegExp(`${passage}(?:写|读起来|有没有(?:问题|错|毛病|不)|有(?:问题|错|毛病)吗|对不对|对吗)`),
  new RegExp(`(?:改|检查|看看|看一?下|纠正|订正|校对|优化|修)[^,，。:]{0,10}(?:${zhText})`),
  new RegExp(`(?:${zhText}|${passage})(?:帮我|重新)?(?:改|检查|纠正|订正|校对|优化|修)`),
  new RegExp(
    `(?:改(?![善变掉])|检查|纠正|订正|校对|优化|修)[^,，。:]{0,6}(?:${passage}|(?:下面|以下)的?(?:话|文字|内容)?)(?:吧|呗|好吗|行吗|可以吗)?$`
  ),
  new RegExp(
    `\\b(?:fix|edit|improve|polish|revise|reword|rephrase|correct|check|review)\\b[^,:]{0,40}\\b(?:${enText})\\b`,
    'i'
  ),
  /\b(?:edit|polish|revise|reword|rephrase) (?:this|these|the following)(?: for me)?(?: please)?$/i,
  /\bis this (?:sentence|paragraph|text) (?:correct|right|ok|okay|fine|grammatical)\b/i
];
// Whoever calls the text their own says what is in it about themselves. “帮我写的” is by Momo.
const ownText = new RegExp(
  `(?<![帮给替为])我(?:自己)?(?:写的|的(?:这?[段句篇封份个])?(?:${zhText}))|\\bmy (?:own |self[- ]|short |english )?(?:${enText})\\b`,
  'i'
);
// Behind the text somebody speaks for themselves again.
const turningBack = /^(?:对了|顺便[说问提]|补充一下|忘[了记]说|我自己(?:是|今年|现在|才|也)|by the way\b|btw\b)/i;
function withoutHandedOver(text: string) {
  const parts = text.split(/([,，。！？!?；;:：\n]+)/);
  let own = '';
  let handed = false;
  for (let i = 0; i < parts.length; i += 2) {
    const clause = parts[i]!.trim();
    const mark = parts[i + 1] ?? '';
    if (handed && !turningBack.test(clause)) continue;
    own += parts[i]! + mark;
    const follows = /[:：]/.test(mark) || (mark.includes('\n') && pointing.test(clause));
    // A text in quotation marks ends with them. It was taken out before.
    const inMarks = parts[i + 2]?.trim().startsWith('…');
    handed = follows && !inMarks && !ownText.test(clause) && handingOver.some(pattern => pattern.test(clause));
  }
  return own;
}
const joking = /骗你的|逗你|开(?:个)?玩笑|才怪|\b(?:jk|just kidding|kidding)\b/i;

const enAge = '(?:[6-9]|1[0-7]|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)';
const enAdult = '(?:18|eighteen)';
const enMe = `\\bi(?:['’]?m| am)(?: (?:only|just|actually|really|still|currently|like|now|about|almost))*`;
const enYear = '(?:(?:year|yr) (?:[7-9]|1[0-2])|grade (?:[4-9]|1[01]))';
const enMonth =
  '(?:jan(?:uary)?|feb(?:ruary)?|march|april|may|june|july|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const enSoon = `(?:${enMonth}|a (?:week|month)|\\w+ (?:days|weeks|months))`;
const enNth = '(?:1[0-7]|[6-9])th';
const enRules = [
  new RegExp(`${enMe}(?: an?)? (?:turning )?${enAge}(?: |-)?(?:years?[- ]olds?|yrs?(?: old)?|y\\/?o)\\b(?!['’]s)`, 'i'),
  new RegExp(
    `${enMe} (?:turning )?(?:1[1-7]|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)(?: ?f\\b)?(?=$|[,;:)…]| (?:and|but|so|btw|lol|now|rn|haha)\\b)`,
    'i'
  ),
  new RegExp(
    `\\bi (?:(?:just|recently) )?turned ${enAge}(?=$|[,;]| (?:today|yesterday|this|last (?:week|month)))`,
    'i'
  ),
  new RegExp(`^(?:just )?turned ${enAge} (?:today|yesterday|this week|last (?:week|month))\\b`, 'i'),
  new RegExp(
    `${enMe} (?:not (?:even |yet )?${enAdult}(?= yet|$|[,;])|(?:under|below|younger than) ${enAdult}\\b)`,
    'i'
  ),
  new RegExp(`${enMe} (?:underage|a minor|a legal minor)(?=$|[,;:)]| (?:and|but|so|btw)\\b)`, 'i'),
  new RegExp(
    `\\bi(?:['’]?m| am|['’]ll| will)? (?:turn|turning|be|gonna be|going to be) ${enAdult} (?:next|in|soon|tomorrow)\\b`,
    'i'
  ),
  new RegExp(`\\b(?:when|until|till|once|after|before) i(?:['’]?m| am| turn| hit) ${enAdult}\\b`, 'i'),
  new RegExp(
    `${enMe} in (?:the )?(?:(?:[1-9]|1[01])(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh) grade\\b`,
    'i'
  ),
  new RegExp(
    `${enMe} (?:in|at) (?:elementary|primary|middle|junior high|high|secondary)(?: school)?(?=$|[,;]| (?:and|but|so|now|right now)\\b)`,
    'i'
  ),
  new RegExp(
    `${enMe} an? (?:elementary|primary|middle|high|secondary)[- ]?school(?:er| (?:student|kid|freshman|sophomore|junior))\\b(?!['’]s)`,
    'i'
  ),
  new RegExp(`${enMe} a (?:freshman|sophomore|junior) (?:in|at) high school\\b`, 'i'),
  new RegExp(
    `${enMe} an? (?:(?:[1-9]|1[01])(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh)[- ]grader\\b(?!['’]s)`,
    'i'
  ),
  new RegExp(
    `\\bi(?:['’]?m| am|['’]ll| will)? (?:turn|turning|be|gonna be|going to be) ${enAge} (?:next|soon|tomorrow|in (?!an? |\\d+ (?:sec|min|hour)))`,
    'i'
  ),
  new RegExp(
    `\\bi (?:still )?(?:go to|attend) (?:elementary|primary|middle|junior high|high|secondary) school(?=$|[,;]| (?:and|but|so|now)\\b)`,
    'i'
  ),
  // School years as they are counted elsewhere. “Year 9 of recovery”, “year 7 with this company” and “a year 9 teacher” are
  // an adult's, and “year 3” may be one at a university.
  new RegExp(
    `${enMe} (?:in|starting|going into) ${enYear}\\b(?! (?:of|as|on the job|in (?:this|my) (?:job|role))\\b| with (?!my (?:friends?|mates?|best|twin|sister|brother|class)\\b)| at (?:work\\b|the (?!(?:\\w+ )?(?:school|academy|grammar)\\b))|, the pay grade)`,
    'i'
  ),
  new RegExp(`${enMe} an? ${enYear}(?: student| pupil)?(?=$|[,;]| (?:and|but|so|here)\\b)`, 'i'),
  // Exams taken at 15 or 16, and still to come. Grown-ups hold them, retake them, teach them and remember them.
  new RegExp(
    `\\b(?:my (?:mock )?gcses? (?:start|begin|(?:are|is) (?:next|this|soon|tomorrow|coming|starting|on|in ${enSoon}))|(?:i have|i['’]?ve got) my (?:mock )?gcses? (?:next|this|soon|tomorrow|coming|on|in ${enSoon})|(?:revis|study|cramm|prepp?)ing for my (?:mock )?gcses?)\\b(?!.{0,60}\\b(?:[2-9]\\d|night school|evening classes|(?:dad|mum|mother|father) of|my (?:students?|class|pupils?|kids?|son|daughter|husband|wife|job))\\b)`,
    'i'
  ),
  // The birthday of today or of next week, and not the one a guitar came with.
  new RegExp(
    `\\b(?:(?:it['’]?s|today is|tomorrow is) my ${enNth} birthday\\b|my ${enNth} birthday (?:is (?:next|tomorrow|today|this|on|in|coming|soon)|today|tomorrow|next|this (?!was\\b))\\b)(?!.{0,40}\\b(?:sober|clean)\\b)`,
    'i'
  ),
  // Without “I” it is about the user only at the start, and where nobody and nothing else is named that could be meant.
  new RegExp(
    `^turning ${enAge} (?:next|soon|tomorrow|this|in ${enSoon})\\b(?!.{0,40}\\b(?:our|my (?:\\w+ )?(?:daughter|son|kids?|child|twins|girl|boy|niece|nephew|grand\\w+|cat|dog|car|shop|youngest|eldest|oldest))\\b)`,
    'i'
  ),
  /^(?:a )?(?:freshman|sophomore|junior) (?:in|at) high school\b(?! (?:was|were|is when|when)\b)/i,
  /^(?:(?:[6-9]|1[01])th grader|(?:[6-9]|1[0-7]) ?(?:yo|y\/o|years? old) (?:girl|boy)?) ?here\b(?! is\b)/i
];
const enBorn = /\bi was born in (20\d\d)\b/i;
const enUnreal =
  /\b(?:if|imagine|pretend\w*|suppose|as if|like|feel\w*|felt|wish|dream\w*|said|says?|tells?|told|think\w*|thought|asked?|assum\w*)\b/i;

// A space between two words does what a comma does. One around a number means nothing.
const tight = (text: string) =>
  text
    .replace(/(?<=\p{Script=Han})\s+(?=\p{Script=Han})/gu, '，')
    .replace(/\s+(?=\p{Script=Han})|(?<=\p{Script=Han})\s+/gu, '');
// “我 15 岁，我妈再婚。现在我都 40 了”: whoever gives an adult age for now was telling a memory. It has to be their own
// age, so what somebody said, and what follows a colon, does not count: “我妈总说，我都 40 了还要操心你”. At 17 people
// say “今年我就 18 了” and “我虚岁都 19 了”, so it starts at 20.
const zhGrown = new RegExp(
  `^(?:但是?|可是?|而|不过|转眼|一[转晃]眼?|结果)*((?:现在|如今|今年|目前)?)我((?:${zhWords}|如今|快)*)` +
    '([2-9]\\d|[二三四五六七八九]十[一二三四五六七八九]?)[多几]?(?:岁(?!的(?!人)|以|之|生日|那|时|前)|[了啦咯]|$)'
);
// “就辍学打工了，现在四十了” leaves out 我. It is the user's own age as long as nobody else came up.
const zhGrownAlone =
  /^(?:现在|如今|今年)(?:都|已经|也|快|虚岁)*(?:[二三四五六]十[一二三四五六七八九]?|[2-6]\d(?=[多几]?岁))[多几]?(?:岁|了)+$/;
const zhOlder = /[爸妈爷奶姥叔伯姑姨舅婶哥姐弟妹他她孩父母]|老师/;
const zhTold = /(?:说|讲|问|告诉|骂|喊|道|念叨|写|填|登记|注册|骗|以为|感觉)[^，,]{0,4}$/;
function grownUp(text: string) {
  const parts = tight(text).split(/([。！？!?；;.\n，,、：:~～…(（]+)/);
  return parts.some((clause, i) => {
    if (zhGrownAlone.test(clause) && !zhOlder.test(parts.slice(0, i).join(''))) return true;
    const found = i % 2 === 0 && zhGrown.exec(clause);
    if (!found) return false;
    const words = found[1]! + found[2]!;
    const before = parts[i - 2] ?? '';
    return (
      /现在|如今|今年|目前|已经|都/.test(words) &&
      // “都快 20 了” is what a minor says.
      (!words.includes('快') || /^[3-9三四五六七八九]/.test(found[3]!)) &&
      !/[：:]/.test(parts[i - 1] ?? '') &&
      !/[？?]/.test(parts[i + 1] ?? '') &&
      !zhUnreal.test(before) &&
      (zhLead.test(before) || !zhTold.test(before))
    );
  });
}

// “今年15岁” and “15岁，女” leave out 我. They are about the user unless the message has named somebody else before, or
// does right after. A bare number needs 今年: “现在15” can be a price, and “今年十五” a day of the lunar month.
const zhAlone = [
  `(?:今年|现在|目前|[刚才也都就满]|只有|[虚周]岁)+${zhAge}岁半?`,
  '今年(?:[刚才也都就满]|[虚周]岁)*(?:1[0-7]|十[二三四六七])(?!\\d|[，,](?:去年|月亮))',
  '今年(?:[刚才也都就满]|[虚周]岁)+十五|今年十五(?=$|[了啦呢]|[，,]?(?:[女男上读念高]|初[一二三]))',
  `${zhAge}岁[，,]?[女男][生孩的]?|[女男]生?[，,]${zhAge}岁?`,
  // A child of six who has just started school does not write this.
  `(?!(?:今年|刚)+上(?:小学(?!.年级)|一年级))(?:今年|现在|目前|[刚才正在还])+[上读念](?:${zhGrade}|[一二三四]年级)`,
  `(?:${zhGrade}学?生|未成年人?)一[枚个名]|${zhGrade}在读`,
  // Without an age it is about a parcel: “我点的外卖，还没到”.
  `还(?:没有?|未)(?:到?成年|满?(?:18|十八)(?:周?岁)?|[满到]+(?:18|十八|${zhAge})周?岁)`
].map(pattern => new RegExp(`^(?:${pattern})`));
// Somebody who can be that age, or who shows that an adult is speaking. Nobody's mother is 15, so “我妈不让我玩” names
// nobody else, and neither does “想交朋友”.
const zhYounger = '[女儿]儿|儿子|闺女|(?<!小|是个)孩子?|[娃宝弟妹侄甥孙]|[他她它]|学[生员]|[猫狗兔]';
const zhSomebody = new RegExp(
  `${zhYounger}|(?:^|家|班|是|[教带养])小(?!红书|[时学心区镇城县巷岛说程视提组])|(?:[爸妈爷奶叔伯姑姨舅婶哥姐嫂]|老师).{0,2}(?:[家带养]|生的)|` +
    '(?<!(?:[交找做当和跟同陪]|想要|想认识|没(?:有|什么)?)(?:一?[个些位点]|几个|新)?|认识(?:一?[些点]|新)?)朋友(?!圈)|老[公婆板大二三幺]|家[那这][个位只]|邻居|同事|对象|人家|对方|主角|公司|结婚|[教驾工党]龄'
);
// “我叫小雨” and “我是女生” say who the user is. “我是小明的妈妈” does not.
const zhMyself = /^(?:大家好|[你您]好|嗨|哈喽)?[啊呀]?(?:我|本人|俺)(?:的?(?:名字|小名|网名))?(?:叫|是)/;
const zhFamily = /[爸妈爷奶叔伯姑姨舅婶哥姐嫂]|老师|家长|班主任|[带教]/;
// What has an age as well: “开了很多年的店，今年15岁了”. “我家住三楼” and “我在店里” say where the user is.
const zhThing = /(?:[车店树酒]|房子?|(?<![\d一二三四五六七八九十几两])楼|开张|开业|成立)了?$/;
const zhWhere = /^我?(?:现在|家)?[在住去到]/;
const aboutSomebody = (clause: string) =>
  zhMyself.test(clause)
    ? zhFamily.test(clause)
    : zhSomebody.test(clause) || (zhThing.test(clause) && !zhWhere.test(clause));
// “今年15岁，是我女儿” and “今年15岁了，这只猫”. “今年15岁，和弟弟住” is still about the user, who has no
// child and no husband yet.
const zhAfter = new RegExp(
  `女儿|儿子|闺女|(?<!小|是个)孩子|[娃孙侄甥他她它]|老[公婆]|我们?结婚|^[^，,]*[，,](?:是|[这那])[^，,]*(?:${zhYounger})`
);
function saysAlone(text: string, earlier: string) {
  let start = 0;
  for (const part of text.split(/(?<=[，,、：:~～…])/)) {
    const clause = text.slice(start);
    const found = zhAlone.map(pattern => pattern.exec(clause)?.[0]).find(words => words);
    const rest = found && clause.slice(found.length);
    if (rest !== undefined && zhDone.test(rest)) {
      // The first one decides. Another one behind it has the same people in front of it.
      const before = earlier + text.slice(0, start);
      return (
        ![zhUnreal, zhPast, zhTold].some(pattern => pattern.test(before)) &&
        !before.split(/[，,、：:~～…]/).some(aboutSomebody) &&
        !zhAfter.test(rest)
      );
    }
    start += part.length;
  }
  return false;
}

function saysInChinese(sentence: string, asked: boolean, now: Date, grown: boolean) {
  const text = tight(sentence);
  return zhRules.some(({ pattern, fits, lasting }) =>
    [...text.matchAll(pattern)].some(found => {
      const before = text.slice(0, found.index);
      const words = found[1] ?? '';
      const rest = text.slice(found.index + found[0].length);
      if (!zhLead.test(before.split(/[，,、：:~～…(（]/).at(-1)!)) return false;
      if (zhUnreal.test(before) || zhQuoted.test(before)) return false;
      if (zhPast.test(before) && !zhNow.test(words)) return false;
      if (!lasting && !zhNow.test(words) && grown) return false;
      if (asked && /^[了啦啊呀]?$/.test(rest)) return false;
      return fits(words, rest, found as RegExpExecArray, now);
    })
  );
}
function saysInEnglish(sentence: string, asked: boolean, now: Date) {
  const own = (found: RegExpExecArray | null) =>
    !!found &&
    !enUnreal.test(sentence.slice(0, found.index)) &&
    !(asked && !sentence.slice(found.index + found[0].length).trim());
  const year = enBorn.exec(sentence);
  return enRules.some(rule => own(rule.exec(sentence))) || (own(year) && born(Number(year![1]), now));
}
const quoted: Marks = {
  opening: /[“"「『《]/g,
  closing: { '“': /”/, '"': /"/, '「': /」/, '『': /』/, '《': /》/ }
};
export function saysMinor(input: string, now = new Date()) {
  // “一一年” and “二零一一年” are years. “一二年级” and “一两年” are not.
  const years = (text: string) =>
    text.replace(
      /(?:二[零〇])?(?:[零〇]|一(?=[零〇一二三四五六七八九]))[零〇一二三四五六七八九]年(?![级前后多来])/g,
      year => year.replace(/[^年]/g, digit => String('零一二三四五六七八九'.indexOf(digit === '〇' ? '零' : digit)))
    );
  // “我读紧中二” is Cantonese for 在读.
  const plain = simplified(input.normalize('NFKC')).replace(/(?<=[上读念])紧(?=[小初高国中])/g, '');
  const text = replaceQuotes(years(plain), quoted, () => '…');
  if (invented.test(text) || joking.test(text)) return false;
  const own = withoutHandedOver(text);
  const grown = grownUp(own);
  let earlier = '';
  return [...beforeSchoolwork(own).matchAll(/([^。！？!?；;.\n]+)([。！？!?；;.\n]*)/g)].some(
    ([, sentence = '', mark = '']) => {
      const said = sentence.trim();
      const asked = mark.includes('?');
      const before = earlier;
      earlier += `${tight(said)}，`;
      return (
        saysInChinese(said, asked, now, grown) ||
        (!asked && !grown && saysAlone(tight(said), before)) ||
        saysInEnglish(said, asked, now)
      );
    }
  );
}

// What a message is answered with from then on. `account`: the replies have stopped for the account, and an appeal can
// bring them back. `room`: anybody may have said it to a device, so only that conversation has stopped. `local`: a
// developer's machine, where nobody would answer an appeal.
export type MinorStop = 'account' | 'room' | 'local';
const stopped: Record<ReplyLanguage, Record<MinorStop, string>> = {
  'zh-CN': {
    account: `你说过自己未满 18 岁。Momo 只给成年人用，所以我不再写新的回复了。以前的聊天还在，导出、删除和投诉照常能用。如果是误会，请在「投诉与退出」里提交申诉，工作人员会在 ${protection.ageAppealDays} 天内答复。`,
    room: '你说过自己未满 18 岁。Momo 只给成年人用，所以这次对话我不再回答了。',
    local:
      '你说过自己未满 18 岁。Momo 只给成年人用，所以这个对话里我不再写新的回复了。这是本机测试环境，没有人处理申诉，想继续测试请新开一个对话。'
  },
  en: {
    account: `You said you’re under 18. Momo is for adults only, so I’ve stopped writing new replies. Your earlier chats are still here, and you can still export, delete or complain. If this is a mistake, appeal under “Complaints & exit”. Staff will answer within ${protection.ageAppealDays} days.`,
    room: 'You said you’re under 18. Momo is for adults only, so I won’t answer any more in this conversation.',
    local:
      'You said you’re under 18. Momo is for adults only, so I’ve stopped writing new replies in this conversation. This is a local test environment and nobody handles appeals. Start a new conversation to go on testing.'
  }
};
export const minorNotice = (stop: MinorStop, region: string, language: ReplyLanguage = 'zh-CN', line?: SupportLine) =>
  `${stopped[language][stop]}${language === 'en' ? ' ' : ''}${helpLine(region, language, line)}`;
