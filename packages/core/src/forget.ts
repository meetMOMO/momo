import { worksOnWriting, type Saved } from './amend.js';
import { overlaps } from './events.js';
import type { FactKey } from './facts.js';
import type { ReplyLanguage } from './language.js';
import { matchingNotes, noteRequest } from './notes.js';
import { relationCues } from './understanding.js';
import { asksIfRemembered, asksWhatIsSaved, beforeQuestion, pieces } from './unsaved.js';

// MOMO-US-114: “忘掉我的名字”. Nothing is ever deleted from the chat, because the page first shows what goes along with it
// (MOMO-US-103). The user has to hear that, whatever a model would rather say. Pure functions: nothing is read or stored.
// `kept`: it names something Momo keeps, so the answer is written. `said`: it is about a person or about what was just said,
// which deserves a reply of its own, and the truth comes after it.
export type ForgetRequest = 'kept' | 'said';

const some = (...parts: string[]) => `(?:${parts.join('|')})`;
const has = (rules: readonly RegExp[], text: string) => rules.some(rule => rule.test(text));

// Only what is said to Momo counts, so everything before the verb has to be a way of asking. “我想忘掉他” is about the user,
// “老师把我的名字忘了” about somebody else, and both stop right there. A row of these words can be read in one way only, or
// a long one would take for ever.
const zhAsking = some(
  '那么?|好了?|好吧|嗯|哦|对了|算了|唉|哎|诶|喂|嘿|momo|,|拜托|麻烦|劳驾|辛苦|请|求|你|您|还是|就|快|赶紧|赶快|立刻|现在|马上|以后|今后',
  '顺便|先|也|都|全|再|直接|干脆|彻底|帮我|帮忙|帮个忙|替我|给我|能不能|能否|能|可不可以|可以|可否|是否可以|要不|不如|不然|方便的话|可能的话|要是可以|如果可以',
  '我(?:真的?|很|就|只|还是|其实)?(?:想要?|希望|要|宁愿|宁可|需要|允许|要求|求)(?:让|请|叫)?(?:你|您)|想让(?:你|您)|让(?:你|您)'
);
const zhAsks =
  /拜托|麻烦|劳驾|辛苦|请|求|帮|替我|给我|能|可以|可否|让|希望|想|要|允许|以后|马上|现在|赶|快|直接|干脆|彻底|不如/;
// “我想删掉你记的那条” asks as well. “我想忘掉……” never does.
const zhMine = `${zhAsking}*我(?:真的?|很|就|只|还是|其实)?(?:想要?|要|需要|得)`;
const zhForget = '(?:忘(?:掉|了|记|却|干净|光)|遗忘)';
const zhDelete = some(
  '删(?:除|掉|去|了|干净)?|抹(?:掉|去|除|了)|清(?:除|掉|空|理掉|理|了|干净|(?=一下))|去掉|移除|移走|擦(?:掉|除|去)|消(?:除|掉)|销毁',
  '撤(?:回|销|掉|了)|取消|作废|丢掉|扔掉|划掉|剔除|去除|拿掉|重置|清零'
);
const zhKeep = '(?:记得|记着|记住|记录|记|保留|保存|留着|留|存着|存|惦记着?)';
const zhStop = `(?:(?:别|不要|不用|不必|不需要|不许|不准|不该|不能|不想|停止|不再?)(?:再|继续|一直|总|老|还|被)*${zhKeep}|不(?:用|必|需要)再?知道)`;
const zhUnwanted = `我(?:真的?|很)?(?:不想|不希望|不愿意|不要|不需要)(?:(?:再|让)*(?:你|您)(?:再|继续|一直|总|老|还)*(?:${zhKeep}|知道)|再?(?:留着?|保留|存着?))`;
// Nothing but softeners may follow: “忘了带伞” and “忘了保存” are something else.
const zhEnd = '[掉了吧啦咯呗嘛呀啊哦噢呢就行好成可以吗么不一下干净光谢多拜托求你您麻烦都全部彻底算,]*';
const zhSoftened = /吧|呗|好[吗么不]|行[吗么不]|可以|成吗|一下|就行|就好|谢谢|拜托|麻烦/;
// “忘掉了吗”, “删了没” ask whether it is done.
const zhWhether = /了(?:吗|么|没有?)$|没有?$/;
const zhPlace = '(?:记忆|脑子|脑海|脑袋|心|记录|资料库?|数据库?|小本本|档案|名单)';
const zhWithin = '(?:里面|里头|那边|那儿|那里|这边|这儿|这里|[里中上])?';
const zhFrom = `从(?:(?:你|您|momo)的?${zhPlace}?|${zhPlace})${zhWithin}`;
// “从你的记忆里抹掉我前任”. “把他从记忆里抹掉” is advice to oneself.
const zhOutOf = new RegExp(`从(?:你|您|momo)的?${zhPlace}?${zhWithin}|(?<![他她它])从记忆${zhWithin}(?:删|清|移|去)`);
const zhVerb = `(?:${zhForget}|${zhDelete})`;
const zhAll = '(?:都|全|也|全部|彻底|统统|给我|给)*';
const zhForms = {
  // “把我的名字忘掉吧”
  before: new RegExp(`^(${zhAsking}*)(?:${zhFrom})?[把将](.+?)(?:${zhFrom})?${zhAll}(${zhVerb})(${zhEnd})(?:,.*)?$`),
  beforeMine: new RegExp(`^(${zhMine})[把将](.+?)(?:${zhFrom})?${zhAll}(${zhDelete})(${zhEnd})$`),
  // “从你的记忆里抹掉我前任”, “别再记着我的工作了”
  after: new RegExp(`^(${zhAsking}*)(?:${zhFrom})?(${zhVerb}|${zhStop})(?:一下)?([^,]*)(.*)$`),
  afterMine: new RegExp(`^(${zhMine})(${zhDelete})([^,]*)(.*)$`),
  unwanted: new RegExp(`^()(${zhUnwanted})([^,]*)(.*)$`),
  // “别把我的生日记在你那里”
  noted: new RegExp(`^${zhAsking}*(?:别|不要|不用|不必|不许|不准)再?把(.+?)(?:记|存|留|保存)(?:在.*|着|下来?|住|了)?$`),
  // “我的工作单位，麻烦你忘掉”
  topic: new RegExp(`^([^把]+?)(${zhAsking}*)(?:把(?:[它他她]|[这那][个条些]))?(${zhVerb}|${zhStop})(${zhEnd})$`),
  // “就当没听过”. “当我没说” is a way of taking something back, and nobody expects a deletion.
  untold: new RegExp(`^${zhAsking}*当作?(?:我|你|您)?(?:从来)?(?:没有?(?:听|告诉|跟|和|对)|不知道)`)
};

