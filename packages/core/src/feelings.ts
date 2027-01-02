import { aboutOthers, factClauses, foundHome, foundJob } from './facts.js';
import { simplified } from './language.js';
import { spokenPieces } from './pieces.js';

// Feelings and news that name no emotion word (“分手了”, “我升职了”). Each pattern is anchored to one clause and allows
// only the user or a dropped subject in front, so a negation, a question or someone else's news never matches.
// Every repetition is bounded, so a long message cannot blow up the matching time.
const when =
  '(?:今天|昨天|昨晚|今晚|前天|早上|上午|中午|下午|晚上|刚才|刚|最近|这周|上周|这次|又|还是|居然|竟然|突然|真的|已经|也|就|都|一直|总是|老是|现在|觉得|感觉|感到|心里|整个人|实在|简直){0,5}';
const self = `^${when}(?:我们|我自己|我|自己)?${when}`;
const degree = '(?:好|很|真|太|超|特别|越来越|非常|挺|有点|有些|快要|快|要)';
const family =
  '(?:家人|妈妈|妈|爸爸|爸|母亲|父亲|爷爷|奶奶|外公|外婆|姥姥|姥爷|老公|老婆|丈夫|妻子|男朋友|女朋友|对象|孩子|儿子|女儿|哥哥|哥|姐姐|姐|弟弟|弟|妹妹|妹|猫|狗|猫咪|狗狗)';
// Who is mourned when they have “走了”. Anybody else, and the user, has only left: “我先走了”, “他走了”.
const elder = '(?:爷爷|奶奶|外公|外婆|姥姥|姥爷|爸爸|妈妈|爸|妈|父亲|母亲|老伴)';
const ours = '(?:我们?|家里)?的?(?:家的?)?';
// “我爸走了，去上班了”, “外婆走了，回乡下去了” say where they went. “走了，送她最后一程” does not.
const leftFor =
  /走了[,，。！!~\s]{1,3}(?:(?:就|又|才|刚|说|说是|要){0,2}(?:去(?![世年]|了?[那天另]|了?(?:[。！!,，]|$))|回(?!不)|上班|上学|出差|坐)|送[^,，。！!？?]{0,6}[上去到回])/g;
const mourning = /丧|葬|殡|墓|坟|火化|守灵|后事|最后|去世|过世|天堂|一路走好|想[他她它]|想念/;
const pet = '(?:小|老)?(?:猫咪|猫猫|猫|狗狗|狗子|狗|兔子|仓鼠|鹦鹉)';
const exam =
  '(?:面试|[终初复一二三]面|考试|笔试|复试|考研|考公|考编|期末|补考|答辩|科目[一二三四]|驾照|比赛|创业|申请|手术)(?:又|还是|居然|竟然|也|都|最后)?';

