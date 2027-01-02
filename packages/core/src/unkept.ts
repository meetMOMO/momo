// MOMO-US-115: “这个你别记”, “你听听就行”. What was just said is not to be kept. Nobody asked to have anything deleted, so
// nobody hears where that is done. Pure functions: nothing is read or stored.
import { withoutForgetting } from './forget.js';
import { asYouAndMe, simplified, type ReplyLanguage } from './language.js';
import { spokenPieces } from './pieces.js';
import { skip, words } from './steps.js';
import { withoutClaims } from './unsaved.js';

const no =
  /别|甭|莫|不要|不用|不必|不需要|无需|没必要|不许|不准|唔好|唔使|(?:不是|没有?|谁)(?=[让叫要][你您])|不(?:想|希望|愿意)(?=[让叫要]?[你您])/g;
const isHelper = words(
  '(?:[让叫要]?[你您]|[给帮替][我咱俺]|[给帮]|也|都|就|真的?|特意|特地|专门|[往在](?:心|脑子|本子|小本本|记忆|里)(?:里|上)?(?:[面头])?)'
);
// “别记仇”, “别记错了”, “不用记账” and “不记得” are something else.
const isRecord = words(
  '(?:记(?:录|住|下|着|上|进)?(?![仇恨挂错账帐性忆忘混岔反漏成者得])|保存|存(?![在钱款])|留(?![言学意神心]))'
);
const isEnd = words(
  '(?:[在到进往](?:你|您|本子|小本本|心|脑子|记忆)(?:[那这]?[儿里边]|上)?|底|档|着|住|录|[下进上]?[来去]|下|[我咱俺](?:们)?(?:刚[才刚]?)?(?:[说讲提]的?)?(?=[这那些个话事]|$)|[这那]|[些个条段句件]|事儿?|话|它|了|[啊呀哈呗吧哦噢喔嘛啦咯呐呢哟的]|h+|谢谢|[就也]?[行好]|(?:我?就)?(?:是?[他她]|随口|随便|说说|说完|说过|念叨|唠叨|发牢骚|吐槽).*|\\s)'
);
// Numbers, a matter or what was just said: “数字别存啊”. “剩菜别留着” and “这钱别存了” are about other things.
const said =
  /(?:^|说的(?:是)?|说是|[这那刚上前][^,]{0,8}(?:[个段条句]|事儿?|话|些)|数字?|信息|事儿?|话|号码?)(?:就|也|可|先|千万|都|还是)*$/;
const toMomo = /(?:你|您|momo)(?:就|也|可|先|千万|都|还是)*$/i;
// “老师说这段不用记”, “他让我别记”, “我不用记”, “单词不用记”.
const notMomo =
  /[他她它们妈爸爷奶哥姐弟妹友师板导学生人员医](?:[^,你您]{0,4})(?:说|讲|让|叫|告诉|提醒|嘱咐|写着)|[让叫][我咱]|如果|要是|假如|以为|后悔|早知道|单词|公式|课文|考试|笔记|(?:我|自己)(?:都|也|就|其实|根本|真的?)*$/;
// “你听听就行”, “听过就算了”. “你听着就行” asks to be listened to, and says nothing of keeping.
const onlyHear =
  /^(?:我[说讲])?(?:这[个事话]儿?|这些)?(?:你|您)?(?:就|先|只|也|随便)*(?:听听|听一听)(?:而已|(?:就|也就)?(?:行|好|得了|算|成|可以|完|罢))[^我]{0,4}$|^(?:你|您)?听过就(?:行|好|算|忘|完)[^我]{0,3}$/;
const before = /刚才|刚刚|刚[说讲提那]|方才|上面|前面|上一?[条句个段]|之前[说讲提那]/;
const points =
  /^(?:那|我|对了|话说|哎|诶|啊|momo|你|您|就|也|可|先|千万|都|还是|我说的?是?|[这那](?:[个些条段句]|件?事儿?|话)?|它|,|\s)*$/i;
