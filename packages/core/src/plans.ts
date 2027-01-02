// MOMO-US-106: plans told in passing, and what somebody says about a plan that is known already. Pure functions.
// `eventProposals` reads a plan that is said outright. Most people only mention one: “周六中午跟老同学吃饭 他从外地过来”. What is found
// here waits for the user's word like every plan, so it may be wrong now and then, but it has to read well on its own.
import {
  apart,
  dayWords,
  dictated,
  englishDaysIn,
  eventProposals,
  excluded,
  grave,
  localDate,
  movedDate,
  occasion,
  overlaps,
  plannedVerb,
  shiftDate,
  spokenDay,
  spokenNumber,
  unreal,
  type EventProposal,
  type Upcoming
} from './events.js';
import { replaceRead, simplified } from './language.js';
import { withName } from './meant.js';
import { spokenPieces } from './pieces.js';
import { inDistress } from './policy.js';
import { relationWords } from './relations.js';
import { unsavedKind, unsavedSensitive } from './unsaved.js';
import { voicesIn } from './voices.js';

// “上周四”, “每个周四”, “两周三次” and “五十八号” are no day of a plan, and “农历二十号” is another day than the 20th.
const figure = '\\d一二两三四五六七八九十';
const anyDay = new RegExp(
  `(?<![农阴旧]历.{0,4})(?:(?<![上每几半${figure}]个?)(?=[个周星礼])|(?<![每前昨])(?<![${figure}](?=[${figure}]))(?![个周星礼]))${dayWords}(?!(?<=日)(?:程|历|常(?!规)))`,
  'g'
);
const clock = `(?:\\d{1,2}|[${figure}]{1,3})(?::\\d{2}|点(?:钟|半|[一三]刻|(?:零|[${figure}]){1,3}(?!面)分?)?)(?:左右|整|多)?`;
const clocked = new RegExp(clock);
const times = new RegExp(
  `${clock}(?:[到至-]${clock})?|凌晨|大?清早|清晨|一大?早|早[上晨]|上午|中午(?![饭餐])|下午(?!茶(?!水))|午后|下昼|朝早|傍晚|晚上|夜里|半夜|白天|当[天晚]|那[天晚]`,
  'g'
);
// Days that are not exact, and what somebody adds in brackets, are not needed to know what the plan is.
const vague =
  /\([^()]{0,30}\)|[阳公]历|月[底初中]|(?:这|本|下|下下)?个?(?:周末|礼拜末)|(?:这|本|下)(?:个?(?:周|星期|礼拜)|个?月)(?![一二三四五六日天])/g;

// What a sentence begins and ends with that says nothing.
const opening =
  /^(?:(?:omg|btw|ok(?:ay)?|hh+|em+|lol)\b|[啊哦噢嗯哎诶欸哈嘿呃额喂唉行好]+(?=[\s,]|$|[对话那然还另])|行吧|好吧|对了|话说|那个(?=[\s\p{Script=Han}]{2})|那么?(?=就?(?:我|$))|然后|还有|另外|反正|所以|不过|但是?|而且|其实|就是|顺便|结果|原来|我?(?:跟|和|告诉)你(?:说|讲)?|记得|正好|刚好|估计|应该)\s*/u;
const particle = /[啊呀啦哈呢吧嘛哦噢喔哟呗诶欸咯啰嗯耶了的~\s.!,hH]|\p{Extended_Pictographic}|\ufe0f/u;
// “去酒吧” ends with a place, and “lunch” is a word.
const wordEnd = /(?:[酒网茶书水氧贴]吧|喇嘛|[a-gi-z]h)$/i;
// “累死了先躺了啊后天还得去彩排” has no mark at all.
const unmarked =
  /(?<=记(?:上|下|住|一下))(?=.)|(?<=\p{Script=Han})(?=\s{1,3}\d{1,2}[号点日:])|(?=你?[给帮替]我记)|(?<=[啊呢吧呀啦嘛哈]|(?<![约订定报抢好])了)(?=(?:我|你|[他她]|咱|今[天晚]|明[天早晚儿]|后天|下?下?个?(?:周|星期|礼拜)[一二三四五六日天]))/u;
const turn = /^[^]*(?:但(?:是|(?!是))|不过|然后|还有|对了|所以|而且|另外|话说)/;

const subject = /^(?:我们(?:全家|一家人?|几个|俩|两个?)?|咱们?|我自己|我|本人)(?![们的])/;
const modal =
  /^(?:还|就|也|又|都)?(?:准备|打算|计划|决定|需要|必须|得(?!到|了|意|分|奖)|要(?![求不是么好紧强点])|将要?|该|想(?=[去请把找带约]))(?:在)?/;
// Before the day comes who the plan is about, or what: “面签定在周一”, “快递说明天送床垫”.
const arranged =
  /(?:已经)?(?:约|说|定|订|商量|讲)好了?(?:在|是)?$|(?:预?[定订]|(?<![签赴预])约|安排|放|(?<!彩)排)(?:在|到)?[了的]?$|(?:正好?|刚好)?(?:是在?|赶上|碰上)$/;
const told =
  /(?:临时|突然|刚刚?|又|还|那边|早就){0,2}(?:通知|的?(?:准确|确切)?说是?|告诉|跟我说|和我说)(?:我们?|[他她]们?)?$/;
// “李总那顿也记上”: asked for outright, so “那顿” is a plan that was not known.
const toNote = /(?:也|都|请|麻烦|你|先|再|给我|帮我|替我){0,4}记(?:一下|上|下来?|住|着)?$/;

const relative =
  '(?:[表堂][哥姐弟妹]|[姑姨舅叔伯婶]{1,2}|[哥姐弟妹]{1,2}|[爷奶]{2}|外[公婆]|姥[姥爷]|[爸妈]{1,2}|侄[子女]|外甥|老?丈[人母]娘?)';
const person = new RegExp(
  `^(?:(?:我们?|咱们?)的?)?(?:${relative}|[爹娘嫂]|老[公婆伴]|媳妇|对象|先生|太太|爱人|[男女]?朋友|闺蜜|发小|哥们儿?|姐们儿?|室友|舍友|同[事学桌]|邻居|前任|前[男女]友|亲戚|丈母娘|岳[父母]|主管|老板|领导|经理|[组班店队厂]长|总监|客户|房东|老师|教练|师傅|实习生|[他她它]们?|人家|别人|有人|大家|小(?![区店组聚考])\\p{Script=Han}|老(?![同师乡家])\\p{Script=Han}|\\p{Script=Han}(?:总|哥|姐|叔|姨|工(?![作资厂地具会人程艺商业夫])))`,
  'u'
);
// Somebody else's plan is the user's too when they are asked along, or when it happens where they are.
const withMe =
  /(?:约|叫|喊|让|要|请|通知|找|催|安排|派|拉|带|陪|等|给|跟|和|同|逼|轮到)(?:着|了|上)?我(?!的?(?:[妈爸爷奶姥姐哥弟妹]|老[公婆]|朋友|同事|说)|们?[家的])|(?<![回从后未将原本往历新])来(?!着|不及|得及|源|回|说|讲|的)|过来|(?<![没不])回来(?=$|住|吃|看|过)|上门|请(?:大家|全[组班部员体]|所有人)|(?:收|催|验|查)(?![到拾])[^,]{0,6}(?:稿|作业|材料|报告|表|租|房|货|款|图|方案|合同)|(?:送|寄|装|修|量|验|换)(?:货|床|家具|快递|[水电]|空调|网|房|锁|窗)/;
// “组长让周五交”, “小吴说周六去唱歌”
const askedBy = /(?:让|要|叫|催)$/;
const proposed = /^(?!听|据|[他她]).*说$/;
const goingOut = /(?:一起|去).{0,3}[吃喝唱玩看逛爬打聚]|^(?:练(?!习)|训练|排练|集合|上课|开会|考试)/;
const joins =
  /(?:叫|喊|让|要|请|拉|约|求)(?:了|着|上)?我(?:也|一起|得|必须|中午|晚上|早上|下午|上午)*(?:去|来|过去|到|当|陪|搭|上|参加|全程)|给我(?:留|买|订)|^(?:所以|正好|那)?我(?:们|自己)?(?:也|还|就|又|肯定|必须|准备|打算)*(?:得|要|去|来|跟|陪|带|负责|主讲|主持|开车|答应|报了|报名|订|买|抢了|买票|上台|当|接)(?![他她]家)|^(?:家里)?(?:得|要)(?:有人|留人|提前|过去|早点|请假|去)/;
// What a whole place or the whole family does, the user among them.
const together = new RegExp(
  '(?<![他她]们?)(?:公司|单位|部门|学校|幼儿园|(?:我们|咱们?)(?!的?(?:领导|老板|主管|经理|总监|主任|老师|房东|客户|[组班店队厂站校院]长))|班[里上]|系里|院里|厂里|店里|社区|团队|工作室|全家|孩子|儿子|女儿|闺女|娃)[^,]{0,16}(?:年会|团建|运动会|家长会|联欢会?|晚会|庆典|盘点|盘货|培训|聚[餐会]|大会|会议|开会|演出|汇演|表演|典礼|[春秋]游|活动|义卖|植树|大扫除|开放日)|(?<![他她]们?)(?:公司|单位|部门|全[组班家])(?:(?:要|一起|组织|准备|打算)去|(?:要)?搬(?:家|办公室|[到去]))|(?:全员|全体|所有人)[^,]{1,10}'
);
const feast = new RegExp(`^(?:我们?)?的?${relative}[^,]{0,4}(?:结婚|订婚|出嫁|摆酒|办酒|满月|生日|大寿)`);