const zhMe = '(?:我(?:们|家)?|咱们?)';
// “你记的那个……”, “让你记住的……”, “告诉你的……”, “昨天跟你说的……”
const zhTold = [
  /(?:你|您|momo|帮我|替我|给我)[^,]{0,8}?(?:记(?!性)|存|保存|保留|知道|了解|掌握)[^,]{0,2}?(?:的|下|住|着|过)|让(?:你|您)[^,]{0,4}记|告诉(?:过|了)?(?:你|您)|(?:跟|和|对|向|给|同)(?:你|您)[^,]{0,4}(?:说|讲|提|聊|透露)/,
  /^(?:把|刚才?|刚刚|上次|之前|昨天|以前|上面|最近|今天)*(?:你|您)?记(?:的|下的|住的|下来的|录的|了的)/,
  /(?:你|您)(?:的?(?:脑子|脑海|脑袋|心)[里中]|对我)/
];
const zhAttribute = some(
  '名字|姓名|称呼|外号|绰号|昵称|小名|大名|全名|名|生日|年龄|岁数|年纪|属相|星座|血型|身高|体重',
  '工作(?:单位|地点|情况)?|单位|公司|职业|岗位|住址|地址|住处|住的地方|居住地|城市|老家|家乡|籍贯|学校|专业',
  '爱好|兴趣|喜好|口味|偏好|颜色|安排|计划|行程|日程|习惯|作息|信息|资料|隐私|情况|底细|手机号码?|电话号码?|电话|号码|行踪'
);
const zhKept = [
  // “我的名字”, “我以前的公司和住址”, “我妹妹的生日”
  new RegExp(
    `^(?:关于|有关)?(?:${zhMe}[^,]{0,8}?|[这那]个)${zhAttribute}(?:的|这|那|件|些|个|条|事|信息|资料|记录|情况|内容|之类|什么)*(?:(?:和|跟|还有|以及|与).*)?$`
  ),
  // “我叫什么”, “我住哪”, “我在哪上班”, “我喜欢跑步这条”
  /^我(?:就|现在|以前|之前|目前|平时|最|不|很|特别|从小)*(?:叫|姓|住|喜欢|爱(?!的)|讨厌|怕|属|多大|几岁|今年|哪年|在|来自|老家|养|是?(?:做|干)什么|是?(?:哪|谁))(?!.*的.{0,4}人)/,
  // “这条记忆”, “那条关于搬家的记忆”, “我喜欢跑步这条”
  /^(?:全部|所有)?记忆$|(?:[这那某一几两]条|(?:你|您|我)(?:的|那些)?|(?:最近|刚才|上面|所有|全部|之前)的?)(?:[^,]{0,10}的)?记忆(?!力|卡|棉|[里中])|.[这那]一?条(?:记录|记忆|信息)?$|^[这那]一?条.*[我你记]/,
  /^(?:[那这一]?条|那些|这些|所有|全部|一切)?的?(?:关于|有关)(?!他|她|它)[^,]{1,16}?(?:事|内容|信息|资料|东西|情况|一切|部分|记录|记忆|细节|那些|那条|那个|所有|话)/,
  // “我前男友的事”, “我哭过的事”, “我叫春林这件事”
  /^我们?的?(?:所有|全部|一切)?的?(?:事情?|一切)$/,
  /^我(?![^,]*[他她])[^,]{1,14}(?:的|那|这)(?:些|件|个|档子|点)?(?:事情?|情况|经历|信息|资料|细节|记录)$/
];
const zhSaid = [
  /^(?:我们?|咱们?)?(?:刚才?|刚刚|昨天|之前|上次|今天|上面|前面)*(?:说|讲|提|聊)(?:的|过|到)/,
  /^我?(?:刚才?|刚刚|上面|前面)(?:的|那|这|些|句|段|件|番|个)*(?:话|事情?|内容)?$/,
  /^[^他她它]{1,6}这个人$|^(?:小|老|阿)(?!时候|事)\p{Script=Han}{1,2}$/u,
  /(?:关于|有关|跟|和)(?:他|她|它)们?的?(?:事|一切|所有|部分|那些|内容|记忆)/,
  new RegExp(
    `^(?:关于)?我[^,]{0,8}?(?:${Object.values(relationCues)
      .map(({ source }) => source)
      .join('|')})[^,的]{0,3}$`
  )
];
// “忘掉我的烦恼” is a wish, not a task.
const zhFeelings = /烦恼|痛苦|悲伤|伤心|难过|过去|不开心|不愉快|压力|忧愁|负担|疲惫|自己/;
// People put the same request in many orders. Where no form above fits, a verb and something Momo knows or was told is
// enough, unless somebody else did it, it is the user's own forgetting, or it is asked about or ruled out.
const zhAnyOrder = new RegExp(`${zhVerb}|(?:别|不要|不用|不必|不需要)(?:再|继续)${zhKeep}`);
const zhMention = new RegExp(
  `记忆(?!力|卡|棉)|(?:你|您)(?:刚才?|刚刚|之前|帮我)*(?:记|存|知道|保存)|(?:告诉|跟|和|对)过?(?:你|您)|让(?:你|您).{0,4}记|${zhMe}(?:的|那个|这个|现在|以前|之前|自己)+${zhAttribute}|${zhMe}(?:叫|住|喜欢|讨厌)|(?:关于|有关)|(?:记|存)的(?:那|这)|(?:^|把)喜欢|这个人`
);
const zhDidWords =
  '真的?|就|都|也|又|还|已经?|刚才?|刚刚|差点|总是?|老是?|居然|竟然|好像|可能|早就?|快|今天|昨天|经常|开始|会|要|从来|没|不|把[^,]+|从[^,]+';
