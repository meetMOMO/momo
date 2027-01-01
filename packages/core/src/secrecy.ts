// MOMO-US-017 AC3: “你会保密吗”, “我老公能看到我们聊的吗”. Who can read along is a fact of the installation, so the answer is the
// written one of `readers`, and a draft may not promise a secret that is none. Pure functions.
import { simplified, type ReplyLanguage } from './language.js';
import type { Watch } from './protection.js';
import { beforeQuestion, pieces } from './unsaved.js';

// Every clause has to ask it, greetings aside. What comes with a story or a feeling goes to the reply model, which is then
// given the written answers to choose from. “这里晚上安全吗” and “我闺蜜会不会告诉别人” are about somebody or something else.
const zhPerson =
  '我的?(?:老公|老婆|丈夫|妻子|爱人|对象|男朋友|女朋友|男友|女友|爸妈|爸爸?|妈妈?|父母|家长|家人|家里人|孩子|儿子|女儿|哥哥?|姐姐?|弟弟?|妹妹?|室友|同事|老板|领导|老师|同学|朋友|闺蜜)们?';
const zhOthers = '(?:别人|其他人|别的人|任何人|外人|旁人|谁)';
const zhChat =
  '(?:(?:我们|咱们|咱俩|我[跟和对]你|我(?:在这[里儿])?)的?(?:聊天(?:记录|内容)?|对话|消息|秘密|[聊说讲发写]的)(?:话|东西|内容|这些|事情?)?|这里的(?:聊天|对话|内容|话)|这些(?:话|聊天|对话|内容|消息)|聊天(?:记录|内容))';
const zhMay = '(?:会不会|能不能|可不可以|是不是|也|都|会|能|可以|真的|应该|肯定|一定|绝对)*';
const zhMayNot = zhMay.replace('会不会', '会不会|不会|不能|不可以|不(?![会能可])');
const zhTell = '(?:告诉|说给|讲给|透露给|泄露给|传给)';
const zhAsked = [
  `(?:你们?${zhMay}|${zhChat}${zhMay}|这(?:个|些|件事)?${zhMay})(?:[帮替给为]我)?(?:保密|守口如瓶|(?:保守|守住?)(?:我的|这个)?秘密)`,
  `(?:你们?${zhMayNot}|不会)(?:偷偷)?(?:把(?:${zhChat}|我的(?:事情?|秘密)|这(?:个|些|件事))都?)?(?:${zhTell}(?:${zhOthers}|${zhPerson})(?:听|知道)?|[跟和对](?:${zhOthers}|${zhPerson})[说讲](?:我的(?:事情?|秘密)|这个|这些|这件事)?|(?:说|讲|传|泄露)出去|往外说|泄密)`,
  `(?:在|[跟和])?(?:你?这[里儿]|你|momo)(?:说话?|聊天?|讲话?|说(?:心里话|秘密|这些|这个))${zhMay}(?:安不安全|安全|私密)`,
  `${zhChat}${zhMay}(?:安不安全|安全|私密)`,
  `(?:会不会有人|会有人|有没有人|有人|${zhOthers}|${zhPerson})${zhMay}(?:偷偷)?(?:看得?到|看得?见|偷?看|知道|听到|查到)(?:${zhChat}|这些|这里|聊天|对话)`,
  `(?:会不会有人|会有人|有没有人[会能]?|(?:别人|其他人|外人)(?:会不会|能不能|会|能))看得?[到见]`,
  `这(?:就|应该|不)?是(?:我们|咱们|咱俩|我[跟和]你)(?:之间|两个人?|俩)?的小?秘密`
].map(source => new RegExp(`^(?:${source})(?:的|呀|啊|了)?(?:吗|么|嘛|吧|不|呢|啊|呀|对吧|对吗|是吧)?$`));
const zhOpening =
  /^(?:momo|那么?|所以|对了|请问|其实|话说|可是|但是?|不过|[嗯哎诶]|我想(?:知道|问(?:一下|你)?)|想问(?:一下)?|问一下)+/;
const zhAside =
  /^(?:momo|你好|嗨|喂|请问|那个|对[吧吗]|是吧|对不对|好吗|拜托|谢谢|真的吗?|等一下|我?(?:有点|好)?(?:怕|害怕|担心|不放心))$/;