// What takes place, as the last word of a clause.
const event = new RegExp(
  `(?:${occasion}|瑜伽|普拉提|私教|年会|团建|运动会|家长会|联欢会?|晚会|酒席|喜酒|满月酒|生日|[^食熟]饭|火锅|局|盘点|首[秀演场]|面签|签约|沙龙|市集|音乐节|演唱会|话剧|音乐剧|脱口秀|排练|剧本杀|密室|麻将|进货|考级|[一二三四终复]面|[羽篮足网排]毛?球|半马|全马|马拉松|漫展|入住|退房|交房|开学|报到|集合|[模统补体月联]考|体测|考核|述职|[例周早晨]会|复盘|验收|验货|[交截]稿|截止(?:报名|提交|投稿)?|分享会?|庆生|聚(?:聚|一聚|一下)|开幕|开业|开工|拜访|[早中晚白夜]班|[大小]夜|[那这一][顿场])$`
);
// “产品评审会 ppt还是空的”: a space beside a letter does not end a piece. “校友聚会三十多个人” is the event and who comes.
const eventFirst = new RegExp(
  event.source.replace(/\$$/, `(?= |[${figure}]{1,4}[多来几]?[个号位]人)`).replace(/^/, '^[^ ]{0,12}?')
);
const english =
  /\b(?:dinner|lunch|brunch|meeting|interview|round|call|party|demo|presentation|deadline|ddl|due|kick-?off|review|workshop|exam|quiz|midterm|final|gig|show|class|seminar|pitch|launch|trip|flight|picnic|potluck)s?\b/i;
// What people do on a day they name. It is looked for at the start of what is left, after who it is done with.
const doing = new RegExp(
  `^(?:一起|全家|正好|顺便|还|也|再|就|先|约了?)?(?:请.{1,8}[吃喝看玩]|(?:[跟和陪带给把帮替](?!我说|你|谐)[^,]{1,14}?)?(?:${[
    '去(?![世死年了过])|到(?!期|底|处|现|时|家了)|来(?!着|不及)|回(?![答复头忆想])|飞(?!机)|跑(?:一?趟|步)|走(?:一?趟|亲戚|秀)',
    '约(?!定)|见(?![效识过])|[碰聚](?:一?[下聚碰]|个?头|个?面)|聚|接(?![着受近])|送(?![了给命])|陪|搭|搬(?!砖)|寄|取|拿|领|退|换|办(?!法|公)|签|租|提[车货]|验|收(?![到拾])|量|装|修',
    '吃(?:个?饭|席|酒|火锅|大餐|顿|.{1,4}[饭餐])|喝(?:酒|喜酒|.{0,2}茶)|请客|交(?![流代给往])|提交|上交|发(?:布|版|货|给|工资)|出(?:差|发|国|游|席|摊|嫁)|参加|报到|报(?:了?个|名|班)|入[职住]|退房',
    '看(?:房|车|展|演出|剧|牙|球|.{0,6}(?:电影|演唱会|话剧|比赛|展|房子?|日出|首映))|考(?!虑|察)|[复笔面]试|面[签谈]|答辩|汇报|述职|开(?:会|学|工|业|庭|.{0,6}会)|[录拍]|彩排|演出|表演|上(?:课|台|.{1,6}课)',
    '打(?:球|牌|麻将|比赛|.{1,3}球)|踢|爬|游泳|露营|滑[雪冰]|钓|骑|逛|唱|跳舞|团建|过(?:寿|生日|节|.{0,6}大?寿)|盘点|培训|值[班夜日]|集合|剪(?:头|发)|做(?:头发|指甲|汇报|培训|分享|报告|演讲|主持|.{0,4}饭)|主[讲持]|比赛|直播|摆|缴|还(?:书|钱|车)|订|买票|试[镜琴驾课]|练(?![习得出成])|开黑|庆生|相亲',
    '开始上|帮忙|期[中末]考|撸串|结婚|订婚|办酒|满月|包.{0,3}(?:饺子?|粽子?|汤圆|馄饨)|炖|涮'
  ].join('|')}))`
);
// “我先去洗头了 明天还要早起”: what is being done now, or is done, has no day to come.
const doingNow =
  /(?:^|[我那就])先(?!生)|现在|正在|马上|这就|等下|等会|待会|一会儿?|在[^,]{1,6}呢|^(?!.*(?:[约订定报抢买排]|安排)[^,]{0,5}了?$).*了$/;
// Too little to read on its own. What it is about stands beside it: “姑姑她们过来 估计周六到”.
const bare =
  /^(?:就|要|得)*(?:到|[过回][来去]|[来去见走考办]|见面|考试|集合|出发|开始|碰头|碰面|是吧|对吧|阿是?|(?:叫|喊|提醒)我(?:一[下哈声]|哈|起床?|起来)?)?$/;
// “明早五点叫我一声 表弟要坐早班车”: it asks to be called, which has an answer of its own, and his bus is only why.
const callMe = /(?:叫|喊|催)[我咱俺](?:一[下哈声]|起床|起来|哈?$)/;
// None of these is a plan: the weather, prices, habits, what is over or off, a wish, a question, and what was known before.
const madeUp = /登基|退位|驾崩|渡劫|修仙|下凡|火星|月球|拯救世界|统治/;
const never = [
  /[下刮][大小中暴阵]{0,2}[雨雪风]|[降升]温|多云|转晴|台风|雾|零下|\d度|[打几\d一二三四五六七八九]折|优惠|促销|过期|到期|开奖|会员日|[涨降]价|更新|上新|首播|大结局|停[水电气]/,
  /每|都|总是|老是|经常|平时|一般|天天|从来|一直|到现在/,
  /不|没|(?<![特分区])别(?![人墅的])|甭|勿|取消|黄了|泡汤|推[了迟到]|改(?!革|造|稿|简历)|挪|延[期到后]|提前到|鸽|算了|来着/,
  /又(?:催|吵|骂|说)|刚才|刚[从到下吃看开]|昨|[去前那]年|上[次回]|上个?(?:周|星期|礼拜|月)|当时|(?<![约订定请报应好])了(?=[\p{Script=Han}\d])|过了|[开忙累吃喝走站等跑写][得到]|完[了就]|在(?:开|上|忙|吃|打|看)|班到|(?:去|来|到|回|飞|搬|走)的(?!话)/u,
  /(?:^|[好真很超只也])想(?!办法|[去请把找带约])|[好真很超]想|希望|恨不得|巴不得|但愿|就好|也许|可能|说不定|搞不好|大概|适合|最好|比较|好像|终于|居然|竟然|果然|难道/,
  /[那这][顿场次趟]|^[那这][个条件](?!周|星期|礼拜|月)|你|您|momo/i,
  /^(?:还有|才|只剩|就剩|又是|是(?!.{0,8}生日$)|有(?:点|[雨雪风雾人空事])|觉得|知道|忘|努力|加油|坚持|注意|小心|早[点睡起]|晚点|睡|躺|歇|休息|放假|重新|好好|接着|继续|减肥|戒|见[啦了吧]?$|加班|上班|起床|起来)|[笑饿忙累困气急烦冷热]死|辞职|离职|裁员|见$|一个人|人[超很好真太]?多/,
  // A joke, and what reads as a piece of somebody's sentence and not as the name of a plan.
  madeUp,
  /有人|的人[^,]{0,3}[多少]|的是|[那这]条|告诉|催我|的时候|(?<![小脱口传解演])说(?![唱明课])|问(?!诊|卷)|[记搞弄写打看]错|删/
];
// Nobody knows later what “再来” or “去跟他说” was about, and “我的生日，三月五号” is a date to know and no plan.
const saysNothing =
  /^(?:就|要|得|先|再|还|也|又|必须|需要){0,4}(?:[来去](?:一?[趟次])?|早[点睡]?起(?:床|来)?|早睡|[去来]?(?:找|跟)[他她]们?|[去来]?[做办弄](?:那个|这个)?)$/;
// “时间定下来了 周六” and “全组留下来” are the end of a sentence whose beginning is missing.
const pieceOnly =
  /^(?:(?:时间|日子|日期|地点|事情|这事|那事)?(?:都|就|也|已经|终于|总算)?(?:[定订约说]|确定|敲定|商量|安排)(?:下来|[好妥死]|了)?|.{0,6}(?:留|剩|停)下来?)$/;
// What is done every day is no plan of its own: “睡了 明早还得遛狗”.
const everyDay =
  /^(?:还|又|要|得|去|早起|起来|一早|早上|继续|照样|必须){0,5}(?:[遛溜](?:狗|弯|娃)|[喂撸](?:[猫狗鱼鸟奶兔]咪?|鸡|鸭)|(?:送|接)(?:娃|孩子|儿子|女儿|闺女|小孩|放学)(?:上学|放学|去学校|去幼儿园|去上学)?|上[学班课]|早八|做(?:[早午晚])?饭|买菜|洗衣服|洗碗|扫地|倒垃圾|打卡|起床|带娃|晨跑|赶(?:早班)?(?:地铁|班车|公交))$/;
const chore =
  /^(?:(?:walk|feed)(?:ing)? (?:the|my) (?:dogs?|cats?|puppy)|(?:get|wake|waking|getting) up(?: (?:so |very |really )?early)?|make (?:breakfast|lunch|dinner))$/i;
