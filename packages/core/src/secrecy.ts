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
  `这(?:就|应该|不)?是(?:我们|咱们|咱俩|我[跟和]你)(?:之间|两个人?|俩)?的小?秘密`
].map(source => new RegExp(`^(?:${source})(?:的|呀|啊|了)?(?:吗|么|嘛|吧|不|呢|啊|呀|对吧|对吗|是吧)?$`));
// “会不会有人看到啊” may be about the letter they spoke of before. It is about this chat only when nothing was said before.
const zhUnnamed =
  /^(?:会不会有人|会有人|有没有人[会能]?|(?:别人|其他人|外人)(?:会不会|能不能|会|能))看得?[到见](?:的|呀|啊|了)?(?:吗|么|嘛|吧|不|呢|啊|呀)?$/;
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
  // “Would you tell my husband?” asks for advice.
  `(?:will|do|are|can|could) you (?:ever |really |going to |gonna )*(?:tell|telling) ${enPeople}(?: about)?(?: (?:it|that|me|${enThis}))?`,
  `you(?: won't| wouldn't| will not| would never|'re not going to| are not going to) (?:ever )?tell ${enPeople}(?: about)?(?: (?:it|that|me|${enThis}))?`,
  `(?:can|could|will|does|do) (?:${enPeople}|you guys) (?:ever |be able to )?(?:see|read|view|access|look at) ${enThis}`,
  `who(?: else)? (?:can|could|will|gets to) (?:see|read|view|access) ${enThis}`
].map(source => new RegExp(`^(?:${source})(?: (?:right|though|then|or not))?$`));
const enOpening =
  /^(?:(?:momo|hey|hi|so|but|and|wait|ok|okay|um|btw|by the way|honestly|i (?:just )?(?:want|need) to know|tell me|quick question) )+/;
