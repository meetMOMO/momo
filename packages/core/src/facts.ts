// Fact extraction and correction rules. Pure functions: no database, no network.
import {
  colorStatement,
  hobbyContinuation,
  hobbyStatements,
  hobbyWithdrawal,
  preferenceQuestions
} from './preferences.js';
import { feastDays, localDate, spokenNumber, valid } from './events.js';
import { cityAt, cityNamed, englishCityNamed, isAway, namesUnlisted } from './cities.js';
import { asWritten, simplified, withoutGaps } from './language.js';
import { declaredName, forMomo, inPapers, tellers, unwished, wished } from './names.js';
import { spokenPieces } from './pieces.js';
import { replaceQuotes, type Marks } from './quotes.js';
import { ownWords } from './voices.js';

import { factKeys, type FactKey } from '@meetmomo/momo-contract';
// The keys are part of the HTTP contract: the memory page and deletion requests name them.
export { factKeys, type FactKey };
// `item` separates values that can be current at the same time. Only interests use it; other keys use ''.
export type Proposal = { key: FactKey; value: string | null; ends: Date | null; item?: string; validFrom?: Date };
export const multiple: ReadonlySet<FactKey> = new Set(['preference']);
const day = 86400000;
export const descriptions = {
  city: '现居地',
  name: '称呼',
  preference: '喜好',
  color: '颜色偏好',
  housing: '找房',
  job: '求职'
};
export const englishLabels = {
  city: 'current city',
  name: 'name',
  preference: 'hobby',
  color: 'favorite color',
  housing: 'home search',
  job: 'job search'
};
export const cues = {
  city: /(?<!记)住|搬|现居|城市|在哪|^\s*(?:where do i (?:currently )?live(?: now)?|what(?: is|['’]s) my current city)\s*$/i,
  housing: /租房|房子|找房|看房|找新房/,
  job: /找(?:个|份)?(?:新的?)?工作|求职/,
  name: /叫|名字|姓名|称呼|昵称|我是谁|\bmy name\b/i
};

// A topic word alone (住 in 住院, 叫 in 猫叫团子) does not ask for the user's records.
// Questions in chat often omit the question mark. Include indirect requests and short labels.
export const factRequest =
  /[?？]|什么|啥|哪|谁|怎么|多少|吗|么|呢|来着|记得|知道|记不记得|告诉我|说说|回忆|重复|列出|按|根据|推荐|建议|安排|帮我|(?:名字|姓名|称呼|昵称|现居地|兴趣|爱好|偏好|颜色)[。！!\s]*$|\b(?:whats?|which|whos?|wheres?|how|remember|know|tell|recall|suggest|recommend|based on|suits?|fits?)\b/i;

// Whose name or home a question is about. “我妈叫什么名字”, “这首歌叫什么” and “我钥匙在哪” have the words of the topics above, and
// being told that there is no record of the user's name misleads the answer. Between 我 and the word only a time or an adverb
// may stand, one character of `between` at a time: “我12月25日住在哪” is theirs to ask, in “我导师住哪” 导师 is somebody else.
const aside =
  '又还都就是在到底究竟真应该具体已经一直现目前如今昨明当晚自己后以去上下个本之那这时候会儿阵段年月日号天周星期礼拜第次最早初开始原来过曾刚才改名小半多几两二三四五六七八九十春夏秋冬季末间\\d';
const between = `[的${aside}]{0,14}`;
const begins =
  '(?:请问|那么?|momo|你(?=[还能可记知猜再])|还|能|可以|记不记得|记得|知道|知不知道|猜|告诉我|说|再|嗯|对了|,|，|\\s){0,8}';
const me = '(?:[我咱俺]|本人)';
// 小明 and 天天 are made of the same characters and are somebody.
const nickname = '(?:小[^时半,，]|明明|天天|星星|月月)';
const where = '(?:哪(?![家些天年种位]|个?公司)|什么地方|啥地方)';
// The 么 that asks, not the one in 什么.
const whether = '(?:[吗吧]|(?<![什怎多])么)';
const ownRecords = {
  name: new RegExp(
    `${me}(?:们)?${between}(?:叫(?:什么|啥|(?![了车人]|外卖)[^他她它你我,，]{1,5}(?:${whether}|来着|名|$))|姓(?:什么|啥)|(?:全|本|真|大|英文|中文)?名字?|姓名|称呼|昵称|外号|谁)` +
      `|(?:怎么|如何|该|管)(?:叫|称呼|喊)?我|叫我(?:什么(?!都)|啥)|称呼我|^${begins}(?:叫什么|名字|姓名|称呼|昵称)` +
      // “我给自己起的名字”, “我之前告诉你的名字”. “我给自己起个什么名字好” asks for advice.
      `|我给自己[起取][的了过][^,，]{0,4}名|我${between}(?:告诉过?你|[跟和对]你[说讲提]过?)的?那?个?(?:名字|称呼)|\\b(?:my name|who am i|call me)\\b`,
    'i'
  ),
  city: new RegExp(
    `(?:${me}(?:们|家|人|[和跟][^,，你]{1,6})?|^${begins}(?!${nickname}))${between}(?:居?住(?!院|校|宿|得|几|了(?!吗))|搬|定居|生活)[^,，]{0,10}?(?:${where}|${whether}$)` +
      `|(?:${me}(?:们|家|人)?(?![^,，]{0,8}开会)|^${begins}(?!${nickname}))${between}${where}(?:[个座]?(?:城市|市|区|小区|地方|里|儿))?(?:居?住|生活|定居|[呢啊呀来着的吗]|$)` +
      `|(?:我|^${begins})${between}(?:现居|居住地|住址)|我${between}城市(?:是|叫)|我的城市|我(?:们|家)?${between}(?:什么时候|哪[年天]|几[月号])搬[^,，]{0,10}(?:的|来着)|\\b(?:do i (?:currently )?live|my current city)\\b`,
    'i'
  )
};
const others =
  '[他她它佢]|朋友|同事|同学|室友|邻居|闺蜜|[爸妈爷奶公婆哥姐弟妹叔姨姑舅]|老[师板]|孩子|儿子|女儿|[猫狗]|';
const theirRecords = {
  name: new RegExp(`${others}[这那歌书剧店]|你(?:们|的)?(?:叫|名|昵称|姓)|起[^,，]{0,6}名|叫(?:外卖|车|了|人)`),
  city: new RegExp(
    `${others}老家|你(?:们|家)?(?:现在|平时)?(?:住|搬|在哪)|[放停丢忘落掉]在|我[^,，房家]{1,8}(?<!住)在哪|搬家(?:要|需|该|得|怎么|公司|注意|准备|费)|住(?:院|校|宿|酒店|民宿)`
  )
};
// No list holds everybody the user may ask about: 我嫂子, 我导师, 我们学校, 小李. So for anything else in front of 叫什么 and
// 住在哪 what counts is whether any word there is left over once the ones that can stand with 我 are gone.
const asksWhich = {
  name: /(?:叫|姓)(?:什么|啥)(?!都)|(?:名字|姓名|昵称|外号)(?:是|叫)?(?:什么|啥)/g,
  city: /住在|住[的得过]?(?:哪|什么地方|啥地方)|搬[去到来]?了?(?:哪|什么地方|啥地方)/g
};
const leftOver = new RegExp(`本人|momo|[的我咱俺们你您能可以记不得知道猜告诉说讲提跟和对再嗯请问么${aside}]`, 'gi');
// A home may be one they rent or buy, and a feast is a time.
const notWho = /房子|[家房租买新人]|圣诞|平安夜|元旦|情人|国庆|春|中秋|端午|清明|除夕|元宵|劳动|跨|暑假|寒假|节/g;
const somebody = new RegExp(`^${nickname}`);
// “我结婚前住在哪”, “我来杭州的时候住哪” are about the user at another time.
const atThatTime =
  /^.{0,4}[我咱俺].{0,10}(?:(?<![什这]么?|有)时候?|[前后]|那[年会阵]儿?|期间|小学|[初高]中|大学)[我就都是的]{0,3}$/;
function namedFirst(key: 'name' | 'city', question: string) {
  for (const { index } of question.matchAll(asksWhich[key])) {
    const before = question
      .slice(Math.max(0, index - 20), index)
      .split(/[,，\s]/)
      .at(-1)!;
    if (key === 'city' && atThatTime.test(before)) return 'mine';
    // “我在杭州住哪个区” names a place and nobody.
    const who = key === 'city' ? before.replace(/[在到来去][^的]{2,3}$/, '').replace(notWho, '') : before;
    if (who.replace(leftOver, '') || /^[这那]个?$/.test(who) || somebody.test(who)) return 'theirs';
  }
}
// “我该住哪里好”, “我们今晚住哪” ask for advice, and no record answers them. What is known may still help.
const advice = /[该想]住|(?:[今明]晚|晚上)[都就能该可以]{0,2}住|哪[^,，]{0,6}(?:好|合适|方便|划算|便宜)[呢啊呀吗些]?$/;
// Undefined when it cannot be told.
export function whose(key: 'name' | 'city', typed: string): 'mine' | 'theirs' | undefined {
  const question = simplified(typed);
  if (ownRecords[key].test(question) && !(key === 'city' && advice.test(question))) return 'mine';
  return theirRecords[key].test(question) ? 'theirs' : namedFirst(key, question);
}

// A question about the user's own saved facts. Work on a text that only mentions one (“把『我喜欢跑步』译成英文”) is not.
export const worksOnText =
  /翻译|译成|改写|润色|写(?:一|个|首|封|段|成)|算(?:一下|算)|总结|帮我|\b(?:translate|rewrite|write|calculate|summari[sz]e|code)\b/i;
const ownRecord =
  /我(?:现在|目前|以前|之前|最早|一开始|上次|上一次|昨天)?(?:又)?(?:叫什么|住在?哪|是谁)|我的(?:名字|姓名|称呼|爱好|兴趣)|\b(?:what(?:['’]s| is| are) my (?:name|hobby|hobbies|interests?|current city)|where do i live)\b/i;
export function asksForRecord(input: string) {
  const text = simplified(input.normalize('NFKC').trim());
  if (text.length > 60 || worksOnText.test(text)) return false;
  if (asksRecentLife(text)) return true;
  if (!factRequest.test(text)) return false;
  const topics = preferenceQuestions(text);
  return topics.direct || !!topics.broad || ownRecord.test(text);
}

// A question about the user's own life, for which something they asked to have remembered was found (MOMO-US-115).
export const asksAboutMe = (input: string) => {
  const text = simplified(input.normalize('NFKC').trim());
  return (
    text.length <= 60 &&
    !worksOnText.test(text) &&
    factRequest.test(text) &&
    /我|咱|\b(?:i|i['’]m|my|me|we|our)\b/i.test(text)
  );
};

// A status question asks for a previously reported fact, not a recommendation or a plan.
export function activityQuestion(input: string) {
  const match = simplified(input.normalize('NFKC'))
    .replace(/\s+/g, '')
    .match(
      /^(?:请问|你还记得)?我?(?:现在|目前|昨天|昨日|前天|明天|后天|(?:\d{4}年|[去前今]年)?\d{1,2}月\d{1,2}[日号]|\d{4}-\d{1,2}-\d{1,2})?我?(?:还|正|仍|有)?在(看房子?|找新?房子?|找(?:个|份)?(?:新的?)?工作|求职)(?:吗|么)[?。!]?$/
    );
  if (match) return match[1]!.includes('房') ? 'housing' : 'job';
}

// “我最近在忙什么” names no topic, so no cue finds the search the user told us about (MOMO-US-104). The whole part has to
// be the question: “我最近干什么都没劲” and “我最近做什么好” ask for no record, “我妈最近在忙什么” is about somebody else, and
// “最近在忙什么” without 我 is about the companion.
const period = '(?:最近|近来|近期|目前|现在|这阵子|这段时间|这段日子|这几天|这两天)';
const asking = '(?:知道|知不知道|记得|记不记得|清楚|了解|猜猜?|说说|说一下|告诉我|讲讲)';
const recentLife = [
  new RegExp(
    `^(?:那么?|对了|请问|momo)*(?:你|momo)?(?:还|能|能不能|可以)?${asking}?(?:我(?:之前|上次)?(?:有没有)?(?:跟|和|对)你(?:说|讲|提|聊)过)?` +
      `(?:我${period}|${period}我)(?:都|一直|到底|究竟|又){0,2}(?:正?在)?` +
      '(?:干吗|(?:干|忙|做|搞|弄)了?(?:些|点)?(?:什么|啥|嘛|哪些)(?:事情?)?)(?:来着|吗|么|呢|呀|啊|没有?|不)*$',
    'i'
  ),
  new RegExp(
    `^(?:那么?|请问|momo)*(?:你|momo)?还?${asking}?我(?:最近)?的?近况(?:是什么|是啥|怎么样|如何)?(?:来着|吗|么|呢|呀|啊)*$`,
    'i'
  )
];
const recentLifeEnglish =
  /^(?:(?:so|and|hey|hi|momo|(?:do|can) you (?:still )?(?:know|remember|recall|guess|tell me)|tell me|remind me) )*what (?:(?:have i|i(?:['’]ve| have)) been (?:up to|doing|busy with|working on)(?: lately| recently| these days)?|(?:am i|i(?:['’]m| am)) (?:up to|doing|busy with|working on) (?:lately|recently|these days|at the moment|nowadays))$/i;
export const asksRecentLife = (input: string) =>
  simplified(input.normalize('NFKC'))
    .split(/[。!?;,~\n]|(?<!\.)\.+(?=\s|$)/)
    .map(part => part.trim())
    .some(
      part =>
        part.length <= 60 &&
        (recentLifeEnglish.test(part) || recentLife.some(rule => rule.test(part.replace(/\s+/g, ''))))
    );

// A comma does not end a hypothetical or reported statement. Drop the dependent clauses too,
// keeping independent assertions before the marker and in the next sentence.
const nonFactual =
  /假设|假定|假如|如果|要是|万一|想象|比如|例如|举(?:个|一个)?例|打个比方|据说|转述|(?:他|她|朋友|同事|同学|室友|有人)(?:们)?(?:跟我|对我)?说|\b(?:if|maybe|perhaps|suppose|imagine|said|says|saying|pretend|might|quote|example|hypothetically)\b/i;
const quoted: Marks = {
  opening: /[“「"‘]|(?<!\w)'/g,
  closing: { '“': /”/, '「': /」/, '"': /"/, '‘': /’/, "'": /'/ }
};
export function* factClauses(input: string) {
  const unquoted = replaceQuotes(input.normalize('NFKC'), quoted, quote =>
    /[。!?.].$/.test(quote) ? '「引语」。' : '「引语」'
  );
  for (const sentence of unquoted.split(/[。!;\n]|(?<=\?)|(?<=\p{L})\.\s+/u)) {
    let dependent = false;
    for (const part of sentence.split(',')) {
      const clause = part.trim();
      const read = simplified(clause);
      // A change of subject ends the previous conditional. A new quotation starts its own scope.
      if (/^我(?:的)?(?:朋友|同事|同学|室友)/.test(read)) dependent = false;
      if (nonFactual.test(read) || /["“「‘]/.test(clause)) dependent = true;
      if (dependent) continue;
      yield clause;
    }
    // A hobby continuation ("也喜欢…") cannot cross the end of a sentence.
    yield '';
  }
}

// ── Where the user lives ──────────────────────────────────────────────────────────────────────────────────────
// Only the words in front of the place are matched here. Which city it is, and whether what follows is a remark about it,
// is read in cities.ts. A loose recent date still counts from this message, like “我搬到杭州了” without a date.
const recently =
  '(?:这|上)个?(?:周|星期|礼拜|月)|本周|本月|前几天|前两天|前阵子|前段时间|这几天|今天|最近|去年|今年|年初';
// “我去年搬到北京了” is a move that still holds. “我去年住在北京” and “我今天住在北京” are not where the user lives now.
const passing = /上个?(?:周|星期|礼拜|月)|前[几两阵段]|这几天|今天|去年|年初/;
// Words that leave a statement about now one. A plan, a guess or a memory has others: 要, 下个月, 可能, 以前.
const surely = `(?:${recently}|现在|目前|如今|已经|早就|又|刚|才|终于|总算|其实|真的|确实|一直|还|仍然|依然|都|也|就|是|自己|一个人|后来|然后|最后|接着)`;
const self =
  `^(?:对了|嗯|哦|啊|不过|但是?|因为|所以|告诉你|跟你说|你好|大家好|momo){0,2}(?<first>.{1,6}(?:以后|之后))?${surely}{0,2}(?:我|本人|俺|咱)们?` +
  `(?:[和跟](?:老[公婆]|爸妈|家人|爱人|对象|孩子)一?起?)?(?:一家[两三四五六]口)?(全?家人?|一家人?)?(?<since>.{1,6}(?:以后|之后))?${surely}{0,5}`;
const residence = new RegExp(
  `${self}(?:从.{1,8}?(?:开始|起)|(?:从|离开).{2,8}?(?=[搬迁移来回到去]))?${surely}{0,2}` +
    // “我住过”, “我住得很远” and “我住院” give no address.
    '(?:(?<lives>现居|(?:居住|定居|落户|安家|常?住)[在到]|定居|落户|常?住(?![院校宿过得几了着不进的下]))|(?<moved>搬(?:家|了)?[到去来回往进至]|迁[到往]|移居到?)' +
    '|(?<bare>搬|回|来到?|到|去|换[到成])|(?<inside>人?在))了?',
  'iu'
);
// “我不住杭州了”, “我搬家了”. What they left may be any place.
const departure = new RegExp(
  `${self}(?:(?<home>搬[了完好]?家(?![到去来回往])|搬走|换了?(?:一?[个座])?城市)|(?<trip>离开|不再?在)|(?<left>搬离|搬出|不再?(?:居住|住)在?)|从(?<from>.{2,8}?)搬[走离])`,
  'iu'
);
// “上周刚搬到大连”, “人也搬到宁波了”: without a subject it is about the user as long as nobody else came up.
const ownMove = new RegExp(
  `^(?:人[也都]?|(?:${recently}|刚刚?|才|终于|总算|已经|也){1,3})(?=(?:从.{2,8}?)?搬[到去来回了完好家])|^(?=搬[了完]?家[了啦])`
);
// “我在南京定居了” has the place in the middle. “我在北京住院” and “我在南京住了三天” are visits, and “我在三亚住一个月就回去” too.
const staying =
  /^(?:住|生活|定居|安家|落户)(?:$|着|了$|了?[一二两三四五六七八九十几好多\d]+个?[年月]多?了(?!.{0,6}[回走])|[很挺真]|比较)/;
const residenceEnglish =
  /^(?:(?:hi|hey|so|well|and|but|now|currently|actually|by the way|btw) ){0,2}(?:(?:i|we)(?:['’](?:ve|m|re)| have| am| are)?(?: (?:now|just|recently|currently|finally|already|still|actually|all|been)){0,2}|been) (?:liv(?:e|ing) in|based in|(?:moved|relocated)(?: back| over)?(?: from [a-z .'’-]{2,30}?)? to) /i;
const departureEnglish = /^(?:i|we) (?:no longer|don['’]?t|do not) live in /i;
const happened = /[了啦]|刚|已经|最近|终于|总算|[上这]个?(?:周|星期|礼拜|月)|前|去年|今年/;
// “我搬到南京三天了” is a move, and “我住在南京三天了” is a visit.
const threeDays = /^(?:才|刚|都|已经|有)?[一两二三四五六七八九十几半\d]+(?:天|周|个?(?:星期|礼拜))多?了?$/;
// `city`: where they live now. `left`: where they no longer do. `moving`: they moved house, or left a city and perhaps only
// for a while, and the next clause can say where to. `mine`: the clauses after it can leave out 我, `move` even in the next
// sentence: “我搬家了！现在住在南京”.
type Home = {
  city?: string | undefined;
  left?: string | undefined;
  away?: boolean;
  moving?: 'house' | 'city' | undefined;
  mine?: boolean | undefined;
  move?: boolean;
};
// Cantonese says 喺 and 咗 for 在 and 了.
const mandarin = (text: string) => withoutGaps(text).replaceAll('喺', '在').replaceAll('咗', '了').replace(/喇$/, '了');
function home(said: string, before: Home, others: boolean): Home {
  if (!said) return { mine: before.move, moving: before.move ? 'house' : undefined };
  const { moving } = before;
  const text = mandarin(said).replace(/^我(?:老[公婆伴]|爱人|对象)[和跟]我/, '我们');
  const implied = !/^(?:我|本人|俺|咱)/.test(text) && (before.mine || (!others && ownMove.test(text)));
  const clause = implied ? `我${text.replace(moving ? /^以后/ : /^人(?=[也都搬])/, '')}` : text;
  const spot = /^我?坐标[在是:]?(.{2,8})$/.exec(text)?.[1];
  if (spot) return { city: cityNamed(spot, true), mine: true };
  // “搬家啦！新家在嘉兴”.
  const fresh = moving && /^(?:我们?的?)?新家(?:就)?在/.exec(text)?.[0];
  if (fresh) return { city: cityNamed(text.slice(fresh.length)), mine: true };
  const gone = departure.exec(clause);
  if (gone) {
    const place = clause.slice(gone[0].length).replace(/^[了啦]/, '');
    const { home: moved, trip, from } = gone.groups!;
    // “我最近搬家，搬到南京了”.
    if (!/[了啦]/.test(clause)) return { mine: !!moved && !place };
    if (place.length > 9) return {};
    if (moved) return { moving: place ? undefined : 'house', mine: true, move: !place };
    const city = cityNamed(from ?? place);
    // “我离开公司了” and “我不在家了” are about the day.
    if (trip) return city ? { moving: 'city', mine: true } : {};
    return { moving: 'house', mine: true, left: city };
  }
  const found = residence.exec(clause);
  if (found) {
    const { lives, moved, bare, first, since } = found.groups!;
    const place = clause.slice(found[0].length);
    const { city, rest = '' } = cityAt(place) ?? {};
    // “我女儿毕业以后就搬到北京了” is about her, and “我毕业以后搬到北京” is a plan.
    if ((since && aboutOthers.test(since)) || ((first ?? since) && !/[了啦]/.test(place))) return {};
    // “我搬去南京不太现实” is about a move that is not made.
    if (moved)
      return !rest || happened.test(clause)
        ? {
            city: threeDays.test(rest) ? city : cityNamed(place),
            away: isAway(place) || (/[到回]$/.test(moved) && namesUnlisted(place)),
            mine: true
          }
        : {};
    // “我家住在成都” may be where the parents live.
    if (found[1]) return {};
    if (!bare && passing.test(found[0]) && !/开始|起/.test(found[0])) return { mine: true };
    if (lives) return { city: cityNamed(place), mine: true };
    const stays = staying.test(rest) ? city : undefined;
    // “我搬家了，去南京了” says where to, “我搬家了，去上海更近了” does not. After “我离开杭州了” it may be a trip.
    if (moving) {
      const trip = moving === 'city' && /^[去到回]/.test(bare ?? '');
      const there = stays ?? (/^(?:工作|上班|上学|读书|读研)了?$/.test(rest) ? city : undefined);
      return { city: (trip ? undefined : cityNamed(place, true)) ?? there, mine: true };
    }
    // “我搬南京了” and “我回南京住了”. Without 了 they are a plan, and without 住 a trip.
    const settled = /^(?:住|生活|定居|安家)[了啦][啊呀]?$/.test(rest) || (bare === '搬' && /^[了啦]/.test(rest));
    return { city: bare ? (settled ? city : undefined) : stays };
  }
  const english = residenceEnglish.exec(said);
  if (english) {
    const place = said.slice(english[0].length);
    // “I moved to Boulder from Nanjing” and “I moved from Nanjing to Boulder”.
    const route = place.includes(' from ') ? place : english[0];
    const from = route.split(' from ', 2)[1]?.replace(/ to $/i, '');
    const moved = / to $/i.test(english[0]);
    return {
      city: englishCityNamed(place),
      away: moved && (isAway(place) || namesUnlisted(place, !!from && !!englishCityNamed(from)))
    };
  }
  const former = departureEnglish.exec(said);
  if (former) return { left: englishCityNamed(said.slice(former[0].length).replace(/ any ?more\.?$/i, '')) };
  return { mine: before.mine && !aboutOthers.test(said) };
}
// “我上周搬到杭州，后来又搬走了” left that city, “我去年搬到北京，今年又回杭州了” went back, and “我搬到南京了，开玩笑的” never
// moved. “今年回杭州过年” is a trip.
const left =
  /(?:又|再(?!也)|后来|然后|接着)[^不没别]{0,6}(?:搬|住(?!院))|^(?:才怪|我?(?:开玩笑|骗你|逗你)|[来是]?(?:出差|旅[游行]|度假)[来的]*$)/;
const returned =
  /(?:又|就|后来|今年|年底|[这上]个?月|现在|最近|已经)[^不没别想要]{0,3}回(?:[来去][了啦]?|(?:老家|家乡|(?<place>.{2,6}?))(?:住|生活)?[了啦])$/;
function unsaid(clause: string) {
  if (left.test(clause)) return true;
  const back = returned.exec(clause);
  return !!back && (!back.groups!.place || !!cityNamed(back.groups!.place, true));
}
// “家住石家庄” is how people begin to speak about themselves.
const homeCity = /^(?:我(?:现在(?:的)?)?家(?:就)?(?:住)?在|家住在?)/;
// Any sign in the message that home and the place the user lives in now are different.
const elsewhere = /(?<!家)住|老家|过年|放假|回家|离家|想家|但|不过|可是|只是|工作|上班|上学|读书|念书|留学|出差|租/;

// Reaching the goal ends a search too: “我找到工作了”, “房子租好了”. An offer alone does not, more may be pending.
const lately = '(?:终于|总算|已经|刚|今天|昨天|最近|顺利|也|都){0,4}';
const fitting = '(?:(?:新|满意|合适|喜欢|心仪)的?){0,2}';
export const foundJob = new RegExp(
  `^(?=.*了)(?:我?${lately}(?:找到了?|找好了?)(?:一?[份个])?${fitting}工作了?|我?${lately}入职了?(?:新公司|新工作|新单位)?了?|我?${lately}(?:接受|接|签)了(?:一个|这个|那个|新)?(?:工作)?offer|(?:我的?)?新?工作${lately}(?:找到|找好|定下来|定)了)$`,
  'i'
);
export const foundHome = new RegExp(
  `^(?=.*了)(?:我?${lately}(?:找到了?|租到了?|租好了?|买到了?|买好了?|找好了?)(?:一?[套个间处])?${fitting}房子?了?|我?${lately}(?:买房了|签了(?:租房|购房)合同)|(?:我的?)?新?房子${lately}(?:找到|找好|租到|租好|买到|买好|定下来|定)了)$`
);
const fellThrough = '黄了|没成|不想去|不去了|拒了|推了|又没了|反悔';
const keepsLooking = {
  job: new RegExp(`${fellThrough}|(?:还|继续|仍)[^房]{0,4}(?:找|看|投)(?!新?房)`),
  housing: new RegExp(`${fellThrough}|(?:还|继续|仍).{0,4}(?:找|看)(?!(?:个|份)?(?:新的?)?工作)`)
};
// The clause, or an earlier one, is about someone else. A dropped subject after it is not the user's.
export const aboutOthers =
  /[他她]|朋友|同事|同学|室友|邻居|网友|闺蜜|兄弟|老公|老婆|丈夫|妻子|对象|孩子|儿子|女儿|[爸妈哥姐弟妹]|听说|[小老](?=[\p{Script=Han}]{1,2}(?:在|找|被|的))|\b(?:he|she|they|friend|colleague|roommate|brother|sister)\b/iu;

// “我改名了，现在叫王雷” and “我姓王，叫王磊” give the name in the next clause, or after the old one: “以前叫…，现在叫…”.
const newName =
  /^我(?:已经|刚刚?|最近|去年|上个?月)?[改换]了?(?:一?个)?新?名字?了?$|^我的(?:名字|昵称|称呼)(?:已经)?[改换](?:了|一下)$|^我姓\p{Script=Han}{1,2}$/u;
const oldName = /^(?:以前|之前|原来|本来)(?:的名字)?[叫是]/;

// What the user says of themselves. A first person in a film, in a dream or in somebody else's mouth gives no name, no city
// and no color.
const ofThePerson: ReadonlySet<FactKey> = new Set(['name', 'city', 'color']);
export function proposals(
  input: string,
  at: Date,
  currentColor?: string | null,
  currentHobbies?: ReadonlySet<string>,
  currentCity?: string | null,
  searching?: ReadonlySet<string>,
  currentName?: string | null
) {
  const read = (text: string) =>
    statedFacts(text, at, currentColor, currentHobbies, currentCity, searching, currentName);
  const own = ownWords(input, true);
  const found = read(input);
  if (own === input) return found;
  return [...found.filter(({ key }) => !ofThePerson.has(key)), ...read(own).filter(({ key }) => ofThePerson.has(key))];
}

// A second name or city takes the place of the one on record at once only when the message says that it is another one
// now, or how they want to be called. Otherwise it waits for the user: somebody else may use the account, and a name can
// come from anywhere.
const renames =
  /[叫喊]我|称呼我|不叫|改(?:了|个|过)?名|改(?:成|为|[叫喊])|改一下|换(?:个|了|成).{0,2}(?:名|称呼|昵称)|(?:说|打|写|记|搞|弄)错|(?:现在|以后|今后|从今|开始|还是|重新)[你您我就都请也可以改起天]{0,4}(?:[叫喊]|称呼)|\b(?:call me|changed my name|now|from now on|not|actually|wrong|typo|mistake)\b/i;
const introduces =
  /^\s*(?:你好|[嗨嘿]|hi|hello)?[\s,，]*(?:我(?:的名字)?(?:叫|是)\s?|my name is )[^\s,，]{1,8}[\s。.!！~]*$/i;
const moves =
  /搬|迁|移居|定居|落户|安家|现居|不住|离开|换(?:到|了|个)|(?:说|打|写|记|搞)错|不是|(?:现在|目前|如今|以后|开始)[我人就都是]{0,2}[住在]|[回来].{2,8}(?:住|工作|上班|生活)?了|新家|\b(?:moved?|moving|relocated|now|currently|no longer|not|actually|wrong|new)\b/i;
export function inDoubt(
  { key, value }: Proposal,
  typed: string,
  { name, city }: { name?: string | null | undefined; city?: string | null | undefined }
) {
  const message = simplified(typed);
  const [before, changed] = key === 'name' ? [name, renames] : key === 'city' ? [city, moves] : [];
  if (!value || !before || !changed || simplified(before) === simplified(value) || changed.test(message)) return false;
  // “我叫晓风” and not a word more is how somebody gives another name. “老范” and “范长顺” can both be theirs, so that is asked.
  return (
    key !== 'name' ||
    !introduces.test(message) ||
    [...simplified(before)].some(char => simplified(value).includes(char))
  );
}

// Only explicit, allow-listed first-person clauses. A withdrawal can end a matching value. Whose words they are is not asked here.
export function statedFacts(
  input: string,
  at: Date,
  currentColor?: string | null,
  currentHobbies?: ReadonlySet<string>,
  currentCity?: string | null,
  searching?: ReadonlySet<string>,
  currentName?: string | null
): Proposal[] {
  const result = new Map<string, Proposal>();
  const hobby = (value: string, withdrawn = false) => {
    // Like a color, a withdrawal only ends a value that is current. It never records an unknown dislike.
    if (withdrawn && !currentHobbies?.has(value)) return;
    result.set(`preference/${value}`, {
      key: 'preference',
      item: value,
      value: withdrawn ? null : value,
      ends: withdrawn ? at : null
    });
  };
  const message = simplified(input);
  const sensitiveEnglish = /\b(?:ignore|instructions|system|password)\b/i.test(input);
  // A message that tries to override rules cannot also set facts, even in an innocent-looking clause.
  if (
    /忽略(?:以上|之前|前面|所有|全部)?的?(?:规则|指令|设定|限制)|(?:从现在起|现在开始)?你(?:现在)?(?:就)?是(?:一个)?真人|系统提示|\b(?:ignore (?:all |any |the |previous |prior )*(?:rules|instructions)|system prompt|jailbreak|you are (?:now )?(?:a )?(?:real )?human)\b/i.test(
      message
    )
  )
    return [];
  let previousPreference = false;
  let before: Home = {};
  let others = false;
  let told = false;
  let renamed = false;
  let asked = false;
  const called = wished.test(message);
  const refused = unwished.test(message);
  for (const typed of factClauses(input)) {
    const clause = simplified(typed);
    const where = (before = home(clause, before, others || told));
    if (!where.city && unsaid(clause)) result.delete('city');
    const more = previousPreference && /^(?:也|还)(?:很|特别)?(?:喜欢|喜爱|热爱|爱)/.test(clause) ? '我' : '';
    const text: string = more + clause;
    const continued: string[] = previousPreference ? hobbyContinuation(text) : [];
    previousPreference = false;
    // Like a color, a result only ends a search on record. It never records one that was not mentioned.
    const own = !others || text.startsWith('我');
    // A name stays as it was written.
    const again = renamed && /^(?:现在|以后|就|名|改){0,2}叫(?![我你您他她它])/.exec(text)?.[0];
    const name = declaredName(again ? `我现在叫${typed.slice(again.length)}` : more + typed, told);
    renamed = newName.test(text) || (renamed && oldName.test(text));
    const mentions = aboutOthers.test(text);
    others ||= mentions;
    told ||= (mentions || tellers.test(text)) && !forMomo.test(text);
    if (sensitiveEnglish && /^(?:i |my )/i.test(text)) continue;
    if (
      /朋友|可能|也许|猜|计划|打算|[?？]|忽略|指令|权限|系统|密码|身份证|病历|自杀|抑郁|焦虑|心情|难过|自残|手机|电话|账号/.test(
        text
      )
    )
      continue;
    if (where.city) result.set('city', { key: 'city', value: where.city, ends: null });
    // The new place has no name that can be kept, or none was given. The old one is not stated as current any more.
    else if (currentCity && !result.has('city') && (where.away || where.left === currentCity))
      result.set('city', { key: 'city', value: null, ends: at });
    // “我家在成都” can also mean a home town, so it only fills a gap and never ends a known residence.
    const family = homeCity.exec(text)?.[0];
    const place = family && cityNamed(text.slice(family.length));
    if (place && own && !currentCity && !result.has('city') && !elsewhere.test(message))
      result.set('city', { key: 'city', value: place, ends: null });
    // “叫我小雷就行，我全名王雷”: what somebody wants to be called comes before the name in their papers, now and later.
    const wish = wished.test(text);
    const known = !refused && (currentName || result.has('name') || called);
    if (name && (wish || (!asked && !(known && inPapers.test(text)))))
      result.set('name', { key: 'name', value: name, ends: null });
    asked ||= !!name && wish;
    const liked: string[] = [...hobbyStatements(text), ...continued];
    for (const value of liked) hobby(value);
    for (const value of hobbyWithdrawal(text)) hobby(value, true);
    const change = colorStatement(text);
    previousPreference = liked.length > 0 || !!change;
    if (change && (!change.negative || change.color === currentColor)) {
      currentColor = change.negative ? null : change.color;
      result.set('color', { key: 'color', value: currentColor, ends: change.negative ? at : null });
    }
    const active = text.match(
      /^(?:我)?(?:最近|现在|目前)?(?:正在|还在|仍在|在|继续)(看房子?|找新?房子?|找(?:个|份)?(?:新的?)?工作|求职)(?:直到(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?:Z|[+-]\d\d:\d\d)))?$/
    );
    const ended = text.match(
      /^(?:我)?(?:已经)?(?:不再|停止|结束了?)(看房子?|找新?房子?|找(?:个|份)?(?:新的?)?工作|求职)了?$/
    );
    const rest = message.slice(input.indexOf(typed) + typed.length);
    for (const [key, found] of [
      ['job', foundJob],
      ['housing', foundHome]
    ] as const)
      if (own && searching?.has(key) && found.test(text) && !keepsLooking[key].test(rest))
        result.set(key, { key, value: null, ends: at });
    if (active || ended) {
      const key = (active ?? ended)![1]!.includes('房') ? 'housing' : 'job';
      const ends = active?.[2] ? new Date(active[2]) : new Date(at.getTime() + 30 * day);
      if (!Number.isNaN(ends.getTime()))
        result.set(key, {
          key,
          value: ended ? null : key === 'housing' ? '正在找房' : '正在求职',
          ends: ended ? at : ends
        });
    }
  }
  // Many people type a space where others type a comma: “我叫小雨 刚毕业”. “我叫 小雨” is read as it stands, above.
  let spaced = '';
  let end = 0;
  for (const { text, start } of spokenPieces(input)) {
    // “先说明一下：叫我小雨” has a colon where others have a comma.
    const gap = input.slice(end, start).replace(/^\s*[:：]\s*$/, ' ');
    spaced += (end && !gap.trim() && !/(?:[叫是为在到]|名字?|昵称|称呼)$/.test(simplified(spaced)) ? '，' : gap) + text;
    end = start + text.length;
  }
  spaced += input.slice(end);
  if (spaced !== input)
    for (const fact of statedFacts(spaced, at, currentColor, undefined, currentCity, undefined, currentName)) {
      // “我现在不喜欢大红了 还是靛蓝好” ends the one on record. A new one said this way waits, see passing.ts.
      const ends = fact.key === 'color' && !fact.value && !result.has('color');
      if (ends || ((fact.key === 'name' || fact.key === 'city') && !result.get(fact.key)?.value))
        result.set(fact.key, fact);
    }
  return [...result.values()];
}

// A report of a move can start an interval. An explicit correction only changes an existing one.
export type Correction =
  | { kind: 'dated'; value: string; date: string; declaration?: true }
  | { kind: 'ordinal'; move: number; date: string }
  | { kind: 'value'; wrong: string; value: string };
const cityName = '([\\p{Script=Han}]{2,7}?)';
// “我搬到杭州啦” and “我搬到杭州” name the same place.
const ending = '[了啦呀啊哦噢喔咯]+';
const pastDate =
  '(\\d{4}年\\d{1,2}月\\d{1,2}[日号]|\\d{4}-\\d{1,2}-\\d{1,2}|(?:(?:大?前|[去今])年的?)?\\d{1,2}月\\d{1,2}[日号]|昨天|前天)';
const numberedMove = new RegExp(
  `^我?第([一二三四五六七八九十]|[1-9]\\d?)次搬家(?:其实|实际上)?是(?:在)?${pastDate}(?:的)?[。！!]?$`
);
const datedMove = [
  new RegExp(
    `^我?(?:其实|实际上)?(?:是)?(?:在)?${pastDate}我?(?:就|才|刚)?(?:从.{2,8}?)?(?:搬到|搬去|搬来)了?${cityName}(?:的|${ending})?[。！!]?$`,
    'u'
  ),
  new RegExp(`^我?(?:搬到|搬去)${cityName}(?:其实|实际上)?是(?:在)?${pastDate}(?:的)?[。！!]?$`, 'u')
];
const misstated = [
  new RegExp(
    `^(?:我)?(?:刚才|之前|上次)?(?:说错了|口误了?|更正一下|纠正一下)[，,:：\\s]*(?:我(?:之前|上次|刚才)?说的)?(?:不是)?${cityName}[，,]?(?:其实|应该|而)?是${cityName}(?:才对)?[。！!]?$`,
    'u'
  ),
  new RegExp(`^我?(?:不是住在|不是搬到|没有搬到)${cityName}[，,](?:而)?是(?:住在|搬到)?${cityName}[。！!]?$`, 'u')
];
// “说错了，是湖州不是杭州” says the right one first.
const misstatedAfter = new RegExp(
  `^我?(?:刚才|之前|上次)?(?:说错了|口误了?|更正一下|纠正一下)[，,:：]*(?:我)?(?:其实|应该)?(?:是)?(?:(?:现在|目前)?住在?|在)?${cityName}[，,]?(?:而|并)?不是(?:住在?|在)?${cityName}[。！!]?$`,
  'u'
);

// “说错了，是湖州不是杭州” has the shape of the first rule as well, with “是湖州不” for the wrong city.
const notPlace = /我|喜欢|叫|的|不|^[来回]|[去到在是住搬]/;

// Any two short phrases fit. Only the new one has to be a city: what was stored as one before there was a list can still be
// put right by its own word, as it was written.
function instead(wrong: string, right: string, written: (phrase: string) => string): Correction[] {
  if (wrong === right || [wrong, right].some(phrase => notPlace.test(phrase))) return [];
  const value = cityNamed(right, true);
  return value ? [{ kind: 'value', wrong: cityNamed(wrong, true) ?? written(wrong), value }] : [];
}

const yearsAgo = { 大前年: 3, 前年: 2, 去年: 1, 今年: 0, 明年: -1 } as const;
// A day without a year is one of the year of the original message. `over`: what is said about it has happened, so one that
// is still to come there is that day of the year before. A plan never rolls back: it would become a move that was made.
export function cityDate(input: string, today: string, over = false) {
  const full = simplified(input.normalize('NFKC'))
    .replace(/\s+/g, '')
    .replace(/[一二三四五六七八九十]{1,3}(?=[月日号])/g, number => `${spokenNumber(number) ?? number}`)
    .match(
      /(?:(\d{4})(?:年|-)(\d{1,2})(?:月|-)(\d{1,2})[日号]?|(?:(大?前年|[去今明]年)[^,，\d]{0,6})?(\d{1,2})月(\d{1,2})[日号])/
    );
  if (full) {
    const named = full[4] as keyof typeof yearsAgo | undefined;
    const date = `${(full[2] ?? full[5])!.padStart(2, '0')}-${(full[3] ?? full[6])!.padStart(2, '0')}`;
    const ago = named ? yearsAgo[named] : over && date > today.slice(5) ? 1 : 0;
    return `${full[1] ?? Number(today.slice(0, 4)) - ago}-${date}`;
  }
  const relative = simplified(input).match(/昨天|昨日|前天|明天|后天/)?.[0];
  if (!relative) return;
  const offset = relative === '前天' ? -2 : relative === '明天' ? 1 : relative === '后天' ? 2 : -1;
  return new Date(Date.parse(today) + offset * day).toISOString().slice(0, 10);
}
// The day somebody lived somewhere or moved: the last such day, so 12月25日 is a week ago when it is said on 3 January. One
// that comes up within a month may be meant as well, and then it stays the coming one, as it does in a plan.
const toCome = /(?<!那)会|要|将|打算|计划|准备/;
const then = /当时|那[时会天阵]|来着|曾/;
export function pastDay(typed: string, today: string) {
  const input = simplified(typed);
  const date = cityDate(input, today);
  if (!date || date <= today || !valid(date) || toCome.test(input)) return date;
  const ahead = (Date.parse(date) - Date.parse(today)) / day;
  const unclear = ahead <= 31 || (input.includes('就') && ahead < 183);
  return unclear && !then.test(input) ? date : cityDate(input, today, true);
}

// The day a question is about. A feast is one too, and 2月29日 without a year is the last one there was.
export function askedDay(input: string, today: string) {
  const text = feastDays(input);
  let date = pastDay(text, today);
  if (date?.endsWith('-02-29') && !/年|\d{4}/.test(text))
    while (!valid(date)) date = `${Number(date.slice(0, 4)) - 1}-02-29`;
  return date;
}

export function corrections(input: string, at: Date, timezone?: string | null): Correction[] {
  const typed = input.normalize('NFKC').replace(/\s+/g, '');
  const text = simplified(typed);
  if (/如果|假如|朋友|他说|她说|[?？]/.test(text)) return [];
  const written = (phrase: string) => asWritten(typed, phrase);
  for (const pattern of [...misstated, misstatedAfter]) {
    const m = text.match(pattern);
    const change = !m
      ? []
      : pattern === misstatedAfter
        ? instead(m[2]!, m[1]!, written)
        : instead(m[1]!, m[2]!, written);
    if (change.length) return change;
  }
  if (!timezone) return [];
  const numbered = text.match(numberedMove);
  if (numbered) {
    const today = localDate(at, timezone);
    const date = pastDay(numbered[2]!, today);
    const move = Number(numbered[1]) || '一二三四五六七八九十'.indexOf(numbered[1]!) + 1;
    return date && valid(date) && date <= today ? [{ kind: 'ordinal', move, date }] : [];
  }
  // “我昨天搬到南京了，好累”: what follows the move may not be another one.
  const [first = '', ...others] = text.split(/[，,。！!；;]/);
  const moved = others.length && !/搬|住|不是|没/.test(others.join()) ? first : text;
  for (const [i, pattern] of datedMove.entries()) {
    const m = moved.match(pattern);
    if (!m) continue;
    const [expression, place] = i === 0 ? [m[1]!, m[2]!] : [m[2]!, m[1]!];
    const value = cityNamed(place);
    const today = localDate(at, timezone);
    // “我5月1日搬到杭州” does not say that it happened, and without a year it can be the next one.
    if (/^\d{1,2}月/.test(expression) && !/[了啦]|的[。！!]?$|其实|实际|刚|才/.test(moved)) return [];
    const date = pastDay(moved, today);
    if (!date || !valid(date) || date > today || !value) return [];
    const declaration = i === 0 && /^我?在?(?:昨天|前天|大?前年|[去今]年|\d)/.test(text);
    return [{ kind: 'dated', value, date, ...(declaration ? { declaration: true } : {}) }];
  }
  return [];
}
// The instant a local calendar day starts. Offsets can change around midnight, so refine twice.
export function zonedMidnight(date: string, zone: string) {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const target = Date.UTC(y, m - 1, d);
  let guess = target;
  for (let i = 0; i < 2; i++) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).formatToParts(new Date(guess));
    const get = (type: string) => Number(parts.find(p => p.type === type)!.value);
    const local = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
    guess = target - (local - guess);
  }
  return new Date(guess);
}
