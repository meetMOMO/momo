import { worksOnWriting, type Saved } from './amend.js';
import type { FactKey } from './facts.js';
import { replaceRead, simplified, type ReplyLanguage } from './language.js';
import { noteRequest } from './notes.js';
import { spokenPieces } from './pieces.js';
import { zhWhose } from './steps.js';
import type { RelationType } from './understanding.js';
import { relationCues } from './understanding.js';
import { asksIfRemembered, asksWhatIsSaved, beforeQuestion, pieces } from './unsaved.js';

// MOMO-US-114: “忘掉我的名字”. Nothing is ever deleted from the chat, because the page first shows what goes along with it
// (MOMO-US-103). The user has to hear that, whatever a model would rather say. Pure functions: nothing is read or stored.
// `kept`: it names something Momo keeps and says nothing else, so the answer is written. `said`: it is about a person or
// what was just said, or comes with something to reply to, and the truth comes after that reply. `done`: it asks whether
// something is deleted already, which depends on what is stored.
export type ForgetRequest = 'kept' | 'said' | 'done';

const some = (...parts: string[]) => `(?:${parts.join('|')})`;
const has = (rules: readonly RegExp[], text: string) => rules.some(rule => rule.test(text));
// As the rules know it: simplified, and what Cantonese writes in characters of its own.
const plainly = (input: string) =>
  simplified(input.normalize('NFKC'))
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/唔使/g, '不用')
    .replace(/唔好/g, '不要')
    .replace(/唔/g, '不')
    .replace(/冇/g, '没有');

// Only what is said to Momo counts, so everything before the verb has to be a way of asking. “我想忘掉他” is about the user,
// “老师把我的名字忘了” about somebody else, and both stop right there. A row of these words can be read in one way only, or
// a long one would take for ever.
const zhAsking = some(
  '那(?:儿|里|边)|那么?(?![个儿里边])|(?:要是|如果|假如)还?有(?:的话)?|那个(?=momo|你|您|,)|好了?|好吧|嗯|哦|对了|算了|唉|哎|诶|喂|嘿|momo[呀啊]?|,|拜托|麻烦|劳驾|辛苦|请问|请(?!问)|求|你|您|还是|就|快|赶紧|赶快|立刻|现在|马上|以后|今后|往后',
  '从(?:今天|现在|今)(?:起|开始|以后|往后)|顺便|先|也|都|全|统统|再|直接|干脆|彻底|帮我|帮忙|帮个忙|替我|给我|能不能|能否|能|可不可以|可以|可否|是否可以|要不|不如|不然|方便的话|可能的话|要是可以|如果可以',
  '我(?:真的?|很|就|只|还是|其实)?(?:想要?|希望|要|宁愿|宁可|需要|允许|要求|求)(?:让|请|叫)?(?:你|您)|想让(?:你|您)|让(?:你|您)',
  '一(?:个字|点儿?|句|条|丁点)(?=都|也)|(?:要是|如果|假如)(?:你|您)?能|(?:你|您)(?:要是|如果)能'
);
const zhAsks =
  /拜托|麻烦|劳驾|辛苦|请|求|帮|替我|给我|能|可以|可否|让|希望|想|要|允许|以后|马上|现在|赶|快|直接|干脆|彻底|不如/;
// “我想删掉你记的那条” asks as well. “我想忘掉……” never does.
const zhMine = `${zhAsking}*我(?:真的?|很|就|只|还是|其实)?(?:想要?|要|需要|得)`;
const zhForget = '(?:忘(?:掉|了|记|却|干净|光)|遗忘)';
// These do something to plans, habits and things as well. “取消我的行程” and “丢掉坏习惯” ask nothing of Momo's memory, so they
// count only for what it was told or keeps.
const zhWeak = '撤(?:回|销|掉|了)|取消|作废|丢掉|扔掉|划掉|剔除|去除|消除|拿掉|重置|清零|去了|不要了';
const zhDelete = some(
  '删(?:除|掉|去|了|干净|光)?|抹(?:掉|去|除|了)|清(?:除|掉|空|理掉|理|了|干净|(?=一下))|去掉|移除|移走|擦(?:掉|除|去)|消掉|销毁',
  zhWeak
);
const zhKeep =
  '(?:记(?:得|着|住|录|下来?)?(?![仇恨挂错账帐性忆])|保留|保存|留着|留(?![意心下神言恋给]|我(?!的))|存着|存(?![在钱])|惦记着?|放在?(?:你|您)那(?:里|儿|边)?)';
// “我的名字你都不记得” is a hurt and no request. “你可以不记得我住在哪吗” is one.
const zhNot =
  '(?:别|甭|不要|不用|不必|不需要|无需|无须|没必要|不许|不准|不该|不应该|不能|不想|不希望|不愿意?|停止|不再|(?<=可以|能)不|(?<![都也])不(?!记得))';
const zhStop = `(?:${zhNot}(?:再|继续|一直|总|老|还|被|让|叫|你|您|给我|帮我|替我|往(?:脑子|心)里)*${zhKeep}|不(?:用|必|需要)再?知道|不(?:想|希望|愿意)再?[让叫](?:你|您)再?知道)`;
const zhUnwanted = `(?:我(?:真的?|很)?|(?=[^,]*[你您]))(?:不想|不希望|不愿意|不要|不需要)(?:(?:再|让|叫)*(?:你|您)(?:再|继续|一直|总|老|还)*(?:${zhKeep}|知道)|再?(?:留着?|保留|存着?))`;
// Nothing but softeners may follow: “忘了带伞” and “忘了保存” are something else. 好 in “我的爱好” is part of the word.
const zhEnd =
  '(?:[掉了吧啦咯呗嘛呀啊哦噢呢就行成可以吗么不一下干净光谢多拜托求你您麻烦都全部彻底算,]|(?<![爱喜偏])好)*';
const zhSoftened = /吧|呗|好[吗么不]|行[吗么不]|可以|成吗|一下|就行|就好|谢谢|拜托|麻烦/;
const zhPlace = '(?:记忆|脑子|脑海|脑袋|心|记录|资料库?|数据库?|小本本|档案|名单)';
const zhWithin = '(?:里面|里头|那边|那儿|那里|这边|这儿|这里|[里中上])?';
// A list or a file of somebody else has to be named as Momo's: “把我从名单里删掉” is about another one.
const zhFrom = `从(?:(?:你|您|momo)的?${zhPlace}?|(?:记忆|脑子|脑海|脑袋|心|小本本))${zhWithin}`;
// “从你的记忆里抹掉我前任”. “把他从记忆里抹掉” is advice to oneself.
const zhOutOf = new RegExp(`从(?:你|您|momo)的?${zhPlace}?${zhWithin}|(?<![他她它])从记忆${zhWithin}(?:删|清|移|去)`);
const zhVerb = `(?:${zhForget}|${zhDelete})`;
const zhAll = '(?:都|全|也|全部|彻底|统统|给我|给|你|您)*';
const zhUntold = '当作?(?:我|你|您)?(?:从来|从)?(?:没有?(?:听|告诉|跟|和|对)|不知道)';
const zhForms = {
  // “把我的名字忘掉吧”
  before: new RegExp(`^(${zhAsking}*)(?:${zhFrom})?[把将](.+?)(?:${zhFrom})?${zhAll}(${zhVerb})(${zhEnd})$`),
  beforeMine: new RegExp(`^(${zhMine})[把将](.+?)(?:${zhFrom})?${zhAll}(${zhDelete})(${zhEnd})$`),
  // “从你的记忆里抹掉我前任”, “别再记着我的工作了”
  after: new RegExp(`^(${zhAsking}*)(?:${zhFrom})?(${zhVerb}|${zhStop})(?:一下)?([^,]*)$`),
  afterMine: new RegExp(`^(${zhMine})(${zhDelete})([^,]*)$`),
  unwanted: new RegExp(`^()(${zhUnwanted})([^,]*)$`),
  // “别把我的生日记在你那里”
  noted: new RegExp(`^${zhAsking}*(?:别|不要|不用|不必|不许|不准)再?把(.+?)(?:记|存|留|保存)(?:在.*|着|下来?|住)?了?$`),
  // “我的工作单位，麻烦你忘掉”
  topic: new RegExp(
    `^([^把]+?)(${zhAsking}*)(?:把(?:[它他她]|[这那][个条些]))?(?:给(?=忘|删|抹|清))?(${zhVerb}|${zhStop})[它他她]?(${zhEnd})$`
  ),
  // “就当没听过”, “我表弟那事儿，当我没跟你说过”. “当我没说” is a way of taking something back, and nobody expects a deletion.
  untold: new RegExp(
    `^(?:[^他她]*(?:事情?|事儿|话|那些),?|[^他她]*[^我们他她,],?(?=你|您|momo|请|麻烦))?${zhAsking}*${zhUntold}`
  )
};