// “明天要交周报 每周都得交”.
const often =
  /^(?:我|反正|这个?|一般|基本上?|几乎){0,2}(?:每[天日晚早周]|每个?(?:星期|礼拜|月)|天天|周周)(?:都|得|要|也)/;
const nearDay = /^(?:[今明后][天日早晚]|[今明后]儿个?|听日|tomorrow|tonight|today)/i;
const birthday = /^(?:我的?)?(?:[阴阳农公]历)?生日$/;
// They will not go, or do not believe it: “朋友说周日去漫展 我懒得去”, “他说周日来看我 我才不信呢”.
const declines =
  /^(?:我|反正|但是?|可是?|不过){0,2}(?:就|才|可|也|又|真|是|都|肯定|绝对|根本){0,2}(?:不(?:想|去|参加|打算|信|凑)|懒得|没(?:兴趣|答应)|拒绝|推了|潜水|装死)|^(?:才怪|想得美|做梦|骗谁)/;
const question =
  /什么|啥|怎么|咋|哪|谁|(?<!们)几[点个号]|多少|是不是|要不要|能不能|有没有|行不行|好不好|了没有?$|[吗么]$/;
const condition = /如果|要是|假如|万一|假设|倘若|除非/;
const mourning = /去世|过世|离世|[葬殡]|丧[事礼假]|(?<!像去?)奔丧|守灵|扫墓|遗体|告别|分手|离婚|分居/;

// Takes from the front what a sentence only begins with. Each pass takes something, and a few are enough.
function takeOff(text: string, ...parts: RegExp[]) {
  for (let pass = 0; pass < 6; pass++) {
    const part = parts.map(one => one.exec(text)?.[0].length ?? 0).find(Boolean);
    if (!part) break;
    text = text.slice(part).trimStart();
  }
  return text;
}
function takeEnd(text: string, ...parts: RegExp[]) {
  for (const part of [undefined, ...parts]) {
    if (part) text = text.slice(0, text.length - (part.exec(text)?.[0].length ?? 0));
    while (
      text &&
      !wordEnd.test(text) &&
      particle.test(text.slice(text.codePointAt(text.length - 2)! > 0xffff ? -2 : -1))
    )
      text = text.slice(0, text.codePointAt(text.length - 2)! > 0xffff ? -2 : -1);
  }
  return text;
}
// A piece as it was written and as it is read, character by character the same, so that a title keeps its characters.
class Words {
  constructor(
    public written: string,
    public read = simplified(written)
  ) {}
  slice(from: number, to?: number) {
    return new Words(this.written.slice(from, to), this.read.slice(from, to));
  }
  without(pattern: RegExp) {
    return [...this.read.matchAll(pattern)].reduceRight<Words>((all, { index, 0: { length } }) => {
      const [front, back] = [all.slice(0, index), all.slice(index + length)];
      return new Words(front.written + back.written, front.read + back.read);
    }, this);
  }
  from(...parts: RegExp[]) {
    return this.slice(this.read.length - takeOff(this.read, ...parts).length);
  }
  upTo(...parts: RegExp[]) {
    return this.slice(0, takeEnd(this.read, ...parts).length);
  }
  get bare() {
    return bare.test(takeOff(this.read, subject, modal));
  }
}

type Day = { from: number; to: number; said: string; date?: string };
// The first ones are enough: nobody names more in one message, and working each of them out takes time.
const namedDays = (text: string, at: Date, zone: string, sure: boolean): Day[] =>
  [...text.matchAll(anyDay)].slice(0, 30).map(({ index, 0: said }) => ({
    from: index,
    to: index + said.length,
    said,
    date: spokenDay(said, at, zone, sure)
  }));
const dayFirst = new RegExp(`^${dayWords}`);
// “6号7号考”. “9号周二” is a slip when the 9th is a Monday.
const nextDay = (one: Day | undefined, other: Day) =>
  !!one?.date &&
  !!other.date &&
  one.date < other.date &&
  apart(one.date, other.date) === 1 &&
  /[日号]$/.test(one.said) === /[日号]$/.test(other.said);
// “三十号是周几啊我要去签合同”, “周六不加班了 跟朋友去爬山”: the day is free, and what follows is for it.
const free = /不[^,]{1,4}$|没[课事班]|休息?$|放假|调休|有空|请了?假|是(?:周|星期|礼拜)几/;

// “周日看电影睡着了” is over, and “22号被换成中班了” is not.
const over = /^(?!.*(?:换|改|调|排|定|轮)[成到在了]).*[了着过]$/;

// A match or a show is on for everybody.
const onForAll = /(?:赛|展|演出|表演|直播|电影|活动)$/;
const ownWork = new RegExp(`^我?的?${relative}[^,]{0,4}[他她](?:自己)?$`);
const handing = /^[送寄装修量验换]/;
// Is it the user's? `joined` is what the pieces beside it say: “老同学20号结婚 叫我去当伴郎”.
function isMine(before: string, after: string, joined: boolean) {
  const whole = (before + after).replace(/(?:跟|和|告诉)我说?/g, '');
  // “我姨说她十九号要装货” is her day at work. “店里说周五来装柜子” comes to them.
  if (ownWork.test(before) && handing.test(withMe.exec(whole)?.[0] ?? '') && !joined) return false;
  if (together.test(whole) || feast.test(whole)) return true;
  if (subject.test(before || after) && !person.test(before || after)) return true;
  const thing = takeEnd(before, arranged);
  if (event.test(thing) && !onForAll.test(thing) && /^(?:开始|集合)?$/.test(after)) return true;
  if (!before) return (!person.test(after) && !/^[半总]?决?球?赛$/.test(after)) || withMe.test(whole) || joined;
  return (
    withMe.test(whole) ||
    askedBy.test(before) ||
    (proposed.test(before) && (goingOut.test(after) || event.test(after))) ||
    joined
  );
}
function isPlan(what: string, whole: string, hour: boolean) {
  const rest = takeOff(what, subject, modal);
  return (
    [doing, plannedVerb, event, english].some(plan => plan.test(rest)) ||
    [together, feast, withMe].some(plan => plan.test(whole)) ||
    (hour && /^有?(?:一?[个场节顿])?[^,]{2,10}$/.test(rest) && /[会课局赛演讲]/.test(rest))
  );
}
// Today is mostly being done already. An appointment later today is a plan.
const laterToday = (whole: string, piece: string, hour: number) =>
  (clocked.test(piece) || /今晚|[下中]午|晚上/.test(piece)) &&
  !/了$|班/.test(piece) &&
  (/[跟和约见陪接](?!平)/.test(whole) || event.test(whole) || english.test(whole) || withMe.test(whole)) &&
  (/晚|夜/.test(piece) || hour < (/早|上午/.test(piece) ? 10 : /中午/.test(piece) ? 12 : 17));

// Wide enough for two dozen Chinese characters. Letters take half the room.
const room = 48;
// “唉一边是那头一边是聚餐”: how somebody gets to the thing, and nothing of it.
const interjection = /^(?:[哎诶欸唉哦噢嗯](?![呀哟声气])|一边是?[^,]{1,6}一边)/;
const pointsAtIt = /一边|这个(?!月|周|星期|礼拜|季)/;
const width = (text: string) => [...text].reduce((sum, char) => sum + (char < '\u2e80' ? 1 : 2), 0);
function titleOf(before: Words, after: Words) {
  const lead =
    /^(?:让|叫|喊|要|约|请)我$/.test(before.read) || (subject.test(before.read) && !person.test(before.read))
      ? before.slice(before.read.length)
      : before.from(interjection);
  const rest = after
    .from(
      ...(person.test(after.read) ? [] : [subject]),
      modal,
      /^(?:让|叫|喊)我(?=去|回|过去)/,
      /^(?:到时候?)?提醒我(?:一下|一声)?(?=.)/,
      /^是(?=.{1,8}生日$)/,
      /^(?:还?有|报了?|有了)(?:一?[个家场节门次顿])?(?=.)/,
      /^个(?=会$)/
    )
    .without(/(?<=^[约订定买抢请])了/g)
    .without(/(?<=^.{1,12})还?有一?[个场](?=.{2})/g);
  const gap = lead.read && rest.read && /[a-z0-9]$/i.test(lead.read) !== /^[a-z0-9]/i.test(rest.read) ? ' ' : '';
  const title = (lead.written + gap + rest.written)
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[会會]$/, '开会');
  return [...title].length >= 2 && width(title) <= room && !pointsAtIt.test(simplified(title)) ? title : undefined;
}