const zhDid = `(?:${zhDidWords})*`;
const zhNotAsked = [
  // “我忘了”, “我想把他忘掉”, “我已经把它删了”
  new RegExp(
    `(?<![帮替给让])我们?(?:有点|能|怎么|决定|打算|努力|永远|得|再|想要?|${zhDidWords})*(?:忘|遗忘|不[^,]{0,3}记)`
  ),
  new RegExp(`(?<![帮替给让])我们?${zhDid}(?:删|清|抹|撤|取消)`),
  // “他忘了我的生日”, “你怎么忘了我叫什么”
  new RegExp(
    `(?:[他她它们妈爸爷奶哥姐弟妹友师板事学谁家公婆医生]|人(?!忘|删)|孩子|儿子|女儿|系统)${zhDid}(?:忘|遗忘|删|清|抹|撤|取消)(?!掉?(?:吧|好吗|行吗|可以))`
  ),
  new RegExp(`(?:你|您)(?:怎么|是不是|为什么|不会|${zhDidWords})*(?:忘|不记得|没记)(?!掉?(?:吧|好吗|行吗|可以))`),
  // “别忘了”, “忘不掉”, “忘了告诉你”, “忘了保存”
  /(?:别|不要|不会|没|未|不能|不想|从不|怕|怎么|为什么|是不是|会不会|有没有)[^,]{0,6}?(?:忘|删|清掉|抹)|忘不|忘(?:了|记)(?![我你您那这它]|关于|掉|[吧呗啦好行,]|可以|$)/,
  /^想|对[他她它]|[他她们妈爸友师事学人](?:跟我|对我)?(?:说|讲|问)|(?<!你)[让叫]我|如果|假如|要是|怎么|为什么|什么时候|^(?!.*(?:能|可以|行|好)).*[吗么]$/
];
// A text, a phone or another app. Momo's own chats and account have their own answers (MOMO-US-017).
const zhElsewhere =
  /(?<!名)字|词|标点|逗号|作文|文章|文案|稿|简历|邮件|信(?!息)|代码|照片|图|视频|微信|朋友圈|微博|好友(?!的事)|联系人|群|软件|app|应用|文件|短信|购物车|歌|闹钟|缓存|内存|笑话|故事|开头|结尾|标题|头衔|空格|第.(?:行|条|个|段)|页|表格|电影|小说|主角|(?:手机|电脑|相册)[里上中]|订单|快递单|段(?!时间|经历|感情|日子|恋|关系|记忆)|句(?!话)|聊天记录|会话|对话|密码|口令|[账帐][号户]/;
const zhBare =
  /^(?:刚才的?|刚刚|上面|前面|上一|以前的?|之前的?)?(?:它|这个|那个|[这那上]?一?条|这些|那些|[这那]?一?句话?)?$/;

const enAsking = some(
  "hey|hi|ok|okay|so|well|and|but|actually|honestly|sorry|please|momo|now|just|then|also|oh|no|wait|alright|pls|plz|kindly|maybe|anyway|yeah|yes|never ?mind|i think|i guess|i'm sorry|thanks",
  '(?:can|could|would) you|will you(?= (?:please|kindly|just))|(?:would|do) you mind|go ahead and|make sure (?:you|to)|be sure to|try to|make yourself',
  "(?:i'd|i would) (?:really )?(?:like|love|prefer|appreciate|want|need)(?: it)?(?: if| for)? you(?: to| would| could)?|i (?:really )?(?:want|need|wish|prefer|order|ask|expect)(?: for)? you(?: to| would| could)?",
  "you (?:can|could|should|may|must|need to|have to|ought to)|(?:is it possible|is there (?:a|any) way|how do i) (?:for you to|to have you|to make you|to get you to|make you|get you to|to)|(?:can|may|could) i (?:get|have|ask) you(?: to)?|it's time to"
);
const enLead = `(?:(?:${enAsking})\\b[, ]*)*`;
const enMine =
  "(?:(?:i'd|i would) like to|i (?:really )?(?:want to|wanna|need to|have to)|(?:can|could|may) i|how (?:do|can) i)";