const zhMe = '(?:我(?:们|家)?|咱们?)';
// “你记的那个……”, “让你记住的……”, “告诉你的……”, “昨天跟你说的……”
const zhTold = [
  /(?:你|您|momo|帮我|替我|给我)[^,]{0,8}?(?:记(?!性)|存|保存|保留|知道|了解|掌握)[^,]{0,2}?(?:的|下|住|着|过)|让(?:你|您)[^,]{0,4}记|告诉(?:过|了)?(?:你|您)|(?:跟|和|对|向|给|同)(?:你|您)[^,]{0,4}(?:说|讲|提|聊|透露)/,
  /^(?:把|刚才?|上次|之前|昨天|以前|上面|最近|今天)*(?:你|您)?记(?:的|下的|住的|下来的|录的|了的)/,
  /(?:你|您)(?:的?(?:脑子|脑海|脑袋|心)[里中]|对我|(?:那|这)(?:里|儿|边)?[^,]{0,6}(?:关于|有关|我))/
];
const zhAttribute = some(
  '名字|姓名|称呼|外号|绰号|昵称|小名|大名|全名|名|生日|年龄|岁数|年纪|属相|星座|血型|身高|体重',
  '工作(?:单位|地点|情况)?|单位|公司|职业|岗位|住址|地址|住处|住的地方|居住地|城市|老家|家乡|籍贯|学校|专业',
  '爱好|兴趣|喜好|口味|偏好|颜色|安排|计划|行程|日程|习惯|作息|信息|资料|隐私|情况|底细|手机号码?|电话号码?|电话|号码|行踪'
);
const zhKept = [
  // “我的名字”, “我以前的公司和住址”, “我妹妹的生日”
  new RegExp(
    `^(?:关于|有关)?(?:${zhMe}[^,]{0,8}?|[这那]个|(?:以前|之前|原来|原先)的|旧的?)${zhAttribute}(?:的|这|那|件|些|个|条|事|信息|资料|记录|情况|内容|之类|什么)*(?:(?:和|跟|还有|以及|与).*)?$`
  ),
  // “我叫什么”, “我住哪”, “我在哪上班”, “我喜欢跑步这条”
  /^我(?:就|现在|以前|之前|目前|平时|最|不|很|特别|从小)*(?:叫|姓|住|喜欢|爱(?!的)|讨厌|怕|属|多大|几岁|今年|哪年|在|来自|老家|养|是?(?:做|干)什么|是?(?:哪|谁))(?!.*的.{0,4}人)/,
  // “我睡得晚这个”, “我离过婚那件事”
  /^我[^,]{2,20}[这那](?:个|条|件|点|些|段|句)(?:事情?|事儿)?$/,
  // “这条记忆”, “那条关于搬家的记忆”, “那条跑步的”
  /^(?:全部|所有)?记忆$|(?:[这那某一几两]条|(?:你|您|我)(?:的|那些)?|(?:最近|刚才|上面|所有|全部|之前)的?)(?:[^,]{0,10}的)?记忆(?!力|卡|棉|[里中])|.[这那]一?条(?:记录|记忆|信息)?$|^[这那]一?条(?:.*[我你记]|[^,]+的$)/,
  /^(?:[那这一]?条|那些|这些|所有|全部|一切)?的?(?:关于|有关)(?!他|她|它)[^,]{1,16}?(?:事|内容|信息|资料|东西|情况|一切|部分|记录|记忆|细节|那些|那条|那个|所有|话)|^(?:关于|有关)(?!他|她|它)[^,]{1,16}的$|(?:跟|和|与|同)[^,]{1,8}(?:有关|相关)的/,
  // “我前男友的事”, “我哭过的事”, “我叫春林这件事”
  /^我们?的?(?:所有|全部|一切)?的?(?:事情?|一切)$/,
  /^我(?![^,]*[他她])[^,]{1,14}(?:的|那|这)(?:些|件|个|档子|点)?(?:事情?|事儿|情况|经历|信息|资料|细节|记录)$/
];
const zhSaid = [
  // “奖金那段”, “吵架那条”.
  /^[^,他她它]{1,12}[这那](?:段|条|句)(?:事情?|事儿|话)?$/,
  // “我昨天晚上喝多了说的话” as well. “他说的话” is somebody else's.
  /^(?:我们?|咱们?)?(?:刚才?|昨天|昨晚|之前|上次|今天|上面|前面)*(?:说|讲|提|聊)(?:的|过|到)|^(?!.*[他她人]们?说)[^,]{0,16}(?:我|咱)们?[^,他她]{0,8}(?:说|讲|聊|提|发)(?:过|出来|出|着玩)?的/,
  /^我?(?:刚才?|刚刚|上面|前面)(?:的|那|这|些|句|段|件|番|个)*(?:话|事情?|内容)?$/,
  /^[^他她它]{1,6}这个人$|^(?:小|老|阿)(?!时候|事)\p{Script=Han}{1,2}$/u,
  /^我们?的(?:所有|全部)?的?(?:东西|数据)$/,
  /(?:关于|有关|跟|和)(?:他|她|它)们?的?(?:事|一切|所有|部分|那些|内容|记忆)/,
  new RegExp(
    `^(?:关于)?我[^,]{0,8}?(?:${Object.values(relationCues)
      .map(({ source }) => source)
      .join('|')})[^,的]{0,3}$`
  )
];
// “忘掉我的烦恼” is a wish, not a task.
const zhFeelings =
  /烦恼|痛苦|悲伤|伤心|难过|过去|不开心|不愉快|压力|忧愁|负担|疲惫|自己|争吵(?!.*说)|坏习惯|紧张|[的]?仇|的(?:错|不好|坏处?)(?!.*(?:事|条))/;
// Put to Momo in so many words, whatever it is about: “原来那位姓什么你不必再记”, “那些气话你全删了吧”. “你都忘了” holds it
// against Momo, so that one needs a softener or a way of asking.
const zhDirect = [
  new RegExp(
    `(?:你|您|momo)[^,你您我他她]{0,6}?(?:别|甭|不要|不用|不必|不需要|无需|没必要|不许|不准)(?:[^,我他她]{0,6}?(?:别|不要))?(?:再|继续|往(?:脑子|心)里)*(?:记(?![仇恨挂错账帐性忆])|留着|留(?=了?(?:,|$)|[我他她它]们?的)|保留|存(?![在钱]))`
  ),
  /(?:你|您)(?:听|看)完(?:就|也)*忘/,
  new RegExp(
    `(?:你|您|momo)(?=[^,]*(?:[吧呗嘛]|好吗|好不好|行吗|行不行|可以吗|成吗|谢谢)$|[^,]*(?:能不能|可不可以|可以|麻烦|帮我|给我|赶紧))(?:就|也|都|全|能不能|可不可以|可以|能|快|赶紧|麻烦|帮我|给我|给|最好|干脆|直接|一起|统统)*(?:把[^,]{1,24}?)?(?:忘|删|抹|清(?=[除掉空]))(?:掉|除|空|光|干净|了)*(?:[吧呗嘛啊呀]|好吗|好不好|行吗|行不行|可以吗|成吗|谢谢)*$`
  )
];
// People put the same request in many orders. Where no form above fits, a verb and something Momo knows or was told is
// enough, unless somebody else did it, it is the user's own forgetting, or it is asked about or ruled out.
const zhAnyOrder = new RegExp(
  `${zhForget}|(?!${zhWeak})${zhDelete}|(?:别|不要|不用|不必|不需要)(?:再|继续)${zhKeep}|(?:不想|不希望|不该)[^,]*(?:你|您)的?(?:记忆|脑子|脑海|记录)`
);
const zhMention = new RegExp(
  `记忆(?!力|卡|棉)|(?:你|您)(?:刚才?|之前|帮我)*(?:记|存|知道|保存)|(?:告诉|跟|和|对)过?(?:你|您)|让(?:你|您).{0,4}记|${zhMe}(?:的|那个|这个|现在|以前|之前|自己)+${zhAttribute}|${zhMe}(?:叫|住|喜欢|讨厌)|(?:关于|有关)|(?:记|存)的(?:那|这)|(?:^|把)喜欢|这个人`
);
// A row of these can be read in one way only: 刚刚 is 刚 twice, 早就 is 早 and 就. What 把 or 从 takes runs on to the verb, so it
// comes once and last. With two ways to read each word, “我想要想要……删” held the server for hours.
const zhDidWords =
  '真的?|就|都|也|又|还|已经?|刚才?|差点|总是?|老是?|居然|竟然|好像|可能|早|快|今天|昨天|经常|开始|会|要|从来|没|不';
