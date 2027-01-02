import { simplified } from './language.js';
import { spokenPieces, type Piece } from './pieces.js';
import { relationWords } from './relations.js';

// Whose words these are. In “在看电影 男主说 我叫陈默 我住在洛阳” the first person is a character in a film, and after “他说” it
// is somebody else. What the user says of themselves is read from the rest of the message only.
const character =
  /[男女](?:主(?![管持播任])|[一二]号|配(?!合))|主角|主人公|(?:小说|剧本|课文|话本)[^,，。]{0,4}[章回集节幕课]|反派|台词|歌词|旁白|npc|角色|人设|扮演|cosplay/i;
const story = new RegExp(
  `${character.source}|[剧片书歌梦戏]里|(?:电影|电视剧|小说|故事|游戏|动画|动漫|漫画|综艺|节目|话剧|剧本)[里中]|剧本杀|梦[见到]|做了?个?梦|笑话|段子|[讲编写]个?[^,，。]{0,6}故事`,
  'i'
);
// “我是配音演员 天天念台词” and “平时写段子” tell what somebody does, and no story begins there.
const habit =
  /天天|每天|平时|平常|经常|常常|总是|老是|老做|一直|喜欢|爱[看写讲听玩]|(?:是|当|做)[^,，。]{0,6}(?:演员|作家|编剧|作者|写手|主播|编辑)/;
// “我叫陈默 男主每次都这么说” and “我搬到洛阳了 梦里的” are about what stands before.
const pointsBack =
  /[这那][么样句]|[梦剧片书歌戏说影]里(?:[说唱写念]?的(?:名字|人|角色|我|事)?)?[啊呀哈啦]?$|(?:每次|老是|总|都|也|就|开头|一直)[^,，。]{0,4}(?:说|讲|唱|念|喊)|的(?:台词|歌词|人设|角色)/;

// The word goes to somebody else: “我同事跟我说”, “一上车就说”, “纸条上写着”, “课文第一句”, “面试的那个 自我介绍”.
const handsOver =
  /(?:说|讲|喊|嚷|唱|吼|念|写|留言)(?:道|着|的是?|是|了|了?[^,，。]{0,3}[句遍次声])?$|(?:刷|刻|印|贴|发|回)(?:着|的是|了?一?句)$|(?:第一|头一|最后一)[句行段](?:话|是|就是)*$|(?:开头|开场白?|标题|签名|简介)(?:就?是|写着?)?$|自我介绍$|(?:教|骂|训|吼|叮嘱|嘱咐|吩咐|告诫)了?(?:我|我们|大家)?$|就一句话?$|学[^,，。]{0,4}说话$/;
// Their own: “我跟他说”, “说真的”, “总的来说”. What follows “听说”, “别说” and “我写” is nobody's first person either.
const ownSaying = new RegExp(
  `^[就是那]?我(?!们?(?:家|的|这|那)?(?:${relationWords}|[爸妈]))(?:(?![听看刷读见碰遇]|有个)[^他她它]){0,8}$|^你|^(?:刚|已经|就|也)?[跟和对给](?!我[说讲])[^,，。]{1,8}[说讲]了$|(?:^|[跟和对给]你|实话|总的来|一般来|[这那][么样]|怎么|听|别|再|不用|忘[了记]?|没|刚才?|之前|顺便|想|要|先|简单|坦白|老实|直接|认真|短|小声|悄悄|比如|换句话|按理|照理|可以|应该|难|好|提前|多)(?:说|讲|喊)(?:了|一?[声下句])?$`
);
// The same of one piece, for who asks: “教练喊了一百遍 记住 腰要直”.
export const givesWord = (said: string) => handsOver.test(said) && !ownSaying.test(said);
const introduces =
  /^(?:我|先|来|那|再|重新|正式|简单|做个?|你好){0,4}自我介绍$|[写改想编念练听][个份段篇一]{0,2}自我介绍$/;
// “帮我写个段子 我叫王宁” and “帮我同事写个介绍 我叫王宁”: what follows is for the text. What Momo writes about the user is theirs.
const toWrite = new RegExp(
  `[写编拟](?![了过完着]).{0,8}(?:小说|剧本|段子|台词|歌词|对白|独白|同人)(?!的$)|[帮给替][我俺]?的?(?:${relationWords}|[爸妈他她]|人家|别人|孩子).{0,3}[写编拟](?![了过完着译])`
);
export const jokes =
  /(?<![不没别])(?:开个?玩笑|骗你|逗你)|说着玩|才怪|瞎编|胡诌|假的|愚人节|\b(?:(?:just )?kidding|jk|april fools?)\b/i;