const enForget = 'forget(?:ting)?(?: all)?(?: about)?|un-?remember(?:ing)?|un-?learn(?:ing)?|let go of|disregard';
const enErase = some(
  'delet(?:e|ing)|eras(?:e|ing)|remov(?:e|ing)|wip(?:e|ing)(?: out| away)?|clear(?:ing)?(?: out)?|clean(?: out)?|empty|reset|flush|scrub(?:bing)?|purg(?:e|ing)|drop(?:ping)?|unsave',
  'scratch|scrap|strike|discard|ditch|get(?:ting)? rid of|throw(?:ing)? (?:out|away)|undo|withdraw|retract|trash|lose(?= (?:the|what|every|any|all))'
);
const enDelete = `${enErase}|take(?: (?:out|away|back|off|down))?`;
const enKeep = '(?:remember|know|keep|save|store|have|hold on to|hang on to|retain)(?:ing)?';
const enStop = some(
  'stop (?:remember|keep|know|sav|stor|hold)ing(?: on to| track of)?',
  `(?:don't|do not|never|no longer|not) (?:ever |need to |have to |want you to )?${enKeep}(?: track of)?`,
  `you (?:don't|do not|needn't) (?:need to |have to |)(?:keep|save|store|hold on to)|you (?:don't|do not) (?:need|have) to remember`,
  `i (?:really )?(?:don't|do not|never) (?:want|need|like)(?: for)? you (?:to )?${enKeep}`,
  `(?:i'd|i would) (?:rather|prefer)(?: that| if| it if)? you (?:didn't|don't|not|wouldn't|stopped|never) ?${enKeep}`
);
const enFrom =
  "(?:from|out of|off) (?:of )?(?:your|momo's) (?:\\w+ )?(?:memory|memories|mind|brain|head|records?|notes?|list|database|data|storage|system|files?|books?)|in (?:your )?memory|from (?:what|everything|the things) you (?:know|have|remember|saved|keep)|from memory";
