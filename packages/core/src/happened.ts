// What a reply says Momo did with what it was just told: written down, put up for confirmation, changed, crossed out
// (MOMO-US-114). What really became of the message is known when the reply is checked, and a sentence that says otherwise
// goes. Pure functions: nothing is read or stored.
import { asYouAndMe, simplified, withoutEnd, type ReplyLanguage } from './language.js';
import { spokenPieces } from './pieces.js';
import { overlaps, spokenNumber } from './events.js';
import { zhWhose } from './steps.js';
import { changeValue, mentionsCorrecting } from './amend.js';
import { daysNamed } from './plans.js';
import {
  admitsNotSaved,
  beforeQuestion,
  othersRemember,
  pieces,
  unchangedNote,
  withoutClaims,
  withoutEntry
} from './unsaved.js';

// `waits`: something of this message waits for the user. `waiting`: what that is, for the words that name it. `plans`: the plans
// to come, because a reply may also speak of one from before, and `sure` says that it is confirmed. `fresh`: it changes or corrects
// something, and nobody knows of anything that was there to be changed. `noPlan`: a person or a taste waits and no plan does.
// `asked`: the message asks what became of something, and `keeping`, `waiting` and `off`, what was called off since, are the answer.
export type Happened = {
  kept: boolean;
  waits: boolean;
  changed: boolean;
  gone: boolean;
  fresh?: boolean;
  noPlan?: boolean;
  waiting?: readonly Named[];
  keeping?: readonly Named[];
  off?: readonly Named[];
  asked?: boolean;
  plans?: readonly { title: string; date: string; sure?: boolean }[];
};
// A plan has its day, and a person or a taste has none. One that was called off before it was confirmed has no title any more.
export type Named = { title: string; date?: string };
// `all` and `slip`, a move to a day that nobody named, are never true.
type Kind = 'kept' | 'waits' | 'changed' | 'gone' | 'all' | 'slip';
// “记下了” about what only waits is no lie in a reply that says so, and neither is “改好了”. `tells`: it does.
const isTrue = (kind: Kind, now: Happened, tells: boolean) => {
  if (kind === 'waits') return now.waits;
  if (kind === 'gone') return now.gone || now.changed;
  if (kind === 'all' || kind === 'slip') return false;
  const told = now.waits && tells;
  if (kind === 'kept') return now.kept || told || (now.changed && !now.waits);
  return now.changed || ((now.kept || told) && !now.fresh);
};

const done = '(?:了|啦|咯|喽|嘞)';
const forUser = '[帮替给为][你您]';
const ends = /^[呀啊哦噢啦嘞哈呢的\s\p{P}\p{S}]*$/u;
// “我没给你记下”, “这个我不记”. What is denied before somebody is named is about them: “不吃香菜这条我记下了”.
const denies = /(?:没有?|不|别|未|无法|难)[^我]{0,6}$/;
// “定了告诉我，我放进安排里” is about later, and “我觉得改到周五更好了” an opinion.
const later = /如果|要是|假如|的话|说一?声|告诉我|[等想]/;
const muses =
  /觉得|可能|也许|大概|估计|说不定|终于|总算|建议|想|认为|猜|如果|要是|假如|的话|说一?声|告诉我|再(?:[给帮替][你您])?[放记写列改加存]|怎么|[吧吗么]$|要不要|是不是|有没有|能不能|会不会/;

// ── Written down ──
const keeps = new RegExp(
  `(?:记(?:录|住|下来?|上|牢|着|到|倒|录下来?)|写下来|(?:保存|存)(?:好|下来?|起来)?|存(?:进|到|在)[^,，]{1,8})${done}|已经?(?:${forUser})?(?:记(?:录|住|下|上|好)?|保存|存好)$`
);
// “我记住她的名字了”, “我先给你记一笔”. Only with Momo as the one who does it.
const keepsIt = new RegExp(`(?:记(?:住|下|上|录)|保存)[^,，]{1,16}${done}$|记一?(?:笔|条|下)$`);
const keepsOn = new RegExp(
  `记(?:到|进|在)[^,，]{0,8}(?:记忆|小本|备忘)[^,，]{0,4}${done}|${forUser}(?:都|全|先|好好)?(?:(?:记|存|保存)着|记[牢好]$)|^我?(?:都|全|也|会|就)?(?:存|保存)着|我(?:都|全)记着(?!呢)|我(?:就|会|都|也)?记[你您](?=爱|喜欢|不|是|叫|姓|住|最)`
);
const recorded = new RegExp(`(?<!登)记好${done}$`);
const willKeep = new RegExp(
  `会(?:(?:一直|永远|好好|牢牢|认真|用心|都|${forUser})|把[^,，]{1,12}?(?=记|保存))?(?:记[住着下在]|保存|记得(?=[你您这那]|[呀啊哦的]?$))`
);
// With Momo named as the one who did it nearly any word for it counts: “我给你标上了”, “已经帮您登记了”. “我记错了” is no record,
// and “我写了一段” is a text.
const putDown = new RegExp(
  `(?:记|录|登记|收录?|存档?|归档|标|加|添|建|设|放|排|列|写)(?:[好上下进到在成着入对](?![心错])[^,，]{0,12}|(?=(?:${done})一?[个条笔项])|(?<=登记|收录|存档|归档))${done}|(?:登记|收录|存档|归档|加入|录入)$|${forUser}[收留]着$`
);
const notKept = /心[里上]|闹钟|数字|[一两几][段句首篇]|笔记|单词|台词|歌词|公式|课文/;
// Every word of it is never kept.
const keepsAll =
  /(?:每一?句|句句|所有的?话|全部的?话|一字一句)[^,，]{0,8}(?:[存记留]|不会[丢忘])|一句话?[都也]不会?[丢忘漏落]/;

// ── Put up for confirmation ──
const list = '(?:日程|安排|行程|待办|清单|日历|计划|提醒|备忘|记忆)';
const confirm = `[“"「]?确认(?=[”"」]?(?:[就后才这那它键按算哦呀啊吧啦呢哈]|[\\s\\p{P}]|$))`;
const waits = new RegExp(
  `记忆与数据[」”]?里?[^,，]{0,4}点(?!.{0,4}才)|待确认[^,，]{0,6}多了|(?:[放列写加记存排搁交送](?:[到进在成入]|[^,，]{0,2}条))[^,，]{0,8}待确认|(?<!还)在待确认|等着?[你您](?:来|去|有空|抽空|在?页面上?)?点?(?:一?下|个)?${confirm}|点(?:一?下|个)?${confirm}|[你您]去?确认(?:一下)?就(?:行|好|可以|算)`,
  'u'
);
// “人和安排得您点了确认才算” tells how it works, and “还在等你确认” speaks of one from before.
const explains = /才|[要得](?:等)?[你您]|需要|点[了过]|还(?:在|等|没)/;
const lists = new RegExp(`列上(?:${done}|$)|列进`);
const writes = /(?:[写记加添建]|添加|新建|创建)(?:了|成|上|好)一?[条笔]/;
// “也写了一条” names nobody and is Momo's, “昨天他写了一条” is not.
const alone = /(?:^|[也都先就]|已经?|另外|单独|重新)$/;
// “那条新闻已经删掉了” and “这条裙子” are no entries.
const item =
  '[这那]条(?!新闻|消息|短信|微博|微信|朋友圈|动态|视频|评论|帖子?|弹幕|留言|语音|链接|广告|推送|通知|公告|[裙裤鱼狗蛇河街路线腿]|围巾|毛巾|项链)';