// “骗你的 我叫奥特曼”: a piece that says nothing else is about the message itself.
const onlyJoking =
  /^(?:我|哈|就|是|跟你|才){0,9}(?:开个?玩笑|骗你|逗你|说着玩|逗你玩|骗你玩)(?:的|啦|呢|呀|哈|了|哒){0,4}$|^(?:just )?kidding$|^jk$/i;
// From here on they speak to Momo again.
const again = /^(?:对了|话说|说回我|说到我|言归正传|说正经的?|不说[这那他她它]|btw\b|by the way\b)/i;
// Somebody else has come up, or something with words on it: the next “我叫…” may be theirs, however it was typed.
const somebody = new RegExp(
  `[他她它]|${relationWords}|[爸妈]|[客商路男女病证候]人|[乘顾访旅]客|客户|司机|博主|up主|主播|小伙|小孩|师傅|服务员|快递员|外卖员|记者|面试|老[外头乡]|大[爷妈叔姐哥]|先生|女士|隔壁|新来|相亲`
);
const inWriting =
  /纸条|[本这那封]信|课文|作文|日记|帖子?|朋友圈|弹幕|评论|群里|视频|广播|新闻|报纸|海报|招牌|牌子|简历/;
const meets = /听[到见了]|看[到见了完过]|刷[到了]|读[到了完]|见到|[碰遇][到见上]|收到|捡到|面试了|采访|接[到了]|载了/;
const fromMe = new RegExp(`^(?:我|俺|本人|咱)(?!们?(?:家|的|这|那)?(?:${relationWords}|[爸妈]))`);
// “我朋友搬到北京 我还在上海”: with 我 in it the piece is the user's, whoever it tells of. So is what “她叫李雷” is set against.
const compared = /^[^,，。]{1,6}(?:叫|姓|住|搬|喜欢|爱)/;
const greets = /[你您早]好|[老师家]好[啊呀]?$/;
const mayBeTheirs = (said: string) =>
  inWriting.test(said) ||
  (fromMe.test(said)
    ? meets.test(said)
    : !/[我俺]/.test(said) && somebody.test(said) && !compared.test(said) && !greets.test(said));
const notThem = /^(?:也|可)?不是[我俺]$|^[我俺]不(?:行|是|一样)$/;

// `own`: the user's, for certain. `unsure`: likely theirs, so it waits for their word. `theirs`: somebody else's.
export type Voice = 'own' | 'unsure' | 'theirs';
export function voicesIn(text: string): (Piece & { voice: Voice })[] {
  const pieces = spokenPieces(text);
  const found: (Piece & { voice: Voice })[] = [];
  let voice: Voice = 'own';
  // A film or a dream goes on to the end of the sentence. What is said after that may be either.
  let telling = false;
  for (const [i, piece] of pieces.entries()) {
    const { text: said, start } = piece;
    const last = pieces[i - 1];
    if (again.test(said)) [voice, telling] = ['own', false];
    else if (telling && last && /[。.!！?？\n]/.test(text.slice(last.start + last.text.length, start)))
      [voice, telling] = ['unsure', false];
    const tale = story.test(said) && !habit.test(said);
    found.push({ ...piece, voice: tale || toWrite.test(said) ? 'theirs' : voice });
    if (tale && pointsBack.test(said)) for (const one of found) one.voice = 'theirs';
    else if (character.test(said)) for (const one of found) if (one.voice === 'own') one.voice = 'unsure';
    // Words in quotation marks end where the marks do, and `factClauses` leaves them out.
    const quoted = /^[\s:：,，]{0,3}[“"「『‘]/.test(text.slice(start + said.length, start + said.length + 4));
    const handed = introduces.test(said) ? voice === 'unsure' : givesWord(said) && !quoted;
    if (handed || toWrite.test(said)) [voice, telling] = ['theirs', false];
    else if (tale) [voice, telling] = ['theirs', true];
    else if (voice === 'unsure' && notThem.test(said)) voice = 'own';
    else if (voice === 'own' && !quoted && (story.test(said) || mayBeTheirs(said))) voice = 'unsure';
  }
  return found;
}

// What the user says themselves. `sure` leaves out what may be somebody else's: for what is saved without asking.
export function ownWords(typed: string, sure = false) {
  const text = typed.normalize('NFKC');
  const pieces = voicesIn(simplified(text));
  if (sure && pieces.some(({ text: said }) => onlyJoking.test(said))) return '';
  const kept = pieces.map(({ voice }) => voice === 'own' || (!sure && voice === 'unsure'));
  if (kept.every(Boolean)) return typed;
  const from = (i: number) => (i ? pieces[i]!.start : 0);
  return pieces
    .flatMap((_, i) => {
      if (!kept[i] || kept[i - 1]) return [];
      const end = kept.indexOf(false, i);
      return text.slice(from(i), end < 0 ? text.length : from(end));
    })
    .join('\n')
    .trim();
}