// The user's own state, said outright.
const feeling = new RegExp(
  [
    `${self}${degree}{1,2}(?:烦(?!请|劳)|丧|郁闷|难受|委屈|崩溃|绝望|孤独|孤单|生气|无助|心寒|痛苦|疯了)`,
    `${self}(?:烦|气|愁|急|难受|委屈|郁闷)死(?:我|人)?了`,
    `${self}(?:崩溃|难受|委屈|想哭|心碎|心烦|受不了)(?:了|啊|$)`,
    `${self}(?:很|好|真|太|特别|什么都)?(?:没用|差劲|一无是处|做不好|是(?:个)?(?:废物|失败者))(?:了|啊)?$`
  ].join('|'),
  'u'
);
const englishFeeling =
  /^(?:(?:and|but|so|well|ugh|today|honestly) ){0,2}i(?:['’]m| am| feel| was| felt)(?: (?:so|really|very|just|completely|absolutely)){0,2} (?:awful|terrible|miserable|devastated|heartbroken|furious|hopeless|worthless|useless|frustrated|angry)\b/i;

// Something hard that happened. It does not say how the user feels, so it shapes this reply and nothing that is kept.
const hardship = new RegExp(
  [
    `${self}(?:[和跟与][\\p{Script=Han}]{1,6}?)?(?:分手|离婚|失恋|绝交|冷战|闹掰|闹翻|吵架|吵翻|(?:大)?吵了一架)`,
    `${self}被(?!你)[\\p{Script=Han}]{0,6}?(?:裁员?|辞退|开除|劝退|骂|批评|训|甩|骗|欺负|放鸽子|放了鸽子|拒绝?|拒签|冤枉|嘲笑|排挤|淘汰|刷|针对)(?:了|惨|哭|一顿)`,
    `${self}${exam}(?:挂了|没过|没通过|没考上|没中|失败|考?砸了|搞砸了|黄了|泡汤了|输了)`,
    `${self}(?:挂科|落榜|落选|没考上|没录上|没被录取|考砸了|搞砸了|丢了工作|失业了|破产了|亏了(?:很多|好多|不少|一大))`,
    `^${when}(?:我们?|家里)?的?(?:家的?)?${family}${when}(?:(?:住院|生病|病倒|病重|病危|去世|过世|离世|走丢|出车祸|出事|确诊|摔伤|受伤|不在)了|要(?:做)?手术)`,
    `^${when}${ours}(?:养了[^,]{1,6}的)?(?:${elder}|${pet})${when}(?:(?:走|没)了(?:[啊呢]?$|快?[^,]{1,4}[天周月年]了?$)|走得[^,]{0,3}(?:突然|安详|急))`,
    `^${when}${ours}${pet}${when}(?:跑丢|丢|不见)了$`,
    `^(?:${when}${ours}(?:${family}|${pet}))?${when}没(?:能|有)?(?:抢救|救|挺)(?:过来|回来|过去)`,
    `^${when}${ours}${family}[^,把]{0,8}?(?:摔了$|在抢救|进了?(?:icu|抢救室))`,
    // What the doctor found, unless it is that there is nothing.
    `^(?![^,]*(?:不是|没有|不会|排除|良性))(?:[^,]{0,6}(?:医生|报告|检查|结果)[^,]{0,6}?(?:说|是|有|怀疑)|${when}(?:${ours}${family}|我)${when}(?:查出来?|长|得|患|确诊)了?)[^,]{0,6}?(?:肿瘤|癌|恶性的?$)`,
    `${self}(?:生病|发烧|感冒|住院|受伤|骨折|失眠|确诊)了`,
    `${self}(?:根本|完全)?(?:睡不着|没睡好|没睡着|(?:一夜|一晚上|整晚)没睡)`,
    `${self}(?:的)?(?:钱包|手机|电脑|行李|工作)(?:又|也)?(?:丢了|被偷了|没了)(?![^,]{0,4}找)`
  ].join('|'),
  'iu'
);
const englishFamily =
  '(?:mom|mum|mother|dad|father|grandma|grandmother|grandpa|grandfather|husband|wife|partner|boyfriend|girlfriend|son|daughter|sister|brother|cat|dog)';
const englishHardship = new RegExp(
  `^(?:(?:and|but|so|well|ugh|today|yesterday) ){0,2}(?:(?:i|we)(?:['’]ve| have)?(?: (?:just|also|really)){0,2} (?:(?:got|was|were|been) (?:fired|laid off|dumped|rejected|scammed|robbed|yelled at)|broke up|failed|lost (?:my|our|the baby)(?! (?:way|mind|temper|track|count|keys?|glasses|umbrella)\\b))\\b|got (?:fired|laid off|dumped)\\b|i (?:can['’]?t|cannot|couldn['’]?t) sleep\\b|my ${englishFamily}(?:['’]s| is| was| just){0,2} (?:in (?:the )?hospital|sick|passed away|died|gone(?! (?:for (?!good|ever)|to (?!heaven)|until|till|on a|at|out|shopping|fishing|home|again)))\\b)`,
  'i'
);

const triumph = new RegExp(
  [
    '升职加薪了',
    '(?:升职|加薪|涨薪|涨工资|转正|脱单|上岸|中奖|获奖|得奖|考过|通过|考上)了',
    '得了(?:第一|冠军|金奖|奖)',
    '拿到了?[^,]{0,10}?(?:offer|录取|驾照|奖|证书|冠军|第一)',
    '收到了?[^,]{0,10}?(?:offer|录取)',
    '被[^,没不]{0,10}?录取了',
    // “水务公司终面过了”: whose interview it was is not said, and nobody else is named.
    `(?:(?![^,]{0,6}(?:他|她|朋友|同学|同事))[\\p{Script=Han}]{1,8}(?:公司|单位|学校|大学|局|厂|院))?${exam}(?:终于|总算|顺利)?(?:过了|通过了|考过了|上岸了|考上了)`,
    // A bare “我毕业了” or “我结婚了” is usually background, not today's news.
    '(?<=今天|刚|终于|总算|顺利)(?:毕业|结婚|领证|订婚)了'
  ]
    .map(result => `^${when}(?:我们|我)?${when}(?:终于|总算|顺利){0,2}(?:${result})`)
    .join('|'),
  'iu'
);
const englishTriumph =
  /^(?:(?:and|so|well|today|guess what) ){0,2}(?:i|we)(?:['’]ve| have)?(?: (?:just|finally|also)){0,2} (?:got (?:promoted|a raise|the job|the offer|an offer|a job offer|accepted|engaged)|passed (?:my|the|all)|found a (?:new )?(?:job|place|flat|apartment))\b|^(?:i|we)(?:['’]ve| have)? (?:just|finally) graduated\b/i;
// “拿到 offer 了，但是家里不同意” is not simply good news.
const contrast = /但|可是|不过|只是|结果|却|可惜|然而|\b(?:but|though|however)\b/i;

// Clauses about the user. After a sentence about someone else, only an explicit “我” brings the subject back.
function* own(input: string) {
  let others = false;
  for (const clause of factClauses(input))
    for (const part of clause.split(/[~…、]|(?<=\p{Script=Han})\s+(?=\p{Script=Han})/u)) {
      const text = part
        .replace(/^(?:唉|哎|呜|啊|哇|天哪|嗯|但是|但|可是|不过|结果|而且|然后|后来|因为|所以|其实){1,3}/, '')
        .trim();
      if (!text || (/(?:\?|吗|么)$/.test(text) && !/怎么办/.test(text))) continue;
      if (!others || /^(?:[^,]{0,4}我|家里|i\b|we\b|my\b)/iu.test(text)) yield text;
      others ||= aboutOthers.test(text);
    }
}
const some = (input: string, ...patterns: RegExp[]) =>
  [...own(input)].some(text => patterns.some(pattern => pattern.test(text)));

export const statesFeeling = (input: string) => some(input, feeling, englishFeeling);
export function reportsHardship(input: string) {
  const text = simplified(input);
  return some(mourning.test(text) ? text : text.replace(leftFor, '离开，'), hardship, englishHardship);
}
export const reportsTriumph = (input: string) =>
  !contrast.test(input) && some(input, triumph, foundJob, foundHome, englishTriumph);

// MOMO-US-005: “你别问 让我说两句”, “不用劝我 听着就行”, “一下问这么多 头都晕了”. No questions and no advice, until they ask for
// something. Each pattern takes a whole piece of the message, so what somebody else says or should do is not meant.
const lead =
  '^(?:先|那|就|也|都|啥|唉|哎呀?|好了|行了|算了|拜托|求你|麻烦|momo|今天|现在|这会儿?|你|请|能不能|可不可以)*';
const close = '(?:了|啊|呀|哈|哦|嘛|吧|呢|啦|行吗|好吗|好不好|行不行)*$';
const dont =
  '(?:别|不要|不用|不必|不需要|甭|不想让|少|唔好|唔使)(?:你|再|老|总|急着|忙着|先|一直|光|跟我|给我|对我|帮我|替我|为我|着急)*';
const speak = '(?:说|讲|骂|念叨|叨叨|唠叨|唠|吐槽|发泄)';
const awhile = '(?:完|会儿?|一会儿?|[两几]句|个够)';
const heard = [
  `${lead}(?:什么)?${dont}(?:追问|多问|问)(?:我|问题|[两几]句|这个|这些|(?:那么|这么)多|东问西问)*${close}`,
  // “别问她叫什么”, “别问我怎么不回家过年”.
  `${lead}${dont}问(?:我|咱|她|他|这|那).{1,14}$`,
  `${lead}${dont}(?:劝|开导|安慰|哄|分析|说教|教育|教|评价|评论|批评|出招|支招|出主意|想办法|想辙|讲(?:大)?道理|讲方法|灌鸡汤|打鸡血|指点)(?:我|咱|俺)*${close}`,
  `${lead}(?:只|光|陪我|在旁边)*听(?:着|听)?(?:我|你)?${speak}?${awhile}?(?:就|就好|就行|就成|就可以|就够)+${close}`,
  `${lead}(?:只|光|陪我|好好|安静地?)+听着${close}`,
  `${lead}(?:只|光|陪我)*听我${speak}${awhile}${close}`,
  `${lead}让我(?:自己)?(?:先|好好|安静地?)*(?:${speak}${awhile}|缓缓|缓一?会儿?|缓一缓)${close}`,
  `${lead}我(?:自己)?(?:只是|只|就是|就)想?(?:安静地?)?(?:说说|讲讲|唠唠|念叨念叨|说出来|${speak}(?:会儿?|[两几]句)|吐个?槽|吐槽一下|发个?牢骚|发泄一下)(?:而已|罢了)?${close}`,
  '^我[说讲]你听(?:着|就行|就好)?$',
  `^(?:我)?(?:不想|懒得|没力气)(?:再)?回?答(?:你)?(?:的)?(?:问题|这些)${close}`,
  `^(?:你|momo|怎么|咋)*(?:一下子?|一次|一口气|每次)?(?:就|都|也)?(?:问题?|提问)[得的]?(?:也|实在)*(?:这么|那么|太|好|真|忒|有点儿?|一大)老?[多堆串]${close}`
].map(pattern => new RegExp(pattern, 'i'));
const byOthers = /[他她]们?(?:说|让|跟我|对我|叫我)|如果|要是|假如|万一/;
// `questions`: something is asked for as well, so there is an answer to give, and no question back: “一下问这么多 头都晕了
// 你帮我写句祝福就行”.
export function wantsQuiet(input: string): 'heard' | 'questions' | undefined {
  const text = simplified(input.normalize('NFKC'));
  // “你不用劝我你听着就行” comes in one breath.
  const pieces = spokenPieces(text).flatMap(({ text }) => text.split(/(?<=[我了吧])(?=[你您](?:就|只|先)?听)/));
  const asks = (piece: string) => heard.some(rule => rule.test(piece));
  // “她说 你别问”. “别问 问就是后悔” is a figure of speech.
  const told = (at: number) => byOthers.test(pieces[at - 1] ?? '') || byOthers.test(pieces[at]!);
  if (!pieces.some((piece, at) => asks(piece) && !told(at)) || /问就是/.test(text)) return;
  const wants =
    /[?？]$|(?:帮|给|替|教)我(?!出主意|讲|建议)|你(?:觉得|说|看)(?!你)|^(?:你|就|请|麻烦)*(?:直接|直说|有话直说|实话|说(?:点|句)?(?:实话|真话|真的))|告诉我|怎么办$/;
  return (/[?？]\s*$/.test(text) && !asks(pieces.at(-1)!)) || pieces.some(piece => !asks(piece) && wants.test(piece))
    ? 'questions'
    : 'heard';
}

// “白高兴了”, “刚高兴完”, “高兴了二十分钟”, “本来挺开心的 结果…”: the joy is named because it is gone.
const glad = '(?:高兴|开心|乐|激动)';
const turned =
  '[\\s,，。.]{0,3}(?:结果|谁知|谁想到|没想到|哪知|转头|突然|忽然|但|可是|不过|(?:现在|下午|晚上|然后|后来)[^,，。！!]{0,14}(?:没|不|黄|砸|取消|推迟|砍|退|丢|坏|错|吵|哭|难|凉|泡汤))';
const gladNoMore = new RegExp(
  [
    `白(?:高兴|开心|激动|期待)|空欢喜|${glad}得?[太过]早`,
    `刚[刚才]?${glad}(?:完|(?:了|没|不到)(?:一?会儿?|[一两几三五十]{1,3}[分秒]))`,
    `${glad}(?:了[才还]?|不到|没到|还?没)[\\d零一二两三四五六七八九十几半]{1,4}个?多?(?:分钟|秒|小时|钟头|会儿)`,
    `${glad}了[一半大整]{1,2}(?:上午|下午|晚上?|天)${turned}`,
    `(?:本来|原本|原来|刚才|刚刚|早上|上午|昨天)(?:我|还|都|挺|很|好|特别|真){0,4}${glad}(?:的|着|呢)?${turned}`,
    '(?:好消息|喜讯)(?:没有?|只|就|才)能?(?:撑|维持|持续|坚持|两)|(?:好消息|喜讯|喜事)[变成]了?(?:噩耗|坏消息|丧事)'
  ].join('|')
);
export const noLongerGlad = (input: string) => gladNoMore.test(simplified(input));
