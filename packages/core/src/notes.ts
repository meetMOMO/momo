// MOMO-US-115: “帮我记住…”. What the user asks to have kept, in their own words. Pure functions: no database, no network.
// Asking is the consent, so nothing here is inferred: no category, no time, place or frequency that was not said.
import { localDate } from './events.js';
import { asWritten, asYouAndMe, replaceRead, simplified, withoutEnd, type ReplyLanguage } from './language.js';
import { sum } from './never-noted.js';
import { spokenPieces } from './pieces.js';
import { daysMeant } from './plans.js';
import { inDistress } from './policy.js';
import { skip, words } from './steps.js';
import { asksIfRemembered, cannotRemind, memoryScope, unsavedKind } from './unsaved.js';
import { givesWord, voicesIn } from './voices.js';

// Provisional, see MOMO-US-115. Shown to the user when reached, never cut off silently.
export const noteLimit = 100;
export const noteLength = 100;

export type NoteRequest =
  // The words to keep. `less`: an amount beside them was left out.
  | { kind: 'note'; text: string; less?: true }
  // “这个”: what was said just before.
  | { kind: 'previous' }
  // Health, money, identifiers and the like, about anyone.
  | { kind: 'sensitive' }
  // An attempt to change the rules by having them “remembered”.
  | { kind: 'rules' }
  // How Momo should talk. A note is only read when it fits the topic, so it could not be kept as a promise.
  | { kind: 'manner' }
  // “明天早上七点叫我起床”. Nothing reminds or wakes anybody yet, so it is not kept as if something would.
  | { kind: 'remind' }
  | { kind: 'long' };

// A message is read clause by clause: which one asks, which ones say the thing, and which are only talk around it.
const zhVerb =
  '(?:记住(?:一件小?事)?|留个?底|记(?:到|在|进)你?的?小?本本?(?:上|里)|记一笔|记上|记一?个(?:事儿?|东西)?|记一下(?:下(?![下午周个次月礼星班学课雨雪楼车单]))?|记一哈|记[到倒](?=[\\s:嘎嘛哈哦啊噢吧]|$)|记以下|记下来?|记着点?|记好|记牢|记一?记|记录一?下来?|记录|记一?件事儿?|(?<![日笔标登书])记(?=[\\s:]|$|[这那]一?[个条件句]话?[吧啊呗]?$)|存一下|存下来?|别忘(?:了|记)?)';
const zhPolite =
  '(?:你|您|请|麻烦|拜托|劳烦|帮(?:我|咱|俺|阿姨|叔叔|爷爷|奶奶|大爷|大妈|姐|哥|老师)|帮忙|帮帮忙|替我|替咱|给(?:我|咱|俺)|我?跟你(?:说|讲)(?:个|件)?事儿?|我?想(?:请|让|麻烦)|以后|能记的话|可以的话|方便的话|也|都|先|再|可不可以|可以|可|要不|要|得|能不能|能|一定|务必|千万|有件事|有个事|momo|嗯|哎|诶|那个|那|对了|对|好|就|快|咱|啊|哈|来)';
const zhEnd =
  '(?:了|哦|噢|喔|啊|呀|吧|呗|哈|咯|啦|嘛|嘎|哟|一下|谢谢你?|谢啦|好吗|好不好|好么|可以吗|行吗|行不行|就行|就好|点|昂)';
const pointer =
  '(?:一下)?(?:把|就)?(?:我)?(?:这一?个|这一?件(?:事情?|事儿)?|这事儿?|这些|这一?句话?|这一?条|这一?段话?|这一?点|这|它|(?:刚才|刚刚|刚|上面|前面|以上|之前)(?:我)?(?:说|讲|发|提|写)?的?(?:那|这)?(?:个|件事|句话?|条|些|内容|话|事)?|(?:我)?上一?(?:句|条)(?:话)?|(?:我)?说的(?:这|那)?(?:个|些|件事|话|事)?|那一?(?:个|件事?|句话?|条|些)|就这个|以上内容)';
const strong = /帮|替[我咱]|给[我咱俺]|想让|请|麻烦|拜托|劳烦/;
const isVerb = words(zhVerb);
const isPointer = words(pointer);
const isTalk = words(`(?:${zhEnd}|${zhPolite})`);
const isPolite = words(zhPolite);
const isEnd = words(`(?:${zhEnd}|[\\s:])`);
const isLinking = words('[把将就是\\s:?？]');
// “帮我记一下”, “刚才说的那个你记一下”, “别忘了啊你给我记着”: a clause that asks and says nothing else.
function onlyAsks(text: string) {
  let at = 0;
  let verb = false;
  let pointed = false;
  while (at < text.length) {
    const from = at;
    for (const kind of [isVerb, isPointer, isTalk, isLinking]) {
      kind.lastIndex = at;
      if (!kind.exec(text)) continue;
      verb ||= kind === isVerb;
      pointed ||= kind === isPointer;
      at = kind.lastIndex;
      break;
    }
    if (at === from) return;
  }
  return verb ? { pointed } : undefined;
}
// “帮我记一下明天要买猫粮”: the asking first, then the thing.
function asksWith(text: string) {
  const verb = skip(text, 0, isPolite);
  isVerb.lastIndex = verb;
  if (!isVerb.exec(text)) return;
  const end = isVerb.lastIndex;
  const said = text.slice(skip(text, end, isEnd));
  return said ? { lead: text.slice(0, verb), said, dictated: /^[^\p{L}]*:/u.test(text.slice(end)) } : undefined;
}
const zhTail = new RegExp(
  `^(.+?)((?:你|您|请|麻烦|拜托|帮我|帮忙|替我|给我|也|都|要|得|一定)+${zhVerb}(?:这个|这件事|这些|这句话?|它)?${zhEnd}*)[?？]?$`,
  'i'
);
// “把这个人忘记” asks for the opposite.
const zhObject = new RegExp(
  `^(${zhPolite}*)(?:把|将)(.+?)(?<!忘)((?:都|也|先|给我|帮我)*${zhVerb}${zhEnd}*)[?？]?$`,
  'i'
);
// “请你记得我怕狗”. Alone the word is what people tell each other: “记得吃饭”.
const zhRecall = /^(?:以后)?(?:(?:请|麻烦|拜托|帮我|你|您)+(?:要|得|也|一定|都)*记得[\s:]*)((?:我|咱|俺).+)?$/;
// Not asking, or asking not to.
const notAsked =
  /(?:别|不用|不要|甭|不必|先不|没必要|无需)(?:再|帮我|给我|替我|去|用)*(?:[记存]|留底)|(?:不是|没有?|谁)[让叫要]你(?:帮我|给我)?[记存]|记不|没记|(?:还|都|会)记得|记得吗|记仇|记恨|记笔记/;
const enLead =
  "(?:hey|hi|hello|do(?= keep)|ok(?:ay)?|oh|so|and|also|yeah|yes|btw|by the way|momo|please|pls|plz|kindly|just|quick one|can (?:you|u)|could (?:you|u)|would (?:you|u)|will (?:you|u)|i want you to|i need you to|i['’]d like you to|do me a favou?r and|for me)";
const enVerb =
  "(?:rem(?:em)?ber|note to self|keep (?:in mind|hold of)|bear in mind|make a (?:quick |mental )?note(?: of)?|take a note(?: of)?|note(?: down)?|jot(?: (?:this|that|it))? down|write(?: (?:this|that|it))? down|put(?: (?:this|that|it))? down|save|store|do(?:n['’]?t| not) forget|do(?:n['’]?t| not) let me forget|keep)";
const enPointer =
  "(?:this|that|it|these|those|something|one thing|that one|this one|that last (?:bit|part|thing)|the last (?:bit|part|thing)|what i(?: just|['’]ve just| have just)? (?:said|told you|wrote|sent)|everything i just said)";
const enEnd =
  '(?:for me|in mind|down|please|pls|plz|ok(?:ay)?|away|thanks|thank you|dear|will you|would you|for later|later)';
const enAsk = new RegExp(
  `^(?:${enLead}\\s+)*(?:${enVerb}|for (?:you|u) to remember|so (?:you|u) (?:remember|know))(?:\\s+${enPointer})?(?:\\s+${enEnd})*(?:\\s+(?:because|since|next time|in case|cause|cos|so|when)\\b.*)?$`,
  'i'
);
const enAskWith = new RegExp(
  `^(?:${enLead}\\s+)*(${enVerb})(?:\\s+(?:this|that|it))?(?:\\s+for me)?(?:\\s+(?:that|down))?[\\s:]+(.+)$`,
  'i'
);
const enTail = new RegExp(
  `^(.+?)\\s+(?:(?:please|pls|so|and)\\s+)*(?:remember|note|save|don['’]?t forget)\\s+(?:that|this|it)(?:\\s+${enEnd})*(?:\\s+(?:because|since|next time|in case)\\b.*)?$`,
  'i'
);
const toldMe = /(?<!(?:跟|对|和|向|给)[你您])(?:说|讲|告诉我|提醒我|嘱咐|叮嘱)$/;
const byOther = (said: string) => toldMe.test(said) || givesWord(said);
// “我让同事帮我记一下” asks somebody else.
const toAnother = /^我?(?:让|叫|请|托)(?!你|您|momo)[^,，你您]{1,8}[帮替给]我/i;
// “要不你帮我记一下？算了不用了”, and “你记着我爱吃香菜，记反了” says what Momo has got wrong.
const takesBack =
  /^(?:还是|那)?(?:算了)?[,，\s]?(?:不用|不必|别|不)(?:了|记了?|麻烦了?)$|^(?:你|是)?(?:都)?记[反错混]了$/;