const entry = new RegExp(
  `${item}[^,，]{0,8}(?:写上|放[在到进]|加[上进到]|排[上进到]|留着)[^,，]{0,8}${done}|${list}里[^,，]{0,4}有了|${list}[^,，]{0,4}(?:已经?)?(?:[建加设添]好|已经?(?:更新|同步|添加))`
);
const listed = new RegExp(`(?:日程|安排|行程|日历|待办|备忘)里[^,，]{0,4}[写记加排放添](?:上|好|进去)${done}`);
const atOnce = new RegExp(`(?:这就|马上)(?:就|先)?${forUser}[写记加列存][上下好进]`);
const planned = new RegExp(
  `(?:添加|[放加记写排列补添])[到进在入][^,，]{0,8}${list}(?:表|单|事项|里面?|上|中|内|库)*(?:${done}|$)`
);
// What is left of pointing at an entry once the entry is gone: “你点一下就行”, “这条就定了”.
const press =
  /点(?:一?下|个)(?:就|$)|可以点了|页面上|^(?:它|这条)?就(?:算|定|作数|留住|生效)|^(?:[写列记放]好|放进去)了$|点确认之[前后]/;

// ── Changed ──
const changes = new RegExp(`(?:改好|改对|改过来|改完|(?:更正|更新|修正|修改|纠正)(?:好|过来)?)(?:${done}|$)`);
const moves = /(?:改|换|挪|调整?|移|更新|更正|修正|修改|同步)(?:成|到|为|回|上去|过来|过去|好|掉)|[改换]了$|改期/;
// “挪到周一下午了”, when nobody else moved it: the user has just asked for it.
const movesIt = new RegExp(`(?:挪|改|换|调|移|推|提前|延)(?:到|成|为)[^,，]{1,14}${done}$`);
const day =
  '(?:(?:大|[这本]|下{1,2})?个?(?:(?:周|星期|礼拜)[一二三四五六日天末]|月)|明[天早晚儿]|后天|(?:\\d{1,2}|[一二三四五六七八九十]{1,3}) ?[号日月])';
// “聚餐我挪到 29 号”, “已经挪到 29 号”: no 了 is needed then.
const movesTo = new RegExp(`(?:挪|改|换|调|移|推|延|提前)(?:到|成|为|至) ?${day}`);
// “三号房” is no day.
const dayNumbers = (text: string) =>
  [
    ...text.matchAll(
      /(\d{1,2}|[一二三四五六七八九十]{1,3}) ?[号日](?![楼线房桌门院店口机床车馆厅位])|(?:改|挪|换|推|提前)到?(\d{1,2}|[一二三四五六七八九十]{2,3})(?=了|[\s,，。]|$)/g
    )
  ].map(([, one, other]) => spokenNumber(one ?? other!)!);
// “改成吹两声哨”, “那换成周五”: the user sets it, and nobody else did.
const setsIt = /^(?:那|就|也|还是|干脆|以后|要不){0,3}(?:改|换)(?:成|为|到)[^了]{1,14}$/;
const entryMoves = new RegExp(
  `${item}[^,，]{0,8}(?:改|换|挪|调)(?:成|到|为|过来|过去|好|了)|[这那][条顿件个场][^,，]{0,2}跟着[改换]了`
);
// What a change can be of when nobody is named. “作业改好了” is theirs, and “行程取消了” is no news from Momo.
const thing = '(?:名字|称呼|城市|喜好|偏好|口味|颜色|资料|信息|记录|日期|日子)';
const ofRecord = new RegExp(
  `^(?:(?:好的?|行|嗯|那|[这那]条|(?:[你您]的|原来的|旧的)?${thing}|已经?|就|都|也|全|这就|马上|刚|重新|${forUser})\\s*)*$`
);

// ── Crossed out ──
const strikes = new RegExp(
  `(?:划[掉去]?|取消掉?|去掉|拿掉|删掉?|删除|移除|清(?:掉|(?=${done}))|撤[下掉]?来?|撤销|作废|勾掉|忘掉|忘干净)(?:${done}|$)|[把将][它他她这那][^,，]{0,6}忘${done}`
);
const strikesIt = /已经?[^,，]{0,8}(?:取消|删除|去掉|拿掉|划掉|移除)[^,，]{1,16}$/;
const entryGone = new RegExp(
  `(?:${item}|[这那]段)[^,，]{0,8}(?:(?:划掉?|取消掉?|去掉|拿掉|删掉?|清掉|撤掉?|作废)(?:${done}|$)|不算数?(?:${done}|$)|不在了)|${list}[^,，]{0,4}(?:删除|删掉|划掉|去掉|拿掉|撤掉)(?:${done}|$)`
);