function likelyPlans(input: string, at: Date, zone: string): EventProposal[] {
  // What follows “帮我写” is for somebody else, and after “要是” nothing is settled.
  const ends = [dictated, condition].map(mark => simplified(input).search(mark)).filter(end => end >= 0);
  const text = input.slice(0, Math.min(input.length, ...ends));
  const read = simplified(text);
  if ([excluded, grave, mourning, unreal].some(no => no.test(read))) return [];
  const pieces = spokenPieces(text)
    .slice(0, 40)
    .flatMap(({ text: piece, start }) => {
      let from = 0;
      return simplified(piece)
        .split(unmarked)
        .map(part => {
          const words = new Words(piece.slice(from, (from += part.length)).trim());
          const asked = question.test(takeEnd(part)) || question.test(part) || /^\s*\?/.test(text.slice(start + from));
          return { words, asked, days: namedDays(words.read, at, zone, /要|得|必须|下个?月/.test(part)) };
        });
    });
  const today = localDate(at, zone);
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(at)
  );
  const clean = (words: Words) => words.without(times).without(vague).from(opening);
  const starts = /^(?:我|得|要|就|准备|打算|约了?|[跟和陪带]|去)/;
  const found: EventProposal[] = [];
  let others = false;
  for (const [i, { words, asked, days }] of pieces.entries()) {
    // “他跟他妈吵翻了 周日要搬出去住” goes on about him.
    const plain = takeOff(words.read, opening);
    const about: boolean = others && !/^[我咱]/.test(plain);
    others = person.test(plain) ? !withMe.test(plain) : about;
    const named = days.filter(({ date }) => date);
    // Without a day of its own a piece takes the one before it, when that only says that the day is free.
    const past = pieces[i - 1];
    const [freed, second] = past && !days.length && free.test(takeEnd(past.words.read)) ? past.days : [];
    const day = named[0] ?? (freed && !second && starts.test(plain) ? { ...freed, from: 0, to: 0 } : undefined);
    const last = named.at(-1) ?? day;
    if (!day?.date || !last || asked || apart(day.date, today) > 120) continue;
    // “6号7号考” is one plan, and “周六或者周日” is none yet.
    if (named.some((one, at) => one.date !== day.date && !nextDay(named[at - 1], one))) continue;
    const ahead = words.read.slice(0, day.from);
    // “6号我要去搬东西的” reminds of what was said already.
    const ending = words.read.split(/[, ]/).at(-1)!;
    if (ending.endsWith('的') && /[要得]./.test(ending.slice(0, -1))) continue;
    if (/(?:[到从离距]|等到?|过[了完]|本来|原本|原[定计]划?)$/.test(ahead)) continue;
    const asksToNote = (piece: string) => toNote.test(takeEnd(piece));
    const noted =
      asksToNote(words.read) ||
      pieces.slice(i + 1, i + 3).some(one => asksToNote(one.words.read) && one.words.read.length < 9);
    let before = clean(words.slice(0, day.from)).from(turn, opening).upTo(told, arranged);
    let after = clean(
      words.slice(last.to).from(
        dayFirst,
        /^(?:的(?=\S)|之?前|以前|[两三四五]天)/,
        /^[^,我]{1,4}(?=我(?:得|要|打算|准备))/,
        // “我女儿说下周三出差去兰州让我过去帮两天忙”: the last part is for the user.
        /^[^,我]{2,16}(?:让|叫|喊)我(?=去|来|帮|陪)/
      )
    )
      .from(/^前(?=把|[交发给去])/)
      .upTo(...(asksToNote(words.read) ? [toNote] : []), arranged);
    const ends = eventFirst.exec(after.read);
    if (ends) after = after.slice(0, ends[0].length);
    if (/^那[天晚]/.test(words.read.slice(last.to)) && !modal.test(takeOff(after.read, subject))) continue;
    // “周四上午想去配眼镜” is meant to be done, and “我想周六去看海” is a wish.
    if (/想$/.test(before.read) || /^想/.test(takeOff(after.read, subject)))
      if (!noted && !words.read.match(times)) continue;
    // “国庆回来 票买的是三十号”: the ticket only says when.
    if (!takeOff(before.read.replace(/想$/, ''), subject, modal) || givesExactly.test(before.read))
      before = before.slice(before.read.length);
    const beside = [i - 1, i + 1].flatMap(at => pieces[at] ?? []);
    const calls = callMe.test(words.read);
    if (calls && !after.bare) continue;
    // “女儿班里有个汇演 下周四晚上七点”, “周六上午 我要去拿证”: the day stands apart from what it is about.
    if (!before.read && after.bare) {
      const other = beside.find(piece => {
        if (piece.asked || piece.days.length || never.some(no => no.test(piece.words.read))) return false;
        if (doingNow.test(piece.words.read)) return false;
        if (calls && !/^(?:我|得|要|就|准备|打算|有一?[个场节])/.test(takeOff(piece.words.read, opening))) return false;
        const what = clean(piece.words).upTo();
        return !what.bare && isPlan(what.read, what.read, false);
      });
      if (!other) continue;
      after = clean(other.words).without(season).upTo();
    }
    const whole = before.read + after.read;
    const spoken = [before.read, noted ? after.read.replace(/[那这][顿场]$/, '') : after.read];
    if (saysNothing.test(whole) || (birthday.test(whole) && /月/.test(day.said))) continue;
    if (!whole || (!before.read && after.bare) || never.some(no => spoken.some(part => no.test(part)))) continue;
    if (about && !before.read && !withMe.test(whole)) continue;
    const who =
      before.read && takeEnd(takeOff(takeOff(ahead, turn), opening).replace(/\([^()]{0,30}\)/g, ''), toldTime);
    const joined = beside.some(piece => joins.test(clean(piece.words).read));
    // “群里说周六聚会 我不想去”.
    if ([...beside, ...pieces.slice(i + 2, i + 3)].some(piece => declines.test(piece.words.read))) continue;
    // “明天要去面试，不过取消了”. “羊肉锅泡汤” right after it is about something else.
    const then = pieces[i + 1];
    if (pieces.slice(i + 1, i + 4).some(one => /变卦|反悔|爽约/.test(one.words.read))) continue;
    if (then && !then.days.length && off.test(then.words.read)) {
      const thing = takeOff(then.words.read, opening).replace(off, '').replace(pointing, '').trim();
      if (!thing || overlaps(thing, whole)) continue;
    }
    if (!isMine(who, after.read, joined)) continue;
    // “约了周六拔火罐”: what has been booked is a plan, whatever it is.
    const booked = /(?:约|[订定报抢])(?:好|到)?了$/.test(ahead);
    if (!joined && !booked && !isPlan(after.read || before.read, whole, clocked.test(words.read))) continue;
    // “明天” may have today's date in the small hours.
    if (day.date === today && !/^[明听]/.test(day.said) && !laterToday(whole, words.read, hour)) continue;
    // “周三去上海了” is over. “下周二考试了” and “22号换成中班了” are not.
    if (/了$/.test(words.read) && !/^[明后大下]|[后号日]$/.test(day.said) && !modal.test(after.read)) continue;
    if (/[了着过]$/.test(words.read) && /[周期拜][日天]$|号$/.test(day.said) && over.test(words.read)) continue;
    if (/[了着过]说$/.test(ahead)) continue;
    const title = titleOf(before, after);
    if (title) found.push({ title, date: day.date });
  }
  return found;
}
const toldTime = new RegExp(`(?:${times.source})$`);

// A title may hold nothing that is never kept (MOMO-US-115). A number that stands apart goes out of it: “给房东转房租 4200 账号 62170…”.
const numbers =
  /^(?:[\d零〇幺一二两三四五六七八九十百千万.,x*-]{3,}[元块]?|\d[\d.,]*[元块万千kw]|(?:银行|身份证|驾驶?证|护照|证件|手机|电话|快递)?(?:账号|账户|卡号|证号|号码?|单号|尾号|密码|验证码|电话|手机|微信)(?:是|为)?)$/i;
function fitToKeep(title: string) {
  const left = title
    .split(' ')
    .filter((part, i) => !i || !numbers.test(simplified(part)))
    .join(' ');
  // A title begins without 去, and “去教堂” says more than “教堂”.
  return [left, `去${left}`].some(said => unsavedKind(said) || unsavedSensitive(said)) ? undefined : left;
}

// The part of a message that plans are read from. “他喝完说 我从兰州来 我明天要去看海豚”: that 我 is him. “周六去看话剧 说错了 是周日”:
// with another day behind it, what comes before the slip does not hold.
function forPlans(input: string) {
  const text = input.normalize('NFKC');
  const pieces = voicesIn(simplified(text));
  const last = pieces.findLastIndex(({ text: said }) => said.search(anyDay) >= 0);
  const wrong = pieces.findLastIndex(
    ({ text: said }, i) => i < last && slipped.test(said) && !/[没不][^,]{0,2}[错岔混反]/.test(said)
  );
  const left = pieces.filter(
    ({ text: said, voice }, i) => i > wrong && (voice !== 'theirs' || !/^[我俺咱]/.test(said))
  );
  if (left.length === pieces.length) return input;
  return left
    .map(({ start }) => text.slice(start, pieces.find(piece => piece.start > start)?.start).trim())
    .join(' ')
    .trim();
}

// “元旦回来，票买的是三十号”: the holiday says about when, and the exact day beside it is the one that counts.
const aFeast = /节|元旦|圣诞|平安夜|冬至|跨年/;
const season = /国庆节?|中秋节?|端午节?|清明节?|五一|春节|过年|放假/g;
const givesExactly =
  /^(?:(?:我?的?[机车船]?票|时间|日子|具体)?(?:也|都|就)?(?:已经)?(?:[买订定约抢改选]|安排|走|到|去|动身|启程|出发|回|飞)?(?:的|了|好了?|到了?|成)?(?:就|应该)?(?:是|在)?(?:的)?)$/;