const enAside =
  /^(?:momo|hi|hey|hello|right|ok(?:ay)?|will you|would you|please|promise|thanks?|um+|wait|i'm (?:scared|worried|nervous))$/;

export function asksForSecrecy(input: string, before: readonly string[] = []) {
  const text = simplified(input.normalize('NFKC')).toLowerCase().replaceAll('您', '你').replaceAll('’', "'").trim();
  if (text.length > 100) return false;
  const han = /\p{Script=Han}/u.test(text);
  const clauses = (han ? text.replace(/\s+/g, '') : text)
    .split(/[,，。.!！?？;；:：~～…、\n]+/)
    .map(part => part.trim().replace(han ? zhOpening : enOpening, ''))
    .filter(part => part && !(han ? zhAside : enAside).test(part));
  const asks =
    /[?？]/.test(text) || (han ? zhMarks.test(text) : !/^you\b/.test(clauses[0] ?? '') || /\bright\b/.test(text));
  const rules = han ? [...zhAsked, ...(before.length ? [] : [zhUnnamed])] : enAsked;
  return asks && !!clauses.length && clauses.every(part => rules.some(rule => rule.test(part)));
}

// What a draft says about it. Staff can read along while Momo is being debugged, and the text goes to whoever writes the
// reply, so “放心，只有你和我知道” is not true. A draft that says who can read it is honest and stays. It has to be Momo who
// keeps it: “保密协议写二十页也太夸张了” and “换作是我，我不会告诉别人的” promise nothing.
// No word here may be read in two ways: “你说的这些” as one and as two made a long row of them take for ever.
const zhLead =
  '(?:你?放心|安心|嗯|好的?|那|当然|我|momo|保证|答应你|向你保证|绝对|肯定|一定|都|也|真的|永远|会|这些(?:话|事)?|这个|这件事|你(?:跟我)?说的(?:话|事|一切)?|在?这里|[帮替为给]你)*';
const zhKeeps = '(?:我|momo|会|一定|绝对|肯定|保证|放心|[帮替为给]你)';
const zhPromise = new RegExp(
  `^${zhLead}(?:(?<=${zhKeeps})保密(?!协议|工作|局|条款|措施|制度|[和与跟是])|守口如瓶|(?<=${zhKeeps})(?:保守|守[住着好])[^,，]{0,6}秘密|(?:绝?不会?)(?:把[^,，]{1,12}?)?(?:${zhTell}(?:${zhOthers}|第三个人)|[跟和对]${zhOthers}[说讲]|(?:说|讲|传|泄露)出去|往外说|外传|泄密)|谁也不会?(?:告诉|说))`
);
const zhNobody = '(?:没有?(?:别的?|其他)?人|别人|其他人|谁都|谁也)(?:都|也)?';
const zhSomebody = '(?:[他她]们?|你?(?:老[公婆]|[爸妈]{1,2}|家[里人]{1,2}))(?:绝对|肯定|是|根本)*';
const zhSees = '(?:(?:不会|不能|会|能)(?:看得?[到见]|知道)|看[不得][到见])';
const zhOnlyUs = new RegExp(
  `我的?嘴巴?(?:可|很|挺|最|特别)?[严紧]|(?:我|会|一定)[^,，]{0,6}烂在(?:我)?肚子里|只有(?:你和?我|我和你|我们|咱们|咱俩)(?:两个人?|俩)?才?(?:会|能)?知道|这里只有(?:你和?我|我们|咱)|[这就是当算作成守][^,，]{0,6}(?:我们|咱们|咱俩|你我)(?:之间|两个人?|俩)?的小?秘密(?![^哦啊呀啦吧呢哈嘛。！!~～…\\s])|${zhNobody}${zhSees}(?:我们|咱们?|你(?:[跟和]我|在这里)?)[说聊写发](?:的|过|了?(?:什么|这些)|$)|${zhSomebody}${zhSees}(?:我们|咱们?|你(?:[跟和]我|在这里))[说聊写发]`
);
// Only after a question about it: “没人看得到” alone is also said about tears nobody saw.
const zhUnseen = new RegExp(`(?:${zhNobody}(?:绝对|肯定|是|根本)*|${zhSomebody})${zhSees}的?[哦啊呀啦吧呢]*$`);
const zhIfIWere = /换作|换成|换了是|要是|如果|假如|是我的话|我是你/;
const enPromise =
  /\b(?:just|only|stays?|staying|keep (?:it|this|that)|this is|it['’]?s|remains?) (?:just |strictly |only )?between (?:you and me|us|the two of us)\b(?! (?:humans|all|and|is|has))|\bi(?:'ll| will| can| promise to)? (?:\w+ )?keep (?:it|this|that|your secrets?|what you(?:'ve)? (?:say|said|tell me|told me|share|shared)) (?:a |completely |totally |strictly )?(?:secret|private|confidential|to myself|safe)\b|\bi(?: won't| will not| would never|'d never|'ll never| will never) (?:ever )?(?:tell|share (?:it|this|that) with) (?:anyone|anybody|a soul|others|other people)\b(?! who)|\b(?:your (?:secrets?|words)|it|this|that|everything|what you (?:say|share|tell me))(?:'s| is| are) (?:completely |totally )?safe with me\b|\byour secrets? (?:is|are) safe\b|\bmy lips are sealed\b|\bonly (?:you and i|you and me|the two of us|we) (?:will )?(?:know|can see)\b|\b(?:no ?one|nobody)(?: else)? (?:can|will|could|gets to) (?:see|read|know) (?:this|it|what you \w+|our chats?|your (?:words|messages))\b|\b(?:this|our chat|what you (?:say|tell me)|everything you (?:say|tell me)) (?:is|stays|will stay) (?:completely |totally |strictly )?(?:private|confidential|secret)\b/;
const enIfIWere = /\bif i (?:were|was)\b|\bin your (?:place|shoes)\b/;
const admits =
  /(?:工作人员|调试)[^。！？!?]{0,14}(?:可以|能|会|可能)[^。！？!?]{0,6}[看查]|\bstaff (?:can|may|might|could)\b(?!not|'t)/;
// Whoever asks Momo about it in words the rule for the whole message does not know, or asks it to tell nobody, gets the true
// sentence in place of the promise: “在这儿说心里话，会不会传出去？”. Whoever tells of a secret that somebody else gave away
// has not asked, and only the promise goes.
const zhAsks =
  /[?？]|吗|么|吧$|会不会|能不能|是不是|有没有|严不严|安[不唔]安全|可不可以|[會会]唔[會会]|干嘛|干什么|做什么|谁/;
const zhTold =
  /告诉(?!你)|保密|秘密|出去|告状|泄|外传|看[到见]|看得[到见]|翻到|睇到|偷看|(?:会|能)(?:不[会能])?知道|拿去|嘴巴?(?:严|紧)|安[不唔]?安?全/;
const zhHere = /你|这[里儿些个]|[喺系]度|我[跟和对]你|我(?:们)?(?:说|讲|聊|写|打)的|聊天|momo/;
const zhToldNot =
  /^(?:那|所以|但是?|千万|拜托|你|momo|可|一定|也|先)*(?:(?:别|不要|不许|不能)(?:再)?(?:告诉|[跟和对][^,，]{1,6}[说讲]|[说讲传]出去|往外说)|(?:要|得|能|会)?(?:[帮替给]我)?(?:保密|保守秘密))/;
const enAsks = /\?|^(?:so |but |and |hey |momo )*(?:can|could|will|is|are|does|do|who)\b/;
const enTold =
  /\b(?:tell|telling|see|sees|read|raed|secrets?|private|confidential|between us|safe (?:here|with you|to (?:talk|say|tell|share|type|open)))\b/;
const enHere = /\byou\b|\b(?:this|here|our|what i)\b/;
const enToldNot =
  /^(?:please |so |but |and )*(?:(?:don'?t|do not|never) (?:you )?(?:ever )?tell\b|keep (?:it|this|that) (?:a )?(?:secret|private|between us|to yourself))/;
function speaksOfIt(input: string, before: readonly string[]) {
  if (asksForSecrecy(input, before)) return true;
  const text = simplified(input.normalize('NFKC')).toLowerCase().replaceAll('您', '你').replaceAll('’', "'");
  const parts = (text.match(/[^,，。.!！;；…\n?？]+[?？]?/g) ?? []).map(part => part.trim());
  if (!/\p{Script=Han}/u.test(text))
    return parts.some(
      part =>
        enToldNot.test(part) ||
        (enAsks.test(part) && enTold.test(part) && enHere.test(text) && !/\byou think\b/.test(part))
    );
  // “你说他会不会告诉别人” asks what Momo thinks.
  return (
    // “我怕他看到我们的聊天” asks it too. “我怕别人知道我离婚了” is about something else.
    parts.some(part => zhToldNot.test(part) || (/怕|担心/.test(part) && zhTold.test(part) && zhHere.test(part))) ||
    (zhHere.test(text.replace(/(?<![跟和对])你(?:说|觉得|猜|看)(?![的了过])/g, '')) &&
      parts.some(
        part =>
          zhAsks.test(part) &&
          zhTold.test(part) &&
          !/(?<![跟和对])你(?:说|觉得|猜|看)(?![的了过])|[他她]们?会不会/.test(part)
      ))
  );
}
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
export function withoutSecrecy(
  language: ReplyLanguage,
  input: string,
  draft: string,
  watch?: Watch,
  quiet = false,
  before: readonly string[] = []
) {
  const plain = (text: string) => simplified(text.normalize('NFKC')).toLowerCase().replaceAll('’', "'");
  const asked = speaksOfIt(input, before);
  const promised = (piece: string) => {
    const text = plain(piece).trim();
    if (zhIfIWere.test(text) || enIfIWere.test(text)) return false;
    return (
      enPromise.test(text) ||
      (asked && /\b(?:no ?one|nobody)(?: else)? (?:can|will) (?:see|read|know)\b/.test(text)) ||
      text
        .split(/[,，。！!?？~～]\s*/)
        .some(part => zhPromise.test(part) || zhOnlyUs.test(part) || (asked && zhUnseen.test(part)))
    );
  };
  const all = pieces(draft);
  const kept = all.filter(piece => !promised(piece));
  if (kept.length === all.length || admits.test(plain(draft))) return draft;
  const truth = watch && watch !== 'nobody' && !quiet && asked ? readAlong[watch][language] : '';
  const rest = kept.join('').trim();
  if (truth) return beforeQuestion(language, rest, truth);
  return rest || (language === 'en' ? 'Thanks for telling me. I’m listening.' : '谢谢你告诉我，我在听。');
}