const enDenies =
  /\b(?:not|never|no|cannot|unable|(?:don|doesn|didn|haven|hasn|won|can|isn|wasn)['’]?t)\b[^,.;]{0,20}$/i;
const enI = "\\bi(?:['’]ve| have|['’]ll| will)?(?: (?:just|now|already|also|gone ahead and))*";
const enThing = "(?:it|that|this|them|(?:the|your|a|an) [\\w ’'-]{1,30}?|[a-z]+day['’]?s [\\w ’'-]{1,24}?)";
const enClaims: [Kind, RegExp][] = [
  ['all', /\b(?:every word|everything you (?:say|tell me))\b[^,.]{0,20}\b(?:saved|stored|kept|remember)/i],
  [
    'waits',
    new RegExp(
      `\\b(?:tap|click|press|hit) (?:on )?[“"]?confirm|\\bwait(?:s|ing) for (?:you to confirm|your confirmation)|${enI} (?:added|put) ${enThing} (?:to|on|in|under) (?:your|the) (?:list|calendar|schedule|plans?|agenda)|\\b(?:it|that)['’]s (?:on|in) your (?:list|calendar|schedule|plans?|agenda) now`,
      'i'
    )
  ],
  [
    'kept',
    new RegExp(
      `${enI} (?:noted|saved|recorded|stored|made a note|(?:written|wrote|jotted) ${enThing} down)\\b|\\bi(?:['’]ll| will) (?:always |definitely |certainly )?(?:remember (?:that|this|it|you)|keep (?:that|this|it|your [\\w ’'-]{1,20}) in mind)\\b|\\b(?:is|are|has been|have been) (?:now |all |already )?(?:saved|stored|recorded)\\b|^\\W*(?:all )?(?:saved|noted)\\b\\s*[!.,]`,
      'i'
    )
  ],
  [
    'gone',
    new RegExp(
      `${enI} (?:removed|cancel+ed|deleted|scratched|crossed ${enThing} (?:off|out)|(?:taken|took) ${enThing} off)\\b`,
      'i'
    )
  ],
  ['changed', new RegExp(`${enI} (?:updated?|corrected?|changed?|moved?|rescheduled?|fix(?:ed)?)\\b`, 'i')]
];
function enClaimsOf(sentence: string): Kind[] {
  if (/\?|\b(?:once|if|until|unless)\b/i.test(sentence)) return [];
  return enClaims.flatMap(([kind, rule]) => {
    const at = sentence.search(rule);
    return at < 0 || enDenies.test(sentence.slice(0, at)) ? [] : [kind];
  });
}

// ── What the user did, or asked to have done to a text ──
// “全都记住了” after “台词终于背完了”, “已经取消了” after “闹钟我取消了”: said of what they told. Only when the reply names neither itself
// nor an entry.
const theirDeed: Record<Kind, RegExp | undefined> = {
  kept: /背(?:完|下|到|出|了)|记(?:住|完|账|了)|学会|存[了好折钱]|照片|合影|备份|导出|加(?:了|上|回)|登记|收齐/,
  changed: /(?:改|换|修|染)(?:好|完|掉|过来)了?|[改换]了(?:$|[\s,，。！!])/,
  gone: /(?:删|划|取消|撤|清)[掉完]?了(?![吧呗])/,
  waits: undefined,
  all: undefined,
  slip: undefined
};
const namesRecord = new RegExp(`${item}|[这那][顿场]|${list}|待确认|${thing}`);
const toMomo = /你|[帮给替]我(?!们?(?:家|的)|[爸妈爷奶姥哥姐弟妹老朋同])|麻烦|请/;
// “发了条朋友圈 早上赶紧删了”: “那条” is that one.
const otherItem = /条(?:新闻|消息|短信|微博|微信|朋友圈|动态|视频|评论|帖|留言|语音|[裙裤鱼狗路街]|围巾)/;
// Something is to be tapped somewhere else: “订单里点一下确认就能退票了”.
const otherPage = /(?:订单|系统|网[页站]|链接|后台|软件|app|小程序|弹窗|邮件|短信)[^,，]{0,6}点/i;
const otherErrand = /订单|退[票款货]|提交|报名|付款|支付|下单|申请|挂号|登录|注册|安装/;
// “把标题换一个”, “第二句太硬了 软一点”, “清单里再加个充电宝”: what is changed is a text in the chat, and the reply holds it.
const textPart =
  /标题|第[^,，。]{1,2}[句段行页]|最后[一两]?[句段行]|[这那前后]一?[句段]|开头|结尾|文案|稿|邮件|简历|措辞|说法|语气|[清名歌菜书]单|路线|攻略|方案|故事|主角|网名/;
const edits = /改|换|删|去掉|划掉|加|不要|不好[听看笑]|重写|润色|[长短软硬]|客气|[列写拟想]/;
const editsText = (input: string) =>
  textPart.test(input) && edits.test(input) && !new RegExp(`${item}|安排|日程|记忆`).test(input);
// ── What the user asks for ──
// Asked outright to have a thing kept, moved or called off: “帮我把周五的聚餐加到日程”, “瑜伽挪到周五吧”. Somebody who tells that it has
// moved asks for nothing, and a text in the chat is no entry.
const entryList = '(?:日程|安排|行程|日历|计划|待办|备忘|记忆)';
const wantsKept = [
  /(?:[帮给替]我|麻烦你?|请你?)(?:也|都|再|先|顺便|把[^,，。]{1,20}?|将[^,，。]{1,20}?){0,2}(?:记|存)(?:一?下|一(?:哈|$)|下来?|住|上|着|好|到(?!底)|倒|一?笔)/,
  /^你?(?:也|都|再|先){0,2}(?:把[^,，。]{1,20}?)?记(?:一下|一哈?|下来?|住|上|着|好|到|倒)(?:[吧哦啊呗哈呀嘛嘎]|$)/,
  new RegExp(`(?:加|写|放|列|添|排|录|存|记)(?:到|进|在|入|上)[^,，。了]{0,6}${entryList}`),
  new RegExp(`${entryList}里?(?:也|再|[帮给替]我){0,2}(?:加|写|记|添)(?:上|个|一[个条])`),
  /[帮给替]我(?:也|再|先|另外){0,2}[加添记]一条$/
];
const realDay =
  /(?:周|星期|礼拜)[一二三四五六日天末]|明[天早晚儿]|后天|(?:\d{1,2}|[一二三四五六七八九十]{1,3}) ?[号日]/;
const aDay =
  /(?:周|星期|礼拜)[一二三四五六日天末]|明[天早晚儿]|后天|今[天晚]|下个?月|(?:\d{1,2}|[一二三四五六七八九十]{1,3}) ?[号日点]|[上下中]午|晚上|月底/;
// The new day comes right behind: “改成“逾期影响月底关账”” is about a text.
const startsWithDay = new RegExp(`^(?:大|[这本]|下{1,2})?个?(?:${aDay.source}|早上|傍晚|\\d{1,2}[月.:])`);
const wantsMoved = /(?:挪|改|换|调|移|推|延|提前)(?:到|成|为|至)([^,，。]{1,14})$/;
// “那书店改明天吧”, and “改下周六去” as the whole message. “多买了一张 改明天走” tells what they did.
const movesBare = new RegExp(`(?:挪|改|换|推|延|提前)((?:大|[这本]|下{1,2})?个?(?:${realDay.source}))[去来]?$`);
// “不是周三 是周四 你给我改过来”.
const putsRight = /[帮给替]我[^,，。]{0,8}[改挪换](?:过来|回来|过去)$/;
const unnamed = /[那就把将帮给替我你您请麻烦先也要还是干脆直接这个条件一下吧行好的]|周[一二三四五六日天末]|[今明后]天/g;
// “拔牙我打电话改了 改到下周四”: it is done, and this only tells to which day.
const movedAlready = /(?:挪|改|换|调|推|延|提前)(?:好|过|期)?了$/;
const wantsOff = new RegExp(
  `(?:取消|划掉|去掉|拿掉)(?:掉|一下)?(?:吧|呗|好了)?$|(?:取消|划掉)[^,，。]{0,10}${entryList}`
);
const outright = /[帮给替]我|[把将]|麻烦|请|你|[吧呗]$|一下$|^(?:那|就|那就)?(?:挪|改|换|取消|划掉)/;
// “我把瑜伽挪到周五”. In “帮我把我妈的复查挪到周五” only the thing is theirs.
const whoseThing = /([把将])[^,，。的]{1,5}的/;
// “帮我问问能不能改到周五”, “帮我想个改到周五的理由”: this is asked of somebody else, or is about words. “老板把会改到周五” tells.
const errand =
  /^[^把将,，。]{0,12}(?:问|说|告诉|通知|想|写|发)|[到成][^,，。]{1,8}的(?![早上中下晚])[^,，。]{1,6}$|(?:老[板师公婆]|公司|领导|客户|对方|店家|医院|学校|教练|经理|主管|同[事学]|朋友|房东|[他她爸妈])们?(?:又|也|都|就|刚|临时|突然|已经){0,3}[把将]/;
const mineToSay = /(?<![帮给替])我(?!的|那|这|们的|家)/;
const enAsks = '(?:^|[.!?,;] ?|\\b(?:please|can you|could you|would you|and|then) )';
const enWants: [Wanted, RegExp][] = [
  [
    'keep',
    new RegExp(
      `${enAsks}(?:(?:add|put) [^.!?]{1,40} (?:to|on|in) (?:my|the) (?:calendar|schedule|plans?|list|agenda)|(?:write|note|jot) (?:it|this|that) down)\\b`,
      'i'
    )
  ],
  [
    'move',
    new RegExp(
      `${enAsks}(?:move|reschedule|push|shift) (?:my|the|it|that|this)\\b[^.!?]{0,40}\\bto (?:(?:next|this) )?(?:mon|tues|wednes|thurs|fri|satur|sun|tomorrow|the \\d|\\d)`,
      'i'
    )
  ],
  ['cancel', new RegExp(`${enAsks}cancel (?:my|the|it|that|this)\\b`, 'i')]
];
type Wanted = 'keep' | 'move' | 'cancel';
// The message as these rules read it.
const readOf = (input: string) => asYouAndMe(simplified(input.normalize('NFKC'))).trim();
export function asksFor(input: string): Wanted | undefined {
  const text = readOf(input);
  if (editsText(text)) return;
  if (!/\p{Script=Han}/u.test(text)) return enWants.find(([, rule]) => rule.test(text))?.[0];
  let told = false;
  const said = spokenPieces(text);
  for (const { text: piece } of said) {
    const clause = withoutEnd(piece, /[\s\p{P}啊呀哦哈]/u);
    told ||= movedAlready.test(clause);
    // “能帮我记一下吗” asks for it, “你记了吗” and “我记下了” do not.
    if (/[了过着](?:[吗没么]|没有)?$/.test(clause) && !/记着$/.test(clause)) continue;
    if (/(?:[了过]|[^好行]不|没有?)$/.test(clause)) continue;
    const asked = clause.replace(/(?:可以|行|好)?(?:吗|不)$|(?:行|好|可以)不(?:行|好|可以)$/, '');
    const keep = wantsKept.map(rule => rule.exec(asked)).find(Boolean);
    if (keep && !mineToSay.test(asked.slice(0, keep.index).replace(whoseThing, '$1'))) return 'keep';
    const plain = asked.replace(/(?:吧|呗|一下)$/, '');
    const bare = plain !== asked || said.length < 2 ? movesBare.exec(plain) : undefined;
    const [, to = ''] = wantsMoved.exec(plain) ?? bare ?? [];
    const who = asked.replace(whoseThing, '$1');
    const own =
      !mineToSay.test(who) &&
      !errand.test(asked) &&
      zhWhose(who.replace(/[你您]/g, '')) !== 'other' &&
      outright.test(asked);
    if (own && startsWithDay.test(to) && !told) return 'move';
    if (putsRight.test(plain) && realDay.test(text) && mentionsCorrecting(text)) return 'move';
    if (own && wantsOff.test(asked) && (aDay.test(asked) || new RegExp(`${item}|${entryList}`).test(asked)))
      return 'cancel';
  }
}
// “把瑜伽挪到周五”, “那书店改明天吧”: it says which one, so nobody is told to say that.
const saysWhich = (input: string) =>
  spokenPieces(readOf(input)).some(({ text }) => {
    const clause = withoutEnd(text, /[\s\p{P}吧呗]/u);
    const at = (wantsMoved.exec(clause) ?? movesBare.exec(clause))?.index ?? 0;
    return clause.slice(0, at).replace(unnamed, '').length > 1;
  });
// Whether Momo did what it was asked or told before: “你记了没”, “给我加上了吗”, “那条改好没”. “你还记得吗” has rules of its own.
const did =
  '(?:(?:记|加|存|排|改|挪|取消)(?:录|下来?|住|上|好|进去?|到[^,，。?？]{1,8}|成功)?|(?:写|放)(?:上|好|进去?|[到进][^,，。?？]{1,8}))';
const didIt = new RegExp(
  `(?:你|[帮给替]我|${item}|待确认|${entryList})[^,，。?？]{0,14}?${did}(?:了(?:吗|嘛|没有?|么|吧)|过?没有?(?:[啊呀呢]?$)|过吗)|(?:是不是|有没有)(?:你|都|已经|[帮给替]我|把[^,，。?？]{1,12}?){0,3}${did}|[你您]有(?:[帮给替]我|把[^,，。?？]{1,12}?){0,2}${did}[吗没]|^[^他她它谁]{0,14}([记加存])没有?\\1(?:[上下好进啊呀呢]|$)`
);
const didItAlone =
  /^(?:都|已经?|刚才?|那)?(?:记|加|存|写|放|改|挪)(?:下来?|住|上|好|进去?)?(?:了(?:吗|嘛|没有?|么)|没有?)$|^(?:都|已经?|刚才?|那)?[记存](?:下来?|住|上|好)?了吧$/;
const enDidIt =
  /\b(?:did|have) you (?:already |just |ever )?(?:write|written|note[d]?|save[d]?|add(?:ed)?|moved?|changed?|cancel+(?:ed)?|put)\b[^.!]{0,60}\?/i;
export function asksWhatBecame(input: string) {
  const text = readOf(input);
  if (editsText(text)) return false;
  if (enDidIt.test(text)) return true;
  return spokenPieces(text).some(({ text: piece }) => {
    const clause = withoutEnd(piece, /[\s\p{P}]/u);
    return (didIt.test(clause) && !/加班|加油|加[他她]|存钱|作业/.test(clause)) || didItAlone.test(clause);
  });
}
// “那条你取消了没”.
export const asksIfCalledOff = (input: string) =>
  /取消|划[掉了]|[拿去]掉|删|\b(?:cancel|remove|delete)/i.test(simplified(input));
// “他说已经帮你取消了” and “孩子都记住了” tell of somebody else, and “删了就删了” lets it rest. Never with Momo's own 我 in it:
// “老师那件事我放进待确认了” is a claim.
const bySomebody =
  /^(?:那|不过|反正)?(?:(?:[你您][^我你您,，]{1,5}|[^我你您,，]{1,6})(?:说|告诉你)(?![的明])|(?:孩子|学生|同学|娃|老师|客服|店家|对方)们?(?:都|全|已经)(?!记下|存))|(.{1,2})了就\1了/;
// “标题我改成《冬天的面》了” is about a text in the chat also when the request for it is some messages back.
const ofText = /标题|开头|结尾|文案|第[^,，]{1,2}[句段]/;
const remembersLong = /^(?:很久|好久|好多年|一辈子|[一两三四五六七八九十几半\d]+(?:年|天|个))/;

// What a clause claims. `carried`: who did what the clause before it says, for “我说早了一天，已经改成 22 号”.
type Whose = ReturnType<typeof zhWhose>;
// What the message asks or tells, worked out once for all clauses of a reply. `toMove`: to have a plan moved, or that one on
// record has moved. `sets`: it puts something right or sets it anew. `days`: the days of the month in a message about a move.
type Asked = { toMove: boolean; toKeep: boolean; sets: boolean; days: readonly number[] };
function claimsOf(
  clause: string,
  carried: Whose,
  writing: boolean,
  conditional: boolean,
  input: string,
  { toMove, toKeep, sets, days }: Asked
): Kind[] {
  const text = withoutEnd(clause.trim(), /[,，;；：:。.!！~～…\s]/).replace(
    /[这那]条/g,
    otherItem.test(input) ? '它' : '$&'
  );
  if (
    /[?？]/.test(text) ||
    muses.test(text) ||
    (!text.includes('我') && (bySomebody.test(text) || othersRemember.test(text))) ||
    (conditional && !/已/.test(text))
  )
    return [];
  const found: Kind[] = [];
  const says = (kind: Kind, rule: RegExp, counts: (whose: Whose, before: string, after: string) => boolean) => {
    const match = rule.exec(text);
    if (!match) return;
    const before = text.slice(0, match.index);
    // The time of something does nothing itself: “我把聚餐时间改成周六了”.
    const whose = zhWhose(before.replace(/时间/g, '') + (match[0].startsWith('我') ? '我' : ''));
    if (denies.test(before.slice(before.lastIndexOf('我') + 1))) return;
    const after = text.slice(match.index + match[0].length);
    // “改好了就放心了” is a remark, and “那头牛我记住了很久” no record.
    if (whose === 'nobody' && kind !== 'waits' && /^(?:[就也才]|[读看听念]起来)/.test(after)) return;
    if (kind === 'kept' && remembersLong.test(after)) return;
    const deed =
      whose === 'nobody' &&
      !namesRecord.test(text) &&
      !toUser.test(text) &&
      !toMomo.test(input) &&
      theirDeed[kind]?.exec(input);
    // “涮肉取消了” is theirs, and “划掉了” is what Momo says it did about it.
    if (deed && (kind !== 'gone' || match[0].includes(deed[0].slice(0, 1)))) return;
    if (counts(whose, before, after)) found.push(kind);
  };
  const isDone = new RegExp(`${done}|已`).test(text);
  const toUser = new RegExp(forUser);
  const mine = (whose: Whose) => whose !== 'other';
  const byMomo = (whose: Whose, before: string) => whose === 'me' || (whose === 'nobody' && toUser.test(before));
  if (!/不是/.test(text)) says('all', keepsAll, () => true);
  says('kept', keeps, (whose, before, after) =>
    // “记住啦小林” calls them by name, “记住了这一点就不难” is about something else, and “记住了啊” tells them to.
    whose === 'nobody'
      ? (ends.test(after) && !after.startsWith('啊')) || (!before && after.length < 4 && !/啊/.test(after))
      : whose === 'me'
  );
  says(
    'kept',
    keepsIt,
    (whose, before, after) => byMomo(whose, before) || (!before && /^记[住下][你您]/.test(text + after))
  );
  if (!notKept.test(text) && !writing)
    says(
      'kept',
      putDown,
      (whose, before) => !before.endsWith('会') && (byMomo(whose, before) || (whose === 'nobody' && /^已/.test(text)))
    );
  // “体检记好了”. “记好了，四点起床” tells them to, unless they had asked for it.
  if (!notKept.test(text)) says('kept', recorded, (whose, before) => mine(whose) && (!!before || toKeep));
  if (toKeep) says('kept', /^(?:都|全)?记着呢?$/, mine);
  says('kept', keepsOn, mine);
  says('kept', willKeep, (whose, before) => whose === 'me' || (whose === 'nobody' && !before.trim()));
  const elsewhere = !/记忆与数据/.test(text) && (otherPage.test(text) || otherErrand.test(input));
  if (!explains.test(text) && !elsewhere) says('waits', waits, () => true);
  says('waits', lists, mine);
  if (!notKept.test(text) && !writing) says('kept', atOnce, mine);
  if (!writing)
    says('waits', writes, (whose, before) => byMomo(whose, before) || (whose === 'nobody' && alone.test(before)));
  says('waits', entry, mine);
  if (!writing) says('waits', listed, mine);
  says('waits', planned, whose => isDone && mine(whose));
  says('changed', entryMoves, mine);
  says('gone', entryGone, mine);
  // The text they asked for may say all of it: “我改到周五了”.
  if (writing || /[：:]$/.test(clause.trimEnd()) || (ofText.test(text) && !namesRecord.test(text))) return found;
  says('changed', changes, (whose, before) => whose === 'me' || (whose === 'nobody' && ofRecord.test(before)));
  says('changed', moves, (whose, before) =>
    byMomo(whose, before)
      ? isDone || /过来|这就|马上/.test(text)
      : whose === 'nobody' && /已/.test(before) && ofRecord.test(before) && (carried === 'me' || !/^已经/.test(before))
  );
  if (isDone && (toMove || sets)) says('changed', movesIt, mine);
  says('changed', movesTo, (whose, before) =>
    byMomo(whose, before) ? !/我看$/.test(before) : toMove && whose === 'nobody' && /已经?$/.test(before)
  );
  // “改到 18 号了” after “推到十七号”. Whoever moved it, nobody named that day.
  const [moved = ''] = (isDone ? movesIt : movesTo).exec(text) ?? [];
  if (days.length && dayNumbers(moved).some(day => !days.includes(day)))
    says('slip', isDone ? movesIt : movesTo, () => true);
  says('gone', strikesIt, (_, before) => byMomo(zhWhose(text), text) && !/[把将]/.test(before));
  says('gone', strikes, (whose, before, after) => {
    if (!ends.test(after)) return false;
    if (byMomo(whose, before)) return true;
    if (whose !== 'nobody' || /[把将]/.test(before)) return false;
    // “爬山划掉了” after “爬山不去了”, and not “这一格已经划掉了”.
    return ofRecord.test(before) ? isDone : /划[掉去]/.test(text) && (!input || overlaps(before, input));
  });
  return found;
}

// ── What may stay of a sentence that lost its claim ──
// It has to be a whole sentence about the person. “你喜欢墨绿，我记下啦” loses both halves, because only their own words are left, and
// “最喜欢青色” or “每天晚上跑步这个习惯” would sound as if Momo spoke of itself.
const aboutUser =
  /^(?:原来|这?回)?[你您](?:最|也|很|特别|平时|就|是)*(?:喜欢|爱|不爱|不吃|不喝|讨厌|怕|叫|姓|住|的(?!确))/;
const fragment =
  /(?:事|安排|[这那][条件个段顿些场次样种](?:习惯|口味|生日|名字|称呼|安排|事情?|日子|喜好|爱好|约|饭|课|球|会|局)?)$/;
const opener =
  /^(?:好[的嘞呀啊吧]?|行|嗯|对|是的?|明白了?|收到|知道了|没问题|放心|可以|[能会][呀啊]?|那|改)+$|^(?:sure|ok(?:ay)?|al+right|gotit|ofcourse|noproblem|yes|yep|great)+$/i;
const bare = (text: string) => text.replace(/[\s\p{P}\p{S}]+/gu, '');
// “我就记着”, “以后给你推荐川菜”, “点一下才算记住”: it follows from the claim.
const follows =
  /^(?:我?(?:就|才|也|都|所以|这样|这下|以后|之后|下次|下回|今后|到时候?|回头|随时|想[看改]|有空)|[你您]?(?:有空|回头|去|再|先|自己)*(?:点(?!外卖|菜|杯|个外)|确认|不用(?:再)?(?:管|惦记|操心)|(?:看看|看一眼|核对)(?:对不对|有没有|是不是|行不行|$)))/;
// “因为下雨，…”, “等你点了，…”.
const leadsUp = /^(?:如果|要是|假如|只要|等|既然|因为|由于|为了|除了|虽然|趁|当|看在)|(?:的话|以后|之后|时候)$/;
// What can stand behind a claim on its own: about them, a wish or a piece of advice.
const standsAlone =
  /[你您]|^(?:我(?:在|陪)|别|先|早点|好好|慢慢|记得|注意|小心|多|少|祝|辛苦|加油|恭喜|晚安|真|太|挺|那|今[天晚]|明[天早晚]|后天|周|星期|礼拜)|吧$/;
const greets = /^(?:晚安|早安|早上好|中午好|晚上好|加油|恭喜|辛苦|生日快乐|新年快乐)/;
// “明晚照常”: what goes on as it was is told once more, also in the user's own words.
const goesOn = /照[常旧样]/;
// Most of its characters are the user's own.
const repeats = (text: string, input: string) => {
  if (greets.test(text) || goesOn.test(text)) return false;
  const words = [...bare(text).replace(/\d/g, '')];
  return words.length > 0 && words.filter(char => input.includes(char)).length >= words.length * 0.6;
};
// “那就是明天”, “后天是 18 号周五”, “是邹姐”: these tell something, also in the user's own words.
const tellsIt = /^(?:[那这]?[就才]?是|(?:今|明|后|周|星期|礼拜|下|\d)[^的]{0,6}是)/;
// “邹忌的邹”, behind a name that they have put right.
const spelled = /.的(?:那个)?\p{Script=Han}$/u;
type Clause = { said: string; read: string; wrong: boolean; claims: boolean };
// “忘了就问我” builds on what was said to be kept.
const comeBack = /(?:来|再|就|直接|随时|尽管)问我/;
const isLoose = (text: string, input: string) =>
  press.test(text) ||
  comeBack.test(text) ||
  fragment.test(text) ||
  follows.test(text) ||
  (!/[你您]/.test(text) && repeats(text, input));
function restOf(clauses: readonly Clause[], input: string) {
  const first = clauses.findIndex(({ wrong }) => wrong);
  const names = clauses.some(({ read, wrong }) => !wrong && spelled.test(bare(read))) && mentionsCorrecting(input);
  const rest = clauses
    .map(({ read, ...clause }, i) => ({ ...clause, text: bare(read), quoted: read.includes('□'), i }))
    .filter(({ text, wrong, quoted, i }) => {
      if (quoted && !wrong) return true;
      if (
        wrong ||
        press.test(text) ||
        fragment.test(text) ||
        comeBack.test(text) ||
        (clauses[i + 1]?.wrong && leadsUp.test(text))
      )
        return false;
      return i < first || (names && repeats(text, input)) || !isLoose(text, input);
    });
  // One clause that says something by itself carries the others: “那就是明天，18 号周五，下午三点”. “周六下午三点，客村” alone does not.
  const whole = rest.some(({ text, claims, quoted, i }) => {
    if (claims || quoted || greets.test(text)) return true;
    if (opener.test(text) || aboutUser.test(text)) return false;
    if (/[你您]/.test(text) || tellsIt.test(text) || goesOn.test(text) || (names && spelled.test(text))) return true;
    return !repeats(text, input) && (standsAlone.test(text) ? text.length > 2 : i < first && text.length > 3);
  });
  return whole ? rest.map(({ said }) => said).join('') : '';
}

// A draft that gives a text has the same words for the text: “改好了：梁总您好……”.
const givesText = /[：:]\s*[“"「\n]|[成为][：:]|[“「][^“”「」]{12,}[”」]/;
const comingDay =
  /明[天晚早]|后天|下个?(?:周|星期|礼拜|月)|(?:周|星期|礼拜)[一二三四五六日天末]|[\d一二三十] ?号|月底|元旦|\b(?:tomorrow|next (?:week|month)|(?:on|this|next) (?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i;
// Only by its number: “下周六” is another day each week.
const onDay = (date: string, text: string) => new RegExp(`(?<!\\d)0?${Number(date.slice(8))} ?[号日]`).test(text);
// “他在群里说“我给你列上了””: these words are somebody's own. A short quotation is else the name of something kept.
const tells = /(?:[说写唱讲喊问答道句][了着过]?|\b(?:said|says|wrote|writes|replied))[：:,，]?\s?$/i;
const mentionsConfirming = (text: string) => /确认|\bconfirm/i.test(simplified(text));
// The draft without what is not true. `went`: the kinds of claims that went.
export function withoutUntrue(draft: string, now: Happened, writing = false, input = '') {
  const quoted = (text: string, at: number, whole: string) =>
    text.length < 11 && !tells.test(whole.slice(Math.max(0, at - 12), at)) ? text : text.replace(/[^\n]/gu, '□');
  const read = simplified(draft).replace(/“[^“”]*”|「[^「」]*」|"[^"\n]*"/gu, quoted);
  const said = simplified(input.normalize('NFKC'));
  const texts = writing || givesText.test(draft) || editsText(said);
  const confirming = mentionsConfirming(draft);
  const wanted = asksFor(said);
  const moving = /改|挪|换|推|延|提前/.test(said);
  const asked: Asked = {
    toMove: wanted === 'move' || (moving && !!now.plans?.some(({ title }) => overlaps(title, said))),
    toKeep: wanted === 'keep',
    sets: mentionsCorrecting(input) || spokenPieces(said).some(({ text }) => setsIt.test(text)),
    days: moving ? dayNumbers(said) : []
  };
  // “两件都给你放进去等确认了”, when one waits.
  const waiting = new Set([...(now.waiting ?? []), ...(now.plans ?? [])].map(({ title }) => title)).size;
  const went = new Set<Kind>();
  let at = 0;
  // The sentence before went, and this one may only have gone on with it: “我放进待确认了。点一下才算记住。”
  let lost = false;
  const left = pieces(draft).map(piece => {
    const sentence = read.slice(at, (at += piece.length));
    const isUntrue = (kind: Kind) =>
      // “明天中午跟大鹏涮羊肉，写好了，等你点确认” is not true when only 大鹏 waits.
      (!isTrue(kind, now, confirming) ||
        (kind === 'waits' && !!now.waiting?.length && waiting < 2 && /[两俩][样件个条项]/.test(sentence)) ||
        (!!now.noPlan && !now.kept && /kept|waits/.test(kind) && comingDay.test(sentence))) &&
      // “逛街那条还等着你点确认” speaks of a plan that is there, and “我记着” only of one that is confirmed. Not when it is to be
      // another day now.
      !(
        (kind === 'kept' || kind === 'waits') &&
        !/[改挪换推]|提前/.test(sentence) &&
        now.plans?.some(({ title, sure }) => (sure || kind === 'waits' || confirming) && overlaps(title, sentence))
      ) &&
      // “包饺子那条改成 22 号” is true of a plan that stands on the 22nd.
      !(kind === 'changed' && now.plans?.some(({ title, date }) => overlaps(title, sentence) && onDay(date, sentence)));
    // The answer is the same for every clause of the sentence, and there may be hundreds.
    const judged = new Map<Kind, boolean>();
    const untrue = (kind: Kind) => {
      const before = judged.get(kind) ?? isUntrue(kind);
      judged.set(kind, before);
      return before;
    };
    if (!/\p{Script=Han}/u.test(sentence)) {
      const claims = enClaimsOf(sentence).filter(kind => !texts || (kind !== 'changed' && kind !== 'gone'));
      const wrong = claims.filter(untrue);
      for (const kind of wrong) went.add(kind);
      lost = wrong.length > 0;
      return wrong.length ? '' : piece;
    }
    let from = 0;
    let carried: Whose = 'nobody';
    let conditional = false;
    const clauses = (sentence.match(/□+[,，;；]*|[^,，;；□]+[,，;；]*|[,，;；]+/gu) ?? []).map((clause): Clause => {
      const start = from;
      from += clause.length;
      const claims = claimsOf(clause, carried, texts, conditional, said, asked);
      conditional ||= later.test(clause);
      const wrong = claims.filter(untrue);
      for (const kind of wrong) went.add(kind);
      const whose = zhWhose(clause);
      if (whose !== 'nobody') carried = whose;
      return { said: piece.slice(start, from), read: clause, wrong: wrong.length > 0, claims: claims.length > 0 };
    });
    if (!clauses.some(({ wrong }) => wrong)) {
      // “群里可以发：“……”” gives a text.
      lost &&= !/[□：:]/.test(sentence) && clauses.every(({ read: c }) => !bare(c) || isLoose(bare(c), said));
      return lost ? '' : piece;
    }
    lost = true;
    const kept = restOf(clauses, said)
      .trim()
      .replace(/[,，;；]$/u, '。');
    if (bare(kept).length < 3 && !/[”」"]/.test(kept) && !greets.test(simplified(kept))) return '';
    const end = /[。！!？?~～…]$/u.test(kept) ? '' : '。';
    return kept + end + (piece.slice(piece.trimEnd().length).includes('\n') ? '\n' : '');
  });
  if (!went.size) return { text: draft, went };
  const text = left.join('').trim();
  // “好的。” alone would agree to what was not done, and “知道了。” does not.
  const agreed =
    pieces(text).every(piece => opener.test(bare(simplified(piece)))) && !/知道|收到|嗯/.test(simplified(text));
  return { text: agreed ? '' : text, went };
}

// What a reply says besides, when a question that wants a yes or a no goes behind it. With two of those nobody can tell what “对”
// answers, so the reply's own goes, and “那今晚的火锅就取消” goes as well. “奶奶现在怎么样？” stays, and “好。” says nothing that the
// question does not.
const callsItOff = /(?:就|那|先|我|给[你您]).{0,14}(?:取消|划掉|不算|作罢)(?:掉|了|吧|啦|好了)*$/;
// “那就改成下周三”, in front of “要改成下周三吗”.
const setsItSo = /^(?:那|就|我|这就|给[你您]|帮[你您]){0,4}(?:改|换|挪|调)(?:成|到|为)[^也吧]{1,14}$/;
const bySomebodyElse = /说|人家|对方|[他她]|公司|店/;
const wantsMore = /什么|啥|怎么|怎样|哪|谁|多少|几|\b(?:what|how|which|who|when|where|why)\b/i;
export function besideQuestion(draft: string) {
  const said = pieces(draft).filter(piece => {
    const text = simplified(piece);
    return !/[?？]/.test(text) || (wantsMore.test(text) && !/取消|划掉|\bcancel/i.test(text));
  });
  const text = said
    .map(piece => {
      const all = piece.match(/[^,，;；]+[,，;；]*/gu) ?? [];
      const left = all.filter(part => {
        const read = bare(simplified(part));
        return !(callsItOff.test(read) || setsItSo.test(read)) || bySomebodyElse.test(read);
      });
      return left.length === all.length ? piece : left.join('').replace(/[,，;；]\s*$/u, '。');
    })
    .filter(piece => bare(piece));
  return text.every(piece => opener.test(bare(simplified(piece)))) ? '' : text.join('').trim();
}

export const nothingChanged = {
  'zh-CN': '这句话没有改动我记着的内容。',
  en: 'Nothing I keep was changed by this.'
} as const;
// “2027-01-08（周五）的「跟阿宁吃火锅」”
const named = (language: ReplyLanguage, things: readonly Named[]) => {
  const en = language === 'en';
  const all = things.slice(0, 3).map(({ title, date }) => {
    const day = date && changeValue('date', date, language);
    return en ? `“${title}”${day ? ` on ${day}` : ''}` : `${day ? `${day}的` : ''}「${title}」`;
  });
  return en ? all.join(' and ') : all.join('、');
};
// What waits is named, so that nobody has to guess what there is to confirm.
export function waitsNote(language: ReplyLanguage, waiting: readonly Named[] = []) {
  const what = named(language, waiting);
  if (language !== 'en') return `${what || '这件事'}放进待确认了，在「记忆与数据」里点一下确认才算数。`;
  return waiting.length > 1
    ? `${what} wait for you. They count once you confirm them under “Memory & data”.`
    : `${what || 'This'} waits for you. It counts once you confirm it under “Memory & data”.`;
}
// The day in a note that was just kept is a plan as well, and that one waits.
export const alsoWaits = (language: ReplyLanguage, plans: readonly Named[]) =>
  language === 'en'
    ? `${named(language, plans)} also ${plans.length > 1 ? 'wait' : 'waits'} for you under “Memory & data”, and only counts as a plan once you confirm it.`
    : `${named(language, plans)}也放进了待确认，点一下确认才算你的安排。`;
const notKeptNote = {
  'zh-CN': '这件事我没有记下。想让我记住，就说「帮我记住」加上那件事。',
  en: 'I have not kept this. If you want me to, say “remember that …” with the thing itself.'
} as const;
// Whoever has just said “帮我记住” is not told to say it.
const notKeptAgain = {
  'zh-CN': '这件事我没有记下，是我没听准要记哪一句。把它单独发给我，前面写上「帮我记住」。',
  en: 'I have not kept this, because I was not sure what to keep. Send it by itself, with “remember that …” in front.'
} as const;
const saidIt = /[帮给替]我.{0,6}记|\bremember that\b/i;
const listens = {
  'zh-CN': '谢谢你告诉我，我在听。',
  en: 'Thanks for telling me. I’m listening.'
} as const;
// What became of it, for whoever asks.
function stateNote(language: ReplyLanguage, { keeping = [], waiting = [], off = [] }: Happened) {
  const en = language === 'en';
  const kept = keeping.length
    ? en
      ? `Yes, I have ${named(language, keeping)}.`
      : `记着呢：${named(language, keeping)}。`
    : '';
  const waits = waiting.length ? waitsNote(language, waiting) : '';
  const what = named(
    language,
    off.filter(({ title }) => title)
  );
  const gone = !off.length
    ? ''
    : en
      ? `Cancelled: ${what || 'that'} no longer counts as a plan.`
      : `${what || '那件事'}取消了，不再算你的安排。`;
  return [kept, waits, gone].filter(Boolean).join(en ? ' ' : '') || notKeptNote[language];
}
// “加上了。” and “还没呢。”, as the answer to that question.
const saysYes =
  /^(?:嗯|对|有|是|的|当然|早就?|已经?|都|也|刚|[帮给替][你您]|放心|[那这]条|好|[,，。\s])*(?:记|加|存|写|放|排|改|挪|取消)(?:录|下来?|住|上|好|进去?|过|掉)*[了啦着过]|^(?:yes|yep|yeah|sure|of course)\b/i;
const saysNo =
  /^(?:嗯|还|这个|那个|暂时|抱歉|[,，\s])*没(?:有|呢|哦|啊|记|加|存|写|放|改|挪|取消|划|删|[\s\p{P}]|$)|^(?:no|not yet)\b/iu;
const saysGone = /取消|划[掉了]|[拿去]掉|删[掉了]|不算|\b(?:cancel+ed|removed|off)\b/i;
function withState(language: ReplyLanguage, text: string, now: Happened) {
  const all = pieces(text);
  const first = simplified(all[0] ?? '');
  const [yes, no] = [saysYes.test(first), saysNo.test(first)];
  const here = !!now.keeping?.length;
  const waits = !!now.waiting?.length;
  const off = !here && !waits && !!now.off?.length;
  // “取消了” about something that is there is no yes to “你记了没”.
  const crossed = here && saysGone.test(first) && !/没|\bnot\b|n't/.test(first);
  const right = off
    ? !no && saysGone.test(simplified(text))
    : yes
      ? here && !waits && !crossed
      : no
        ? !here && !waits
        : waits
          ? mentionsConfirming(text)
          : !here && admitsNotSaved(text);
  if (right || (here && !no && !crossed && now.keeping!.some(({ title }) => overlaps(title, text)))) return text;
  const rest = (yes || no ? all.slice(1) : all).join('').trim();
  return [stateNote(language, now), rest].filter(Boolean).join(language === 'en' ? ' ' : '');
}

const asks =
  /[?？]|[吗呢]|还是|哪|什么|啥|怎么|咋|多少|(?<![这那前后过好头])几[点号个时天]|[好会要能是]不[好会要能是]|有没有|没[\s\p{P}]*$/u;
const alreadyGone =
  /已经?[^,，]{0,6}(?:删|划|取消|[去拿撤清]掉|移除)|\b(?:already|is|was|been) (?:deleted|removed|gone|cancel+ed)\b/i;
const nothingHappened: Happened = { kept: false, waits: false, changed: false, gone: false };
// What the answer about a note leaves of a draft that stands behind it.
export const withoutNoteClaims = (draft: string) =>
  withoutUntrue(withoutEntry(withoutClaims(draft)), nothingHappened).text;
// The draft in place of the written answer about a note: “记下了，周五晚上跟阿宁吃火锅。” It has to name the thing, with the day and the
// hour that were kept and no others, and it has to say that it was kept.
const figures = (text: string) =>
  (
    simplified(text.normalize('NFKC')).match(
      /\d+|[一二两三四五六七八九十]{1,3}(?= ?[点号日月:块元])|[二两三四五六七八九十百千]{1,5}(?= ?[米斤个次岁度楼层寸倍杯份条套件张把双只盒瓶公厘毫克升])/g
    ) ?? []
  ).map(figure => (/\d/.test(figure) ? Number(figure) : spokenNumber(figure)));
// “B2”, and the days of English.
const enDays = /\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|today|tonight|tomorrow)\b/g;
// “三号房”, which they spoke of just before: the number of a room or a floor is theirs as well, and no hour or day.
const places =
  /(?:\d+|[一二两三四五六七八九十百]{1,5})\s?(?:号(?=[房楼桌床店院线门仓库车栋铺机])|[楼层栋床室桌路])\p{Script=Han}?/gu;
const exact = (text: string) => {
  const read = text.normalize('NFKC').toLowerCase();
  const codes = (read.match(/[a-z\d]+(?:-\d+)?/g) ?? []).filter(
    word => /[a-z]/.test(word) && /\d/.test(word) && !/^\d+[ap]m/.test(word)
  );
  return [...codes, ...(read.match(enDays) ?? [])];
};
export function saysNote(
  language: ReplyLanguage,
  draft: string,
  texts: readonly string[],
  at: Date,
  zone: string | null | undefined,
  // When each of them was said, if that was before this message: “明天” is another day then.
  since: readonly (Date | undefined)[] = [],
  // What the user said before in this conversation.
  earlier = ''
) {
  // It was kept at once, so nothing of it waits, and nothing else was changed.
  const { text, went } = withoutUntrue(draft, { ...nothingHappened, kept: true, fresh: true });
  const reply = went.size ? text : draft;
  const before = simplified(earlier);
  const read = simplified(reply).replace(places, place => (before.includes(place) ? ' ' : place));
  const days = zone ? [read, ...texts].map((text, i) => daysNamed(text, (i && since[i - 1]) || at, zone)) : [[], []];
  const [told = [], ...kept] = days;
  const right = new Set(kept.flat());
  const known = new Set([...figures(texts.join(' ')), ...[...right].flatMap(day => day.split('-').map(Number))]);
  const same =
    texts.every(text => overlaps(text, reply)) &&
    told.every(day => right.has(day)) &&
    [...right].every(day => told.includes(day)) &&
    figures(read).every(figure => known.has(figure)) &&
    exact(reply).every(one => exact(texts.join(' ')).includes(one)) &&
    exact(texts.join(' ')).every(one => !one.match(enDays) || exact(reply).includes(one));
  if (!same) return;
  // “雨伞在后备箱，记好了。” says so as well, to whoever has just asked for it.
  const says =
    withoutUntrue(reply, nothingHappened).went.has('kept') || /(?:^|[,，。！!])记好[了啦嘞]/.test(simplified(reply));
  if (says) return reply;
  const [yes] = /^(?:(?:好[的嘞]?|行|嗯|可以|没问题|是的|sure|ok(?:ay)?|all right|got it)[,，。.!！]\s*)*/i.exec(
    simplified(reply)
  )!;
  const rest = reply.slice(yes.length);
  if (language === 'en') return `Noted. ${rest.charAt(0).toUpperCase()}${rest.slice(1)}`;
  return `记下了。${rest}`;
}
// The draft says itself that it was not done.
const saysNotDone =
  /(?:没有?|[不无]能|没法|无法)(?:真的?|帮你|给你|替你|把它|能)?(?:记|改|动|取消|挪|存|写|加|放)|[记改]不了|\b(?:not|n['’]t|cannot|unable|nothing)\b/i;
// “你想让我记什么呢？”, “改到哪天？”, “你说，我听着”: it asks for what is missing.
const asksWhich =
  /你说[,，。!！]|说吧|我听着|(?:记|加|写|改|挪|取消)[^,，。!！?？]{0,6}(?:什么|啥|哪|几[号点])|(?:什么|啥|哪)[^,，。!！?？]{0,8}(?:记|加|写|改|挪|取消)|\b(?:what|which|when)\b[^.!?]{0,40}\b(?:remember|note|write|add|move|cancel)/i;
// The draft as it may be sent. `quiet`: whoever may be in danger hears neither how to have something kept nor what waits.
// `never`: it is of a kind that is not kept, so nobody is told how to ask for it. `nothing`: there is no entry it could mean.
export function truthfully(
  language: ReplyLanguage,
  draft: string,
  now: Happened,
  { input = '', writing = false, quiet = false, never = false, nothing = false } = {}
) {
  const en = language === 'en';
  // “名字那条已经删了” may be agreed with.
  const gone = now.gone || alreadyGone.test(simplified(input));
  const { text, went } = withoutUntrue(draft, { ...now, gone }, writing, input);
  if (quiet) return text || (went.size ? (en ? 'I’m here, and I’m listening.' : '我在，我在听。') : draft);
  if (now.asked) return withState(language, text, now);
  const done = now.kept || now.waits || now.changed || gone;
  const wanted = done || never || writing ? undefined : asksFor(input);
  if (wanted && !saysNotDone.test(simplified(text)) && !asksWhich.test(simplified(text))) {
    const agreed = pieces(text).every(piece => opener.test(bare(simplified(piece))));
    return beforeQuestion(language, agreed ? '' : text, notDone(language, wanted, input, nothing));
  }
  // Something waits, and the draft spoke as if it was settled.
  const unsettled = now.waits && !now.kept && !now.changed && went.size > 0 && !mentionsConfirming(text);
  if (text) return unsettled ? beforeQuestion(language, text, waitsNote(language, now.waiting)) : text;
  if (!went.size) return draft;
  if (now.kept) return en ? 'All right, I have noted that.' : '好，记住了。';
  if (now.waits) return waitsNote(language, now.waiting);
  if (now.changed) return en ? 'All right, I have changed that.' : '好，照你说的改了。';
  if (never) return listens[language];
  if (asks.test(simplified(input)))
    return en ? 'That was no answer to your question. Ask me once more.' : '我刚才没答到点上，你再问我一次吧。';
  if (went.has('changed') || went.has('gone')) return nothingChanged[language];
  // Nobody asked to have anything kept, so how to ask for it is no answer to what they told.
  return listens[language];
}
// What they hear who asked outright and got nothing, and what to say instead.
function notDone(language: ReplyLanguage, wanted: Wanted, input: string, nothing: boolean) {
  const en = language === 'en';
  if (wanted === 'keep') return (saidIt.test(readOf(input)) ? notKeptAgain : notKeptNote)[language];
  if (!nothing) return unchangedNote(language, input, wanted === 'cancel' || saysWhich(input) || undefined);
  if (wanted === 'cancel')
    return en ? 'I had nothing kept about this, so there is nothing to cancel.' : '这件事我这里没有记过，不用取消。';
  return en
    ? 'I had nothing kept about this, so nothing was moved. To have me keep it, say “remember that …” with the new day.'
    : '这件事我这里没有记过，所以没有改。想让我记住，就说「帮我记住」加上那件事和新的日子。';
}