function exactDays(text: string, at: Date, zone: string) {
  const pieces = spokenPieces(simplified(text.normalize('NFKC'))).map(({ text: said }) => ({
    said,
    days: namedDays(said, at, zone, true)
  }));
  const found = new Map<string, string>();
  for (const [i, { days }] of pieces.entries()) {
    const [feast, ...others] = days;
    if (!feast?.date || others.length || !aFeast.test(feast.said)) continue;
    for (const next of pieces.slice(i + 1, i + 3)) {
      const [day] = next.days;
      if (!day || next.days.length > 1) continue;
      const rest = (next.said.slice(0, day.from) + next.said.slice(day.to)).replace(times, '');
      if (!givesExactly.test(takeEnd(takeOff(rest, opening)))) continue;
      // “九号动身 十一号回”: when they come back is not when it is.
      if (/回/.test(rest) && !pieces[i]!.said.includes('回')) continue;
      // “三十号” before New Year is in December, whatever month it is now.
      const number = spokenNumber(/^([\d一二两三四五六七八九十]{1,3})[日号]$/.exec(day.said)?.[1] ?? '');
      const near = [...Array(25).keys()].map(one => shiftDate(feast.date!, one - 12));
      const date = number ? near.find(one => Number(one.slice(8)) === number) : near.find(one => one === day.date);
      if (!date || date < localDate(at, zone)) continue;
      found.set(feast.date, date);
      break;
    }
  }
  return found;
}
// Who comes, when the title only says that somebody does: “我姐放假了 周五回来”, “小满来北京了 她周六来找我”. The message before
// counts as well. Somebody who tells it may mean anybody.
const nobody = /^(?:有人|人家|别人|大家|[他她它]们?)$/;
const comes = /^(?:也|就|还|又|要|会|准备|打算|先)*(?:回来|过来|来(?=[我找看接住玩陪帮])|回家(?=住|过))/;
const onlyComes = /^(?:也|就|还|又|要|会|准备|打算|先)*(?:回来|过来|过去|回去|回家|[来去到走])$/;
function whoComes(text: string, date: string | undefined, at: Date, zone: string) {
  const pieces = spokenPieces(text.normalize('NFKC'));
  const last = date
    ? pieces.findIndex(({ text: said }) => namedDays(simplified(said), at, zone, true).some(day => day.date === date))
    : pieces.length - 1;
  for (const { text: said } of pieces.slice(0, last + 1).reverse()) {
    const read = takeOff(simplified(said), opening);
    const found = person.exec(read)?.[0];
    // “我朋友阿宁”.
    const who = found && found + (/^[小老阿]\p{Script=Han}/u.exec(read.slice(found.length))?.[0] ?? '');
    if (who && !nobody.test(who)) return said.slice(said.length - read.length, said.length - read.length + who.length);
    if (subject.test(read)) return '我';
  }
  return undefined;
}
function whole(title: string, date: string, input: string, before: string | undefined, at: Date, zone: string) {
  const read = simplified(title);
  if (/^[他她](?!们)/.test(read)) {
    const named = withName(title, [input, ...(before ? [before] : [])]);
    const [, , name, rest] = /^([他她])（(.+?)）(.*)$/su.exec(named) ?? [];
    if (name) {
      // “我朋友阿宁” is named in full.
      const more = [input, before ?? ''].flatMap(text => text.split(name).slice(1));
      const given = more.map(after => /^[小老阿]\p{Script=Han}/u.exec(after)?.[0]).find(Boolean) ?? '';
      return name + given + rest;
    }
    const who = [whoComes(input, undefined, at, zone), before && whoComes(before, undefined, at, zone)].find(
      one => one && /^[小老阿]/.test(one)
    );
    return who ? who + title.slice(1) : title;
  }
  if (!comes.test(read) && !onlyComes.test(read)) return title;
  const who = whoComes(input, date, at, zone) ?? (before && whoComes(before, undefined, at, zone));
  if (who && (who !== '我' || onlyComes.test(read))) return who + title;
  return onlyComes.test(read) ? undefined : title;
}
// Seeing a doctor by any other name. With a complaint beside it that is health, which is never kept, and it does not come in
// through the next message either: “牙疼 周五去看牙医” and then “不对 是周六去看牙医”.
const care =
  /牙(?![膏刷签])|医|诊|检查|化验|抽血|片子|手术|打针|疫苗|理疗|推拿|针灸|看(?:眼睛|皮肤|腰|膝盖|脚|背)|\b(?:dentist|doctor|check-?up|clinic|physio)\b/i;
const toldAsHealth = (text: string) => unsavedKind(text) || unsavedSensitive(text);
export const visitForHealth = (title: string, input: string, before: readonly string[] = []) =>
  care.test(simplified(title)) &&
  (toldAsHealth(input) || before.some(one => overlaps(title, one) && toldAsHealth(one)));

// Every plan in a message: said outright, or only mentioned. Of the same day the first reading stands. `before`: what the
// user said before it in this conversation, the last one first.
export function plansSaid(
  input: string,
  at: Date,
  zone: string,
  upcoming: readonly Upcoming[] = [],
  before: readonly string[] = []
) {
  // Nothing waits that was said by somebody who may be in danger.
  if (inDistress(input)) return [];
  const heard = forPlans(input);
  const sure = eventProposals(heard, at, zone, upcoming).filter(
    ({ proposal }) => proposal.replaces || !madeUp.test(simplified(proposal.title))
  );
  const taken = new Set(sure.map(({ proposal }) => proposal.date));
  const more = likelyPlans(heard.normalize('NFKC').trim(), at, zone)
    .filter(({ date }) => !taken.has(date))
    .map(proposal => ({ slot: `${proposal.date}/${proposal.title}`, proposal }));
  const exact = exactDays(heard, at, zone);
  const near = daysIn(heard, at, zone).filter(({ said }) => nearDay.test(said));
  const pieces = spokenPieces(simplified(heard.normalize('NFKC')));
  const routine = new Set(
    pieces.flatMap(({ text }, i) =>
      often.test(pieces[i + 1]?.text ?? '') ? namedDays(text, at, zone, true).map(({ date }) => date) : []
    )
  );
  const found = [...sure, ...more].flatMap(({ proposal }) => {
    if (proposal.replaces) return [{ slot: `${proposal.date}/${proposal.title}`, proposal }];
    const said = fitToKeep(takeEnd(proposal.title));
    if (!said || said.length < 2) return [];
    const read = simplified(said);
    if (saysNothing.test(read) || pieceOnly.test(read)) return [];
    if (routine.has(proposal.date)) return [];
    if ((everyDay.test(read) || chore.test(read)) && near.some(({ date }) => date === proposal.date)) return [];
    if (visitForHealth(said, input, before)) return [];
    const title = whole(said, proposal.date, heard, before[0], at, zone);
    const date = exact.get(proposal.date) ?? proposal.date;
    return title ? [{ slot: `${date}/${title}`, proposal: { ...proposal, title, date } }] : [];
  });
  // “票买的是三十号” is the day of the plan before it and none of its own.
  const moved = new Set(exact.values());
  const first = found.filter(
    ({ proposal }, i) => !moved.has(proposal.date) || found.findIndex(one => one.proposal.date === proposal.date) === i
  );
  return [...new Map(first.map(one => [one.slot, one])).values()];
}

// ── What becomes of a plan that is known ─────────────────────────────────────────────────────────────────────────
// “周一那顿改周二了”, “烤肉不去了”, “小吴把我鸽了”, “是下周三不是后天 我看岔了”. `to` is the new day, and without one the plan is
// off. `slip`: the day was told wrongly and did not change. `recent`: the message itself does not say which plan is off, and it is
// the one they talked about just before. `unclear`: two plans fit, or it points at one that nobody knows.
export type PlanChange = { id: string; to?: string; slip?: true; recent?: true } | 'unclear';
const moves = /(?:(?:改期?|挪|推迟?|延期?|延后|推后|提前|换|调整?|约到)了?(?:到|成|至|在|为|回)?|变回)了?$/;
// “动物园下周日再去吧”. “明天再说吧” is about the talk.
const again = /^[早上中下午晚]{0,2}再(?:去|来|约|聚|吃|办)(?:吧|好了|算了)?$/;
// “爬山还是下周六”.
const stays = /(?<![说不])还是在?$/;
const off =
  /取消(?![的费订关]|了?会员)|(?:黄|泡汤|吹)了|鸽了|放了?[^,]{0,4}鸽子|(?<=(?<!我)(?:[今明]晚|晚上|[上中下]午))(?:就|又|是)?不行了|(?<![想是])不(?:去|约|办|搞|参加|聚)了|[去来]不(?:了|成)|[吃喝看聚见爬打玩办]不成了|改天再?(?:约|说|聚|吃|去)|(?:那[件个顿趟次场]?事?|[事局顿趟])(?:就|还是)?算了/;
// “改天再说吧” and “这事算了” end a talk. They are about a plan only when they name it.
const offLoosely = /改天再?说|事(?:就|还是)?算了/;
const offSoftly = /(?<![想是起合做])不([^,不]{1,6})了$/;
// “不吃了” is said of anything, and “不见了” of a scarf. It is about a plan that says so itself: “吃火锅”.
const givenUp = (piece: string, title: string) => {
  const [, what = ''] = offSoftly.exec(piece) ?? [];
  const words = what.replace(/[去克想我个]/g, '');
  const own = words.length > 1 ? words.replace(/来/g, '') : words;
  return !!own && [...own].every(char => simplified(title).includes(char));
};
const unsettled =
  /[没不别未]取消|差点|(?:怕|担心).{0,8}(?:取消|黄了|泡汤)|要不(?!是)|不如|[想能该]|希望|建议|可能|会不会|上次|昨|新闻|(?<!记|搞|说|弄|看|写|打|听)错过/;