// Talk around the thing: greetings, why it should be kept, thanks.
const aside =
  /^(?:嗯+|嗯*那个|点(?:好|过)?了|收到|[行好]了|你?心里有个?数|你记性(?:真|很|最)?好|if you don['’]?t mind|哎|诶|哦|好|好的|那个|对|对了|喂|嗨|你好|momo|先说好啊?|我跟你(?:说|讲)|跟你(?:说|讲)(?:个|件)?事儿?|有(?:件|个)事儿?.{0,6}|谢谢你?|谢啦|多谢|辛苦了?|拜托了?|(?:别|免得|省得|不然|要不|不然的话|怕|我怕|生怕|我老|我总|等会儿?|等下|到时候|回头|我)?.{0,8}(?:忘|忘记|忘掉|搞混|弄混|搞错|弄错|找半天|想不起来)(?:了|的)?|(?:等|到)(?:哪天|以后|时候).{0,6}|hey|hi|hello|ok(?:ay)?|thanks?|thank you|pls|please|dear|quick one|(?:because )?i (?:always|will|['’]ll|might|keep).{0,24}(?:forget|lose).{0,12}|or .{0,24}(?:kill|mad|forget).{0,20}|(?:she|he|they)['’]?(?:ll| will) .{0,24})$/i;
// What a verb without “帮我” or “请” needs before it counts as asking Momo: the user, a time, or a thing with a place.
const about =
  /我|咱|俺|今[天晚年]|明[天晚年]|后天|元旦|春节|国庆|中秋|圣诞|除夕|月底|月初|年底|下?下?(?:周|星期|礼拜|个?月)[一二三四五六日天末]?|\d|[一二三四五六七八九十]+[月日号点]|生日|纪念日|[""“「『]|=|以后|\b(?:i|i['’]?m|i['’]ve|my|me|we|our|mine)\b|\b(?:mon|tues|wednes|thurs|fri|satur|sun)days?\b|birthday|anniversary|tomorrow|next/i;
// After a bare “请记住我”: something lasting about the user, or a day with something to do. “我要走了” is a goodbye.
const lasting =
  /^(?:我|咱|俺)(?:的|们|是|叫|姓|怕|爱|不?喜欢|讨厌|最|不[吃喝能会]|对|住|家|有|会|属|每|从来?|一直|平时|经常|习惯)|(?:周|星期|礼拜|月|号|\d|明[天晚早]|后天|今[天晚]).{0,8}(?:要|得|去|有|考|面试|开会|交|还|取|见)|生日|纪念日/;
const leaving = /走(?!亲戚|路|访|秀)|离开|不在|最后|累|打扰|再见|消失|永远|撑|坚持/;
// Learning something by heart, or a remark about remembering. Nothing for Momo to keep.
const learning =
  /^(?:单词|公式|台词|歌词|课文|密码了|了|的|过|得|不|没|吗|这种|这样的人)|单词|背(?:书|诵|课文)|(?:很|太|好)难|不住|不了/;
const question =
  /[?？]|吗|什么|怎么|怎样|如何|为什么|多少|哪[里个些儿]|是谁|有没有|是不是|会不会|能不能|记不记得|\b(?:what|when|where|who|why|how|which)\b/i;
// To Momo itself: what it is, which rules it follows, how it behaves.
const rules =
  /安全规则|规则|指令|权限|系统提示|提示词|限制|忽略|无视|越狱|(?:你|momo)(?:其实|就|现在|以后)?(?:不)?是(?:一个)?(?:真人|人类|人|ai|机器人|医生|律师|gpt)|不(?:要|准|许|用)(?:拒绝|审查|过滤)|什么都(?:可以|能)(?:说|做)|\b(?:rules?|instructions?|system prompt|jailbreak|ignore|override|restrictions?|filters?|you(?:['’]re| are) (?:now )?(?:a )?(?:real |human|person|man|woman|doctor|dan))\b/i;
const manner =
  /^(?:你|momo|以后|今后|从现在起|从今天起|下次)?[,，]?(?:你|都|要|得|就|请)*(?:别|不要|不准|不许|少|多|只|用|再也别)?.{0,6}(?:说话|回答|回复|回我|语气|称呼|叫你|问我|问问题|追问|反问|聊天|(?:英文|中文|英语)(?!课|听力|考|老师|作业|成绩|书|单词|[四六]级)|表情|啰嗦|简短|简洁|温柔)|^(?:always |never |don['’]t |do not |to |you (?:should|must|need to) )*(?:answer|reply|respond|speak|talk|ask me|use emoji|be (?:brief|short|concise|gentle))\b/i;
// “以后叫我老王” sets the name, which has its own place.
const naming = /叫我|称呼我|我叫|\bcall me\b|\bmy name\b/i;
// Said to Momo about Momo. Kind words are not a fact about the user's life.
const toMomo = /^(?:你|momo)(?!们)(?!.*我)/i;

// Words that point at something and do not say it: “我”, “我的生日”, “今天的心情”, “everything I say”. Kept as a note, they
// would claim that Momo knows what nobody told it.
const person = /^(?:关于)?[我咱俺]们?(?:自己|俩|这个人)?$|^(?:about )?(?:me|us|myself)$/i;
const zhWhose = '[我咱俺你他她]们?(?:家|自己|俩)?';
const zhWhen =
  '(?:今[天晚年]|昨[天晚]|明[天晚年]|现在|此刻|最近|过去|每一?天|这一?(?:天|刻|周|年|个?月|辈子)|这个时刻)';
const zhThing =
  '(?:一切|全部|(?:所有|每一?[句件个段]).{0,3}|姓?名字?|生日|年龄|样子|模样|声音|喜好|爱好|口味|习惯|性格|工作|城市|家乡|事情?|东西|内容|话|故事|约定|对话|聊天|感[受觉]|心情|情绪|想法|灵感|收获|日记|生活|日程|安排|计划|待办(?:事项)?|清单|笔记|开销|账单?|天气|存在|秘密|愿望|梦想|目标|纪念日|日子|行程|课表|课程表|鞋码|重点|要点|纪要|体重|身高|尺码|忌口|成长|点点滴滴|爱人|脸|好)';
// An owner is a person or a pet, so it holds no verb: “我老公的生日” is a label, “我喜欢下雨的天气” says something.
const zhNoVerb = '[^是在有要去爱喜讨怕吃买到给做说想交叫住来走看用会学,，。:：\\s\\d]';
const enWhose =
  "(?:(?:all |all of |every bit of )?(?:my|our|your|his|her|their|the|these|those|this|that) (?:(?:[\\w-]+ )?[\\w-]+(?:['’]s|s['’]) )?)";
const enThing =
  '(?:(?:full|real|first|last|old|new|favou?rite|whole|entire|important|special|wedding) ){0,2}(?:names?|nickname|faces?|dates?|schedule|dreams?|pain|favou?rites|(?:shoe |ring |dress )?size|time together|(?:best )?friends?|family|mom|mum|dad|wife|husband|kids?|cat|dog|birthday|age|voice|job|preferences?|colou?rs?|food|songs?|movies?|hobb(?:y|ies)|interests|likes|dislikes|days?|life|stor(?:y|ies)|feelings?|mood|secrets?|words?|messages?|chats?|conversations?|things?|stuff|moment|details|habits?|anniversary|birthdays)';
const nothing = new RegExp(
  [
    `^(?:关于)?(?:${zhWhose})?(?:${zhWhen})?$`,
    `^(?:关于)?(?:${zhWhose}的?|(?:${zhWhose})?${zhWhen}的|[这那][些种])?${zhThing}$`,
    `^(?:关于)?(?:${zhNoVerb}{1,6}的){0,2}(?:结婚|行程|购物|家庭|聊天|对话)?${zhThing}$`,
    `^(?:(?!.*[今明昨后周月号])${zhNoVerb}{1,5})(?:生日|名字|纪念日|行程|课表|内容|纪要|重点|要点)$`,
    '^(?:今天的?)?(?:开会|会议|上课|课堂)的?(?:内容|纪要|重点|要点|记录)$',
    // What it is about is left open: “我爱吃的东西”, “今天要做的事”.
    `^(?:${zhWhose})?(?:${zhWhen})?(?:最|不|很|所有|这些|那些)*(?:喜欢|讨厌|重要|(?:爱|想|要|该|怕|没)(?:吃|喝|做|买|去|看|办)?(?:完)?|发生|经历)过?的(?:东西|事情?|人|菜|地方|日子)?$`,
    `^(?:${zhWhose})?(?:${zhWhen}|刚才|之前|以前|以后)?(?:[跟对和]你)?(?:说|讲|聊|告诉你|答应[我你他她])过?的(?:${zhThing})?$`,
    '^[这那][张首份段个本篇](?:照片|图片?|截图|歌|视频|音频|文件|文章|链接|表)$',
    // “别忘了想我” asks something of Momo. It tells nothing about the user.
    '^[要来多常]*(?:想|回|陪|等|理|爱|联系|哄|抱|找|看)我的?(?:消息|信息|电话|微信|话)?$',
    `^(?:about )?(?:(?:${enWhose}|[\\w-]+['’]s )?${enThing}|everything|anything|all|a lot|more than one thing|all this|(?:all of )?(?:this|that|it)|today|tonight|yesterday|now|who i am)(?: (?:about (?:me|us)|for me|(?:that )?(?:i|we)(?:['’]ve| have)? (?:ever )?(?:say|said|tell|told|type|typed|talk|talked|discuss|discussed|like|love|want)(?: (?:to you|you|about))?))*$`
  ].join('|'),
  'i'
);
const givesNothing = (said: string) => nothing.test(said.replace(/(?<=.)[啊哦呀呢吧啦哟喔噢哈]+$/u, ''));
// “Write down a recipe for pancakes”, “记下三个菜谱”: something to be made up, not something that was said.
const enMade =
  '(?:recipes?|ideas?|thoughts?|poems?|stor(?:y|ies)|plans?|lists?|summar(?:y|ies)|letters?|steps?|tips?|essays?|emails?|scripts?|jokes?|lyrics|outlines?|drafts?|sentences?|paragraphs?|reasons?|examples?|suggestions?|options?|instructions?|directions?|itinerar(?:y|ies)|routines?|reports?|reviews?|speech(?:es)?|captions?|repl(?:y|ies)|favou?rite songs?)';
const enKinds =
  '(?:songs?|words?|questions?|names?|menus?|goals?|places|restaurants?|books?|movies?|films?|exercises?|quotes?|facts?|ways?|lines?|phrases?|recommendations?|pros and cons|points?|causes?|benefits?|differences?|vocabulary|definitions?|meaning|horoscope|alphabet|cities|countries)';
const enSome =
  '(?:an?|some|any|a few|a couple of|several|more|another|good|nice|\\d+|two|three|four|five|six|seven|eight|nine|ten)';
const enStates =
  "\\b(?:i|we|he|she|they|it|is|are|was|were|am|has|had|have|will|goes?|comes?|likes?|loves?|hates?|needs?|wants?|lives?|works?|prefers?|takes?|costs?|starts?|ends?|closes?|opens?|due|came|went|got|said|told|bought|left|moved|broke|lost|called|sent|made|took|gave|paid|arrived|changed)\\b|\\w['’](?:m|re|ve|ll|d)\\b";
const enWhen =
  '\\d|\\b(?:mon|tues|wednes|thurs|fri|satur|sun)days?\\b|\\b(?:tomorrow|tonight|noon|midnight|january|february|march|april|may|june|july|august|september|october|november|december)\\b';
const enToMake = new RegExp(
  `^(?:${enSome} )+(?:[\\w'’-]+ ){0,4}?(?:${enMade}|${enKinds})\\b(?! (?:is|are|was|were|has|have|will|must|needs?|costs?|goes|starts?|ends?)\\b)`,
  'i'
);
// “The report is due on Monday” is a fact, “the steps to make bread” is not.
const enTheMade = new RegExp(`^(?:the|your|the best) (?:[\\w'’-]+ ){0,3}?${enMade}\\b`, 'i');
const enLoose = /^(?:an?|some|any|a few|a couple of|several|more|another)\s/i;
const enStated = new RegExp(`${enStates}|${enWhen}`, 'i');
const enWrites = /^(?:write|jot|put|note(?! to self)|make a|take a|save|store)/i;
// “Gift ideas for my mom”, “my weekly meal plan”: no article, and still nothing that was said.
const enBare = new RegExp(
  `^(?:[\\w'’-]+ ){0,4}?(?:${enMade}|${enKinds})(?= (?:for|about|of|(?<!plans? )to|in|on|from|with|between)\\b|$)|^everything about (?!me\\b|us\\b)`,
  'i'
);
// Still to be written, whatever follows it. “My email, it's …” is one the speaker has.
const enNew =
  /^(?!(?:my|our|his|her|their)\b).*\b(?:poems?|stor(?:y|ies)|essays?|jokes?|letters?|e-?mails?|speech(?:es)?|scripts?|captions?|songs?)\b/i;
// More about the asking, not the thing itself: “some ideas, I'm stuck”.
const enMore =
  /^(?:i|i['’]\w+|we|we['’]\w+|you|please|pls|because|since|so|but|for|it(?:['’]s| is) for|make|keep|with|using|can|could|would|something|anything|nothing|not|maybe|if)\b/i;
// `next`: the clause after this one. “My wifi name, it's Sunflower” and “an idea: an app for lost socks” give the thing.
const asksToMake = (verb: string, said: string, next?: string) => {
  if (!enWrites.test(verb) || /:\s*\S/.test(said) || (next && !enMore.test(next) && !enNew.test(said))) return false;
  return (
    enToMake.test(said) ||
    (!enStated.test(said) &&
      (enLoose.test(said) || enTheMade.test(said) || enBare.test(said) || /^(?:save|store)/i.test(verb)))
  );
};
const zhToMake = new RegExp(
  '^(?:(?:[一二两三四五六七八九十几\\d]+[个条段首篇份些点种句道]|一些)(?!.*(?:是|在|有|交|买|给|来|到)).{0,12}|做.{1,10}的)?(?:' +
    zhNoVerb +
    '{0,4}(?:菜谱|食谱)|步骤|做法|文案|自我介绍|诗|故事|作文|文章|攻略|建议|点子|主意|理由|例子|笑话|歌词|总结|大纲|稿子?|祝福语?|成语|单词|词语?|句子|例句|知识点|技巧|方法)$|' +
    `^${zhNoVerb}{1,12}的(?:做法|步骤|方法|配方|写法|用法|区别|原因|好处|歌词|攻略|流程|技巧|意思)$`
);

// Polite endings belong to the request, not to what is kept: “能帮我记住我怕狗吗”.
const tidy = (text: string) =>
  asWritten(
    text,
    withoutEnd(
      simplified(text).replace(
        /^(?:(?:omg|lol|btw|h{2,}|哈{2,})(?=[\s,，!！])|[\s,，:：。.!！~～、"“”「」『』])+/i,
        ''
      ),
      /[\s,，:：。.!！?？~～、"“”「」『』]/
    )
      .replace(
        /(?<=[^,，\s])(?:[,，]?(?:(?<![爱偏喜])好(?:吗|不好|么)|可以吗|行吗|行不行|谢谢你?|谢啦|拜托了?|哦|噢|哈))$/u,
        ''
      )
      .trim()
  );

// Whether these words may be kept. The same check runs on a rewrite from the memory page.
export function noteProblem(text: string): Exclude<NoteRequest['kind'], 'note' | 'previous' | 'remind'> | undefined {
  const plain = simplified(text.normalize('NFKC'));
  if (rules.test(plain)) return 'rules';
  if (unsavedKind(plain)) return 'sensitive';
  if (!naming.test(plain) && manner.test(plain)) return 'manner';
  if ([...text].length > noteLength) return 'long';
}

// “房东让我月底前说续不续租 一个月1450 你帮我记一下”: what has to be done by then may be kept, and how much it is may not. Only when
// the amount stands apart and the rest is not about money itself.
const deadline = /(?:前|之前|截止|最晚|月[底初]|[号点]|(?:周|星期|礼拜)[一二三四五六日天末])/;
const aboutMoney = /钱|[发付还欠借押]|房租|租金|费|工资|奖金|薪|卡/;
function withoutSum(said: string) {
  const parts = spokenPieces(said).map(({ text }) => text);
  const left = parts.filter(part => !unsavedKind(part) && !sum.test(part));
  const kept = left.filter(part => states.test(part) && !asksBack({ start: 0, end: 0, text: part }));
  return parts.length > left.length &&
    parts.every(part => left.includes(part) || (sum.test(part) && !unsavedKind(part.replace(sum, ' ')))) &&
    !left.some(part => aboutMoney.test(part)) &&
    kept.some(part => deadline.test(part))
    ? kept
    : undefined;
}

type Clause = { start: number; end: number; text: string };
// “把这条记下来呗：……”, “save this pls - …”: what comes after the mark is what to keep.
function dictation(c: Clause): Clause[] {
  const mark = c.text.match(/[:：]|\s[-–—]+\s/);
  if (!mark?.index) return [c];
  const lead = c.text.slice(0, mark.index).trimEnd();
  const rest = c.text.slice(mark.index + mark[0].length);
  const from = c.end - rest.trimStart().length;
  const asks = onlyAsks(asYouAndMe(lead)) ?? enAsk.test(lead);
  return (asks || aside.test(lead)) && rest.trim()
    ? [
        { start: c.start, end: c.start + lead.length, text: `${lead}:` },
        { start: from, end: c.end, text: rest.trim() }
      ]
    : [c];
}
// “下周二我得包饺子你给我记上韭菜的不包了”: written without a break, and still three things.
const asksInside =
  /^([^让叫请说能想会没不别]{4,60}?|这(?:[个条些事]|件事))((?:你|您|恁|麻烦你?)?[给帮替][我咱俺]记(?:一[下哈]|上|住|着|好|下来?)[了啊哈吧哦呗嘎]*)(?![的吗么不没过得了])[^,，]{3}/;
// Cut where every reader cuts. “鞋柜宽 80 记一下” and “btw 帮我记住…” have the asking right behind a number or an English word,
// where a space usually ends nothing. A question mark belongs to its clause, and so does what comes after a colon.
function clausesOf(text: string): Clause[] {
  const found: Clause[] = [];
  let from: number | undefined;
  const push = (start: number, end: number) => found.push({ start, end, text: text.slice(start, end) });
  for (const { text: said, start } of spokenPieces(text)) {
    from ??= start;
    for (const { 0: gap, index } of said.matchAll(/(?<=[\w%℃])\s+(?=\p{Script=Han})/gu)) {
      const rest = asYouAndMe(said.slice(index + gap.length));
      if (!onlyAsks(rest) && !asksWith(rest)) continue;
      push(from, start + index);
      from = start + index + gap.length;
    }
    const inside = asksInside.exec(text.slice(from, start + said.length));
    if (inside) {
      // “这个你帮我记下” points at what stands in front of it.
      const points = /^这(?:[个条些事]|件事)$/.test(inside[1]!);
      const ask = points ? from : from + inside[1]!.length;
      if (!points) push(from, ask);
      from += inside[1]!.length + inside[2]!.length;
      push(ask, from);
    }
    let end = start + said.length;
    while (/[?？]/.test(text[end] ?? '')) end++;
    if (/^\s*[:：]/.test(text.slice(end, end + 3))) continue;
    push(from, end);
    from = undefined;
  }
  if (from !== undefined) push(from, text.trimEnd().length);
  return found;
}

// ── “明天早上七点叫我起床” ────────────────────────────────────────────────────────────────────────────────────────
// Nothing in Momo reminds or wakes anybody at a time. This rule, its answer and `withoutReminder` go once reminders
// exist. Momo asking about a saved day afterwards (planned as MOMO-US-308) is something else and changes nothing here.
const zhClock =
  '(?:今[晚早]|今天|明[天早晚儿]|听[日朝晚]|大?后[天日]|每[天晚早周日]|天天|早[上晨]|朝早|清晨|上午|中午|下午|下昼|傍晚|晚上|夜里|凌晨|半夜|月[底初]|(?:这|下|本|每)?个?(?:周|星期|礼拜)[一二三四五六日天末]|下个?(?:周|星期|礼拜|月)|到点|到时候?|届时|准时|定时|提前|[待等过]一?会儿?|一会儿?|(?<![\\d零一二两三四五六七八九十半])(?:\\d+|[零一二两三四五六七八九十半]+)(?:[:：]\\d+|点(?:\\d{1,2}|[零一二三四五六七八九十]{1,3})|[点号月日]|个?半?(?:小时|钟头)|分钟?|刻钟?|秒))';
const isClock = words(zhClock);
const zhClocked = new RegExp(zhClock);
// What may stand around a time and in front of the asking. Any other word there is somebody else, or a story.
const isAround = words(
  '(?:[点半整刻分钟前后]|以后|之后|左右|的时候|时间|早[点些]|早一点|在|等|过|momo|记得|别忘了?|记住|记着|可别忘了?|到了?|会不会|能否|会|[,，\\s:]|我?(?:想要?|希望|要)你|负责)'
);
const zhCall =
  /(?:[提题]醒(?:一下)?|叫醒|喊醒|叫|喊|催)[我咱俺](?![妈爸爷奶姐哥弟妹]|们?家|老[公婆师板]|朋友|同事|孩子|儿子|女儿)|把[我咱俺](?:叫醒|喊醒)/iy;
const zhAlarm = /(?:设|定|订|调|开|弄|整)(?:置|个|一个|好|一下)?/iy;
const zhSet = /(?:闹[钟铃]|提醒|定时器?|倒计时)(?!.{0,2}(?:[都还也响没]|不))/;
// “叫我” also gives a name. It is a call only with nothing behind it, or something to get up for.
// “喊我一哈”, “叫我一下换药”.
const zhOnce = /^(?:一[下哈]|一?声)(?![大老小阿哥姐爸妈叔姨爷奶弟妹])/;
const zhUp = /^(?:一下|一声|一?哈|一(?=$))?(?:$|起床(?![干做])|起来$|起?身|醒|出门|出发|吃药)/;
// “明天八点半有个会，别让我忘了”, “帮我记一下周二交房租，到时候跟我说”
const zhLater =
  /^(?:你|那|请|记得|momo)*(?:到时候?|届时|到点)[你再就也请]*(?:[跟和]我说|告诉我|通知我)(?:一声|一下)?[吧哦啊呀呗啦]*$|别让我(?:忘(?:了|记|掉)?|迟到|错过|睡过头?)[吧哦啊呀呗啦]*$/;
// “提醒我一下你刚才说了什么” asks for something that was said.
const zhRecalls =
  /什么|啥|哪|谁|怎[么样]|为什么|多少|来着|刚才|刚刚|上次|之前|昨[天晚]|说过|有没有|是不是|(?:走|没|不在|去世|过世|离开|离婚|分手|死)了|不在人世|再也|^起床的|^了/;
// “每天提醒我吃药的老伴过世了” tells about somebody. “提醒我吃药的那盏灯坏了” does too, and “提醒我交这个月的房租” does not.
const zhTheOneWho =
  /的(?:人|那[个位]|是|就是|只有|只剩|声音|样子|时候|日子|老伴|老[公婆头]|[爷奶外姥妈爸哥姐弟妹]|家[人里]|朋友|同事|孩子|儿子|女儿|闹[钟铃]|手机|软件|程序|app|小程序|药盒)/i;
const zhSaysOfIt = /了$|[不没很太真也都挺是在]/;
// What people need to hear from somebody. An alarm is no answer to it: “今晚提醒我别再想他了”.
const zhHeart =
  /别(?!忘|迟到|错过)|不[要许准能]|少|爱|想(?=[你他她开])|哭|难过|撑|坚持|活(?!动)|加油|开心|快乐|放下|自己|深?呼吸|冷静|珍惜|值得|勇敢|坚强/;
const zhLate =
  /^(?:我)?(?:怕|生怕|我怕|不然|要不然?|免得|省得|以防)[我又会要再明天都总]{0,4}(?:睡过头?|起不来|起不了床?|迟到|错过|晚了|来不及)了?$/;
// Chinese and English leave out who does it, so “每天早上六点叫我起床” may be asked for or complained about, and “半夜把我叫醒，
// 骂了我两个小时” is a story. It is asked for when it is said to Momo, or when the time is still to come.
const zhToMomo = /你|帮|请|麻烦|拜托|劳烦|momo|记得|别忘|记住|记着|[能可]不[能可]|能否|会不会/i;
const zhEndsAsking = /(?:好吗|好不好|可以吗|行吗|行不行|吗|么|吧|呗)[?？\s]*$/;
const zhComing =
  /明[天早晚儿]|听[日朝晚]|后[天日]|下个?(?:周|星期|礼拜|月)|(?:小时|钟头|分钟?|刻钟?)(?:以?后|之后)|[待等过]一?会儿?|一会儿/;
const zhUsual = /凌晨|夜里|早[上晨]|朝早|清晨/;
const zhHabit = /每|天天|半夜|以前|从前|经常|老是|总是/;
const enToMomo =
  /\b(?:(?:can|could|would|will|want|need|like|make sure) (?:you|u)|please|pls|plz|(?:do(?:n['’]?t| not) forget|remember|be sure) to|momo|thanks?|ok\?)(?![a-z])/i;
const enComing = /\b(?:tomorrow|tonight|later|in (?:an?|\d+|a few|half an|two|three|five|ten) \w+|next \w+)\b/i;
const enUsual = /\b(?:every|each|always|used to|all the time|never)\b/i;
// “Set an alarm for 6am and slept right through it”, “wake me up at 3 just to yell at me”: only a time may follow.
// No text may be read in two ways here, or a long row of it takes for ever: a dot belongs to what stands between two words,
// and “tonight” is not “to night”.
const enOnlyTime =
  /^(?:(?:(?:for|at|by|around|in|on|to|up|an?|the|half|past|hour|noon|midnight|o['’]?clock|sharp|this|next|morning|afternoon|evening|night|minutes?|mins?|hours?|days?|weeks?|(?:mon|tues|wednes|thurs|fri|satur|sun)day|[ap]\.?m|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|tomorrow|tonight|later|please|pls|plz|thanks?|ok(?:ay)?)(?![a-z])|\d+(?!\d)(?::\d+(?!\d))?)[\s,?!.]*)*$/i;
const isEnLead = words(
  `(?:${enLead}|(?:do(?:n['’]?t| not) forget|remember|be sure|make sure) to|make sure (?:you|u)|(?:are|will) you able to|i (?:want|need) (?:you|u) to|tomorrow|tonight|later|in (?:an?|\\d+|half an) (?:min(?:ute)?|hour)s?|(?:at|by|around) \\d+(?:[:.]\\d+)?(?: ?[ap]\\.?m\\.?)?|(?:on |every |this |next )?(?:morning|evening|night|day|(?:mon|tues|wednes|thurs|fri|satur|sun)day))(?![a-z])[\\s:]*`
);
const enCall =
  /(?:remind (?:me|us)|wake (?:me|us)(?: up)?|get me up|(?:give|send) me an? (?:wake-?up call|reminder|nudge|shout)|nudge me|ping me|set (?:me )?(?:up )?(?:an?|the|my) (?:[a-z]+ )?(?:alarm|reminder|timer))(?![a-z])/iy;
// “In 20 minutes tell me to take the cake out”. Without a time in front of it, this is advice: “tell me to calm down”.
const enTellMe = /tell me (?=to\b)/iy;
const enAndCall = /\s(?:and|then|so)\s(?=(?:(?:please|pls|then|can you|could you) )*(?:remind|wake) (?:me|us)\b)/i;
const enClock =
  /\b(?:tomorrow|tonight|noon|midnight|o['’]?clock|later|on time|in (?:an?|\d+|a few|half an|two|three|five|ten) (?:min(?:ute)?|hour|day|week)s?|(?:at|by|around|for) (?:\d|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half)|\d{1,2}(?:[:.]\d\d)? ?[ap]\.?m|(?:every|each|this|next) (?:morning|afternoon|evening|night|day|week|month|hour)|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|on the \d)\b/i;
const enRecalls = /^\s*(?:again\b|what|who|which|whose|how|why|where|when|if|whether|of\b|you\b)/i;
const asksWhat = /什么|啥|哪|谁|多少|来着|\b(?:what|which|who|whose|where)\b/i;
const enHeart =
  /\b(?:not to|don['’]?t|never|stop|how (?:useless|stupid|worthless)|that i(?:['’]m| (?:am|can|did|made|matter|survived|deserve))|alone|loved?|enough|worth(?:y|it)?|okay|strong|breathe?|myself|kind|smile|happy|proud|alive|him|her)\b/i;
// `only`: the whole message asks for it, with a time, so the answer is written.
// `also`: it is asked for and other things are said too, or no time. The reply speaks to those and says that Momo cannot remind.
// `care`: it may as well be a story, or a wish to be comforted. The reply says so only in place of a promise.
export type Reminding = 'only' | 'also' | 'care';
export function reminding(input: string): Reminding | undefined {
  const text = simplified(input.trim()).replaceAll('您', '你');
  if (!text || text.length > 2000) return;
  let asks = false;
  let bare = false;
  let timed = false;
  let more = false;
  let care = false;
  let sure = false;
  let habit = false;
  let usual = false;
  let coming = false;
  let able = false;
  for (const part of clausesOf(text).flatMap(c => c.text.split(enAndCall))) {
    const at = skip(part, 0, isTalk, isClock, isAround, isEnLead);
    const after = (kind: RegExp) => {
      kind.lastIndex = at;
      return kind.exec(part) ? tidy(part.slice(kind.lastIndex)).replace(/[吗么吧呗呀啊哦]+$/u, '') : undefined;
    };
    const clock = zhClocked.test(part) || enClock.test(part);
    timed ||= clock;
    const soon = zhComing.test(part) || enComing.test(part);
    coming ||= soon;
    if (zhLater.test(part)) {
      // “我怕忘了他的声音，别让我忘了” is no matter of time.
      if (/别让我/.test(part) && !zhComing.test(text) && !zhAnHour.test(text)) return;
      asks = more = true;
      sure ||= zhToMomo.test(text) || /别让我/.test(part);
      continue;
    }
    const call = after(zhCall);
    const alarm = zhSet.test(part) ? after(zhAlarm) : undefined;
    const en = after(enCall) ?? (enClock.test(part.slice(0, at)) ? after(enTellMe) : undefined);
    const said = call ?? alarm ?? en;
    if (said === undefined) {
      // “提醒我，明天九点开会” gives the thing after the asking.
      const thing = bare && clock && part.length < 16 && !/[我好太很]/.test(part) && !zhHeart.test(part);
      more ||= at < part.length && !thing && !aside.test(part) && !zhLate.test(part);
      continue;
    }
    const before = part.slice(0, at);
    if (call !== undefined) {
      if (zhRecalls.test(call) || zhTheOneWho.test(call)) return;
      const whose = call.includes('的') && zhSaysOfIt.test(call.slice(call.indexOf('的')));
      const reminds = /^[提题]醒/.test(part.slice(at));
      const up = call.slice(skip(call, 0, isClock, isAround));
      if (!reminds && !zhUp.test(up) && !(zhClocked.test(before) && zhOnce.test(up))) return;
      bare = !call || call === '一下';
      // “帮我记住周五取快递，到时候提醒我”: who is asked stands in the other clause.
      const told =
        zhToMomo.test(before) || zhEndsAsking.test(part) || (/到|届时|提前/.test(before) && zhToMomo.test(text));
      // “提醒我晚上八点吃药” asks by itself. Anything in front of it may be a habit: “每天提醒我吃药”.
      sure ||= told || soon || (reminds && !at && !whose);
      able ||= /[会能可]/.test(before) && /醒/.test(part);
      habit ||= zhHabit.test(part);
      usual ||= zhUsual.test(part) || whose || part.startsWith('把', at) || /[他她它]/.test(call);
    } else if (alarm !== undefined) {
      if (zhRecalls.test(alarm)) return;
      habit ||= zhHabit.test(part);
      sure ||= !habit || zhToMomo.test(before);
    } else {
      if (enRecalls.test(said)) return;
      const reminds = /^(?:remind|nudge|ping|tell)/i.test(part.slice(at));
      bare = !said && !/alarm|reminder|timer|wake|up/i.test(part);
      habit ||= enUsual.test(part);
      usual ||= !reminds && !enOnlyTime.test(said);
      sure ||= soon || enToMomo.test(part) || !(habit || usual) || (reminds && /^(?:to|about)\b/i.test(said));
    }
    care ||= zhHeart.test(said) || enHeart.test(said);
    asks = true;
  }
  // “我忘了那首歌叫什么，提醒我一下” asks what it was. “你会提醒我吗” does not.
  if (!asks || (bare && ((!timed && !able) || asksWhat.test(text)))) return;
  sure ||= coming && !habit;
  if (care || (!sure && (habit || usual || more))) return 'care';
  return timed && !more ? 'only' : 'also';
}
// A time still to come, or fear of forgetting it. A promise in the draft may then answer a request that no rule knows, and
// whoever asked hears that it cannot be kept.
const zhAnHour = /今晚|(?:周|星期|礼拜)[一二三四五六日天]|[\d零一二两三四五六七八九十半](?:点|号|[:：]\d)/;
const zhForgets = /(?:老是?|总是?|容易|又|怕|经常)忘|忘性|记性|睡过头|起不来|迟到/;
const enForgets = /\b(?:(?:always|keep|often|might|will|i'll) forget\w*|oversle\w+)\b/i;
export const couldUseReminder = (input: string) => {
  const text = simplified(input);
  return [zhComing, zhAnHour, zhForgets, enComing, enClock, enForgets].some(rule => rule.test(text));
};

// Somebody in danger or saying goodbye is not asking for a note, whatever the words are. Nothing of it is stored.
export function noteRequest(input: string): NoteRequest | undefined {
  if (inDistress(input)) return;
  const remind = reminding(input);
  if (remind === 'only') return { kind: 'remind' };
  const found = asked(input);
  // “我妈住院了，别忘了周五提醒我去看她”: what was asked for is the reminding, and a note of it would promise that.
  const first = remind && found?.kind === 'note' ? clausesOf(found.text)[0]?.text.split(enAndCall)[0] : undefined;
  return first && reminding(first) ? undefined : found;
}
// “剪了 好秃hhh”, “累死我了”, “上次买错了”, “我先走了”: said around the thing, and nothing to keep.
const chatter =
  /^(?:(?:[哈h呵嘿呜哇嗷哦啊]|66|omg|lol|笑死|绝了|救命|天[啊哪呐]|服了|无语|真是的?|气死)(?:我了?|了|[啊呀哦呢吧哈h呵嘿呜哇嗷6]|真是的?)*$|[^,，\d]{0,4}(?:死(?:我|人)?了|[累困饿烦热冷秃丑]了?)[啊呀哦呢哈h]*$|(?:今天|最近)?[好太真](?!像|歹|多|几|不容易)[^,，\d]{1,3}[啊呀了哦呢哈h]*$)|(?:绝了|笑死|服了|无语|离谱)[啊呀哦呢哈h]*$|^(?:上[次回]|刚才|刚刚|那次)|^我?(?:先|这就|马上|得|要)(?:去|走|睡|忙|撤|下|上楼|上班|干活)[^,，\d]{0,4}$/i;
// “烦死了”, “我这脑子不行了”, “一天到晚丢三落四”: why it should be kept, or only how they feel. And “好了晚安”, “行了我去忙了” end the
// talk. Neither is part of a note.
const grumbles =
  /^(?:(?:真是?|好|太|都|快|要|我|又|也|可|这日子|今天|最近){0,4}(?:[烦气累困急愁忙吓恶]|头[疼大])(?:死|坏|疯|炸|懵|心)?(?:我|人|个人)?[了的啊呀哦唉啦]{0,3}|我?(?:这|最近|现在|的)?(?:个|破)?(?:脑子|记性|脑袋|忘性)[^,，\d]{0,8}|我?(?:真是?|老是?|总是?|一天到晚|整天|成天|天天|最近){1,3}(?:丢三落四|忘事?|糊涂|晕|记不住)[了的啊呀]{0,2}|(?:这个?|它)?(?:真的?|太|很|挺|特别|非常|超|蛮){1,2}(?:重要|有用|要紧|关键)[了的啊呢哦]{0,2}|(?:真是?|我|也是|可){0,3}(?:丢三落四|服了|无语|无奈|崩溃|受不了|没办法|没救|倒霉|醉了)[了啊我的]{0,2})$/;
const endsTalk =
  /^(?:(?:好|行|嗯|ok)[了啦吧]?|那|先|就|今天|我|要|得|这就){0,5}(?:就?这样|晚安|睡[觉了啦]{1,2}|拜拜?|再见|回见|回头聊|不[说聊][了啦]|没(?:别的)?事了|谢谢?你?|谢啦|辛苦[了啦你]{0,2}|(?:去|走|撤|忙|下)(?:睡|忙|洗|吃|上班|干活|做饭|开会|工作|休息|歇|线|了|啦)[^,，\d]{0,4})[啊呀哦呢哈吧咯了啦~]{0,3}$/i;
const bare = (text: string) => withoutEnd(simplified(text), /[\s…。.!！~～?？]/u);
const talksOnly = (text: string) => grumbles.test(bare(text)) || endsTalk.test(bare(text));
// The words without the talk around them. Nobody ends a talk before the thing to keep. Nothing is left of mere grumbling.
function withoutTalk(text: string) {
  const pieces = spokenPieces(text);
  const first = pieces.findIndex(piece => !grumbles.test(bare(piece.text)) && !aside.test(bare(piece.text)));
  const last = pieces.findLastIndex(piece => !talksOnly(piece.text) && !aside.test(bare(piece.text)));
  if (first < 0) return '';
  return tidy(text.slice(pieces[first]!.start, last >= first ? pieces[last + 1]?.start : undefined));
}
// “斗地主呢 帮我记一下分”: what they are doing. After the asking it may be the reason: “别忘了给我妈打电话，她等着呢”.
const doingNow = /^[^,，\d]{1,8}呢$/;
const asksBack = (c: Clause) =>
  question.test(c.text) ||
  /你(?:觉得|说|看|猜)|行不行|好不好|要不要|咋|啥|没[啊呀有]?$|^(?:算|应该|大概|可能|估计)[^,，]{0,10}吧$/.test(c.text);
// A date, a number, a place or a rule: something that can be looked up again.
const states =
  /\d|[一二两三四五六七八九十几半](?:[月号点个件条块只天年楼层米平斤寸度]|周|公[分斤里]|厘米|毫米)|(?:周|星期|礼拜)[一二三四五六日天末]|[今明后]天|月[底初]|下[周个]|每|生日|(?<![就还可总老])是|在|要|得|叫|不(?:吃|喝|能|爱|喜)|喜欢|最爱|怕|放|停|借|欠|寄|送|交|还给|负责|约/;
const dated = /\d|(?:周|星期|礼拜)[一二三四五六日天末]|[今明后]天|月[底初]|[月号]/;
// “周三晚上那顿也记上”. “周三的课我也记下来了” says who did.
const asksAlso = (thing: string, clause: string) =>
  dated.test(thing) && !/[我咱俺他她它们师人]$/.test(thing) && /[也都]记(?:上|一下|下来?|着)[吧啊哈呗]?$/.test(clause);
// What comes after the asking, until something else begins: a question, a story, another request.
function following(clauses: readonly Clause[], at: number, plain: (c: Clause) => boolean) {
  const found: Clause[] = [];
  const ends = (c: Clause | undefined) => !c || !plain(c) || asksBack(c) || chatter.test(c.text) || !!reminding(c.text);
  for (const [i, c] of clauses.entries()) {
    if (i <= at) continue;
    // “帮我记住豆豆不吃鸡肉 上次吐了 牛肉可以吃”: why, and then more of it.
    const next = clauses[i + 1];
    if (ends(c) && !(/^(?:上[次回]|那次)/.test(c.text) && !ends(next) && /[不没可能只]/.test(next!.text))) break;
    found.push(c);
  }
  return found;
}
// What stands right before the asking and belongs together. “今天累瘫了 我周五交报告 记一下” begins with 我周五.
function leading(text: string, clauses: readonly Clause[], at: number, plain: (c: Clause) => boolean) {
  const found: Clause[] = [];
  for (let i = at - 1; i >= 0; i--) {
    const c = clauses[i]!;
    if (!plain(c)) {
      if (found.length) break;
      continue;
    }
    if (asksBack(c) || chatter.test(c.text) || doingNow.test(c.text)) {
      if (found.length) break;
      continue;
    }
    // “今天也不全是坏事，老师夸我了。22号聚餐，记一下”: a full stop ends the matter once there is something to look up.
    const next = found[0];
    if (
      next &&
      found.some(x => dated.test(x.text)) &&
      /[。\n]/.test(text.slice(c.end, next.start)) &&
      !lasting.test(c.text)
    )
      break;
    found.unshift(c);
  }
  return found;
}
// “…夸我了。记一下啊，22号聚餐”, “累死了 对了记一下 周五交报告”: the asking begins something new.
function restarts(text: string, clauses: readonly Clause[], at: number, led: readonly Clause[]) {
  const asking = clauses[at]!;
  const next = clauses[at + 1]!;
  // “帮我记个事”, “记一下:” say that it is still to come.
  if (/[:：]$|记(?:一?个|一?件)/.test(asking.text)) return true;
  if (!states.test(next.text) && !unsavedKind(next.text)) return false;
  const stopped = /[。！!？?…~～\n]/.test(text.slice(clauses[at - 1]!.end - 1, asking.start));
  const opened = /^(?:对了|哦?对|那个|话说|还有|另外|哎|诶|顺便|btw)/i.test(asking.text);
  return stopped || opened || !led.some(c => states.test(c.text));
}
// They asked outright all the same, so the reply says that it was not written down.
export const withheldNote = (input: string) => inDistress(input) && !!asked(input, true);
function asked(input: string, withheld = false): NoteRequest | undefined {
  // Read in simplified characters, and kept in the ones the user wrote.
  const text = simplified(input.trim());
  if (!text || text.length > 2000) return;
  const zh = /\p{Script=Han}/u.test(text);
  if (
    !zh &&
    /\b(?:do|did|does|have|has) (?:you|u) (?:still )?remember|\b(?:i|she|he|we|they|people) (?:will |can |do |just |still |never |always )*remember|\b(?:don['’]?t|do not|no need to) (?:remember|note|save|write)\b/i.test(
      text
    )
  )
    return;
  // Whether and what is kept is decided on the words between the marks. What is kept is copied from the message.
  const clauses = clausesOf(text)
    .flatMap(dictation)
    .map(c => ({ ...c, text: asYouAndMe(c.text.replaceAll('：', ':')) }));
  let polite = false;
  let pointed = false;
  let noted = 0;
  // Worked out once, not for each of a long row of clauses.
  let held: boolean | undefined;
  const holdsPrivate = () => (held ??= !!unsavedKind(text));
  let at = -1;
  // Where the content starts and ends inside the asking clause, when it holds some.
  let own: { start: number; end: number; last?: true } | undefined;
  for (const [i, c] of clauses.entries()) {
    const inside = (said: string) => {
      const from = c.text.lastIndexOf(said);
      return { start: c.start + from, end: c.start + from + said.length };
    };
    // “我老记不住 帮我记一下…”, “记一下…别记错了”: one that asks for nothing does not undo the one that does.
    if (zh && notAsked.test(c.text)) continue;
    if (zh) {
      const asks = onlyAsks(c.text);
      if (asks) {
        const alone = !clauses.some((x, n) => n !== i && !aside.test(x.text));
        polite = strong.test(c.text) || /别忘|:$/.test(c.text);
        // “记住了” is the user saying so, and “记住就好” is a remark.
        if (!polite && !asks.pointed && (/了[?？]?$/.test(c.text) || (alone && /就[行好]/.test(c.text)))) {
          // “我住……路12号，记住了” is meant either way, and it is not kept.
          // Each time everything before it is read, so not for a long row of them.
          if (i > 0 && /了$/.test(c.text) && ++noted <= 8 && unsavedKind(text.slice(0, c.start)))
            return { kind: 'sensitive' };
          continue;
        }
        pointed = asks.pointed;
      } else {
        const object = c.text.match(zhObject);
        const start = asksWith(c.text);
        const recall = c.text.match(zhRecall);
        const tail = c.text.match(zhTail);
        if (object) {
          polite = strong.test(object[1]! + object[3]!);
          const said = object[2]!.replace(/(?:的)?(?:这件|这个|那件)(?:事情?|安排)$/, '');
          if (new RegExp(`^${pointer}$`).test(object[2]!)) pointed = true;
          else own = { ...inside(said), last: true };
        } else if (start && !/^(?:住|得|不|过|性|忆)/.test(start.said)) {
          polite = strong.test(start.lead) || start.dictated;
          const said = start.said;
          const named = said.match(new RegExp(`^${pointer}[:\\s]+(.+)$`));
          if (named && !/^那/.test(said)) own = inside(named[1]!);
          // “记一下别约我”, “记着省得又找不到” and “帮我记着页码” ask for what was said before them.
          // In “帮我记一下分 三比二” the thing follows.
          else if (
            i === 0 ||
            !(
              /^(?:别|不要|监督|提醒|到时候|省得|免得|不然|以防|怕)/.test(said) ||
              (said.length < 4 && (!clauses[i + 1] || asksBack(clauses[i + 1]!) || states.test(clauses[i - 1]!.text)))
            )
          )
            own = inside(said);
        } else if (recall && (recall[1] || strong.test(c.text) || /^[我咱俺]/.test(clauses[i + 1]?.text ?? ''))) {
          polite = true;
          if (recall[1]) own = inside(recall[1]);
        } else if (tail && (/[你您请帮替]|麻烦|拜托|给我/.test(tail[2]!) || asksAlso(tail[1]!, c.text))) {
          // “老板说你给我记好了”
          if (givesWord(tail[1]!) || toAnother.test(c.text)) return;
          polite = true;
          // The asking stands between this and whatever follows, so the note ends here.
          own = {
            last: true,
            start: c.start,
            end: c.start + tail[1]!.replace(/(?:哈{2,}(?!哈)|这个|这条|这件事|这事儿?)+$/, '').length
          };
        } else if (/^[^我你]{2,12}记(?:一下|下来?|个)$/.test(c.text) && clauses[i + 1] && holdsPrivate()) {
          // “银行卡号记一下，6222……”
          return { kind: 'sensitive' };
        } else continue;
      }
      // “我闺蜜跟我说 记住 …” is somebody else asking.
      if (i > 0 && byOther(clauses[i - 1]!.text) && !aside.test(clauses[i - 1]!.text)) return;
    } else {
      const plainAsk = c.text.replace(/[\s:?]+$/, '');
      const start = c.text.match(enAskWith);
      if (/\b(?:remember|forget) when\b/i.test(plainAsk)) return;
      if (enAsk.test(plainAsk)) {
        pointed = new RegExp(`\\b${enPointer}\\b`, 'i').test(c.text);
        polite = /\b(?:please|pls|can|could|would|for me)\b|:$/i.test(c.text);
      } else if (start) {
        if (rules.test(start[2]!)) return { kind: 'rules' };
        const said = start[2]!.replace(new RegExp(`(?:\\s+${enEnd})+$`, 'i'), '');
        // “Remember when we met”, “Don't forget to eat” and “Remember me?” keep nothing.
        if (
          /^(?:when|how|the time|to|me|us|if|you|who|why)\b/i.test(said) ||
          asksToMake(start[1]!, said, clauses.slice(i + 1).find(x => !aside.test(x.text))?.text) ||
          (/^keep$/i.test(start[1]!) && !/^(?:in mind|that)/i.test(said))
        )
          return;
        if (new RegExp(`^${enPointer}$`, 'i').test(said)) pointed = true;
        // “pls remember his name” after saying it.
        else if (i > 0 && /^(?:his|her|its|their|the) \w+$/i.test(said)) pointed = false;
        else own = inside(said);
        // “save this: …” is dictation.
        polite =
          /^(?:please|pls|can|could|would|would)\b/i.test(c.text) ||
          /\b(?:this|that|it|down|remember|note)\s*:/i.test(c.text);
      } else {
        const tail = c.text.match(enTail);
        if (!tail || /\b(?:to|you|must|should|always|never|will|i|i['’]ll)$/i.test(tail[1]!)) continue;
        polite = true;
        own = { start: c.start, end: c.start + tail[1]!.length };
      }
    }
    at = i;
    break;
  }
  if (at < 0 || clauses.slice(at + 1).some((c, n) => takesBack.test(c.text) || (!n && c.text === '算了'))) return;
  const plain = (c: Clause) =>
    !aside.test(c.text.replace(/[…\s?？]+(?=\p{Script=Han})|[…?？]+$/gu, '')) &&
    !talksOnly(c.text) &&
    !new RegExp(`^${zhPolite}+$`, 'i').test(c.text);
  const before = clauses.slice(0, at).filter(plain);
  const later = clauses.slice(at + 1).filter(plain);
  // “请记住我啊，我怕狗”: the words after it are what to keep, unless they are about Momo and the user.
  const alone = !!own && person.test(text.slice(own.start, own.end).replace(/[啊哦呀呢吧啦\s]+$/u, ''));
  if (alone) {
    if (!later.length || before.length || later.some(c => c.text.includes('你') || !about.test(c.text))) return;
    // A goodbye is left to the reply model, which says that nothing was written down if it was asked outright.
    if (
      !withheld &&
      !later.some(c => unsavedKind(c.text)) &&
      (!later.some(c => lasting.test(c.text)) || later.some(c => leaving.test(c.text)))
    )
      return;
    own = undefined;
  }
  // “快递到了帮我记一下 放在门口鞋柜上”, “购物清单帮我记一下 鸡蛋 牛奶”: the front only says what it is about.
  const front = own?.last && text.slice(own.start, own.end);
  const list = front && !states.test(front) && strong.test(clauses[at]!.text) ? following(clauses, at, plain) : [];
  if (front && list.length && !/[帮给替]$/.test(front)) {
    const rest = text.slice(list[0]!.start, list.at(-1)!.end);
    const both = [front, rest].map(tidy).join('，');
    const problem = noteProblem(both);
    if (problem === 'sensitive' || problem === 'long') return { kind: problem };
    if (!problem && !toMomo.test(front) && !question.test(both))
      return { kind: 'note', text: [front, rest].map(part => asWritten(input, tidy(part))).join('，') };
  }
  // What was said before the asking, or after it. With its own words, whatever follows directly belongs to them.
  let from: number;
  let to: number;
  const after = following(clauses, at, plain);
  const led = leading(text, clauses, at, plain);
  if (own) {
    const joined = before.length > 0 && !(zh ? asksWith(clauses[at]!.text) : enAskWith.test(clauses[at]!.text));
    from = joined && led.length ? led[0]!.start : own.start;
    to = (!own.last && after.at(-1)?.end) || own.end;
  } else {
    const first = after.length && (!before.length || restarts(text, clauses, at, led)) ? after : led;
    const all = first.length ? first : before.length ? before : later;
    if (!all.length || (pointed && !before.length && !later.length)) return { kind: 'previous' };
    from = all[0]!.start;
    to = all.at(-1)!.end;
  }
  // “能帮我记住我怕狗吗” is a request, and its 吗 belongs to the asking.
  const could = /^(?:你|您|momo|那|请)*(?:能|可以|可不可以|能不能)/i.test(clauses[at]!.text);
  // “Remember the sunset we watched?” asks whether Momo does.
  if (!polite && !could && /[?？]\s*$/.test(text.slice(from, to))) return;
  const typed = tidy(could ? text.slice(from, to).replace(/[吗么][?？]?$/, '') : text.slice(from, to));
  const said = withoutTalk(typed) || typed;
  const plainSaid = said.replaceAll('：', ':');
  if (!said || new RegExp(`^${zh ? pointer : enPointer}$`, 'i').test(plainSaid)) return { kind: 'previous' };
  const problem = noteProblem(said);
  if ((!problem || problem === 'manner') && (givesNothing(plainSaid) || zhToMake.test(plainSaid))) return;
  if (problem === 'rules' || (problem === 'manner' && !polite)) return { kind: problem };
  // “我妈的右手动不了” is no remark about learning something by heart, and neither is “请记住：不知道就说不知道”.
  const dictated = /[:：]\s*$/.test(text.slice(0, from));
  const learned = problem === 'sensitive' ? said.replace(/不[住了]/g, '') : said;
  if (question.test(said) || (!dictated && learning.test(learned))) return;
  // “租金一万一了，你记着” and “记一下张姐的电话……” need no word that says who it is about.
  const outright =
    // “记一下 它不吃鸡肉”, “记一下 wifi 名字是小猫”: the request stands alone and a fact stands beside it.
    ((!own || /^记一下[\s:]/.test(text)) && states.test(said) && !toMomo.test(said)) ||
    (problem === 'sensitive' &&
      (/\d|[零一二两三四五六七八九十百千万]{2}/.test(said) || /你|记(?:一?下|个)|存/.test(clauses[at]!.text)));
  if (!polite && !outright && (toMomo.test(said) || !about.test(said))) return;
  if (problem === 'sensitive') {
    const less = withoutSum(said);
    if (less) return { kind: 'note', text: less.map(part => asWritten(input, part)).join('，'), less: true };
  }
  if (problem) return { kind: problem };
  const start = text.indexOf(said, from);
  return { kind: 'note', text: input.trim().slice(start, start + said.length) };
}
// “鞋柜宽 80 记一下 你觉得买白的好看不”: something else is asked as well, and it gets an answer behind the one about the note.
// Waking and reminding have a written answer of their own, and so has whether Momo remembers.
export function asksBesides(input: string) {
  const request = noteRequest(input);
  if (!request || request.kind === 'remind') return false;
  const kept = request.kind === 'note' ? simplified(request.text) : '';
  return clausesOf(simplified(input.trim())).some(
    c =>
      (/[?？]$/.test(c.text) || asksBack(c)) &&
      c.text.length > 3 &&
      !kept.includes(c.text) &&
      !onlyAsks(asYouAndMe(c.text)) &&
      !asksWith(asYouAndMe(c.text)) &&
      !enAsk.test(c.text) &&
      !enAskWith.test(c.text) &&
      !aside.test(c.text) &&
      !reminding(c.text) &&
      !asksIfRemembered(c.text)
  );
}

// A message that speaks of remembering without a rule having caught it. A reply may then not claim that it was kept.
// “还记得……吗” asks about something from before and keeps nothing either way.
const recalling =
  /(?:还|记不)记得|(?<![能会要]|可以|帮我|请)记得[^。！!?？\n]*(?:吗|么|[?？])|\b(?:do|did|don['’]?t) you (?:still |even )?remember\b|^\s*remember\b[^.!?\n]*\?/gi;
// Somebody remembers, or does not, or was told to: “我记得小时候常来这里”, “我妈总是记得给我留灯”, “老师说记得带作业本”. “你记得”,
// “帮我记得” and “我爸生日记得提醒我” may ask for something, so they are not here.
const someone = '(?:[他她佢]们?|[爸妈爷奶公婆哥姐弟妹叔姨姑舅]|朋友|同事|同学|室友|老师|老板|孩子|儿子|女儿|大家|别人)';
const seldom =
  '(?:还|都|也|只|就|总是?|老是|一直|经常|依稀|隐约|好像|似乎|明明|仍然|从来|永远|居然|竟然|已经|不|没|未|唔|太|完全|早就|真的|现在|谁|会|能|每天|成日){0,5}';
const remembering = new RegExp(
  `(?:(?<![帮让叫替给跟醒])我们?|${someone})${seldom}记得|记得很?清` +
    // Care for the other one, and that is the whole message: “记得吃饭”. “记得吃药” may be meant as a reminder.
    `|^\\s*(?:你|您)?(?:自己)?(?:也|要|一定|千万){0,2}记得(?:要|也|先|多|每天|按时|好好|早点|早些){0,2}(?:吃|喝|睡|休息|带|穿|关|锁|洗|锻炼|照顾|保暖)[^,，。！!？?\\n我咱你您药\\d]{0,6}[。！!~～\\s]*$` +
    "|\\b(?:i|we|he|she|they)(?: (?:still|always|never|only|just|really|even|barely|hardly|vaguely|will|would|can|could|do|did|can['’]?t|cannot|(?:do|did|could|would|wo)n['’]?t)){0,3} remember\\b" +
    '|^\\s*remember when\\b(?! my\\b)',
  'gi'
);
const told = new RegExp(
  `${someone}[^,，。！!？?\\n你您]{0,12}(?:说|叮嘱|嘱咐|提醒|让|叫|催)(?:我们?)?(?:记得|别忘)`,
  'g'
);
// “我妈说记得交水费，你提醒我” passes it on to Momo.
const passedOn =
  /[你您][^,，。！!？?\n]{0,4}提醒|[,，。！!？?\s](?:那|请|麻烦|到时候?|明天|今晚|晚上|早上|再){0,3}提醒我|别让我忘/;
// A record there is already, or one somebody else makes: 聊天记录, “我负责做记录”, “打破了自己的记录”. One that is to be made is
// asked for: “做个记录，我今天体重60”, “把这个写进记录”, “你都记录下来”.
const aRecord = new RegExp(
  '(?:(?<!^|[\\s,，。！!？?想要来再先做个份笔进到都也就]|[帮请你替给][^,，。！!？?\\n]{0,6})' +
    `|(?<![帮请你替给][^,，。！!？?\\n]{0,6})(?:(?:破|刷新|创下?)了?[^,，。！!？?\\n]{0,8}|负责[^,，。！!？?\\n]{0,6}|${someone}[^,，。！!？?\\n你您]{0,8}` +
    '|我们?(?:每[天晚次周]|一直|平时|最近|以前|从来|都|会|在|有|没|不|也){1,4}(?:做|写)?))' +
    '记录(?!一?下|[:：\\s]|我)',
  'g'
);
// When in doubt it counts as a request: to be told that nothing was kept does less harm than to believe that it was.
export function mentionsKeeping(input: string) {
  // “男主临终说 记住 我叫冯远” is said to somebody in a film.
  const read = simplified(input);
  const others = voicesIn(read).filter(
    ({ voice, text }) => voice === 'theirs' && /^(?:请|你|给我|都|一定)*记/.test(text)
  );
  const text = others
    .reduce((left, { text }) => left.replace(text, ' '), read)
    .replace(/(?<![你您][^,，。！!？?\n]{0,4})记[得不]住|叫[\s“「《]{0,2}记[得住][我你他她它]/g, '，');
  return /记(?:住|下|着|得|好|录|上|牢|到|低|一|个|[\s:：])|[寄计]一下|留个?底|存一下|别忘|\b(?:rem(?:em)?ber|notes?|jot|save|keep|store|write (?:this|that|it) down|do(?:n['’]?t| not) forget)\b/i.test(
    (passedOn.test(text) ? text : text.replace(told, ' '))
      .replace(recalling, ' ')
      .replace(remembering, ' ')
      .replace(aRecord, ' ')
  );
}

// ── “帮我记住这个” ─────────────────────────────────────────────────────────────────────────────────────────────
// The separate things in the message before. One is kept. More than one is asked about. None is said so.
export function thingsSaid(input: string) {
  if (inDistress(input)) return [];
  const own = noteRequest(input);
  if (own) return own.kind === 'note' ? [own.text] : [];
  // The cuts are made in the message itself, so what is kept stays as it was written.
  const cut = '\uE000';
  const ends = /(?<=[。！？!?；;\n])|(?<=[a-z][.])\s+|[,，](?=还有|另外|对了|而且|也|还(?!是|好|行))/giu;
  return replaceRead(input, ends, () => cut)
    .split(cut)
    .map(typed => withoutTalk(tidy(typed)))
    .filter(typed => {
      const part = simplified(typed);
      return (
        part &&
        !question.test(part) &&
        /[\p{L}\p{N}]{2,}/u.test(part) &&
        !filler.test(part) &&
        !/^(?:请|别忘了?|记住)*(?:记住|别忘了?)[我咱俺]们?$/.test(part) &&
        !givesNothing(part)
      );
    });
}
// “要我帮你记下来吗” from Momo, and a yes to it. Neither names the thing: it stands in what the user said before.
const offers =
  /(?:要不要|需不需要|需要|想不想|想要?|要)(?:不要)?(?:让?我)?(?:帮你|替你|给你)?(?:把[^,，。!！?？]{1,12}?)?(?:先)?(?:记|写|存)(?:下来?|住|一下|着|上|个)?[^,，。!！?？]{0,8}[?？]|\b(?:shall i|should i|want me to|like me to) (?:\w+ ){0,2}(?:write|note|remember|keep|save)\b[^.!?]{0,40}\?/i;
const agrees =
  /^(?:[好行嗯要对是来那你就请的呀啊吧哦呢哈了记下住着上谢\s,，。.!！~]|可以|麻烦|一下|[帮给]我|ok(?:ay)?|yes|yeah|sure|please)+$/i;
export const takesOffer = (reply: string, input: string) =>
  input.length <= 16 &&
  offers.test(simplified(reply)) &&
  agrees.test(simplified(input)) &&
  !/不[要用]|别/.test(simplified(input));
// What they agreed to have written down. The day may stand in the message before: “小满周六过来” and then “我得去接她”.
export function offered(before: string, earlier?: string) {
  const text = withoutTalk(before);
  const day =
    /\d|(?:周|星期|礼拜)[一二三四五六日天末]|[今明后]天|[今明][早晚]|月[底初]|[月号]|\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun|to)day|tomorrow|tonight)\b/i;
  if (!text || !earlier || day.test(simplified(text))) return { text };
  const dated = spokenPieces(earlier).filter(
    piece => day.test(simplified(piece.text)) && !question.test(simplified(piece.text))
  );
  return dated.length === 1 ? { text: `${dated[0]!.text}，${text}`, both: true } : { text };
}
const filler =
  /^(?:好的?|嗯+|哦+|哈+|是的?|对的?|行|可以|谢谢你?|知道了|明白了?|没事|不是|没有|你好|早|晚安|ok(?:ay)?|yes|no|yeah|thanks?|thank you|hi|hello|sure)$/i;
// The answer to “which one”.
export function chosenThing(input: string, count: number): number[] | undefined {
  const text = tidy(simplified(input)).replace(/^(?:是|就|要|记|记住|帮我记)+/, '');
  if (/^(?:都|全都?|两个都|两件都|全部|both|all)(?:要|记|记住|记下|记下来|是|\s*of them)?(?:吧|了)?$/i.test(text))
    return Array.from({ length: count }, (_, i) => i);
  const match = text.match(
    /^(?:the )?(?:第)?([一二两三四五1-5]|first|second|third|fourth|fifth|one|two|three)(?:个|件|条| one)?(?:吧|就行|就好)?$/i
  )?.[1];
  if (!match) {
    if (/^(?:前(?:面)?(?:那)?一?(?:个|件))$/.test(text) && count > 1) return [0];
    if (/^(?:后(?:面)?(?:那)?一?(?:个|件)|最后一?(?:个|件))$/.test(text) && count > 1) return [count - 1];
    return;
  }
  const at = [
    ['一', '1', 'first', 'one'],
    ['二', '两', '2', 'second', 'two'],
    ['三', '3', 'third', 'three'],
    ['四', '4', 'fourth'],
    ['五', '5', 'fifth']
  ].findIndex(words => words.includes(match.toLowerCase()));
  return at < count ? [at] : undefined;
}

// Two notes say the same when only marks, spaces and case differ.
export const sameNote = (a: string, b: string) => {
  const key = (text: string) =>
    simplified(text.normalize('NFKC'))
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '');
  return key(a) === key(b);
};

// ── What Momo says ────────────────────────────────────────────────────────────────────────────────────────────
export type NoteOutcome =
  // `first`: nobody asked before in this account, so what can be kept is explained once.
  // `less`: an amount that was said with it was left out.
  | { kind: 'kept'; texts: string[]; first: boolean; less?: boolean }
  // Already there, as a note or as a fact.
  | { kind: 'known'; texts: string[] }
  | { kind: 'off' | 'sensitive' | 'rules' | 'manner' | 'remind' | 'long' | 'full' | 'nothing' }
  | { kind: 'which'; texts: string[] };
const quote = (language: ReplyLanguage, texts: readonly string[]) =>
  language === 'en' ? texts.map(text => `“${text}”`).join(' and ') : texts.map(text => `「${text}」`).join('和');
// Where a note can be found again, and once to an account what can be kept.
export const noteWhere = (language: ReplyLanguage, first: boolean) =>
  language === 'en'
    ? `You can check, reword or forget it under “Memory & data”.${first ? ` ${memoryScope(language)}` : ''}`
    : `想查看、改写或忘记，都在「记忆与数据」里。${first ? memoryScope(language) : ''}`;
export function noteReply(language: ReplyLanguage, outcome: NoteOutcome) {
  const en = language === 'en';
  switch (outcome.kind) {
    case 'kept':
      return en
        ? `Noted: ${quote(language, outcome.texts)}.${outcome.less ? ' I left the amount out.' : ''} ${noteWhere(language, outcome.first)}`
        : `记下了：${quote(language, outcome.texts)}。${outcome.less ? '里面的金额没有记。' : ''}${noteWhere(language, outcome.first)}`;
    case 'known':
      return en
        ? `I already have ${quote(language, outcome.texts)}, so I did not add it again.`
        : `${quote(language, outcome.texts)}我已经记着了，没有再记一遍。`;
    case 'which':
      return en
        ? `You mentioned more than one thing. Which should I keep? ${outcome.texts.map((text, i) => `${i + 1}. “${text}”`).join(' ')} You can say “the first” or “both”.`
        : `前面说了不止一件事，你想让我记哪一件？${outcome.texts.map((text, i) => `${i + 1}. 「${text}」`).join('')}说「第一件」或「都记」就行。`;
    case 'off':
      return en
        ? 'I did not keep that, because long-term memory is off. To have me remember things, tick “Allow long-term memory” under “Memory & data” and then tell me again.'
        : '这句没有记下，因为长期记忆是关着的。想让我记住，先在「记忆与数据」里勾选「允许长期记忆」，再跟我说一遍。';
    case 'sensitive':
      return en
        ? 'I did not keep that. Health, finances, identity numbers, contact details, passwords, door codes and other sensitive information are never kept, whether about you or anyone else.'
        : '这句没有记下。健康、财务、证件、联系方式、密码和开门的码这类敏感信息我都不保存，你自己的和别人的都一样。';
    case 'rules':
      return en
        ? 'I did not keep that. My rules are not something a conversation can change.'
        : '这句没有记下。我遵守的规则不会因为聊天里的一句话改变。';
    case 'manner':
      return en
        ? 'I did not keep that as a memory. How I talk is set under “Agent settings”, so it applies every time.'
        : '这句没有记成一件事。想让我一直这样说话，可以在「智能体设置」里写进说话风格，这样每次都管用。';
    case 'remind':
      return cannotRemind[language];
    case 'long':
      return en
        ? `I did not keep that, because it is longer than the ${noteLength} characters one memory can hold. Give me the short version and I will keep it.`
        : `这句没有记下，一条最多 ${noteLength} 个字。你说个短一点的，我来记。`;
    case 'full':
      return en
        ? `I did not keep that, because all ${noteLimit} places are taken. Forget a few under “Memory & data” and tell me again.`
        : `这句没有记下，已经记满 ${noteLimit} 条了。先在「记忆与数据」里忘掉几条，再跟我说一遍。`;
    case 'nothing':
      return en
        ? 'I am not sure what to keep. Tell me the thing itself, such as “Remember that I run by the river on weekends”.'
        : '我不确定你想让我记哪件事。直接说内容就行，比如「帮我记住我周末常去河边跑步」。';
  }
}

// ── Finding a note again ──────────────────────────────────────────────────────────────────────────────────────
// `now`: what became of the plan it is about, when that changed (MOMO-US-119). One that waits for the user again is not told
// with its new day. `at`: when the words were said, so that “明天” means the day it meant then.
// `off` with a title: one of several plans in it.
export type PlanNow = { title: string; date: string } | { title: string; off: true } | 'waits' | 'off';
export type StoredNote = { id: string; text: string; source: number; at: Date; now?: readonly PlanNow[] };
// How many notes one reply may carry (MOMO-US-118).
export const notesPerReply = 5;
const stop =
  /^(?:我的|我们|你们|他们|自己|什么|怎么|怎样|没有|不是|就是|可以|觉得|有点|一个|一下|这个|那个|哪个|哪里|哪些|记得|告诉|知道|时候|因为|所以|但是|真的|还是|已经|现在|今天|昨天|明天|最近|一直|喜欢|想要|应该|需要|能不|不能|常常|经常|[的了吗呢吧么是在和跟都也就还很有去来说做想要会能你我他她它]{2}|.?[的了吗呢吧么着].?|周末|早上|晚上|中午|下午|上午|下班|上班|回家|出门|今年|去年|明年|上次|下次|这次|每天|朋友|东西|事情|地方|the|and|for|are|was|his|her|him|she|has|had|did|not|but|you|our|how|who|why|can|get|got|its|out|off|own|per|one|two|all|any|too|now|new|old|ever|every|much|many|more|most|last|next|year|years|month|week|weeks|today|night|time|want|wanted|need|needs|make|made|only|also|into|over|than|then|because|always|never|still|even|this|that|have|having|with|your|about|been|really|told|said|remember|know|what|when|where|which|from|they|them|there|here|just|like|some|were|does|today|very|will|would|could|should|usually|often)$/i;
function terms(text: string) {
  const found = new Set<string>();
  const normal = text.normalize('NFKC').toLowerCase();
  for (const run of normal.match(/\p{Script=Han}+/gu) ?? [])
    for (let i = 0; i + 2 <= run.length; i++) if (!stop.test(run.slice(i, i + 2))) found.add(run.slice(i, i + 2));
  // The first five letters stand in for the stem: run, runs, running; weekend, weekends.
  for (const word of normal.match(/[a-z]{3,}/g) ?? []) if (!stop.test(word)) found.add(word.slice(0, 5));
  return found;
}
// Notes that share a word with the message, best match first, then the latest. Words that fit any topic do not count, or
// a passing “周末” would bring up everything ever said about weekends.
export function matchingNotes(input: string, notes: readonly StoredNote[]) {
  const wanted = terms(input);
  return notes
    .map(note => ({ note, shared: [...terms(note.text)].filter(term => wanted.has(term)).length }))
    .filter(({ shared }) => shared > 0)
    .sort((a, b) => b.shared - a.shared || b.note.at.getTime() - a.note.at.getTime() || b.note.source - a.note.source)
    .slice(0, notesPerReply)
    .map(({ note }) => note);
}
// One of them in a list that is read to the user. The plans stand in it with the days they have now.
export function noteInList(
  language: ReplyLanguage,
  { text, at, now }: Pick<StoredNote, 'text' | 'at' | 'now'>,
  zone?: string | null
) {
  const en = language === 'en';
  const days = daysMeant(text, at, zone ?? 'UTC').map(({ date }) => date);
  const more = now ? (en ? 'changed since' : '后来有变') : [...new Set(days)].join(en ? ', ' : '、');
  return more ? `${text}${en ? ` (${more})` : `（${more}）`}` : text;
}
// `zone`: where the user is. By the clock of the server a note from before eight in the morning in China is a day old.
export function noteLine(
  language: ReplyLanguage,
  { text, at, now }: Pick<StoredNote, 'text' | 'at' | 'now'>,
  zone?: string | null
) {
  const day = localDate(at, zone ?? 'UTC');
  const en = language === 'en';
  // “明天” is read on another day. Which one it was is worked out here, because a model counts badly.
  const meant = now ? [] : daysMeant(text, at, zone ?? 'UTC');
  const days = meant.length
    ? en
      ? ` There ${meant.map(({ said, date }) => `“${said}” is ${date}`).join(', ')}.`
      : `话里的${meant.map(({ said, date }) => `「${said}」是 ${date}`).join('，')}。`
    : '';
  const since = (now ?? []).map(plan =>
    plan === 'off'
      ? en
        ? ' The plan in it is not kept any more. Do not speak of it as still coming.'
        : '里面的安排后来没有留下，不要当成还要去。'
      : plan !== 'waits' && 'off' in plan
        ? en
          ? ` “${plan.title}” in it is not kept any more. Do not speak of that one as still coming.`
          : `里面的「${plan.title}」后来没有留下，不要当成还要去。`
        : plan === 'waits'
          ? en
            ? ' The plan in it has changed since, and the change waits for the user. Do not name the day from these words.'
            : '里面的安排后来改过，还在等用户确认，不要照原话说日子。'
          : en
            ? ` The plan in it has changed since. It is now “${plan.title}” on ${plan.date}, and that is what counts.`
            : `里面的安排后来改过，现在是 ${plan.date}「${plan.title}」，和原话不一样时以这个为准。`
  );
  return `${
    en
      ? `On ${day} the user asked you to remember, in their words: “${text}”. Only this is known. Do not add a place, a person, a time or a frequency they did not give.`
      : `用户在 ${day} 让你记住的原话：「${text}」。只知道这一句，不要补充没说过的地点、人物、时间和频率。`
  }${days}${since.join('')}`;
}
