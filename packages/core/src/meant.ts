// MOMO-US-115: “她不吃香菜 记一下”. Read again in a month, nobody knows who she was. When exactly one person, pet or shop is named
// in the same message or the one before, the note says who in brackets. The words of the user stay as they are.
import { simplified } from './language.js';

const her =
  '妈妈?|婆婆|丈母娘|岳母|奶奶|外婆|姥姥|姐姐?|妹妹?|嫂子|弟媳妇?|闺女|女儿|孙女|外孙女|老婆|媳妇儿?|女朋友|女友|前女友|闺蜜|小姑子|大姑子|小姨子|大姨子|姑姑|姑妈|姨妈|小姨|舅妈|婶婶|伯母';
const him =
  '爸爸?|公公|岳父|老丈人|爷爷|外公|姥爷|哥哥?|弟弟?|姐夫|妹夫|儿子|孙子|外孙|老公|男朋友|男友|前男友|兄弟|小舅子|大舅子|大伯子|小叔子|叔叔|舅舅|姑父|姨父|伯父';
const other =
  '室友|舍友|同事|同学|同桌|朋友|老板|领导|组长|经理|房东|邻居|师傅|徒弟|导师|教练|老师|客户|对象|前任|孩子|发小';
// Somebody of the user's own. “我最怕老师” names nobody.
const whose = '(?:(?:我们?家?|俺们?家?|咱们?家?)的?|(?<=(?:^|[和跟给约请陪帮找,，。！!\\s])))';
const surname =
  '[王李张刘陈杨赵黄周吴徐孙胡朱高林何郭马罗梁宋郑谢韩唐冯董萧程曹袁邓许傅沈曾彭吕苏卢蒋蔡贾丁魏薛叶阎余潘杜夏钟汪田任姜范方石姚谭廖邹熊金陆郝孔白崔康毛邱秦江史顾侯邵孟龙万段雷钱汤尹黎易常武乔贺赖龚文覃滕佟柴]';
const people: [RegExp, 'her' | 'him' | 'any'][] = [
  [new RegExp(`${whose}(?:大|二|三|小|老|表|堂)?(?:${her})(?!们|的)`, 'g'), 'her'],
  [new RegExp(`${whose}(?:大|二|三|小|老|表|堂)?(?:${him})(?!们|的|妹|媳)`, 'g'), 'him'],
  [new RegExp(`${whose}(?:大|小|老|新|男|女)?(?:${other})(?!们|的|圈|娘)`, 'g'), 'any'],
  [
    new RegExp(
      `${surname}(?:总(?![是共算之觉得])|工(?![作资厂])|哥|姐|叔|姨|老师|师傅|阿姨|主任|经理|医生|老板|教练)`,
      'g'
    ),
    'any'
  ],
  [new RegExp(`(?<![大年苍古多])[小老]${surname}(?![的]?(?:时候|家|板|师|公|婆|头|乡|是这|是那))`, 'g'), 'any']
];
const pets =
  /(?:我们?家?|俺家?|咱家?)的?(?:小|大|胖|老)?(?:猫咪?|狗狗?|兔子?|仓鼠|鹦鹉|乌龟|金鱼)(?!粮|砂|窝|罐|条|咖|爬架)/g;
const shops =
  /(?:去了?|在|到|逛了?|路过|吃了?|叫)(?:一家|那家|这家)?((?:(?!去|在|到|的|了|家|吃|叫|我|你|他|她|买)\p{Script=Han}){1,8}?(?:店|馆|铺子?|餐厅|坊|超市|食堂|面包房))(?!员|长|主|里的|老板)/gu;

// “我妈说她周五来”: whoever tells it may mean anybody.
const tells = /^(?:就|又|还|刚|也|跟我|和我|对我|昨天|今天)*(?:说|讲|问|告诉|提到|听说|觉得|以为)/;
const pronoun = /(?<![其吉])(?:[他她它](?!们|人(?!家))|这家(?:店|馆子|铺子)?)(?!说的那)/;
const named = (text: string, read: string, known: readonly Known[]) => {
  const found: { name: string; at: number; of: 'her' | 'him' | 'any' | 'it' | 'shop' }[] = [];
  const add = (name: string, at: number, of: (typeof found)[number]['of']) => {
    if (!found.some(f => at >= f.at && at < f.at + f.name.length)) found.push({ name, at, of });
  };
  for (const { name, aliases, relation } of known)
    for (const label of [name, ...aliases]) {
      const at = label && [...label].length > 1 ? read.indexOf(simplified(label)) : -1;
      if (at >= 0) add(text.slice(at, at + label!.length), at, relation === 'pet' ? 'it' : 'any');
    }
  for (const [kind, of] of people)
    for (const { 0: name, index } of read.matchAll(kind)) add(text.slice(index, index + name.length), index, of);
  for (const { 0: name, index } of read.matchAll(pets)) add(text.slice(index, index + name.length), index, 'it');
  for (const match of read.matchAll(shops)) {
    const at = match.index + match[0].length - match[1]!.length;
    add(text.slice(at, at + match[1]!.length), at, 'shop');
  }
  return found;
};
type Known = { name: string | null; aliases: readonly string[]; relation: string };

// `messages`: the one it was said in, then the one before. The first that names anybody who fits decides.
export function withName(text: string, messages: readonly string[], known: readonly Known[] = []) {
  const read = simplified(text);
  const who = pronoun.exec(read);
  if (!who) return text;
  const fits = (of: string) =>
    who[0].startsWith('这家')
      ? of === 'shop'
      : who[0] === '它'
        ? of === 'it'
        : of === 'any' || of === (who[0] === '她' ? 'her' : 'him');
  // “我小姑子来了 她不吃香菜” says it already.
  if (named(text, read, known).some(({ of, at }) => at < who.index && fits(of))) return text;
  for (const message of messages) {
    if (message.length > 500) return text;
    const all = named(message, simplified(message), known).filter(({ of }) => fits(of));
    if (!all.length) continue;
    const names = new Set(all.map(({ name }) => name));
    if (names.size > 1 || all.some(({ name, at }) => tells.test(simplified(message.slice(at + name.length)))))
      return text;
    const end = who.index + who[0].length;
    return `${text.slice(0, end)}（${[...names][0]}）${text.slice(end)}`;
  }
  return text;
}