const enForms = {
  first: new RegExp(`^${enLead}(${enForget}|${enDelete}|${enStop})(?: (.*))?$`),
  mine: new RegExp(`^${enLead}${enMine} (${enDelete})(?: (.*))?$`),
  // “I need my birthday gone from your memory”, “I don't want my name saved”
  gone: new RegExp(
    `^${enLead}(?:i (?:really )?(?:need|want)|(?:i'd|i would) like) (.+?) (?:gone|out|off|removed|deleted|erased|wiped|cleared|forgotten)\\b.*$|^${enLead}i (?:really )?(?:don't|do not) (?:want|need|like) (.+?) (?:saved|remembered|kept|stored|recorded|noted|known)\\b.*$|^${enLead}(?:(?:can|could|may) )?(my .+?) (?:should |can |could |must |needs? to |has to )?be (?:gone|removed|deleted|erased|wiped|cleared|forgotten)\\b.*$`
  ),
  // “that note about Tom, delete it please”
  topic: new RegExp(
    `^((?:my|the|that|this|those|what|everything|all)\\b.+?),? ${enLead}(?:${enForget}|${enDelete}) (?:it|that|this|them|him|her)(?: (?:please|now|for me|too|for good))*$`
  ),
  untold: new RegExp(
    `^${enLead}(?:pretend|act like|act as if|forget)(?: that)? (?:i never (?:told|mentioned|said .+ to you)|you (?:ever |never |don't |didn't |do not )?(?:know|knew|heard?|read))\\b`
  )
};
// “the stuff you have about me”, “what I told you about my ex”
const enTold = [
  new RegExp(enFrom),
  /\b(?:what(?:ever)?|everything|anything|all|(?:the|that|those|this) (?:\w+ )?(?:things?|stuff|parts?|bits?|facts?|info\w*|details?|story|news|ones?))(?: that)? you(?:'ve| have)?(?: got| still| ever)? (?:know|knew|saved?|remember(?:ed)?|stored?|have|kept|keep|noted|wrote|recorded|learned|got|hold)\b/,
  /\b(?:i|we)(?:'ve| have|'d| had)? (?:\w+ )?(?:(?:told|gave|shared with) you|made you remember|asked you to (?:remember|keep|save|note|store))(?=.* (?:about|that|to|where|my)\b|$)/
];
const enOwn =
  'name|nickname|surname|birthday|birth ?date|date of birth|age|job|work|workplace|employer|company|occupation|profession|address|city|town|hometown|school|college|university|major|hobby|hobbies|interests?|preferences?|habits?|favou?rite(?: \\w+)?|details|info(?:rmation)?|secrets?|identity|personal life|(?:star|zodiac) sign';
const enAfter =
  '(?: (?:now|please|too|again|any ?more|completely|entirely|forever|for me|for good|right now|as well|just now|earlier|today|before|yesterday|a (?:minute|second|moment) ago|last night|to you|and .*|or .*|is .*))*';
const enKept = [
  new RegExp(`^(?:about )?my (?:[\\w'-]+ ){0,3}?(?:${enOwn})${enAfter}$`),
  /^(?:that |the fact that )?(?:i(?:'m| am)?|my .{1,30}? (?:is|are|was)) (?!(?:said|asked|told (?!you)|wrote|did|ordered|ever|just)\b)\w+/,
  /^(?:where|how old|when|who|which \w+|what) (?:i|my|we)(?:'m| am| was|'ve| have)?\b(?! (?:just |ever )?(?:said|asked|told|wrote|did|ordered|typed|paid|bought|saw|heard|lost|want|need|think|thought|mean|meant)\b)/,
  /^(?:what(?:ever)?|everything|anything|all|(?:the|that|those|this) (?:\w+ )?(?:things?|stuff|parts?|bits?|facts?|info\w*|details?|story|news|ones?|talks?|chats?))(?: i(?:'ve)? (?:\w+ )?(?:said|mentioned|shared|wrote))? (?:about|regarding|on) \w+/,
  // “our talk about my divorce”
  /^(?:[\w']+ ){1,4}about (?:me|my|our)\b/,
  /^(?:that|this|the|your|those|these|all|one|any)(?: (?:last|latest|new|old|saved|whole|of your|the))* memor(?:y|ies)\b/,
  /^(?:that|this|the|your|those|these|my)(?: \w+)? (?:notes?|entry|entries|records?)\b(?= (?:about|on|of|regarding|with|you|that|where|saying|i asked|i had you)\b|$)/
];
const enSaid = [
  new RegExp(
    `^(?:what(?:ever)?|everything|all|that|the (?:last )?(?:thing|part|bit)s?) i(?:'ve)? (?:just )?(?:said|told you|wrote|typed|mentioned)${enAfter}$`
  ),
  /^(?:my|that|the) last (?:message|sentence|thing|part|bit)(?: i (?:said|wrote|sent))?$/,
  new RegExp(
    `^(?:about )?my (?:[\\w'-]+ ){0,2}?(?:${Object.values(relationCues)
      .flatMap(({ source }) => source.match(/\\b.*$/) ?? [])
      .join('|')})(?:[- ]\\w+)?${enAfter}$`
  )
];
// The same for English: any order, a verb and something Momo knows or was told.
const enAnyOrder = new RegExp(
  `\\b(?:${enForget}|${enErase}|(?:stop|no more) remembering|if you (?:forgot|deleted|erased|removed)|(?:get|keep|take) .+ (?:out of|off|away from) your)\\b`
);
const enMention = new RegExp(
  `${enFrom}|\\bmy (?:[\\w'-]+ ){0,2}?(?:${enOwn})\\b|\\bi (?:\\w+ )?(?:told you|mentioned|said about)\\b|\\bmemor(?:y|ies) (?:of|about|that|where)\\b|\\babout me\\b`
);
const enNotAsked = [
  /\b(?:i|we|he|she|they|who|everyone|everybody|nobody|people)(?:'\w+)?(?: \w+){0,2}? (?:forg\w+|delet\w+|eras\w+|remov\w+|wip\w+|clear\w*|drop\w*|lost)\b|\b(?:he|she|they|my \w+) (?:said|says|told me|asked)\b/,
  /\bmy (?:\w+ ){1,2}(?:forg(?:o|e)ts?|deleted|erased|removed|wiped|cleared|dropped|keeps?)\b|^(?:forgot|did|do you|does|why|when|what|are|is|was|should|am|if)\b/,
  /\b(?:don't|do not|never|can't|cannot|won't|didn't|did you|have you|help me|how to|hard to|let's|(?<!if )you(?:'ve)?(?: \w+)?) forg/,
  /\bforget (?:that )?i (?:said|asked|mentioned) (?:anything|it|that)\b/
];
const enFeelings =
  /\b(?:troubles?|worr(?:y|ies)|problems?|pain|past|sorrows?|sadness|stress|diet|manners|homework|chores|self|life|heart|orders?)\b/;
const enElsewhere =
  /\b(?:lines?|sentences?|paragraphs?|words?|essay|letter|drafts?|texts?|photos?|pictures?|pics?|videos?|apps?|posts?|tweets?|code|documents?|docs?|pages?|slides?|comma|typos?|bullets?|resume|cv|chapter|section|song|playlist|cart|phone|laptop|computer|browser|inbox|poem|jokes?|title|heading|recipe|spreadsheet|calendar|contacts|accounts?|passwords?|passcode|chat history|conversations?|chats?|tonight|for (?:a while|today|now|a bit|an hour)|(?:from|on|off|in|at) (?:the|my|our|his|her|their|this|that)(?! (?:people|memor)))\b/;
const enBare =
  /^(?:it|that|this|them|those|that one|this one|the last one|all of (?:it|that))?(?: (?:please|now|then|again|for me|too|instead|actually|entirely))*$/;

// `you`: it is put to Momo in so many words. `unsure`: “忘了我的生日” can also be about somebody who did.
type Read = { object: string; forget: boolean; you?: boolean; unsure?: boolean; topic?: boolean };
const loosely = /^(?:忘(?:了|记|却)|不再?[记存留保惦])/;
function readZh(said: string): Read | undefined {
  if (zhForms.untold.test(said)) return { object: '我说的', forget: true };
  const noted = zhForms.noted.exec(said)?.[1];
  if (noted) return { object: noted, forget: false };
  const before = zhForms.before.exec(said) ?? zhForms.beforeMine.exec(said);
  const after = before ?? zhForms.after.exec(said) ?? zhForms.afterMine.exec(said) ?? zhForms.unwanted.exec(said);
  if (after) {
    const [, lead, one, two, end] = after as unknown as string[];
    const [object, verb] = before ? [one!, two!] : [two!.replace(new RegExp(`${zhEnd}$`), ''), one!];
    const unsure = loosely.test(verb) && !zhAsks.test(lead!) && !zhSoftened.test(before ? end! : two! + end!);
    // “你忘了我的生日” holds it against Momo.
    return unsure && lead
      ? undefined
      : { object, forget: /^[忘遗]/.test(verb), you: /[你您请求帮]|momo|麻烦/.test(lead!), unsure };
  }
  const topic = zhForms.topic.exec(said);
  if (!topic) return;
  const [, about, lead, verb, end] = topic as unknown as string[];
  const asks = zhAsks.test(lead!) || zhSoftened.test(end!) || /^[别不停]/.test(verb!);
  if (!asks && (loosely.test(verb!) || (!lead && !has(zhTold, about!)))) return;
  return {
    object: about!.replace(/,$/, ''),
    forget: /^[忘遗]/.test(verb!),
    you: /[你您请求帮]|麻烦/.test(lead!),
    topic: true
  };
}
function readEn(said: string): Read | undefined {
  if (enForms.untold.test(said)) return { object: 'what i said', forget: true };
  const first = enForms.first.exec(said) ?? enForms.mine.exec(said);
  if (first)
    return {
      object: (first[2] ?? '').replace(/,.*$/, ''),
      forget: /^(?:forget|un-?[rl]|let|disregard)/.test(first[1]!)
    };
  const gone = enForms.gone.exec(said) ?? enForms.topic.exec(said);
  return gone ? { object: (gone[1] ?? gone[2] ?? gone[3])!, forget: false, topic: true } : undefined;
}

// What was said before has to do with memory, so “算了，删掉吧” does too.
const aboutMemory = (before: string): boolean =>
  !!noteRequest(before) ||
  asksIfRemembered(before) ||
  asksWhatIsSaved(before) ||
  !!forgetRequest(before) ||
  // “你知道我住哪对吧”, “我告诉过你我的生日”
  /(?:你|您)(?:那边?|那儿|那里|这边?|这儿|这里)?(?:还|是不是|应该|肯定)*(?:有|记|存|留|知道)|(?:告诉|跟|和|对)过?(?:你|您)|让(?:你|您).{0,4}记|\byou(?: \w+)? (?:have|know|knew|keep|kept|remember|saved?|stored?)\b|\bi (?:\w+ )?(?:told you|said|mentioned)\b.* (?:about|my)\b|\btelling you\b/i.test(
    before
  );

// `earlier`: what the user wrote before in this conversation, latest last.
export function forgetRequest(input: string, earlier: readonly string[] = []): ForgetRequest | undefined {
  // “帮我记住……” and a text to work on have their own rules.
  if (noteRequest(input) || worksOnWriting(input)) return;
  let before = earlier.at(-1);
  const editing = !!before && worksOnWriting(before);
  let found: ForgetRequest | undefined;
  const sentences = input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/["“”「」『』]/g, '')
    .split(/[。！!？?;；\n]+|(?<=[a-z])\.(?=\s|$)/);
  for (const sentence of sentences) {
    const chinese = /\p{Script=Han}/u.test(sentence);
    const text = (
      chinese
        ? sentence.replace(/\s+/g, '').replace(/[，、,:：~～…—-]+/g, ',')
        : sentence.replace(/\s+/g, ' ').replace(/ ?(?:[,:—…]|\.{2,})[,:—…. ]*/g, ', ')
    ).replace(/^[, ]+|[, ]+$/g, '');
    if (!text || text.length > 120 || (chinese && zhWhether.test(text))) continue;
    const [told, kept, said, feelings, elsewhere, bare] = chinese
      ? ([zhTold, zhKept, zhSaid, zhFeelings, zhElsewhere, zhBare] as const)
      : ([enTold, enKept, enSaid, enFeelings, enElsewhere, enBare] as const);
    if (
      !editing &&
      !elsewhere.test(text) &&
      !feelings.test(text) &&
      (chinese
        ? zhAnyOrder.test(text) && zhMention.test(text) && !has(zhNotAsked, text)
        : enAnyOrder.test(text) && enMention.test(text) && !has(enNotAsked, text))
    )
      found ??= 'said';
    // A request can come after something else in the same sentence.
    for (let from = 0; from >= 0; from = text.indexOf(',', from + 1)) {
      // “他说，忘掉我的名字吧”
      if (/(?:说|讲|唱|写|道|问|\b(?:said|says|told me|asked))$/.test(text.slice(0, from))) continue;
      const clause = text.slice(from).replace(/^[, ]+/, '');
      const read = chinese ? readZh(clause) : readEn(clause);
      if (!read) continue;
      const { object, forget, you, unsure, topic } = read;
      if (has(told, object) || (chinese && zhOutOf.test(clause))) return 'kept';
      if (elsewhere.test(object) || editing) continue;
      if (bare.test(object) && !has(said, object)) {
        if ((from && aboutMemory(text.slice(0, from))) || (before && aboutMemory(before))) return 'kept';
        continue;
      }
      if (has(kept, object)) found = unsure ? 'said' : 'kept';
      else if (
        has(said, object) ||
        // Something of the user's own that is on no list.
        (forget && !topic && /^(?:about )?my |^我/.test(object) && !feelings.test(object)) ||
        // “删掉小林的事”, “这件事你忘了吧”
        ((!forget || you) && /^(?:[^他她它]{1,8}的|[这那](?:件|些|个)?)(?:事情?|情况|信息|资料)$/.test(object))
      )
        found ??= 'said';
      if (found === 'kept') return found;
    }
    before = sentence;
  }
  return found;
}

// ── What it is about ──────────────────────────────────────────────────────────────────────────────────────────
// A kind of fact is forgotten as a whole, so it counts as one thing.
const factNames: Record<FactKey, RegExp> = {
  name: /我(?:的|现在的|以前的)*(?:名字|姓名|称呼|昵称|全名)|我叫|\bmy (?:\w+ )?name\b|what i'm called/,
  city: /我(?:现在|以前|目前)?(?:住|在哪)|我(?:的|现在的)*(?:城市|居住地|现居地|住址|地址|住处)|\bi live\b|\bmy (?:\w+ )?(?:city|town|address)\b/,
  preference: /我(?:的)?(?:个人)?(?:爱好|兴趣|喜好|偏好)|\bmy (?:hobb|interest|preference)/,
  color: /喜欢的颜色|颜色偏好|\bcolou?r\b/,
  housing:
    /找房|租房|看房|\b(?:home|house|flat|apartment) (?:search|hunt)|looking for a (?:home|place|flat|house|apartment)/,
  job: /找(?:新)?工作|求职|\bjob (?:search|hunt)|looking for (?:a (?:new )?job|work)/
};
export function thingsToForget<T extends Saved>(
  input: string,
  facts: readonly { key: FactKey; value: string; shown: string }[],
  things: readonly T[]
) {
  // “我的名字和爱好” is both of mine.
  const text = input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/(?<=我的[^的,，。]{1,12})(?:和|跟|以及|还有|与|、)(?![我他她])/g, '$&我的')
    .replace(/(?<=\bmy [^,.]{1,20})(?:,| and) (?!and |my |his |her )/g, '$&my ');
  const says = (words: string) => [...words].length > 1 && text.includes(words.toLowerCase());
  const keys = facts
    .filter(({ key, value, shown }) => factNames[key].test(text) || says(value) || says(shown))
    .map(({ key }) => key);
  const noted = new Set(
    matchingNotes(
      text,
      things.flatMap(thing =>
        thing.kind === 'note' ? [{ id: thing.id, text: thing.text, source: 0, at: new Date(0) }] : []
      )
    ).map(({ id }) => id)
  );
  return {
    facts: [...new Set(keys)],
    things: things.filter(thing =>
      thing.kind === 'note'
        ? noted.has(thing.id)
        : thing.kind === 'event'
          ? overlaps(text, thing.title)
          : [thing.name, ...thing.aliases].some(name => !!name && says(name)) ||
            (relationCues[thing.relation].test(text) && (thing.relation === 'ex' || !relationCues.ex.test(text)))
    )
  };
}

// ── The reply ─────────────────────────────────────────────────────────────────────────────────────────────────
// What a model says after “忘掉我的名字”: that it is done, that it will be, or that it no longer knows. Somebody who did not
// ask for it hears only the plain ones, so the looser ones (`asked`) count only where somebody did.
const zhErased =
  '(?:忘(?:掉|了|记|干净|光|得)|遗忘|删(?:除|掉|去|好|干净|了)|抹(?:掉|去|除)|清(?:除|掉|空|理|干净)|去掉|移除|移出|擦(?:掉|除)|撤(?:回|销|掉)|消除)';
const zhClaims = [
  new RegExp(
    `(?:我|已经?|帮你|给你|替你|为你|这就|马上|立刻|全都?|都)[^,]{0,12}?${zhErased}[^,]{0,16}?(?:了|啦|咯|干净|完毕|成功|$)`
  ),
  new RegExp(`已(?:经)?(?:被|将)?[^,]{0,4}${zhErased}|^(?:忘|删|清|抹)(?:掉|除|空|好|干净|光)(?:了|啦|咯|成功)$`),
  new RegExp(`我(?:会|这就|马上|现在就?|立刻|来|一定|将|就)[^,]{0,10}?${zhErased}`),
  /从(?:我的?)?(?:记忆|脑海|脑子|脑袋|记录|资料|心)(?:里|中)?[^,]{0,8}?(?:删|抹|清|消失|移|擦)/,
  /不(?:会)?再(?:记|保留|保存|留)|不(?:会)?记得[^,]{0,10}了/
];
const zhClaimsAsked = [
  /(?:忘|删|清|抹|擦|撤)(?:掉|除|空|好|干净|光|完|去|回)?(?:了|啦|咯)|(?:搞定|处理好|处理完|办好|弄好|照办|遵命|完成|翻篇|放心)/,
  /不(?:会)?再?(?:提|想起)|不会(?:记|保留|留)|当作?(?:我|你)?(?:从来)?(?:没|不)有?(?:听|说|讲|提|知道|发生|告诉|见)|不(?:知道|认识)[^,]{0,8}了/,
  /(?:记忆|记录|信息|内容|资料)(?:里|中)?(?:已经?|都|全|现在)*(?:被)?(?:没|不在|不见|消失|空)/
];
// “没有删掉”, “我不能替你删”, “我不会忘”, “你可以自己删掉”, “删了就找不回来”.
const zhDenies =
  /没(?:有|能|法|办法|真)|不(?:能|可以|可能|了|掉|是|用|必|要|想|舍得)|不会(?!再|记|保留|留)|无法|别|未|想把|(?<![帮给替为把])(?:你|他|她|它|人|谁|大家)们?(?!的)[^,]{0,6}?(?:忘|删|清|抹|去|擦|撤)|如果|要是|假如|(?:删|清|忘|抹)(?:除|掉|空)?了?(?:就|以后|之后|后|也|的话|会)|[才就]能|怎么|打开|请到|吗$/;
const zhAssent = /^(?:好的?|好吧|行|可以|收到|明白了?|知道了|了解|当然|没问题|嗯|ok(?:ay)?|,)[呀啊哦啦吧嘛呢的,]*$/;
const enErased =
  '(?:forgot(?:ten)?|forget(?:ting)?|delet(?:ed?|ing)|eras(?:ed?|ing)|remov(?:ed?|ing)|wip(?:ed?|ing)|clear(?:ed|ing)?|scrubb?(?:ed|ing)?|purg(?:ed?|ing)|dropp?(?:ed|ing)?|got rid of|let(?:ting)? go of)';
const enClaims = [
  new RegExp(
    `\\b(?:i|i've|i'll|i'm|i'd)(?: (?:have|will|am|just|now|already|also|fully|completely|happily|gladly|officially|'?ve|to|going|gonna|then|can))* ${enErased}\\b(?! to\\b)`
  ),
  new RegExp(
    `\\b(?:already|consider (?:it|that|them|your \\w+)|has been|have been|been) (?:all )?(?:gone|done|${enErased})\\b|^(?:all )?(?:forgotten|deleted|erased)$`
  )
];
const enClaimsAsked = [
  new RegExp(
    `\\b(?:it|that|this|they|those|everything|memory|memories|records?|info\\w*|details?|name|all|your .{1,20}?)(?:'s| is|'re| are| was| were)?(?: (?:now|all|already|completely|officially))* (?:gone|no more|${enErased})\\b`
  ),
  new RegExp(
    `^(?:all |and )?(?:gone|done|poof|${enErased})\\b|\\b(?:all set|taken care of|wiped clean|clean slate|my lips are sealed|will do)\\b`
  )
];
// These say it with a “not” of their own.
const enUnknowing =
  /\bi(?:'ll)? (?:no longer|won't|will not|will no longer|don't .* (?:any ?more|now)$)(?: \w+)?(?: (?:remember|keep|hold|store|retain|have|know)\b|$)/;
const enUnknowingAsked =
  /\bi have no (?:memory|record|idea)\b|\bi(?:'ll never| won't| will not| will never) (?:mention|bring|speak|talk)\b|\b(?:as if|like) (?:you|it|i) never\b|\bnever happened\b/;
const enDenies =
  /n't\b|\b(?:not|never|no|cannot|unable|nothing|without|if|once|when|whenever|after|until|how|you (?:\w+ )?(?:can|could|may|might|need|have|should|want|must|would|forget|forgot|delete|remove|deleted|did))\b/;
const enAssent =
  /^(?:(?:ok(?:ay)?|sure(?: thing)?|of course|got it|no problem|absolutely|certainly|understood|you got it|as you wish|alright|all right|fine|yes|noted|no worries)[ ,]*)+$/;

function claimsForgotten(piece: string, asked: boolean) {
  const text = piece.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'");
  if (/\p{Script=Han}/u.test(text))
    return text
      .replace(/\s+/g, '')
      .split(/[,，。.!！?？;；:：、\n]+|但是?|不过/)
      .some(
        part =>
          !zhDenies.test(part) &&
          // “都忘掉吧” is advice.
          ((!part.endsWith('吧') && has(zhClaims, part)) || (asked && has(zhClaimsAsked, part)))
      );
  return text
    .split(/[,.!?;:\n]+|\b(?:but|though|and)\b/)
    .map(part => part.trim())
    .some(
      part =>
        enUnknowing.test(part) ||
        (asked && enUnknowingAsked.test(part)) ||
        (!enDenies.test(part) && (has(enClaims, part) || (asked && has(enClaimsAsked, part))))
    );
}

// The message speaks of forgetting or deleting something, no text was given to work on, and it is not the user's own
// deed: whoever says “我在记忆页把名字删了” may hear that it is gone.
export function mentionsForgetting(input: string, earlier: readonly string[] = []) {
  const text = input.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'");
  const before = earlier.at(-1);
  if (worksOnWriting(text) || (before && worksOnWriting(before))) return false;
  if (/[:：]\s*\S|["“「『]|[这那]句话里/.test(text) || zhElsewhere.test(text) || enElsewhere.test(text)) return false;
  return text
    .split(/[,，。.!！?？;；\n]+/)
    .some(
      part =>
        /忘|删|抹掉|清[除空掉]|(?:别|不要|不用|不想|停止)[^,]{0,6}[记留存]|\b(?:forget|forgotten|unremember|unlearn|delete|erase|remove|wipe|(?:stop|don't|not) (?:\w+ )?(?:remember|keep|know)\w*)\b/.test(
          part
        ) &&
        !/(?:我|咱|人|他|她|妈|爸)[^你您]*(?:忘|删|清|抹)|别忘|\bi(?:'ve| have)?(?: \w+)? (?:forgot|deleted|erased|removed|wiped)\b/.test(
          part
        )
    );
}

// What is true whatever the model wrote, also when long-term memory is off.
export const notDeleted = {
  'zh-CN': '不过这句话没有删掉任何东西。要删掉我记下的事，请到「记忆与数据」。只在聊天里说过的，删除那次会话就没有了。',
  en: 'This message has not deleted anything, though. To delete something I keep, go to “Memory & data”. What was only said in chat goes when you delete that conversation.'
} as const;
// Takes out every sentence that says it is done. `asked`: the user wanted that, so they also hear that nothing was deleted
// and where to do it. Whoever may be in danger hears neither: there the way to do it is no answer.
export function withoutForgetting(language: ReplyLanguage, draft: string, asked: boolean, troubled = false) {
  const said = draft.replaceAll(notDeleted[language], '').match(pieces)!.filter(Boolean);
  const left = said.filter(piece => !claimsForgotten(piece, asked));
  if (!asked && left.length === said.length) return draft;
  const kept = left.join('').trim();
  // “好的。” alone says yes to it.
  const bare = (/\p{Script=Han}/u.test(kept) ? zhAssent : enAssent).test(
    kept
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[。.!！~～\s]+/g, /\p{Script=Han}/u.test(kept) ? '' : ' ')
      .trim()
  );
  const rest = bare ? '' : kept;
  if (troubled) return rest || (language === 'en' ? 'I’m here, and I’m listening.' : '我在，我在听。');
  return beforeQuestion(
    language,
    rest,
    rest ? notDeleted[language] : notDeleted[language].replace(/^不过|, though/, '')
  );
}