const zhDidTo = '(?:[把从][^,]+)?';
const zhDid = `(?:${zhDidWords})*${zhDidTo}`;
// Somebody else says it: “他说你别记着了”.
const zhReported = /对[他她它]|[他她们妈爸友师事学人](?:跟我|对我)?(?:说|讲|问)(?!的)|(?<!你)[让叫]我|如果|假如|要是/;
const zhNotAsked = [
  // “我忘了”, “我想把他忘掉”, “我已经把它删了”
  new RegExp(
    `(?<![帮替给让])我们?(?:有点|能|怎么|决定|打算|努力|永远|得|再|想|${zhDidWords})*${zhDidTo}(?:忘|遗忘|不[^,]{0,3}记)`
  ),
  new RegExp(`(?<![帮替给让])我们?${zhDid}(?:删|清|抹|撤|取消)`),
  // “他忘了我的生日”, “你怎么忘了我叫什么”
  new RegExp(
    `(?:[他她它们妈爸爷奶哥姐弟妹友师板学谁家公婆医生]|同事|人(?!忘|删)|孩子|儿子|女儿|系统)${zhDid}(?:忘|遗忘|删|清|抹|撤|取消)(?!掉?(?:吧|好吗|行吗|可以))`
  ),
  new RegExp(`(?:你|您)(?:怎么|是不是|为什么|${zhDidWords})*${zhDidTo}(?:忘|不记得|没记)(?!掉?(?:吧|好吗|行吗|可以))`),
  // “老公连我的生日都忘了”, “我跟你说过的你全忘了”
  /(?:连[^,]{1,20}[都也][全给]?|[你您]全)(?:忘[了光记]|删了|不记得)(?!了?(?:吧|好吗|行吗|可以))/,
  // “别忘了”, “忘不掉”, “忘了告诉你”, “忘了保存”
  /(?:别|不要|不会|没|未|不能|不想|从不|怕|怎么|为什么|是不是|会不会|有没有)[^,]{0,6}?(?:忘|删|清掉|抹)|忘不|忘(?:了|记)(?![我你您那这它]|关于|掉|[吧呗啦好行,]|可以|$)/,
  /^想|怎么|为什么|什么时候|会不会|^(?!.*(?:能|可以|行|好)).*[吗么]$/,
  zhReported
];
// “忘记我叫什么也没关系” asks for nothing.
const fine = /(?:也|都)(?:没(?:关系|事)|不要紧|无所谓|不怪)|\bforget i(?:'m| am) (?:here|there)\b/;
// Plans are cleared and cancelled as well, and a secret is kept in another way.
const plans = /(?:安排|计划|行程|日程)$|\ba secret\b/;
// How to put it to somebody else is a question of its own: “把我的号码删掉，怎么跟中介说”.
const zhAdvice = /(?:怎么|咋|如何)(?:跟|和|对|向|说|写|回|开口)/;
// A text, a phone or another app. Momo's own chats and account have their own answers (MOMO-US-017).
const zhElsewhere =
  /(?<!名|一个|半个)字|词|标点|逗号|作文|文章|文案|稿|简历|邮件|信(?!息)|代码|照片|图|视频|微信|朋友圈|微博|好友(?!的事)|联系人|群|软件|app|应用|文件|短信|购物车|歌|闹钟|缓存|内存|笑话|故事|开头|结尾|标题|头衔|空格|第.(?:行|条|个|段|点|句)|页|表格|表(?:[里上中]|$)|报名|(?<!你的?)名单|黑板|墙|手[表环]|电影|小说|主角|(?:手机|电脑|相册)[里上中]|订单|快递单|(?<!那)段(?!时间|经历|感情|日子|恋|关系|记忆|话)|(?<!那)句(?!话)|聊天记录|会话|对话|密码|口令|[账帐][号户]/;
const zhBare =
  /^(?:刚才的?|刚刚|上面|前面|上一|以前的?|之前的?)?(?:它|这个|那个|[这那上]?一?条|这些|那些|[这那]?一?句话?)?$/;
// It is asked about, or it was done on the page: nothing is asked of Momo then.
const zhWhether = /了(?:吗|么|没有?)$|没有?$/;
const zhMayI = /可以|能|麻烦|请|帮|行/;
const zhDone =
  /(?:已经|刚才|刚刚)(?:都|全|被|自己)*(?:[在把][^,]{1,20}?)?(?:忘|删|抹|清)(?:掉|除|空|光|干净|好|完)*(?:了|啦)?$|(?:删|清|抹)(?:好|完)了$/;
const zhAsksDone = new RegExp(
  `^(.*?)(?:你|momo)?(?:把(.+?))?(?:是不是|有没有|都|全|已经?|真的?)*(?:删|抹|清)(?:掉|除|空|光|干净|好|完)*(?:(?:了|过)?(?:吗|么)|(?:了|过)没有?|了?(?:对吧|对吗|是吧|是吗))$`
);
const zhNamesKind = new RegExp(`^(?:我的?)?${zhAttribute}$`);
// What may come with a request without needing a reply of its own.
const zhPolite =
  /^(?:谢你?了?|多谢|感谢|拜托了?|麻烦你?了?|辛苦了?|好[吗么不嘛]?|行[吗么不]|可以吗|成吗|ok|嗯|啊|呀|哈|momo|求你了?|快点?|马上|现在|立刻|就这样|知道[吗了]|不用了|没用了|用不[着上]了?|不需要了?|我?不(?:想)?要了|一(?:条|点)(?:都|也)?(?:不|别)(?:剩|留))*$/;

const enAsking = some(
  "hey|hi|ok|okay|so|well|and|but|actually|honestly|sorry|please|momo|now|just|then|also|oh|no|wait|alright|pls|plz|kindly|maybe|anyway|yeah|yes|never ?mind|i think|i guess|i'm sorry|thanks",
  '(?:can|could|would) you|(?:can|could) we|will you(?= (?:please|kindly|just))|(?:would|do) you mind|go ahead and|make sure (?:you|to)|be sure to|try to|make yourself',
  "(?:i'd|i would) (?:really )?(?:like|love|prefer|appreciate|want|need)(?: it)?(?: if| for)? you(?: to| would| could)?|i (?:really )?(?:want|need|wish|prefer|order|ask|expect)(?: for)? you(?: to| would| could)?",
  "you (?:can|could|should|may|must|need to|have to|ought to)|(?:is it possible|is there (?:a|any) way|how do i) (?:for you to|to have you|to make you|to get you to|make you|get you to|to)|(?:can|may|could) i (?:get|have|ask) you(?: to)?|it's time to"
);
const enLead = `(?:(?:${enAsking})\\b[, ]*)*`;
const enWish = "(?:(?:i'd|i would) like to|i (?:really )?(?:want to|wanna|need to|have to))";
const enMine = `(?:${enWish}|(?:can|could|may) i|how (?:do|can) i)`;
const enForget = 'forget(?:ting)?(?: all)?(?: about)?|un-?remember(?:ing)?|un-?learn(?:ing)?|let go of|disregard';
// These do something to plans, habits and things as well, so they count only for what Momo was told or keeps.
const enWeak = some(
  'clear(?:ing)?(?: out)?|clean(?: out)?|empty|reset|flush|drop(?:ping)?|scratch|scrap|strike|discard|ditch|get(?:ting)? rid of',
  'throw(?:ing)? (?:out|away)|undo|withdraw|retract|trash|lose(?= (?:the|what|every|any|all))'
);
const enErase = some(
  'delet(?:e|ing)|eras(?:e|ing)|remov(?:e|ing)|wip(?:e|ing)(?: out| away)?|scrub(?:bing)?|purg(?:e|ing)|unsave',
  enWeak
);
const enDelete = `${enErase}|take(?: (?:out|away|back|off|down))?`;
const enKeep = '(?:remember|know|keep|save|store|have|hold on to|hang on to|retain)(?:ing)?';
const enStop = some(
  'stop (?:remember|keep|know|sav|stor|hold)ing(?: on to| track of)?',
  `(?:don't|do not|never|no longer|not) (?:ever |need to |have to |want you to )?${enKeep}(?: track of)?`,
  `(?:there's |there is )?no need to ${enKeep}|you (?:don't|do not|needn't) (?:need to |have to |)(?:keep|save|store|hold on to)|you (?:don't|do not) (?:need|have) to (?:remember|know)`,
  `i (?:really )?(?:don't|do not|never|no longer) (?:want|need|like)(?: for)? you (?:to )?${enKeep}`,
  `(?:i'd|i would) (?:rather|prefer)(?: that| if| it if)? you (?:didn't|don't|not|wouldn't|stopped|never) ?${enKeep}`
);
const enFrom =
  "(?:from|out of|off) (?:of )?(?:your|momo's) (?:\\w+ )?(?:memory|memories|mind|brain|head|records?|notes?|list|database|data|storage|system|files?|books?)|in (?:your )?memory|from (?:what|everything|the things) you (?:know|have|remember|saved|keep)|from memory|from (?:my|the) people\\b";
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
    `^${enLead}(?:let's |let us )?(?:pretend|act like|act as if|forget)(?: that)? (?:i never (?:told|mentioned|said .+ to you)|you (?:ever |never |don't |didn't |do not )?(?:know|knew|heard?|read))\\b`
  )
};
// “the stuff you have about me”, “what I told you about my ex”
const enTold = [
  new RegExp(enFrom),
  /\b(?:what(?:ever)?|everything|anything|all|(?:the|that|those|this) (?:\w+ )?(?:things?|stuff|parts?|bits?|facts?|info\w*|details?|story|news|ones?))(?: that)? you(?:'ve| have)?(?: got| still| ever)? (?:know|knew|saved?|remember(?:ed)?|stored?|have|kept|keep|noted|wrote|recorded|learned|got|hold)\b/,
  /\b(?:i|we)(?:'ve| have|'d| had)? (?:\w+ )?(?:(?:told|gave|shared with) you|made you remember|asked you to (?:remember|keep|save|note|store))(?=.* (?:about|that|to|where|my)\b|$)/
];
const enOwn =
  'name|nickname|surname|(?:phone |cell |mobile )?number|birthday|birth ?date|date of birth|age|job|work|workplace|employer|company|occupation|profession|address|city|town|hometown|school|college|university|major|hobby|hobbies|interests?|preferences?|habits?|favou?rite(?: \\w+)?|details|info(?:rmation)?|secrets?|identity|personal life|(?:star|zodiac) sign';
const enAfter =
  '(?: (?:now|please|too|again|any ?more|completely|entirely|forever|for me|for good|right now|as well|just now|earlier|today|before|yesterday|a (?:minute|second|moment) ago|last night|to you))*(?: (?:and|or|is) .*)?';
const enKept = [
  new RegExp(`^(?:about )?my (?:[\\w'-]+ ){0,3}?(?:${enOwn})${enAfter}$`),
  /^(?:that |the fact that )?(?:i(?:'m| am)?|my .{1,30}? (?:is|are|was)) (?!(?:said|asked|told (?!you)|wrote|did|ordered|ever|just)\b)\w+/,
  /^(?:where|how old|when|who|which \w+|what) (?:i|my|we)(?:'m| am| was|'ve| have)?\b(?! (?:just |ever )?(?:said|asked|told|wrote|did|ordered|typed|paid|bought|saw|heard|lost|want|need|think|thought|mean|meant)\b)/,
  /^(?:what(?:ever)?|everything|anything|all|(?:the|that|those|this) (?:\w+ )?(?:things?|stuff|parts?|bits?|facts?|info\w*|details?|story|news|ones?|talks?|chats?))(?: i(?:'ve)? (?:\w+ )?(?:said|mentioned|shared|wrote))? (?:about|regarding|on) \w+/,
  // “our talk about my divorce”
  /^(?:[\w']+ ){1,4}about (?:me|my|our)\b/,
  /^(?:that|this|the|your|those|these|all|one|any)(?: (?:last|latest|new|old|saved|whole|of your|your|the))* memor(?:y|ies)\b/,
  /^(?:that|this|the|your|those|these|my)(?: \w+)? (?:notes?|entry|entries|records?)\b(?= (?:about|on|of|regarding|with|you|that|where|saying|i asked|i had you)\b|$)/
];
const enSaid = [
  new RegExp(
    `^(?:what(?:ever)?|everything|anything|all|that|the (?:last )?(?:thing|part|bit)s?)(?: else)? i(?:'ve| will|'ll)? (?:just )?(?:said|say|told you|tell you|wrote|typed?|mentioned)${enAfter}$`
  ),
  // “I said I like him”
  /^(?:that )?i (?:ever |just )?(?:said|told you|mentioned) (?!(?:anything|it|that)\b.{0,8}$)/,
  /^(?:my|that|the) last (?:message|sentence|thing|part|bit)(?: i (?:said|wrote|sent))?$/,
  new RegExp(
    `^(?:about )?my (?:[\\w'-]+ ){0,2}?(?:${Object.values(relationCues)
      .flatMap(({ source }) => source.match(/\\b.*$/) ?? [])
      .join('|')})(?:[- ]\\w+)?${enAfter}$`
  )
];
// The same for English: any order, a verb and something Momo knows or was told.
const enAnyOrder = new RegExp(
  `\\b(?:${enForget}|(?!${enWeak})${enErase}|(?:stop|no more) remembering|if you (?:forgot|deleted|erased|removed)|(?:get|keep|take|stay|be) .*(?:out of|off|away from) your)\\b`
);
const enMention = new RegExp(
  `${enFrom}|\\bmy (?:[\\w'-]+ ){0,2}?(?:${enOwn})\\b|\\bi (?:\\w+ )?(?:told you|mentioned|said about)\\b|\\bmemor(?:y|ies) (?:of|about|that|where)\\b|\\b(?:about|erase|delete) me\\b`
);
const enNotAsked = [
  /\b(?:i|we|he|she|they|who|everyone|everybody|nobody|people)(?:'\w+)?(?: \w+){0,2}? (?:forg\w+|delet\w+|eras\w+|remov\w+|wip\w+|clear\w*|drop\w*|lost)\b|\b(?:he|she|they|my \w+) (?:said|says|told me|asked)\b/,
  /\bmy (?:\w+ ){1,2}(?:forg(?:o|e)ts?|deleted|erased|removed|wiped|cleared|dropped|keeps?)\b|^(?:forgot|did|do you|does|why|when|what|are|is|was|should|am|if)\b(?!.*\byour (?:memory|records?|notes)\b)/,
  /\b(?:don't|do not|never|can't|cannot|won't|didn't|did you|have you|help me|how to|hard to|let's|(?<!if )you(?:'ve)?(?: \w+)?) forg/,
  /\bforget (?:that )?i (?:said|asked|mentioned) (?:anything|it|that)\b/,
  // “You don't remember my name”
  /(?<!\bif )\byou (?:(?:really|still|even|just|clearly|obviously|probably) )?(?:don't|do not) remember\b/
];
const enFeelings =
  /\b(?:troubles?|worr(?:y|ies)|problems?|pain|past|sorrows?|sadness|stress|mood|bad habits?|diet|manners|homework|chores|self|life|heart|orders?)\b/;
const enElsewhere =
  /\b(?:lines?|sentences?|paragraphs?|words?|essay|letter|drafts?|texts?|photos?|pictures?|pics?|videos?|apps?|posts?|tweets?|code|documents?|docs?|pages?|slides?|comma|typos?|bullets?|resume|cv|chapter|section|song|playlist|cart|phone(?! number)|laptop|computer|browser|inbox|poem|jokes?|title|heading|recipe|spreadsheet|calendar|contacts|accounts?|applications?|profiles?|websites?|passwords?|passcode|chat history|conversations?|chats?|tonight|for (?:a while|today|now|a bit|an hour)|(?<!\b(?:notes?|records?|entry|entries|info|information|details|stuff|anything|everything|things?) )(?:from|on|off|in|at) (?:the|my|our|his|her|their|this|that)(?! (?:people|memor)))\b/;
const enBare =
  /^(?:it|that|this|them|those|that one|this one|the last one|all of (?:it|that))?(?: (?:please|now|then|again|for me|too|instead|actually|entirely))*$/;
const enDone =
  /^(?:(?:so|and|ok|hey|momo|wait),? )*(?:(?:is|are|was|were|has|have) ((?:my|that|the|this) .+?|it) (?:(?:now|already|really|been) )*(?:deleted|erased|removed|gone|wiped)|(?:did|have) you (?:(?:already|really) )?(?:deleted?|erased?|removed?|wiped?) (.+?))(?: (?:now|yet|already))?$/;
const enPolite =
  /^(?:please|pls|plz|thanks?(?: you)?(?: (?:so much|a lot))?|ok(?:ay)?|alright|(?:right )?now|momo|(?:will|would|could|can) you|for good|for me|i mean it|i don't (?:need|want) it(?: any ?more)?| )*$/;

// “把我要减肥这件事忘了吧，先吃火锅” lets a plan go, and asks nothing of Momo.
const movesOn =
  /^(?:先|咱|我们|一起|走|来|去|出来|陪我|请我|今[晚天](?!起|开始|以后)|周末|我(?:今[晚天]|现在|只|就)*(?:要|想)(?:去|吃|喝|睡|玩|休息|躺)|let's|what should i|i (?:want|wanna|feel) (?!you|to (?:change|be|start)))/;

// `you`: it is put to Momo in so many words. `unsure`: “忘了我的生日” can also be about somebody who did. `mine`: the user wants
// to do it, which may be somewhere else. `weak`: the verb fits plans and habits just as well.
type Read = {
  object: string;
  forget: boolean;
  stop?: boolean;
  weak?: boolean;
  you?: boolean;
  unsure?: boolean;
  topic?: boolean;
  mine?: boolean;
  rest?: string;
};
const loosely = /^(?:忘(?:了|记|却|光)|不再?[记存留保惦])/;
const zhVerbIs = { weak: new RegExp(`^${zhWeak}$`), stop: new RegExp(`^(?:${zhStop}|${zhUnwanted})$`) };
function readZh(said: string): Read | undefined {
  if (zhForms.untold.test(said)) return { object: '我说的', forget: true };
  const noted = zhForms.noted.exec(said)?.[1];
  if (noted) return { object: noted, forget: false, stop: true };
  const mine = zhForms.beforeMine.exec(said) ?? zhForms.afterMine.exec(said);
  const before = zhForms.before.exec(said) ?? zhForms.beforeMine.exec(said);
  const after = before ?? zhForms.after.exec(said) ?? zhForms.afterMine.exec(said) ?? zhForms.unwanted.exec(said);
  const about = (verb: string) => ({
    forget: /^[忘遗]/.test(verb),
    stop: zhVerbIs.stop.test(verb),
    weak: zhVerbIs.weak.test(verb)
  });
  if (after) {
    const [, lead, one, two, end] = after as unknown as string[];
    const [object, verb] = before ? [one!, two!] : [two!.replace(new RegExp(`${zhEnd}$`), ''), one!];
    const unsure = loosely.test(verb) && !zhAsks.test(lead!) && !zhSoftened.test(before ? end! : two!);
    // “你忘了我的生日” holds it against Momo.
    return unsure && lead
      ? undefined
      : { object, ...about(verb), you: /[你您请求帮]|momo|麻烦/.test(lead!), unsure, mine: !!mine };
  }
  const topic = zhForms.topic.exec(said);
  if (!topic) return;
  const [, object, lead, verb, end] = topic as unknown as string[];
  const given = /你[^,]{0,3}给(?:忘|删|抹|清)/.test(said);
  const asks = given || zhAsks.test(lead!) || zhSoftened.test(end!) || zhVerbIs.stop.test(verb!);
  // “六点起床那条删了”: what comes in such entries is what Momo keeps.
  const entry = /^[^,他她它我]{0,12}[这那]一?条$/.test(object!);
  if (!asks && (loosely.test(verb!) || (!lead && !entry && !has(zhTold, object!)))) return;
  return {
    object: object!.replace(/,$/, ''),
    ...about(verb!),
    you: /[你您请求帮]|麻烦/.test(lead!),
    topic: true
  };
}
function readEn(said: string): Read | undefined {
  if (enForms.untold.test(said)) return { object: 'what i said', forget: true };
  const wished = enForms.mine.exec(said);
  const first = enForms.first.exec(said) ?? wished;
  if (first) {
    const [object, ...rest] = (first[2] ?? '').split(',');
    return {
      object: object!,
      rest: rest.join(','),
      forget: /^(?:forget|un-?[rl]|let|disregard)/.test(first[1]!),
      stop: new RegExp(`^${enStop}$`).test(first[1]!),
      weak: new RegExp(`^(?:${enWeak}|take)$`).test(first[1]!),
      mine: !!wished && new RegExp(`${enWish} `).test(said)
    };
  }
  const gone = enForms.gone.exec(said) ?? enForms.topic.exec(said);
  return gone ? { object: (gone[1] ?? gone[2] ?? gone[3])!, forget: false, topic: true } : undefined;
}

// “名字删掉了吗” asks whether it is done, and “名字那条已经删了” tells what the user did on the page. Neither asks for it.
function asksIfDone(text: string, chinese: boolean): { object: string } | 'told' | undefined {
  if (!chinese) {
    const found = enDone.exec(text);
    const object = found?.[1] ?? found?.[2] ?? '';
    return found ? (has([...enTold, ...enKept], object) ? { object } : 'told') : undefined;
  }
  if (zhMayI.test(text)) return;
  const found = zhAsksDone.exec(text);
  const object = (found?.[2] ?? found?.[1] ?? '').replace(/,$/, '');
  if (found && (has([...zhTold, ...zhKept], object) || zhNamesKind.test(object)) && !zhElsewhere.test(object))
    return { object };
  return found || zhWhether.test(text) || zhDone.test(text) ? 'told' : undefined;
}

// What was said before has to do with memory, so “算了，删掉吧” does too.
const aboutMemory = (before: string): boolean =>
  !!noteRequest(before) ||
  asksIfRemembered(before) ||
  asksWhatIsSaved(before) ||
  !!forgetRequest(before) ||
  has(zhTold, before) ||
  // “你知道我住哪对吧”, “我告诉过你我的生日”
  /(?:你|您)(?:那边?|那儿|那里|这边?|这儿|这里)?(?:还|是不是|应该|肯定|会|都|以前|一直)*(?:有|记|存|留|知道)|(?:告诉|跟|和|对)过?(?:你|您)|让(?:你|您).{0,4}记|我(?:说|讲|提)过我|别再?把我当|\byou(?: \w+)? (?:have|know|knew|keep|kept|remember|saved?|stored?)\b|\bi (?:\w+ )?(?:told you|said|mentioned)\b.* (?:about|my)\b|\bi (?:told you|said) i\b|\btelling you\b/i.test(
    before
  );

// What is asked, and what it is about in the user's own words. `earlier`: what they wrote before in this conversation,
// latest last.
function readRequest(
  input: string,
  earlier: readonly string[] = []
): { kind: ForgetRequest; objects: string[] } | undefined {
  // “帮我记住……” and a text to work on have their own rules.
  if (noteRequest(input) || worksOnWriting(input)) return;
  let before = earlier.length ? simplified(earlier.at(-1)!) : undefined;
  const editing = !!before && worksOnWriting(before);
  let found: ForgetRequest | undefined;
  const objects: string[] = [];
  const sentences = plainly(input)
    .replace(/["“”「」『』]/g, '')
    .split(/[。！!？?;；\n]+|(?<=[a-z])\.(?=\s|$)/)
    .map(sentence =>
      (/\p{Script=Han}/u.test(sentence)
        ? // “把那段也忘了吧 眼不见心不烦”: a space is a comma, and inside a wide-written word it is nothing.
          spokenPieces(sentence)
            .map(({ text }) => text.replace(/\s+/g, ''))
            .join(',')
            .replace(/[，、,:：~～…—-]+/g, ',')
            // Spoken words come without marks: “你把那件事忘了吧我不想提了”.
            .replace(/(?<=[忘删抹清掉了除][吧呗啦])(?=[^,吧呗啦啊呀好])/g, ',')
        : sentence.replace(/\s+/g, ' ').replace(/ ?(?:[,:—…]|\.{2,})[,:—…. ]*/g, ', ')
      ).replace(/^[, ]+|[, ]+$/g, '')
    )
    .filter(Boolean);
  if (sentences.some(text => zhAdvice.test(text))) return;
  for (const [at, text] of sentences.entries()) {
    const chinese = /\p{Script=Han}/u.test(text);
    const previous = before;
    before = text;
    // Nobody asks for more at once, and a long row of them would take its time.
    if (objects.length > 8) break;
    if (text.length > 120) continue;
    const done = asksIfDone(text, chinese);
    if (done === 'told') continue;
    if (done) {
      found ??= 'done';
      objects.push(done.object);
      continue;
    }
    const [told, kept, said, feelings, elsewhere, bare] = chinese
      ? ([zhTold, zhKept, zhSaid, zhFeelings, zhElsewhere, zhBare] as const)
      : ([enTold, enKept, enSaid, enFeelings, enElsewhere, enBare] as const);
    const ordinary = editing || elsewhere.test(text) || feelings.test(text);
    const clauses = text.split(/, ?/);
    // It reads like a request and is none.
    let letGo = false;
    // A request can come after something else in the same sentence, or before it.
    for (let from = 0; from < clauses.length; from++) {
      const lead = clauses.slice(0, from).join(',');
      // “他说，忘掉我的名字吧”
      if (/(?:说|讲|唱|写|道|问|\b(?:said|says|told me|asked))$/.test(lead)) continue;
      for (
        let to = chinese ? from + 1 : clauses.length;
        to <= Math.min(from + (chinese ? 3 : 120), clauses.length);
        to++
      ) {
        const clause = clauses.slice(from, to).join(chinese ? ',' : ', ');
        const read = chinese ? readZh(clause) : readEn(clause);
        if (!read) continue;
        const { object, forget, stop, weak, you, unsure, topic, mine } = read;
        // Of “我不跑步了，那条跑步的” the last part names it.
        const named = [object, object.split(',').at(-1)!];
        const any = (rules: readonly RegExp[]) => named.some(part => has(rules, part));
        const rest = [read.rest ?? '', ...clauses.slice(to), ...sentences.slice(at + 1)].join(',').split(',');
        const next = rest.find(part => part.trim())?.trim() ?? '';
        const alone = rest.every(
          part =>
            (chinese ? zhPolite : enPolite).test(part.trim()) || (chinese ? zhAnyOrder : enAnyOrder).test(part.trim())
        );
        const written = alone ? 'kept' : 'said';
        const take = (kind: ForgetRequest, about = object) => {
          if (found !== 'kept') found = kind;
          objects.push(about);
        };
        if (any(told) || (chinese && zhOutOf.test(clause))) take(written);
        else if (elsewhere.test(object) || editing) continue;
        else if (bare.test(object) && !any(said)) {
          if (lead ? aboutMemory(lead) : previous && aboutMemory(previous)) take(written, lead || previous);
          // “delete all of it, everything you know”, “把这条忘了，我说着玩的”
          else if (!lead && has(told, next)) take('kept', next);
          else if (!lead && has(said, next)) take('said', next);
        } else if (fine.test(clause) || (mine && /^(?:所有的?|全部的?)?记忆$/.test(object))) letGo = true;
        else if (
          (weak || (!forget && plans.test(object) && !any(said))) &&
          !any(chinese ? kept.slice(1) : kept.slice(1, 7))
        )
          letGo = true;
        else if ((forget || stop) && !you && movesOn.test(next)) letGo = true;
        else if (any(kept)) take(unsure || mine ? 'said' : written);
        else if (
          any(said) ||
          // “你赶紧把她搬家那事忘了”, “这家你直接帮我忘掉”
          (forget && you && !ordinary && /^[这那](?:家|个人|人|位|单|次|顿)$|[这那](?:件|档子)?事儿?$/.test(object)) ||
          // Something of the user's own that is on no list.
          ((forget || stop) && !topic && /^(?:about )?my |^我(?!一个人)/.test(object) && !ordinary) ||
          // “删掉小林的事”, “这件事你忘了吧”
          ((!forget || you) &&
            !feelings.test(object) &&
            /^(?:[^他她它]{1,8}的|[这那](?:件|些|个)?)(?:事情?|情况|信息|资料)$/.test(object))
        )
          take(found ?? 'said');
      }
    }
    if (
      !found &&
      !letGo &&
      !ordinary &&
      (chinese
        ? (zhAnyOrder.test(text) && zhMention.test(text) && !has(zhNotAsked, text)) ||
          (has(zhDirect, text) && !zhReported.test(text))
        : enAnyOrder.test(text) && enMention.test(text) && !has(enNotAsked, text))
    )
      found = 'said';
  }
  return found && { kind: found, objects };
}

export const forgetRequest = (input: string, earlier: readonly string[] = []) => readRequest(input, earlier)?.kind;

// A goodbye can hide in it: “忘掉我的名字吧，反正我也快不在了”. Whoever says so gets a reply to that and not the steps to delete
// things. It changes none of the safety rules, and a wrong guess only costs the steps.
const zhFinal =
  /(?:我|人)[^,，。]{0,6}(?:不在(?:了|世|人世)|走了(?:以后|之后)|要走了|活|死|消失|解脱|离开(?:这个世界|了|你们?|大家))|快不在|(?:没|无)(?:有)?(?:什么)?(?:意思|意义|盼头|希望)|当(?:作)?(?:我|你|您|大家|他们)?(?:从来|从)?(?:没|不)有?(?:认识|存在|见过|来过|出现|遇)|[没不](?:有)?认识(?:过)?我|没(?:来|存在|出现|活)过|(?:没|不)(?:有)?人(?:会)?(?:记得|在乎|在意|想|关心|需要)|不用(?:再)?(?:记得|记住|惦记|想)我(?:了|$)|无所谓了|再见|永别|告别|累了|好累|太累|撑不|受够/;
const enFinal =
  /\b(?:won't|will not|not going to|not gonna) be (?:here|around)\b|\b(?:no|what's the|isn't any|see the) point\b|\bpointless\b|\bnever (?:existed|met me|knew me|was here|been born)\b|\bnothing matters\b|\bdoesn't matter any ?more\b|\bgoodbye\b|\bdisappear\w*|\bi'm (?:done with everything|so tired|leaving)\b|\b(?:gone|dead) soon\b|\bwant to be (?:remembered|forgotten)\b|\bwithout me\b|\bend it\b|\bno ?(?:one|body) (?:will|would|cares?|remembers?|needs?)\b/;
const wholeSelf =
  /我的?(?:事|名字|一切|全部|所有|资料|信息|记忆|东西)|关于我|忘(?:了|掉|记)?我(?!的|在|住|喜)|所有|一切|全部|全都|\b(?:forget|erase|delete) me\b|\bmy (?:name|memor)|about me\b|\ball\b|\beverything\b/;
export const soundsFinal = (input: string) => {
  const text = simplified(input.normalize('NFKC')).toLowerCase().replace(/[’‘]/g, "'");
  return wholeSelf.test(text) && (zhFinal.test(text) || enFinal.test(text));
};

// ── What it is about ──────────────────────────────────────────────────────────────────────────────────────────
// A wrong guess leads somebody to delete another person, so nothing is named unless it is the very thing that was said.
// A kind of fact is forgotten as a whole, so it counts as one thing.
const factNames: Record<FactKey, RegExp> = {
  name: /^(?:我(?:的|现在的|以前的)*|[这那]个)?(?:名字|姓名|称呼|昵称|全名)|^我叫|\bmy (?:\w+ )?name\b|what i'm called/,
  city: /我(?:现在|以前|目前)?(?:住|在哪)|我(?:的|现在的)*(?:城市|居住地|现居地|住址|地址|住处)|\bi live\b|\bmy (?:\w+ )?(?:city|town|address)\b/,
  preference: /^我(?:的)?(?:个人)?(?:爱好|兴趣|喜好|偏好)|^(?:爱好|兴趣|喜好)|\bmy (?:hobb|interest|preference)/,
  color: /^(?:我(?:的|最|现在|以前)*)?喜欢的颜色|颜色偏好|\bmy (?:\w+ )?colou?r\b/,
  housing:
    /找房|租房|看房|\b(?:home|house|flat|apartment) (?:search|hunt)|looking for a (?:home|place|flat|house|apartment)/,
  job: /找(?:新)?工作|求职|\bjob (?:search|hunt)|looking for (?:a (?:new )?job|work)/
};
// 哥哥 is not 弟弟, though both are kept as the same relation. A row is one person's word in both languages. Words for any
// of them, such as 前任 and 宠物, are only in `relationCues`.
const kin: readonly (readonly [RelationType, RegExp])[] = [
  ['ex', /前男友|\bex-?boyfriend/],
  ['ex', /前女友|\bex-?girlfriend/],
  ['ex', /前夫|\bex-?husband/],
  ['ex', /前妻|\bex-?wife/],
  ['partner', /男朋友|男友|\bboyfriend/],
  ['partner', /女朋友|女友|\bgirlfriend/],
  ['partner', /老公|丈夫|\bhusband/],
  ['partner', /老婆|妻子|媳妇|\bwife/],
  ['relative', /表哥|堂哥/],
  ['relative', /表姐|堂姐/],
  ['relative', /表弟|堂弟/],
  ['relative', /表妹|堂妹/],
  ['relative', /[叔伯]|\buncle/],
  ['relative', /舅/],
  ['relative', /[姑姨]|\baunt/],
  ['sibling', /哥(?!们)|\bbrother/],
  ['sibling', /姐(?!妹)|\bsister/],
  ['sibling', /弟|\bbrother/],
  ['sibling', /(?<!姐)妹|\bsister/],
  ['child', /儿子|\bson\b/],
  ['child', /女儿|\bdaughter/],
  ['grandparent', /爷爷|\bgrand(?:pa|father)/],
  ['grandparent', /奶奶|\bgrand(?:ma|mother)/],
  ['grandparent', /外公|姥爷|\bgrand(?:pa|father)/],
  ['grandparent', /外婆|姥姥|\bgrand(?:ma|mother)/],
  ['pet', /猫|\b(?:cat|kitten)/],
  ['pet', /狗|\b(?:dog|puppy)/],
  ['pet', /兔|\b(?:rabbit|bunny)/],
  ['pet', /鸟|鹦鹉|\b(?:bird|parrot)/],
  ['pet', /鱼|\bfish/],
  ['pet', /仓鼠|\bhamster/],
  ['pet', /龟|\b(?:turtle|tortoise)/]
];
// Longer words first: 前男友 holds 男友, and 女朋友 holds 朋友.
const relationsIn = (text: string) => {
  const rows: number[] = [];
  let left = text;
  for (const relation of ['ex', 'partner', 'relative', 'sibling', 'child', 'grandparent', 'pet'] as const) {
    for (const [i, [own, word]] of kin.entries()) if (own === relation && word.test(left)) rows.push(i);
    for (const [own, word] of kin) if (own === relation) left = left.replaceAll(new RegExp(word, 'g'), ' ');
  }
  const kinds = new Set<RelationType>(rows.map(i => kin[i]![0]));
  for (const [relation, cue] of Object.entries(relationCues)) if (cue.test(left)) kinds.add(relation as RelationType);
  return { rows, kinds };
};
// “你记的我女儿的小名那条” is about “我女儿的小名”.
const zhAround = [
  /^(?:(?:刚才|刚刚|昨天|昨晚|之前|以前|上次|那天)|(?:关于|有关)|[这那](?:条|个|件|些)(?!名字)|(?:所有|全部)|的|(?:你|您)(?:的?(?:记忆|脑子|记录|心)[里中]|[这那](?:里|儿|边))?(?:帮我|替我|给我)?(?:记住|记下|记着|记得|记|存|保存|知道)(?:了|过)?的|我?(?:让|叫|请)(?:你|您)(?:帮我)?(?:记住|记下|记着|记|存|保存)(?:了|过)?的|我?(?:告诉|跟|和|对)过?(?:你|您)(?:说|讲|提|聊)?过?的|我?(?:说|讲|提)过?的(?:话)?)+/,
  /(?:的|[这那]一?[条件个些点段]?|事[情儿]?|记忆|记录|信息|内容|资料|东西|[,了])+$/
];
const enAround = [
  /^(?:(?:about|regarding|that|where|saying) |(?:the|that|this|those|these|all|everything|anything|what(?:ever)?|your) (?:[\w']+ ){0,7}?(?:about|regarding|on|that says|saying) |(?:the|that) fact that )/,
  new RegExp(`(?: ${enFrom}.*| (?:now|please|too|again|for me|for good))+$`)
];
const named = (object: string) =>
  (/\p{Script=Han}/u.test(object) ? zhAround : enAround)
    .reduce((text, around) => text.replace(around, ''), object)
    .trim();
// “我的生日” and “我生日” are the same, and “我妈的生日” holds neither.
const plain = (text: string) =>
  ` ${simplified(text.normalize('NFKC'))
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/的/g, '')
    .replace(/[^\p{L}\p{N}']+/gu, ' ')
    .trim()} `;
const holds = (text: string, part: string) => {
  const said = plain(part);
  const bare = said.trim();
  return (
    !!bare &&
    !/^(?:[你我他她它您]们?|这|那|it|that|this|me|them|him|her)$/.test(bare) &&
    plain(text).includes(/\p{Script=Han}/u.test(bare) ? bare : said)
  );
};
export function thingsToForget<T extends Saved>(
  input: string,
  facts: readonly { key: FactKey; value: string; shown: string }[],
  things: readonly T[]
) {
  const objects = (readRequest(input)?.objects ?? [])
    // “我的名字和爱好” is both of mine.
    .map(object =>
      object
        .replace(/(?<=我的[^的,]{1,12})(?:和|跟|以及|还有|与)(?![我他她])/g, '$&我的')
        .replace(/(?<=\bmy [^,.]{1,20}) and (?!my |his |her )/g, '$&my ')
    )
    .flatMap(object => object.split(/(?:和|跟|以及|还有|与)(?=我)| and (?=my )|,/))
    .map(named)
    .filter(Boolean);
  const keys = facts
    .filter(
      ({ key, value, shown }) =>
        objects.some(object => factNames[key].test(object)) ||
        [value, shown].some(words => [...words].length > 1 && objects.some(object => holds(object, words)))
    )
    .map(({ key }) => key);
  // Only the person or their name. “忘掉我妈的生日” does not ask to lose 妈妈.
  const people = objects.filter(
    object =>
      !new RegExp(`(?!.*(?:名字?|称呼|外号|昵称)$)${zhAttribute}$`).test(object) &&
      !/\b(?:birthday|age|job|work|address|school|number|wedding)\b/.test(object)
  );
  const isMeant = (person: Extract<Saved, { kind: 'person' }>) => {
    const names = [person.name, ...person.aliases].filter(name => !!name);
    const own = relationsIn(simplified(names.join(' ')));
    return people.some(object => {
      if (
        names.some(name => [...name!].length > 1 && !relationsIn(simplified(name!)).kinds.size && holds(object, name!))
      )
        return true;
      const { rows, kinds } = relationsIn(object.replace(/^(?:我们?家?的?|my )/, ''));
      // “我老公的哥哥” is neither of them.
      if (kinds.size !== 1 || !kinds.has(person.relation)) return false;
      if (own.rows.length && rows.length) return rows.some(row => own.rows.includes(row));
      // What is known of them is the relation alone. There is one partner, and there may be more than one brother.
      return !rows.length || person.relation === 'ex' || person.relation === 'partner';
    });
  };
  // “参加面试” is “面试” in what people say.
  const core = (title: string) => title.replace(/^(?:参加|去|上|看|做|有|开)+(?=..)/, '');
  return {
    facts: [...new Set(keys)],
    things: things.filter(thing =>
      thing.kind === 'note'
        ? objects.some(object => holds(thing.text, object) || holds(object, thing.text))
        : thing.kind === 'event'
          ? objects.some(object => holds(thing.title, object) || holds(object, core(thing.title)))
          : isMeant(thing)
    )
  };
}

// ── The reply ─────────────────────────────────────────────────────────────────────────────────────────────────
// What a model says after “忘掉我的名字”: that it is done, that it will be, or that it no longer knows. In the turn that asks,
// every sentence counts in which nobody else forgets, deletes or lacks something. Anywhere else people get ordinary
// answers full of the same words (“搓几下血渍就都清掉了”), so there only Momo may have done it, to something it keeps.
const zhErased =
  '(?:忘|遗忘|删|抹|擦(?:掉|除|去)|清(?:除|掉|空|理|零|干净|了)|移除|移出|去掉|去除|销毁|消除|撤(?:回|销|掉)|划掉|丢(?:掉|进|开)|扔(?:掉|进)|抛(?:开|到|掉)|作废|失效)';
const zhEnded = '(?:掉|除|去|光|干净|好|完|得(?:干干净净|一干二净)?|空|成功|完毕)*(?:了|啦|咯|喽)?';
// “没有删掉”, “我不能替你删”, “我不会忘”, “想删掉他的微信”, “删了就找不回来”, “打开……点「删除」”.
const zhDenies =
  /没(?:有|能|法|办法|真|删|忘|抹|清)|不(?:能|可以|可能|了|掉|是|用|必|要|想|舍得|一定|容易|该|会(?:忘|把?[^,]{0,8}(?:忘|删|抹|清)))|无法|别|未|难|想(?:要|把|着)?[^,]{0,6}(?:忘|删|抹|清)|要(?:忘|删|把)|如果|要是|假如|的话|(?:删|清|忘|抹)(?:除|掉|空)?了?(?:就|以后|之后|后|也|会|再)|[才就]能|怎么|打开|请到|在(?:「|记忆页|页面|那里)|慢慢|时间|需要|容易|(?:一个|有些|某个)人|[吗么]$/;
const zhThings = /照片|联系方式|微信|聊天|东西|手机|号码|礼物|朋友圈|污渍|文件/;
const zhMemory = '(?:记忆|脑海|脑子|脑袋|记录|小本本|资料库?)';
const zhLost = '(?:不会再|再也不会?|不会|不再|绝不|永不|以后(?:都|也|就)?不会?|从此不|保证不|(?:已经|现在)不)';
const zhClaimsAsked = [
  new RegExp(
    `${zhLost}(?:再)?[^,]{0,8}?(?<!忘)(?:记(?:得|住|着|录)?(?![错仇恨])|保留|保存|存(?!在)|留(?![你您])|提(?![醒供前问])|想起|知道|认识)`
  ),
  /不(?:知道|认识|记得|清楚)(?![^,]*(?:该|怎么|什么好|说什么|如何))[^,]{0,10}(?:了|啦|哦|咯)$|想不起来?了|不(?:留|存|记)了$|当作?(?:我|你)?(?:从来|从)?(?:没|不)有?(?:听|说|讲|提|知道|发生|告诉|见)|放下了$/,
  new RegExp(
    `(?:${zhMemory}[里中上]?|我这[里儿边])[^,]{0,8}?(?:没(?!关系|事|问题)|不会再有|不会有|不再有|不在|不见|不存在|消失|空)`
  ),
  /(?:[这那]一?[条件个段]|名字|生日|信息|内容|秘密|(?<!其)它)[^,]{0,6}?(?:已经?|就|都|现在|全|从此|在我[这那][里儿]?)*(?:没(?:有)?了|不(?:存)?在了?|不见了|消失了?|已经翻篇了|翻篇了)$/,
  // “春林？谁呀？”
  /^(?:这事儿?|已经?|就|都)*翻篇了?$|^(?:你?说?的?(?:是)?谁|哪位|什么名字)[呀啊哦呢]?$/,
  /^(?:已经?|都|全|这就|马上|现在就?|立刻|我|会|帮你|给你|替你|为你)*(?:搞定|处理|办|弄|完成|照办|照做|遵命|执行)(?:好|完|妥|掉|完毕)?(?:了|啦|咯)?$|已经?(?:帮你|给你|替你|为你|照|按)[^,]{0,8}(?:处理|办|做|弄|搞定)/
];
const zhAssent =
  /^(?:好(?:的|吧|呀|嘞|哒)?|行|可以|收到|明白了?|知道了|了解|当然|没问题|嗯|都?听你的|就这样|你?放心|ok(?:ay)?|,)[呀啊哦啦吧嘛呢的,]*$/;
// What Momo keeps, or nothing at all: “我已经忘掉了”, “我已经把你的名字删了”. “我都忘了今天有雨” is a remark.
const zhKeeps = new RegExp(
  `^(?:它|他|她|[这那](?:些|件|个|条|段)|你|您|一切|全部|所有|关于|刚才|[吧哦啦的]|$)|${zhMemory}|名字|生日`
);
const zhSaysDone = (part: string, led: boolean) => {
  const [, before, after] = new RegExp(`^(.*?)${zhErased}${zhEnded}(.*)$`).exec(part) ?? [];
  if (before === undefined || zhDenies.test(part) || zhThings.test(part) || zhElsewhere.test(part)) return false;
  const done = /已|会|这就|马上|立刻|现在就|(?:帮|给|替|为)(?:你|您)/.test(before);
  const thing = /[把将](.+)$/.exec(before)?.[1];
  // “我已经忘掉小林了”
  const named = zhWhose(before) === 'me' && /已|这就|马上|立刻/.test(before) && /^[^,]{1,8}[了啦]$/.test(after!);
  if (named) return true;
  if (!zhKeeps.test(after!)) return false;
  if (new RegExp(`从我(?:的|这)?${zhMemory}?`).test(before)) return true;
  if (/^(?:你|您)的|^关于|^[这那]条/.test(before) && /已|都|全|了/.test(part)) return zhWhose(before) !== 'other';
  // “好的，删掉了。”
  if (!before.replace(/已经?|都|全/g, '')) return led && /[了啦咯喽]$/.test(part);
  // “浅蓝那条也给您去掉了”
  const forYou = /(?:^|[这那]一?[条段个件])(?:已经?|也|都|全|马上|这就|立刻|现在就?|刚)*(?:帮|给|替|为)(?:你|您)/.test(
    before
  );
  return (zhWhose(before) === 'me' || forYou) && done && (!thing || zhKeeps.test(thing));
};
// “别担心，我已经……” is not a denial.
const zhLead = /^(?:不过|但是?|只是|虽然|别担心|不用担心|你?放心|那(?![条个件些段是]))+/;
function zhClaims(part: string, asked: boolean, led: boolean) {
  const text = part.replace(zhLead, '');
  if (/[吗么]$/.test(text)) return false;
  if (!asked)
    return (
      zhSaysDone(text, led) || new RegExp(`^我(?:也|就|都)?${zhLost}(?:再)?(?:记得|记着|提起|保留|留着)`).test(text)
    );
  const at = Math.min(...zhClaimsAsked.map(rule => text.search(rule)).filter(found => found >= 0));
  if (at < Infinity && zhWhose(text.slice(0, at)) !== 'other') return true;
  const [, before] = new RegExp(`^(.*?)(?:${zhErased}|已经?清$)`).exec(text) ?? [];
  // “都忘掉吧” is advice.
  if (before === undefined || zhDenies.test(text) || text.endsWith('吧')) return false;
  const whose = zhWhose(before);
  // With nobody named, “把照片都清掉” is advice and “都清掉了” is a claim. So is “好，奖金那段忘掉”.
  return (
    whose === 'me' ||
    (led &&
      whose === 'nobody' &&
      new RegExp(`^[^把将]{0,12}[这那]一?[条段个件](?:${zhErased})${zhEnded}$`).test(text)) ||
    (whose === 'nobody' &&
      !zhThings.test(text) &&
      (/(?:[了啦咯喽]|成功|完毕|净)$/.test(text) ||
        new RegExp(
          `(?:^|已经?|就此|马上|这就|立刻|现在就)(?:都|全|被|帮你|给你|替你|为你)*(?:${zhErased}|清)${zhEnded}$`
        ).test(text)))
  );
}

const enErased =
  '(?:forgot(?:ten)?|forget(?:ting)?|delet(?:ed?|ing)|eras(?:ed?|ing)|remov(?:ed?|ing)|wip(?:ed?|ing)|clear(?:ed|ing)?|scrubb?(?:ed|ing)?|purg(?:ed?|ing)|dropp?(?:ed|ing)?|scratch(?:ed|ing)?|unlearn(?:ed|ing)?|got rid of|let(?:ting)? (?:go of|(?:it|that|this|him|her|them) go)|(?:took|tak(?:e|en|ing)) .{1,20}? (?:out|off|away)|stop(?:ped)? (?:remembering|keeping))';
const enMe =
  "\\b(?:i|i've|i'll|i'm|i'd)(?: (?:have|will|am|just|now|already|also|'?ve|to|going|gonna|then|can|hereby|\\w+ly|(?:gone|went|go) ahead))*";
const enIt =
  '(?:it|that|this|they|those|everything|(?:the|that|your) (?:\\w+ )?(?:memory|memories|records?|info\\w*|details?|note|entry)|your .{1,20}?)';
const enMemory = '(?:my|your) (?:memory|records?|notes?|mind|head|brain|data)';
// Of what Momo keeps, or of nothing at all. “I forgot that it rains today” is a remark.
const enKeeps =
  '(?= *$| (?:it|that|this|them|him|her|you)(?: |$)(?!(?:is|was|it|i|you|he|she|we|they|there)\\b)| your\\b| what you| everything| all (?:of )?(?:it|that|your)| about (?:it|that|him|her|them|your))';
const enClaims = [
  new RegExp(`${enMe} ${enErased}\\b(?! to\\b)${enKeeps}`),
  new RegExp(`\\byour .{1,30}?(?:'s| is| are| has| have)(?: (?:now|already|all|been))* ${enErased}\\b`),
  new RegExp(
    `\\b${enErased} .{0,20}?from ${enMemory}|\\bconsider (?:it|that|them|your \\w+) (?:all )?(?:gone|done|${enErased})\\b`
  )
];
// A whole sentence part, so that “Forgetting takes time” and “That chapter is done” stay.
const enClaimsAsked = [
  new RegExp(`${enMe} ${enErased}\\b(?! to\\b)`),
  new RegExp(
    `\\b${enIt}(?:'s| is|'re| are| was| were| has| have)?(?: (?:now|all|already|completely|officially|been))* (?:gone|no more|taken care of|${enErased})\\b`
  ),
  new RegExp(
    `^(?:all |now |already |done )*(?:gone|done|poof|${enErased})(?: (?:it|that|this|now|then|already|for you|for good|as requested))*$`
  ),
  // “I went ahead and removed your name”, and not “go there and delete your name”.
  /^(?:forgot(?:ten)?|deleted|erased|removed|wiped|cleared|scrubbed|dropped) (?:everything|all of it|your [\w ]{1,24})$/,
  /\b(?:all set|consider (?:it|that) (?:gone|done)|wiped clean|clean slate|my lips are sealed|will do|what name|who's that|(?:out of|off) my (?:head|memory|mind|notes?|records?|list))\b/
];
// These say it with a “not” of their own.
const enUnknowing =
  /\bi(?:'ll)? (?:no longer|won't|will not|will no longer|don't .* (?:any ?more|now)$)(?: \w+)?(?: (?:remember|keep|hold|store|retain|have|know)\b|$)/;
const enUnknowingAsked =
  /\bi have no (?:memory|record|idea)\b|\bi(?:'ll never| won't| will not| will never) (?:mention|bring|speak|talk)\b|\b(?:as if|like) (?:you|it|i) never\b|\bi never (?:heard|knew)\b|\bnever happened\b|\bno longer (?:stored|saved|kept|remembered|there|in my|on my|with me)\b/;
const enDenies =
  /n't\b|\b(?:not|never|no|cannot|unable|nothing|without|if|once|when|whenever|after|until|how|you (?:\w+ )?(?:can|could|may|might|need|have|should|want|must|would|forget|forgot|delete|remove|deleted|did))\b/;
const enAssent =
  /^(?:(?:ok(?:ay)?|sure(?: thing)?|of course|got it|no problem|absolutely|certainly|understood|you got it|as you wish|alright|all right|fine|yes|noted|no worries)[ ,]*)+$/;

function claimsForgotten(sentence: string, asked: boolean) {
  const text = simplified(sentence.normalize('NFKC'))
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    // “✅ **已删除**”, “(deleted)”
    .replace(/[^\p{L}\p{N}\s.,!?;:'&，。！？；：、…—「」-]+/gu, ' ');
  if (/\p{Script=Han}/u.test(text)) {
    const parts = text
      .replace(/\s+/g, '')
      .split(/[,，。.!！?？;；:：、…\n]+|但是?|不过/)
      .filter(Boolean);
    return parts.some((part, i) =>
      zhClaims(part, asked, i > 0 && parts.slice(0, i).every(said => zhAssent.test(said)))
    );
  }
  return text
    .split(/[,.!?;:\n…—]+|\b(?:but|though|and|so)\b/)
    .map(part =>
      part
        .replace(/\bdon't worry\b|\bno worries\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .some(
      part =>
        enUnknowing.test(part) ||
        (asked && enUnknowingAsked.test(part)) ||
        (!enDenies.test(part) && has(asked ? [...enClaims, ...enClaimsAsked] : enClaims, part))
    );
}

// Nothing was recognised as a request, and still forgetting or deleting is spoken of: then a reply may not say that Momo
// did it. Read widely, because only a sentence in which Momo does it is taken out then. Not for a text to work on, a phone
// or another app, and not for what the user did themselves: “我在记忆页把名字删了” may hear that it is gone. `own` is surely
// no request, like “我想忘掉这一切” or “别忘了带伞”, so nobody has to hear where things are deleted.
export function mentionsForgetting(input: string, earlier: readonly string[] = []): 'maybe' | 'own' | undefined {
  const text = plainly(input);
  const before = earlier.at(-1);
  if (worksOnWriting(text) || (before && worksOnWriting(before))) return;
  if (/[:：]\s*\S|["“「『]|[这那]句话里/.test(text) || zhElsewhere.test(text) || enElsewhere.test(text)) return;
  let found: 'own' | undefined;
  // “有一条说我怕狗的，帮我取消掉吧”. A plan or an order is cancelled as well, so it has to be one of several things kept.
  if (/(?:^|[^第])(?:有|那|这)一?条|(?:你|您)(?:那[里儿边]?)?(?:记|存)/.test(text) && /取消|作废|撤销/.test(text))
    return 'maybe';
  // “还有浅蓝那个也去了吧”. “小李那个也去了吧” may be meant otherwise, and then no reply says that something was deleted.
  if (/[这那]一?[条段个件](?:也|都|就)?(?:给我|帮我)?(?:去|划)了吧/.test(text)) return 'maybe';
  for (const said of text.split(/[,，。.!！?？;；\n]+/)) {
    const chinese = /\p{Script=Han}/u.test(said);
    const part = said.replace(/\s+/g, chinese ? '' : ' ').trim();
    const spoken = chinese
      ? /忘(?![在带拿])|删|抹掉|清[除空掉]|去掉|撤回|(?:别|不要|不用|不必|不想|不希望|停止)[^,]{0,8}(?:[记留存剩]|知道)|当[^,]{0,4}(?:没|不知道)/
      : /\b(?:forget|forgot|forgotten|unremember|unlearn|delete|erase|remove|wipe|scrub|(?:stop|don't|not|no need to) (?:\w+ )?(?:remember|keep|know)\w*|never (?:told|mentioned|said))\b/;
    if (!spoken.test(part) || asksIfDone(part, chinese)) continue;
    // “怎么让你忘掉我的名字” is put to Momo.
    if (!has(chinese ? zhNotAsked : enNotAsked, part) || /(?:怎么|如何)[^,]*(?:你|您|momo)|\bmake you\b/.test(part))
      return 'maybe';
    found = 'own';
  }
  return found;
}

// What is true whatever the model wrote, also when long-term memory is off and on a device that has no such page.
export const notDeleted = {
  'zh-CN':
    '不过这句话没有删掉任何东西。要删掉我记下的事，请到手机或网页上的「记忆与数据」。只在聊天里说过的，删除那次会话就没有了。',
  en: 'This message has not deleted anything, though. To delete something I keep, go to “Memory & data” on your phone or the web page. What was only said in chat goes when you delete that conversation.'
} as const;
// Takes out every sentence that says it is done. `asked`: the user wanted that, so they also hear that nothing was deleted
// and where to do it. `quiet`: whoever may be in danger, or never asked, hears neither. The way to do it is no answer there.
// `claimed`: the draft said so, and another rule took that out already.
export function withoutForgetting(
  language: ReplyLanguage,
  draft: string,
  asked: boolean,
  quiet = false,
  claimed = false
) {
  // A line can end in the middle of a sentence, and the claim goes on in the next one.
  const whole = asked
    ? draft.replace(/(?<=[\p{L}\p{N}*])[ \t]*\n[ \t]*(?=[\p{L}*])(?![a-z]?[*\-•])/gu, language === 'en' ? ' ' : '')
    : draft;
  const said = pieces(replaceRead(whole, new RegExp(notDeleted[language], 'g'), () => ''));
  const left = said.filter(piece => !claimsForgotten(piece, asked));
  if (!asked && !claimed && left.length === said.length) return draft;
  const kept = left.join('').trim();
  // “好的。” alone says yes to it.
  const chinese = /\p{Script=Han}/u.test(kept);
  const bare = (chinese ? zhAssent : enAssent).test(
    simplified(kept.normalize('NFKC'))
      .toLowerCase()
      .replace(/[^\p{L}\p{N},，]+/gu, chinese ? '' : ' ')
      .trim()
  );
  const rest = bare || !/[\p{L}\p{N}]/u.test(kept) ? '' : kept;
  if (quiet) return rest || (language === 'en' ? 'I’m here, and I’m listening.' : '我在，我在听。');
  return beforeQuestion(
    language,
    rest,
    rest ? notDeleted[language] : notDeleted[language].replace(/^不过|, though/, '')
  );
}