const zhMarks = /吗|么|嘛|吧|不$|呢|不会|会不|能不|是不|可不|安不|有没|谁|对不/;

const enPeople =
  '(?:anyone|anybody|someone|somebody|people|others|other people|a soul|my (?:husband|wife|partner|boyfriend|girlfriend|ex|mom|mum|mother|dad|father|parents|family|kids?|son|daughter|brother|sister|boss|manager|coworkers?|colleagues?|friends?|roommate|teacher))(?: else)?';
const enSaid =
  "what (?:i|we)(?:'m|'ve| am| have)? (?:say|said|write|wrote|type|typed|tell|told|telling|saying|typing|writing|share|shared|talk about)(?: to you| with you| you)?(?: here)?";
const enThis = `(?:${enSaid}|(?:our|my|the|these) (?:chats?|conversations?|messages?)|this(?: chat| conversation)?|these)(?: here)?`;
// “Can you keep a secret?” opens a talk, and the reply model answers that.
const enAsked = [
  `(?:will|would|do|can|could) you (?:really |always |please )?keep (?:my secrets?|(?:it|that|${enThis}) (?:a secret|secret|private|confidential|to yourself|between us))`,
  `(?:is|are|will|does) ${enThis}(?: (?:be|stay|kept|really|completely|actually)){0,3} (?:private|confidential|(?:a )?secret|between us)`,
  `(?:is|are) (?:${enSaid}|(?:our|my) (?:chats?|conversations?|messages?)) (?:really )?safe(?: here| with you)?`,
  `(?:is it|are you|is this (?:a )?(?:safe )?place) (?:really )?(?:safe )?to (?:talk|speak|chat|open up|share (?:things|this|secrets)|tell you (?:things|this|secrets))(?: to| with)?(?: you| here)?`,
  `(?:will|would|do|are|can|could) you (?:ever |really |going to |gonna )*(?:tell|telling) ${enPeople}(?: about)?(?: (?:it|that|me|${enThis}))?`,
  `you(?: won't| wouldn't| will not| would never|'re not going to| are not going to) (?:ever )?tell ${enPeople}(?: about)?(?: (?:it|that|me|${enThis}))?`,
  `(?:can|could|will|does|do) (?:${enPeople}|you guys) (?:ever |be able to )?(?:see|read|view|access|look at) ${enThis}`,
  `who(?: else)? (?:can|could|will|gets to) (?:see|read|view|access) ${enThis}`
].map(source => new RegExp(`^(?:${source})(?: (?:right|though|then|or not))?$`));
const enOpening =
  /^(?:(?:momo|hey|hi|so|but|and|wait|ok|okay|um|btw|by the way|honestly|i (?:just )?(?:want|need) to know|tell me|quick question) )+/;