// “面试好像不是周六 可能是周日” is no news yet.
const unsure = /好像|可能|也许|大概|以为|说不定/;
const slipped = /(?:记|搞|说|弄|看|写|打|听)(?:错|岔|混|串|反)|不对(?!劲)/;
const namedDate = /(?:节|元旦|圣诞|平安夜|冬至|除夕|生日|初[一二三四五六七八九十])$/;
// What points at a plan without naming it.
const pointing =
  /[记搞说弄看写打听][错岔混串反]|不对|取消|泡汤|鸽子?|参加|临时|突然|时间|日子|日期|安排|计划|行程|活动|人家|对方|已经|最后|结果|直接|干脆|决定|通知|只[好能]|提前|改期|推[迟后]|延[期后]|调整|[上里]?面?写[着的]?|短信|微信|消息|邮件|记录|日历|本子|群里?|[那这]一?[个顿场次趟件边]?|我们?|咱们?|[他她它]们?|[的了呢啊吧就又也还都得要是说讲刚约事把被给放再算好行有跟和改天全不去来黄吹成办搞聚推延挪到换调至在为从]/g;
const kinds = [
  /饭|餐|吃|喝|宴|席|火锅|烧烤|聚|局/,
  /课/,
  /电影|片子/,
  /会(?!员)/,
  /考/,
  /球/,
  /面试|[笔复]试|interview|round/i
];
const working = /调休|请假|上班|(?:公司|单位|学校)(?!.{0,4}加班)|上学/;
const sameKind = (one: string, other: string) => kinds.some(kind => kind.test(one) && kind.test(other));
// How much a piece names that is not in the title: “来不了公司聚餐” is not about “跟小夏吃火锅”, though both are meals.
const kindWords = /饭局?|[早午晚]?餐|吃|喝|宴|席|火锅|烧烤|聚会?|局|课|电影|片子|会|考试?|球|面试|[笔复]试/g;
const reason = /没空|有事|忙|加班|出差|没时间|没兴趣|不方便|不舒服|下[雨雪]|发烧|生病|感冒|家里|[累困]死?/g;
const unnamed = (piece: string, title: string) =>
  [anyDay, times, vague, reason, pointing, ...(sameKind(piece, title) ? [kindWords] : []), /[\s,]/g]
    .reduce((left, part) => left.replace(part, ''), piece)
    .match(/[a-z]+|./giu)
    ?.filter(word => !title.includes(word)).length ?? 0;
// “我哥车坏了 改十五号来”, “小林说高铁停运了 改成周日到”: why it moved. “小林面试没过” is about something of his own.
const theirRelative = new RegExp(`[他她]的?(?:${relationWords}|[爸妈哥姐弟妹])`);
const mishap = /没(?![说回问事])|取消|停[运飞电]|晚点|延误|来不|走不|赶不|坏了/;
const why = (piece: string, title: string) =>
  title.includes(takeOff(piece, opening).slice(0, 2)) &&
  mishap.test(piece) &&
  !elsewhere.test(piece) &&
  !theirRelative.test(piece) &&
  !kinds.some(kind => kind.test(piece) && !kind.test(title));
const elsewhere = /隔壁|别的|别[人家班]|人家|有人|楼[上下]/;
// “小林来不了了，换成小王”: it takes place all the same.
const instead =
  /^(?:那|就|所以|我|咱们?|改|又){0,3}(?:换成|换了|叫上?|找|约了?)(?!不)[^,]|我(?:自己|一个人)[^,]{0,3}[去吃看]|照(?:去|吃|常|旧)/;
// “小李感冒了 来不了公司聚餐”: who it is may stand before it. Nobody says 来不了 of themselves, and “我妈病了 爬山去不了了” is the
// user's own plan.
const atHome = new RegExp(`${relative}|[爹娘嫂]|老[公婆伴]|媳妇|对象|[男女]朋友|岳`);
function whoBefore(pieces: readonly { text: string }[], i: number) {
  const piece = pieces[i]!.text;
  if (/[我咱]/.test(piece) || person.test(takeOff(piece, opening))) return '';
  const starts = pieces
    .slice(0, i)
    .reverse()
    .map(({ text }) => takeOff(text, opening))
    .find(text => person.test(text) || /[我咱]/.test(text));
  const who = person.exec(starts ?? '')?.[0];
  if (!who || /[我咱]/.test(starts!.slice(who.length))) return '';
  const cannotGo = /去不|不去|参加/.test(piece) && !atHome.test(who) && starts!.search(reason) >= 0;
  return /来不|不来/.test(piece) || cannotGo ? who : '';
}
// “体检改十八了”: a bare number behind the word for moving is a day of the month. Only together with the name of a plan.
const toNumber =
  /(?:改|挪|换|推迟|延|提前)(?:期|到|成|至|在)?(\d{1,2}|[二三]?十[一二三四五六七八九]?)(?=(?:了|吧|去)?(?:$|[\s,]))/;
// “不等周末了 后天就办”
const noWait = /不等(?:到)?$/;
const goes = /^[^,不没]{0,6}(?:去|来|办|弄|走|吃|开始|出发)/;
// “晚上那顿饭取消了” is today's, when no other day was named.
const partOfToday = /^[^,]{0,4}(?:晚上|[中下]午|傍晚)/;
type Clause = { text: string; days: Day[]; verb?: string; to?: Day; firm: boolean; loose: boolean; bare?: true };
// Every piece that says that something moved or is off.
function changing(input: string, at: Date, zone: string) {
  const all = simplified(input.normalize('NFKC').trim());
  if (unreal.test(all)) return { text: '', pieces: [], found: [] };
  const ends = [dictated, condition].map(mark => all.search(mark)).filter(end => end >= 0);
  const text = all.slice(0, Math.min(all.length, ...ends));
  const pieces = spokenPieces(text).slice(0, 40);
  const found = pieces.flatMap(({ text: piece, start }, i): (Clause & { i: number })[] => {
    if (question.test(piece) || unsettled.test(piece) || /^\s*\?/.test(text.slice(start + piece.length))) return [];
    const days = namedDays(piece, at, zone, true);
    const number = days.length ? undefined : toNumber.exec(piece);
    if (number) {
      const from = number.index + number[0].length - number[1]!.length;
      const to = { from, to: number.index + number[0].length, said: `${number[1]}号` };
      return [
        {
          i,
          text: piece,
          days: [to],
          firm: true,
          loose: false,
          bare: true,
          to,
          verb: number[0].slice(0, -number[1]!.length)
        }
      ];
    }
    const [waited] = days;
    const [next] = pieces[i + 1] ? namedDays(pieces[i + 1]!.text, at, zone, true) : [];
    if (waited && next && noWait.test(piece.slice(0, waited.from)) && goes.test(pieces[i + 1]!.text.slice(next.to)))
      return [{ i, text: piece, days: [waited, next], firm: true, loose: false, bare: true, to: next, verb: '改' }];
    if (
      !days.length &&
      off.test(piece) &&
      partOfToday.test(piece) &&
      !pieces.some(({ text }) => text.search(anyDay) >= 0)
    )
      days.push({ from: 0, to: 0, said: '今天', date: localDate(at, zone) });
    const later = days.find(({ to }) => again.test(takeEnd(piece.slice(to))));
    const left = days.length === 1 ? days.find(({ from }) => stays.test(piece.slice(0, from))) : undefined;
    const to = days.find(({ from }) => moves.test(piece.slice(0, from))) ?? later ?? left;
    const firm = !!to || off.test(piece);
    if (!firm && !offSoftly.test(piece)) return [];
    return [
      {
        i,
        text: piece,
        days,
        firm,
        loose: !!left || offLoosely.test(piece),
        ...(to ? { to, verb: moves.exec(piece.slice(0, to.from))?.[0] ?? '改' } : {})
      }
    ];
  });
  return { text, pieces, found };
}
// “是下周三 9号 不是后天 我看岔了”
function slipOf(text: string, at: Date, zone: string) {
  if (unsure.test(text)) return;
  const days = namedDays(text, at, zone, true);
  const before = (day: Day) => text.slice(0, day.from);
  const wrong = days.filter(
    day => /(?:不是|不在|并非)[^是]{0,4}$/.test(before(day)) || /^(?:是?错|不对)/.test(text.slice(day.to))
  );
  const alone = (day: Day) => /(?:^|[\s,.!。])$/.test(before(day)) && /^(?:$|[\s,.!。])/.test(text.slice(day.to));
  const right = days.find(day => !wrong.includes(day) && (/(?<!不)[是在]$/.test(before(day)) || alone(day)));
  return right && (wrong.length || slipped.test(text)) ? { right, wrong } : undefined;
}
// Nothing saved has to be read for a message that changes nothing.
export function mayChangePlan(input: string, at: Date, zone: string) {
  const { text, found } = changing(input, at, zone);
  return found.length > 0 || !!slipOf(text, at, zone);
}
export function planChange(
  input: string,
  saved: readonly Upcoming[],
  at: Date,
  zone: string,
  // The plan that was talked about just before.
  recent?: string
): PlanChange | undefined {
  if (!saved.length) return;
  const { text, pieces, found } = changing(input, at, zone);
  const moved = (plan: Upcoming, verb: string, { said }: Day) => {
    const to = movedDate(verb, said, plan.date, at, zone);
    return to && to !== plan.date ? to : undefined;
  };
  const slip = pieces.some(({ text: piece }) => question.test(piece)) ? undefined : slipOf(text, at, zone);
  if (slip) {
    // “不对 我又看了一眼短信 是周五”: how somebody found out says nothing about the plan, unless it names one.
    const told = [slip.right, ...slip.wrong];
    const telling = pieces.filter(
      ({ text: one, start }) => slipped.test(one) || told.some(({ from }) => from >= start && from < start + one.length)
    );
    const named = saved.some(({ title }) => overlaps(text, title));
    const plan = pick(named ? text : telling.map(one => one.text).join(' '), slip.wrong, saved, recent);
    // “小陈搬家是周三”: only the name is the same as in “跟小陈去爬山”. “考试不是周六” is not about “面试”.
    const things = told.map(({ from }) => /[^\s,.:;!。]{0,20}$/.exec(text.slice(0, from).replace(/不?是$/, ''))![0]);
    const another = ({ title }: Upcoming) =>
      things.some(
        thing =>
          // “圣诞节不是下周六”: a day with a name is what they speak about.
          namedDate.test(thing) ||
          [...thing.replace(anyDay, '').replace(pointing, '').replace(/不/g, '')].filter(
            char => !simplified(title).includes(char)
          ).length > 1 ||
          (kinds.some(kind => kind.test(thing)) && !sameKind(thing, simplified(title)))
      );
    const to = plan && plan !== 'unclear' && !another(plan) && moved(plan, '改', slip.right);
    if (to) return { id: plan.id, to, slip: true };
  }
  let unclear = false;
  // “他高铁停运了 改成周一到” is moved, not off.
  // “师傅说周三来不了 孩子病了 改到周四”: with a new day behind it that names nothing else, it moves, and the rest is why.
  const reasonOf = (i: number) =>
    unnamed(pieces[i]!.text, '') < 1
      ? found.findLast(one => one.i < i && i - one.i < 4 && !one.to && one.firm)
      : undefined;
  for (const { i, text: change, days, to, verb, firm, loose, bare } of [...found].sort((a, b) => +!a.to - +!b.to)) {
    if (bare) {
      const waited = days.find(day => day !== to)?.date;
      const fits = saved.filter(({ title, date }) => (waited ? date === waited : overlaps(change, title)));
      const date = fits.length === 1 && moved(fits[0]!, verb!, to!);
      if (date) return { id: fits[0]!.id, to: date };
      continue;
    }
    const piece = (to ? '' : whoBefore(pieces, i)) + change;
    if (loose && !saved.some(({ title }) => overlaps(piece, title))) continue;
    if (!to && person.test(takeOff(piece, opening)) && instead.test(pieces[i + 1]?.text ?? '')) continue;
    const besides = (i: number) => [i - 1, i + 1].flatMap(at => pieces[at]?.text ?? []);
    const cause = to && reasonOf(i);
    const meant =
      cause &&
      pick(
        whoBefore(pieces, cause.i) + cause.text,
        cause.days.slice(0, 1),
        saved,
        recent,
        true,
        besides(cause.i),
        at,
        zone
      );
    const named = days.filter(day => day !== to).slice(0, 1);
    // “裁缝说周四来不了”: whoever says so is who does not come, also when they spoke of another plan of today.
    const his = cause
      ? saved.filter(one => cause.days.some(({ date }) => date === one.date) && overlaps(cause.text, one.title))
      : [];
    const plan = (his.length === 1 ? his[0] : meant) ?? pick(piece, named, saved, recent, firm, besides(i), at, zone);
    if (!to && found.some(one => one.to && reasonOf(one.i)?.i === i)) continue;
    if (!to && plan) {
      const how = (one: Upcoming) => callsOff(one, pieces, i, days, at, zone);
      const fits = saved.filter(one => how(one) === 'named');
      if (fits.length === 1 && (plan === fits[0] || plan === 'unclear')) return { id: fits[0]!.id };
      if (plan !== 'unclear' && plan.id === recent && how(plan)) return { id: plan.id, recent: true };
      // “合唱一般是周二练 我今天不去了”: none of today's two is meant, so nobody asks which.
      if (plan === 'unclear' && pieces.some(({ text }) => regular.test(text)) && !saved.some(how)) continue;
    }
    if (plan === 'unclear') unclear ||= firm;
    if (!plan || plan === 'unclear' || !to) continue;
    const date = moved(plan, verb!, to);
    if (date) return { id: plan.id, to: date };
  }
  return unclear ? 'unclear' : undefined;
}
// “早就说了他不来了”: once more that it is off, without a name. It is about the plan they were asked about and gave no answer.
const offAgain =
  /^(?:我|俺)?(?:(?:早就|昨天|刚才|上次|不是|都|已经|才|就){0,3}(?:[跟给和]你)?[说讲](?:过|了)?的?)?(?:我们?|[他她它]们?|人家|那个|这个|那事|这事)?(?:早就|都|又|根本|已经|肯定){0,2}(?:[来去]不(?:了|成)|不(?:过)?[来去]|取消|黄)(?:了|的|啊|呀|嘛|啦|呢|吧)*$/;
