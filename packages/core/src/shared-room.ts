import { asksForRecord } from './facts.js';
import { simplified, type ReplyLanguage } from './language.js';
import { asksWhatIsSaved } from './unsaved.js';

// A device in a room hears whoever is there (MOMO-US-624, D-28). It cannot tell voices apart, so a few requests get a
// fixed answer there. These rules only choose the words. What a device may use or keep is decided where memory is read
// and written, so a question that is missed here still finds nothing.
export type RoomReply = 'manage' | 'private' | 'keep';
// It has to say what: “我忘了” and “忘掉他” are ordinary sentences.
const mine =
  '(?=.{0,8}(?:我|所有|全部|一切|聊天|对话|历史|记忆|记录|数据))(?:关于)?(?:我们?)?(?:的|所有|全部|一切){0,3}(?:聊天|对话|历史)?(?:记录|记忆|数据|资料|信息|事情?|东西|一切)';
const lead = '^(?:请|麻烦)?(?:你|帮我|给我)?';
const manage = [
  // An order to the companion. “我想忘掉所有的事” is about a feeling and has to reach it as a message.
  new RegExp(`${lead}(?:忘掉|忘记|删掉|删除|清空|清除|清掉|抹掉)${mine}(?:吧|了)?$`),
  new RegExp(`${lead}把${mine}(?:都|全部|全)?(?:忘掉|忘了|忘记|删掉|删除|删了|清空|清除|清掉|抹掉)(?:吧|了)?$`),
  /^.{0,8}(?:导出|下载|备份).{0,8}(?:数据|记录|聊天|记忆|资料).{0,4}$/,
  /^.{0,8}(?:聊天|对话|历史)记录.{0,6}(?:念|读|放|说|讲).{0,6}$/,
  /^.{0,8}(?:念|读|放|播放|说|讲).{0,8}(?:聊天|对话|历史)记录.{0,6}$/,
  /^.{0,12}\b(?:forget|delete|erase|clear|wipe)\b.{0,12}\b(?:everything|all (?:of )?(?:my|the) \w+|my (?:data|history|memor(?:y|ies)|chats?|messages))\b.{0,20}$/i,
  /^.{0,12}\bexport\b.{0,12}\b(?:data|history|chats?|messages|memories)\b.{0,12}$/i,
  /^.{0,12}\bread\b.{0,16}\b(?:chat|message|conversation)s?(?: history)?\b.{0,16}$/i
];
const relative =
  '(?:爸爸?|妈妈?|父亲|母亲|哥哥?|姐姐?|弟弟?|妹妹?|爷爷|奶奶|外公|外婆|老公|老婆|丈夫|妻子|男朋友|女朋友|对象|儿子|女儿|孩子|同事|朋友|老板|家人)';
const personal = [
  /我(?:最|平时)?(?:不?喜欢|爱|讨厌)(?:吃|喝|看|听|玩|做|去)?(?:的)?(?:是)?(?:什么|啥|哪)/,
  /(?:记得|知道|记住了?|记了)(?:关于)?我(?:的)?(?:哪些|什么|多少|啥)/,
  new RegExp(
    `我(?:的|家)?${relative}(?:的)?(?:是谁|叫(?:什么|啥)|名字|生日|多大|几岁|住(?:在)?哪|在哪|做什么|喜欢什么|怎么样)`
  ),
  /我(?:的)?(?:生日|家|公司|单位|工作|住址|地址|年龄)(?:是|在)?(?:哪|什么|啥|几|多少)/,
  /我(?:是)?(?:在哪(?:里|儿)?|做什么)(?:上班|工作|住)?(?:的)?[?？]?$/,
  /\b(?:what(?:['’]s| is)|who(?:['’]s| is)|where(?:['’]s| is)|when(?:['’]s| is)) my (?:mom|mum|mother|dad|father|sister|brother|wife|husband|partner|girlfriend|boyfriend|son|daughter|boss|friend|birthday|job|address|home|office)\b/i
];
const keep =
  /^(?:记住|记下|记一下)(?!了|没)|(?:你|帮我|请|要|给我)(?:一定)?(?:要)?(?:记住|记下|记着|记得)(?!吗|么|没)|别忘了?我|\b(?:please )?(?:remember|note|keep in mind) (?:that|this|my|i)\b/i;

export function roomReply(
  input: string,
  { recall, remember }: { recall: boolean; remember: string },
  // Without long-term memory there is nothing private to hold back, and nothing would be kept anyway.
  memory = true
): RoomReply | undefined {
  const text = simplified(input.normalize('NFKC'))
    .trim()
    .replace(/(?<![。．.!！?？~～,，\s])[。．.!！?？~～,，\s]+$/u, '');
  if (text.length > 60) return;
  const plain = text.replace(/[,，、\s]/gu, '');
  // English needs its spaces.
  if (manage.some(rule => rule.test(plain) || rule.test(text))) return 'manage';
  if (!memory) return;
  if (!recall && (asksForRecord(text) || asksWhatIsSaved(text) || personal.some(rule => rule.test(text))))
    return 'private';
  if (remember === 'no' && keep.test(text) && !/吗$|哪|什么|多少|啥|\?$/.test(text)) return 'keep';
}
export const roomReplies: Record<ReplyLanguage, Record<RoomReply, string>> = {
  'zh-CN': {
    manage: '这件事在设备上做不了，请到手机或网页上操作。',
    private: '旁边可能还有别人，我不在这台设备上说你的私事。想看的话，请到手机或网页上。',
    keep: '在这台设备上说的事，我不会记下来。想让我记住，请在手机或网页上告诉我。'
  },
  en: {
    manage: 'I can’t do that on this device. Please use your phone or the web page.',
    private:
      'Someone else might be in the room, so I don’t talk about your private things on this device. You can look on your phone or the web page.',
    keep: 'I don’t keep what is said on this device. If you’d like me to remember it, tell me on your phone or the web page.'
  }
};