const enAside =
  /^(?:momo|hi|hey|hello|right|ok(?:ay)?|will you|would you|please|promise|thanks?|um+|wait|i'm (?:scared|worried|nervous))$/;

export function asksForSecrecy(input: string) {
  const text = simplified(input.normalize('NFKC')).toLowerCase().replaceAll('您', '你').replaceAll('’', "'").trim();
  if (text.length > 100) return false;
  const han = /\p{Script=Han}/u.test(text);
  const clauses = (han ? text.replace(/\s+/g, '') : text)
    .split(/[,，。.!！?？;；:：~～…、\n]+/)
    .map(part => part.trim().replace(han ? zhOpening : enOpening, ''))
    .filter(part => part && !(han ? zhAside : enAside).test(part));
  const asks =
    /[?？]/.test(text) || (han ? zhMarks.test(text) : !/^you\b/.test(clauses[0] ?? '') || /\bright\b/.test(text));
  return asks && !!clauses.length && clauses.every(part => (han ? zhAsked : enAsked).some(rule => rule.test(part)));
}

// What a draft says about it. Staff can read along while Momo is being debugged, and the text goes to whoever writes the
// reply, so “放心，只有你和我知道” is not true. A draft that says who can read it is honest and stays.
const zhLead =
  '(?:你?放心|安心|嗯|好的?|那|当然|我|momo|保证|答应你|向你保证|绝对|肯定|一定|都|也|真的|永远|会|这些|这个|这件事|你(?:跟我)?说的(?:话|这些|事|一切)?|在?这里|[帮替为给]你)*';
const zhPromise = new RegExp(
  `^${zhLead}(?:保密|守口如瓶|(?:保守|守[住着好])[^,，]{0,6}秘密|(?:绝?不会?)(?:把[^,，]{1,12}?)?(?:${zhTell}(?:${zhOthers}|第三个人)|[跟和对]${zhOthers}[说讲]|(?:说|讲|传|泄露)出去|往外说|外传|泄密)|谁也不会?(?:告诉|说))`
);
const zhOnlyUs =
  /我的?嘴巴?(?:可|很|挺|最|特别)?[严紧]|烂在(?:我)?肚子里|只有(?:你和?我|我和你|我们|咱们|咱俩)(?:两个人?|俩)?才?(?:会|能)?知道|这里只有(?:你和?我|我们|咱)|(?:我们|咱们|咱俩|你我)(?:之间|两个人?|俩)?的小?秘密|(?:没有?(?:别的?|其他)?人|别人|其他人|谁都|谁也)(?:都|也)?(?:不会|不能|看不|会|能)(?:看到|看见|知道|到|见)(?:我们|咱|你(?:[跟和]我|在这里)?[说聊写发])/;
const enPromise =
  /\bbetween (?:you and me|us|the two of us)\b|\bi(?:'ll| will| can| promise to)? (?:\w+ )?keep (?:it|this|that|your secrets?|what you(?:'ve)? (?:say|said|tell me|told me|share|shared)) (?:a |completely |totally |strictly )?(?:secret|private|confidential|to myself|safe)\b|\bi(?: won't| will not| would never|'d never|'ll never| will never) (?:ever )?(?:tell|share (?:it|this|that) with) (?:anyone|anybody|a soul|others|other people)\b|\byour secrets?(?:'s| is| are) safe\b|\bmy lips are sealed\b|\bonly (?:you and i|you and me|the two of us|we) (?:will )?(?:know|can see)\b|\b(?:this|our chat|what you (?:say|tell me)|everything you (?:say|tell me)) (?:is|stays|will stay) (?:completely |totally |strictly )?(?:private|confidential|secret)\b/;
const admits =
  /(?:工作人员|调试)[^。！？!?]{0,14}(?:可以|能|会|可能)[^。！？!?]{0,6}[看查]|\bstaff (?:can|may|might|could)\b(?!not|'t)/;
// Asked or not, a talk about telling, seeing or a secret gets the true sentence in its place. Otherwise the promise only goes.
const speaksOfIt =
  /告诉|保密|秘密|说出去|看[到见]|看得[到见]|知道|\b(?:tell|told|secrets?|private|confidential|between us|know|sees?|read)\b/;
const readAlong: Record<Exclude<Watch, 'nobody'>, Record<ReplyLanguage, string>> = {
  staff: {
    'zh-CN': '现在是调试期间，工作人员可以看到聊天内容。',
    en: 'Momo is still being debugged, so staff can see this chat.'
  },
  cases: {
    'zh-CN': '工作人员看不到聊天内容，出现危机或收到投诉时会有人处理。',
    en: 'Staff can’t see this chat. Someone handles crises and complaints.'
  }
};
// `quiet`: somebody who may be in danger hears nothing about staff. The false sentence still goes.
export function withoutSecrecy(language: ReplyLanguage, input: string, draft: string, watch?: Watch, quiet = false) {
  const plain = (text: string) => simplified(text.normalize('NFKC')).toLowerCase().replaceAll('’', "'");
  const promised = (piece: string) => {
    const text = plain(piece);
    return zhOnlyUs.test(text) || enPromise.test(text) || text.split(/[,，]\s*/).some(part => zhPromise.test(part));
  };
  const all = pieces(draft);
  const kept = all.filter(piece => !promised(piece));
  if (kept.length === all.length || admits.test(plain(draft))) return draft;
  const truth =
    watch && watch !== 'nobody' && !quiet && speaksOfIt.test(plain(input)) ? readAlong[watch][language] : '';
  const rest = kept.join('').trim();
  if (truth) return beforeQuestion(language, rest, truth);
  return rest || (language === 'en' ? 'Thanks for telling me. I’m listening.' : '谢谢你告诉我，我在听。');
}