// “俺妹夫的事你别记”: a matter that came up before, and not “我昨天哭了你别记”, which tells it here.
const names = /(?:的|[这那](?:[个些条段句]|件)?)(?:事情?|事儿|话|数字?|号码?)?(?:就|也|可|先|千万|都|还是|你|您)*$/;
const ownWords = /[了过着][^,]{0,20}[\s,][这那]个?(?:就|也|可|先|千万|都|还是|你|您)*$/;
// “东门在施工 那个你别记了”: what it need not keep any longer is named just before.
const noLonger = /^那[个条句件]?.{0,8}[记存留]\S{0,2}了[吧啊呀哈嘛]?$/;
// Nothing of its own: a reply to “这个你别记啊” has nothing else to go by than the message before it.
const nothingElse =
  /^(?:算了|不[说提聊]了|好[了的吧]?|行[了吧]?|嗯+|啊+|哎+|唉|那个|对了|momo|哈+|h+|谢谢你?|ok|不用了?|没事|不是|反正|话说|我?就?是?(?:随口|随便|顺嘴)(?:一)?[说讲提][^我]{0,4}|我?就?是?[说讲][着说]玩?(?:而已|的)?|瞎说的?|(?:你|就)*当[我你]?没(?:听见|听到|听过|说过?)[^我]{0,3}|发个?牢骚|吐个?槽)$/i;

// `before`: it is, or is also, about the message before this one. `rest`: what else the message says, as it was written.
// `old`: words that may name something kept earlier.
export type NotToKeep = { before: boolean; rest: string; old?: string };
export function notToKeep(input: string): NotToKeep | undefined {
  if (input.length > 2000) return;
  // Whoever says 恁 and 俺 says 白 for 别: “这个恁白记”.
  const said = simplified(input);
  const text = asYouAndMe(/[恁俺]/.test(said) ? said.replace(/白(?=(?:往外)?[记存留讲说问提])/g, '别') : said);
  let asked = false;
  let earlier = false;
  let told = false;
  let old: string | undefined;
  const rest: string[] = [];
  const pieces = spokenPieces(text);
  for (const [i, piece] of pieces.entries()) {
    const object = onlyHear.test(piece.text) ? '' : objectOf(piece.text);
    if (object === undefined) {
      if (!nothingElse.test(piece.text)) rest.push(input.slice(piece.start, piece.start + piece.text.length));
      continue;
    }
    asked = true;
    if (noLonger.test(piece.text)) old = pieces[i - 1]?.text;
    // “她把密码都跟我讲了 这个你别记”: what 这个 points at stands in front of it, here.
    const here = ownWords.test(object);
    told ||= here || (!points.test(object) && !names.test(object));
    // “我是问你 不是让你记” as well: what was kept is what the message before it said.
    earlier ||=
      before.test(object) ||
      (!i && !here && /[这那它的]/.test(object) && (points.test(object) || names.test(object))) ||
      /(?:不是|没有?|谁)[让叫要][你您]/.test(piece.text);
  }
  return asked
    ? { before: earlier || (!rest.length && !told), rest: rest.join('，'), ...(old ? { old } : {}) }
    : undefined;
}
// What stands before the asking, or nothing when the piece does not ask.
function objectOf(text: string) {
  for (const found of text.matchAll(no)) {
    const at = skip(text, found.index + found[0].length, isHelper);
    isRecord.lastIndex = at;
    const verb = isRecord.exec(text)?.[0];
    if (!verb || skip(text, isRecord.lastIndex, isEnd) < text.length) continue;
    const object = text.slice(0, found.index);
    const you = toMomo.test(object) || /[你您]/.test(text.slice(found.index, at));
    // “你别留啊” may be about leaving somebody, and “这数你别留啊” is not. “剩菜别留着” is about leftovers.
    const named = /[这那数]/.test(object);
    const kept = text.slice(isRecord.lastIndex);
    if (/^留/.test(verb) && !/^[底档记]/.test(kept) && !named && !(you && kept.startsWith('着'))) continue;
    if (!you && (notMomo.test(object) || (!verb.startsWith('记') && !said.test(object)))) continue;
    if (/[让叫][你您]$/.test(object)) continue;
    // “能不能别记我说的话” asks how to turn it off, and that has its own answer.
    if (/能不能|可不可以|能否|是否可以/.test(object) && /我/.test(kept) && !/[这那刚上]/.test(text)) continue;
    return object;
  }
}

// “这个你别记啊”. Nothing of it is kept and nobody asked to have anything deleted, so a good reply stands as it is. What says that
// it was noted, or that something was deleted, goes.
export function withoutKeeping(language: ReplyLanguage, draft: string) {
  if (!draft.trim()) return draft;
  const left = withoutForgetting(language, draft, false, true);
  const gone = left !== draft && !draft.includes(left);
  const kept = gone ? '' : withoutClaims(left);
  return kept || (language === 'en' ? 'All right, I won’t keep that.' : '好，这个我不记。');
}