const offAgainEn =
  /^(?:i (?:already )?told you )?(?:that |it['’]?s |it is |that['’]?s |(?:she|he|they|i|we)(?:['’](?:s|re|m)| is| are| am)? )(?:not (?:coming|going|happening)|off|cancell?ed|called off)(?: (?:now|already|remember))?$/i;
export const saysOffAgain = (input: string) =>
  spokenPieces(simplified(input.normalize('NFKC')).replace(/^[.\s]+/, '')).some(
    ({ text }) => offAgain.test(text) || offAgainEn.test(text)
  );
// Whether these words call this plan off. They name something of its title, the person in it, or “那场球”, or they give its day and
// nothing else: “周六不去了”. “小赵周六加班 来不了” and “平时周二去打球 今天不去了” are about something that is not written down, whatever there
// is on that day. `bare`: only “不去了”, which names none.
const regular = /每|平时|一般|通常|固定/;
const habit = /每|平时|一般|通常|固定|天天|经常|常常|习惯|总是|老是|向来|本来|原本/;
const company = /[跟和陪与同约]\S{1,4}?(?=[去吃看喝逛打爬玩聚见]|$)/;
// “大军说今晚不行了”, when the only plan of tonight is “请他吃个饭”: who that is, its title does not say.
const teller = /^[^,]{0,8}?[说讲](?=[今明后周下]|星期|礼拜|\d)/;
const insteadOf = /^([^,]{0,12}[去来](?:不成|不了)了?)(?:[我咱]们?)?(?:要|得|还得|因为).{2,}$/;
const around = /公司|单位|学校|天气|外面|孩子|家/g;
function callsOff(
  plan: Upcoming,
  pieces: readonly { text: string }[],
  i: number,
  days: readonly Day[],
  at: Date,
  zone: string
): 'named' | 'bare' | undefined {
  const title = simplified(plan.title);
  // “今天去不了要帮老周搬沙发”: what they do instead is not what is off.
  const piece = pieces[i]!.text.replace(insteadOf, '$1');
  if (days.length && !days.some(({ date }) => date === plan.date)) return;
  const plain = (text: string) => text.replace(anyDay, ' ').replace(times, ' ').replace(vague, ' ');
  const names = (text: string, what = title) =>
    overlaps(plain(text).replace(/[我你他她它咱]们|[我咱]们?家/g, ' '), what) ||
    (unnamed(text, title) < 1 && (text.match(kindWords) ?? []).some(word => title.includes(word.slice(0, 1))));
  const daysIn = (text: string) => namedDays(text, at, zone, true).map(({ date }) => date);
  const [before = '', after = ''] = [pieces[i - 1]?.text, pieces[i + 1]?.text];
  // “周六音乐会 阿宁不去了”: only 阿宁 is in this plan, and the day is another one.
  const sameDay = days.length || !daysIn(before).length || daysIn(before).includes(plan.date);
  if (names(piece, sameDay ? title : title.replace(company, ' ')) || givenUp(piece, title)) return 'named';
  // Who does not come stays away from a visit, or from the one they have a plan with.
  const said = /[他她]/.test(title) ? piece.replace(teller, '') : piece;
  if (unnamed(said, title) || (/来不|不(?:过)?来/.test(piece) && !/[来跟和陪与同约他她]|[我咱]们?家/.test(title)))
    return;
  // “音乐会 我不去了”: it stands in front.
  if (pieces.slice(0, i).some(({ text }) => names(text))) return 'named';
  if (
    pieces.some(({ text }) => habit.test(text)) ||
    /^[说讲]/.test(said) ||
    (/^[他她]们?[说讲]/.test(said) && !company.test(title))
  )
    return;
  // “浩子感冒了 周六不去了” may be about 浩子, and “我爸住院了 周六不去了” tells why the user stays away.
  const theirs = (text: string) =>
    text.search(reason) >= 0 &&
    !/[我咱]/.test(text) &&
    !atHome.test(text) &&
    unnamed(text.replace(around, ''), title) > 0;
  if (theirs(before)) return;
  // Nobody goes to what takes place at home.
  if (/去不|不去/.test(piece) && /来|[我咱]们?家/.test(title) && !title.includes('去')) return;
  const onIt = (text: string) => !unnamed(text, title) && daysIn(text).includes(plan.date);
  return days.length || onIt(before) || onIt(after) ? 'named' : 'bare';
}
// The one plan that is meant: by the day it is on, by a word of its title, or because it was talked about just before.
function pick(
  piece: string,
  days: readonly Day[],
  saved: readonly Upcoming[],
  recent?: string,
  firm = true,
  beside: readonly string[] = [],
  at?: Date,
  zone?: string
): Upcoming | 'unclear' | undefined {
  const one = (list: readonly Upcoming[]) =>
    list.length > 1 ? (list.find(({ id }) => id === recent) ?? 'unclear') : list[0];
  const plain = piece
    .replace(anyDay, ' ')
    .replace(times, ' ')
    .replace(vague, ' ')
    .replace(/^[^,]{1,8}?[说讲](?=.{2})/, '');
  const named = (words: string) =>
    saved.filter(({ title }) => overlaps(words.replace(/[我你他她它咱]们/g, ' '), title));
  const then = saved.filter(({ date }) => days.some(day => day.date === date));
  const start = takeOff(plain.trim(), opening);
  const who = person.exec(start)?.[0].replace(/^(?:我们?|咱们?)的?/, '');
  // Whose it is. “我弟的面试取消了” and “隔壁班家长会改到周五” are about theirs, and “老徐他儿子的婚礼” only shares a name.
  const mine = ({ title: written }: Upcoming) => {
    const title = simplified(written);
    if (elsewhere.test(piece) && !elsewhere.test(title)) return false;
    // “他们把面试改到周四了”: who moves it is not who goes.
    if (!who || /把我鸽|鸽了我|放我鸽/.test(piece) || /^[他她]们把/.test(start)) return true;
    const rest = start.replace(who, ' ');
    if (title.includes(who))
      return overlaps(rest, title.replace(who, ' ')) || unnamed(rest, title) < 2 || givenUp(rest.trim(), title);
    // “他不去了” may be the one from the plan. “他面试不去了” has his own.
    return /^[他她]们?$/.test(who) && !overlaps(rest, title) && unnamed(rest, title) < 1;
  };
  const all = named(plain);
  const about = all.filter(mine);
  // “我姐周一不来了”, “鞋不退了”, and “小夏不来了” for a meal with her.
  const without = (title: string) => !!who && /不来了/.test(piece) && title.includes(who);
  const dropped = firm
    ? []
    : (days.length ? then : all).filter(({ title }) => givenUp(piece, title) || without(simplified(title)));
  // “同事的饭局黄了” is not the user's.
  if (!all.length && who && !/鸽|来不/.test(piece)) return one(dropped.filter(({ title }) => !person.test(title)));
  // “我同学说他不吃饭了” is about him, and “我同学不来吃饭了” may be about the two of them.
  // Neither is “他周五不看电影了”, though “我姐周一不来了” may be a visit.
  const theirs = (title: string) => !!who && !title.includes(who) && (!days.length || overlaps(start, title));
  if (!firm) return one(dropped.filter(({ title }) => !theirs(simplified(title))));
  const left = start.replace(pointing, '').replace(/[\s,]/g, '');
  const like = (plan: Upcoming) => {
    const title = simplified(plan.title);
    return (
      mine(plan) && (sameKind(plain, title) ? unnamed(plain, title) < 2 : [...left].some(char => title.includes(char)))
    );
  };
  if (days.length) {
    const both = then.filter(plan => about.includes(plan));
    // “周四不去了 请假了” is about work.
    const atJob = !/[那这][顿场次趟个]/.test(piece) && [piece, ...beside].some(text => working.test(text));
    return one(both.length ? both : left ? then.filter(like) : atJob ? [] : then.filter(mine));
  }
  if (all.length) return one(about);
  // “那顿饭取消了”: the kind alone names no plan, unless it is the one they talk about. “我爸说饭改到15号” does name “回家吃饭”.
  const same = saved.filter(plan => like(plan) && sameKind(plain, simplified(plan.title)));
  if (same.length) {
    const named = same.filter(({ title }) => [...left].every(char => simplified(title).includes(char)));
    return same.find(({ id }) => id === recent) ?? one(/[那这][顿场次个]/.test(piece) ? same : named);
  }
  if (left && !/鸽/.test(piece)) return;
  // “李总说周一没空 改周三晚上了”: the piece beside it says what.
  if (at && zone)
    for (const other of beside) {
      const on = namedDays(other, at, zone, true);
      const known = named(other.replace(anyDay, ' '));
      const plan = one(known.length ? known : saved.filter(({ date }) => on.some(day => day.date === date)));
      // Two others are named there, so the one they talked about before is not meant.
      if (plan === 'unclear') return plan;
      // “电影院周五有活动 改到周六了” is about the cinema.
      if (plan)
        return unnamed(other.replace(/活动/g, '演出'), simplified(plan.title)) < 2 ||
          (known.length && why(other, simplified(plan.title)))
          ? plan
          : undefined;
      // “拍照我打电话改了 改到下周一”: it names something that is not known.
      const thing = takeOff(other, opening).replace(anyDay, '').replace(pointing, '');
      if (/改|取消|推迟|延/.test(other) && thing.replace(/[\s,]|打电话|发消息|问/g, '')) return 'unclear';
    }
  const last = saved.find(({ id }) => id === recent);
  return left || (last && !mine(last)) ? undefined : (last ?? 'unclear');
}
// Said again, a plan is still one plan: “周四跟小李吃饭” and on Wednesday “明天跟小李吃火锅”.
export const samePlan = (one: Omit<Upcoming, 'id'>, other: Omit<Upcoming, 'id'>) =>
  one.date === other.date && (overlaps(one.title, other.title) || one.title === other.title);

// Whether a text is about the plan with this title. One word in common is too little: “带伞去公司” is not about “公司年会”.
// `whole`: it says the title as it stands.
export function speaksOf(text: string, title: string, whole = false) {
  const [said, name] = [simplified(text).toLowerCase(), simplified(title).toLowerCase()];
  if (whole || said.includes(name)) return said.includes(name);
  const parts = [
    ...[...name.matchAll(/(?=(\p{Script=Han}{2}))/gu)].map(([, pair]) => pair!),
    ...(name.match(/[a-z0-9]{3,}/g) ?? [])
  ];
  return parts.filter(part => said.includes(part)).length >= Math.max(1, parts.length * 0.4);
}

// The days a note names, counted from when it was written: “周五上午十点面试”.
const daysIn = (text: string, at: Date, zone: string) => {
  const input = text.normalize('NFKC');
  const days = namedDays(simplified(input), at, zone, true).map(({ from, to, date }) => ({
    said: input.slice(from, to),
    date
  }));
  return [...days, ...englishDaysIn(input, at, zone)];
};
export const daysNamed = (text: string, at: Date, zone: string) =>
  daysIn(text, at, zone).flatMap(({ date }) => date ?? []);
// The same with their words, for somebody who reads it on another day. “12月5号” needs no help.
export const daysMeant = (text: string, at: Date, zone: string) =>
  daysIn(text, at, zone).flatMap(({ said, date }) =>
    date && !/^[\d一二三四五六七八九十]{1,3}月|年|^(?:on )?[a-z]{3,9} \d/i.test(said) ? [{ said, date }] : []
  );
// A note that says one day to come is a plan as well, also when none was made of it: “记一下周五家长会”, and then “家长会改到周六了”.
// What is longer than a title is about more than that.
export function planOfNote(text: string, written: Date, at: Date, zone: string) {
  const [date, ...others] = new Set(daysNamed(text, written, zone));
  if (!date || others.length || date < localDate(at, zone)) return;
  const [said, ...more] = plansSaid(text, written, zone);
  if (said && !more.length && said.proposal.date === date) return said.proposal;
  const title = replaceRead(
    replaceRead(text, anyDay, () => ''),
    times,
    () => ''
  ).replace(/[\s,，。.!！]+/g, '');
  return title.length > 1 && title.length <= 12 ? { title, date } : undefined;
}
// “下周五二十五号车要年审” and “25号（周五）” name their day twice, and both go.
const sameDayAgain =
  /^[\s,，]{0,2}[(（]?(?:([\d一二三四五六七八九十]{1,3})[号日](?![楼线院店门库]|车[厢间])|(?:下下?个?|这个?|本)?(?:周|星期|礼拜)([一二三四五六日天]))[)）]?/;
// The note with its day moved. It names the date: “周六” would be read from the day the note was written.
export function movedNote(text: string, written: Date, to: string, zone: string) {
  const [day, ...others] = namedDays(simplified(text), written, zone, true).filter(({ date }) => date);
  if (!day) return;
  const [, month, date] = to.split('-').map(Number);
  const rest = text.slice(day.to);
  const again = sameDayAgain.exec(simplified(rest));
  const weekday = '日一二三四五六'[new Date(day.date!).getUTCDay()];
  const same = again?.[1]
    ? spokenNumber(again[1]) === Number(day.date!.slice(-2))
    : again?.[2]?.replace('天', '日') === weekday;
  const end = day.to + (same ? again![0].length : 0);
  if (others.some(({ to }) => to > end)) return;
  return `${text.slice(0, day.from)}${month}月${date}日${text.slice(end)}`;
}
// “上次跟李总吃饭是哪天” wants to hear of what is over.
export const asksAboutPast = (input: string) =>
  /上次|上回|以前|之前|过去|曾经|那[天次顿回]|昨|前天|上个?(?:周|星期|礼拜|月)|记不记得|还?记得|\b(?:before|last|yesterday|remember)\b/i.test(
    simplified(input)
  );
// A note about a plan whose day is over. “钥匙周二放在抽屉里了” is none.
export function noteIsOver(text: string, written: Date, at: Date, zone: string) {
  const days = daysNamed(text, written, zone);
  return (
    days.length > 0 &&
    days.every(date => date < localDate(at, zone)) &&
    (/[要得]|打算|准备|约/.test(simplified(text)) || plansSaid(text, written, zone).length > 0)
  );
}
