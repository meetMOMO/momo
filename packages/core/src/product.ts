// MOMO-US-017: questions about Momo itself get a written answer, never one the model makes up. This file only decides
// what is being asked. The words are in the wording package, next to the button names they quote.
import { simplified } from './language.js';
import { inDistress } from './policy.js';
import { asksForSecrecy } from './secrecy.js';

export const productTopics = [
  'kept',
  'stored',
  'retention',
  'receivers',
  'readers',
  'recordings',
  'training',
  'memory_on',
  'memory_off',
  'forget_one',
  'erase_chat',
  'erase_all',
  'export',
  'password',
  'lost_password',
  'logout',
  'devices',
  'agent',
  'complaint',
  'close_account'
] as const;
export type ProductTopic = (typeof productTopics)[number];
// `unknown`: about Momo, but nobody wrote an answer. Saying so is the answer.
// `asked`: the user wants it done for them. Nothing is done from the chat, so the answer says that first.
// `feeling`: the same message also says how the user feels, which comes before the steps.
export type ProductQuestion = { topic: ProductTopic | 'unknown'; asked: boolean; feeling?: Feeling };
export type Feeling = 'annoyed' | 'low';

// People ask the same thing in many orders, so a topic is a combination of ideas wherever they stand in the message.
// Each idea has a Chinese and an English pattern. Input is lower case, and Chinese has its spaces removed.
const ideas = {
  password: [/口令|密码/, /\b(?:password|passcode|passphrase)\b/],
  forgot: [
    /(?<!免得|怕|别|不会|没)忘|想不起|记不(?:得|住|起|清)|不记得|丢了|找回|找得回/,
    /\bforg[eo]t(?:ten)?\b|\b(?:can(?:['’]?t|not)|don['’]?t|do not|no longer) (?:seem to )?(?:remember|recall)\b|\bslip(?:s|ped)? my mind\b|\blos(?:t|e|ing)\b|\bhaven['’]?t a clue\b|\bno idea\b|\brecover\w*\b|\bget back in(?:to)?\b/
  ],
  code: [/恢复码/, /\brecovery code\b/],
  lockedOut: [/(?:登|进)不(?:上|进|了)/, /\blocked out\b|\bcan['’]?t (?:log|sign|get) in\b/],
  account: [/[账帐][号户]|这个号|我的号|(?:你|momo).{0,4}注册/, /\b(?:accounts?|registration)\b/],
  close: [
    /注销|销号|销掉|销户|撤销|关闭|永久删|删|不要了|不想要/,
    /\b(?:clos(?:e|ed|ing)|shut(?:ting)?\b.{0,24}\bdown|deactivat\w*|cancel\w*|terminat\w*|delet\w*|remov\w*|get rid of|unregister)\b/
  ],
  unregister: [/注销|销号|销户|撤销注册/, /\b(?:deactivate|unregister)\b/],
  delete: [
    /删|清(?:掉|空|除|理|干净|一下|了|个|历史|聊天|记录|数据)|抹|擦掉|销(?:毁|了|掉)|移除|去掉|不剩|不想留/,
    /\b(?:delet\w*|eras\w*|wip(?:e|ed|ing)|clear(?:ed|ing)?|remov\w*|purg\w*|destroy\w*|get rid of|gone|scrub)\b/
  ],
  all: [
    /所有|全部|一切|一股脑|全(?!部|新|家|班)|都|统统|整个|彻底|一点.{0,8}不/,
    /\b(?:all|every(?:thing)?|entire|whole|completely)\b/
  ],
  chat: [
    /聊天|对话|会话|消息|聊过|聊的|悄悄话|说(?:过)?的话|我?(?:跟|对|和)你(?:说|讲|聊|唠|拉)的|唠的|我(?:说|讲|打|写|发|输入|吐槽)的?(?:这些|那些)?(?:话|字|东西|内容)?|历史|记录(?!我)/,
    /\b(?:chat(?:s|ting)?(?: history)?|conversations?|messages?|history|thread)\b|\b(?:what|everything|stuff|things|anything) i(?:['’]ve)? (?:say|said|write|wrote|type|typed|tell|told|send|sent)\b|\bwhen i (?:hit send|talk|write|type|send)\b|\bmy texts?\b|\bwhat i['’]ve been (?:telling|saying|writing)\b/
  ],
  data: [
    /数据|资料|信息|隐私|内容|东西|痕迹|关于我|我的一切/,
    /\b(?:data|info(?:rmation)?|details|records?|stuff|things)\b|\beverything (?:you (?:have|know|saved|stored)|(?:\w+ ){0,2}(?:on|about) me)\b/
  ],
  strongData: [
    /数据|资料|信息|隐私|关于我|我的一切/,
    /\b(?:data|info(?:rmation)?|personal details|records?)\b|\beverything (?:you (?:have|know|saved|stored)|(?:\w+ ){0,2}(?:on|about) me)\b/
  ],
  memory: [
    /记忆|记事|记性里|记(?:我|住|得|下|着|的|岔|错|录(?:我|你|下))|别(?:再)?记|不(?:要|想|让|再|准).{0,6}记|会(?:不会)?记/,
    /\b(?:memor(?:y|ies|i[sz]e|i[sz]ing)|remember(?:s|ed|ing)?|retain(?:s|ed|ing)?)\b|\bthings? (?:you|momo) (?:saved|noted|kept|know)\b|\bfacts?\b/
  ],
  longMemory: [/记忆/, /\bmemory\b/],
  export: [
    /导出|下载|备份|拷贝|带走|打包|存成(?:文件|文档)|(?:导|弄|拷|存|要|拿|给)(?:我)?(?:出来)?一份/,
    /\b(?:export\w*|download\w*|back(?:ed|ing)? ?up|a (?:full )?copy of (?!what i say)|save .{0,30} (?:as|to) a file|take .{0,24} with me|as a file)\b/
  ],
  keep: [
    /存|保留|保管|搁|留(?!言|学|意|下(?:阴影|印象))|放(?:在|到|哪)|落在|储|还在/,
    /\b(?:stor(?:e|es|ed|ing|age)|sav(?:e|es|ed|ing)|keep(?:s|ing)?|kept|liv(?:e|es)|held|holding|locat(?:ed|ion)|hang(?:ing)? on(?:to)?|hold(?:ing)? on)\b/
  ],
  where: [
    /哪|什么地方|本地|本机|云|国内|国外|海外|服务器|手机里|什么位置/,
    /\b(?:where(?:['’]s|abouts)?|locally|cloud|country|physical(?:ly)?|location|on my phone|servers?|list of (?:places|devices))\b/
  ],
  place: [
    /本地|本机|云|国内|国外|海外|服务器|手机里/,
    /\b(?:locally|cloud|country|physical(?:ly)?|location|on my phone|servers?)\b/
  ],
  whereEntry: [
    /哪|怎么|咋|入口|按钮|设置|设定|怎样|如何|渠道|地方/,
    /\b(?:where|how|what|which|settings?|button|option|page)\b/
  ],
  long: [
    /多久|多长|几天|几个月|几年|多少天|什么时候(?!能|可以|会)|年限|期限|过期|到期|永久(?!删|注销)|一直(?!记)|自动.{0,4}(?:清|删)|过了.{0,3}[天月年]|过段时间/,
    /\bhow (?:long|many (?:days|weeks|months|years))\b|\b(?:forever|expir\w*|expiry|retention|auto-?(?:matically )?-?delet\w*|after a while|next (?:year|month)|still be (?:there|saved|here))\b/
  ],
  send: [
    /发(?:给|到|送|过去)|传(?:给|到|去|上)|上传|转(?:给|交|发)|经过|交给|给(?:到|了)?(?:谁|哪)|共享|分享给|泄露|卖(?:给|掉|了)|收到|接收|拿到|告诉(?:别人|其他人|谁)/,
    /\b(?:sen[dt]s?|shar(?:e|ed|ing)|sell(?:s|ing)?|sold|pass(?:es|ed)?(?: on)?|forward\w*|leak\w*|go(?:es)?|receiv(?:e|es|ed|ing)|gets?|end up|gives?|given|hand(?:ed)? over)\b/
  ],
  party: [
    /第三方|外部|接收方|服务商|厂商|哪些单位|供应商|别的(?:公司|平台|厂)|其他(?:公司|平台|厂)|哪(?:些|几|个)?家?(?:公司|平台|服务|厂)|(?:谁|哪)家|接口|还有哪些平台/,
    /\b(?:third[ -]part(?:y|ies)|compan(?:y|ies)|vendors?|firms?|businesses|providers?|services?|partners|besides momo|other than momo|(?:whose|else['’]?s?|what) servers)\b/
  ],
  who: [
    /谁|别人|旁人|外人|其他人|有人|真人|工作人员|员工|客服|管理员|员工|后台|你们|开发者|程序员|人(?:能|会|可以)?(?:看|读)/,
    /\b(?:who(?:['’]s)?|anyone|anybody|someone|somebody|staff|employees?|people|humans?|team|admins?|moderators?|others|you guys)\b/
  ],
  see: [
    /(?<!(?:帮我|给我)看?)看(?!法|起来|过.{0,3}(?:书|电影)|书|电视|电影|病|医生|好你|上去)|读(?!书)|监控|翻(?!译)|查看|查阅|盯|瞅/,
    /\b(?:see|sees|read(?:s|ing)?|view(?:s|ing)?|look(?:s|ing)? (?:at|through)|access|peek\w*|monitor\w*|spy\w*|watch(?:es|ing)?|check(?:s|ing)?)\b/
  ],
  private: [/私密|保密|公开/, /\b(?:private|confidential)\b/],
  voice: [
    /录音|声儿|对着.{0,4}说话|(?<![记登])录(?:下|着|没)|语音|音频|我的声音|声音.{0,6}(?:录|存|留)/,
    /\b(?:recordings?|voice(?: (?:notes?|clips?|messages?|memos?))?|audio|sound file|clips? of me|out loud)\b/
  ],
  train: [
    /训练|语料|喂(?:给|大|模|ai)|调教|微调|(?:改进|优化|提升).{0,6}(?:模型|ai|算法)|教(?:那个|给)?(?:机器|ai|模型)/,
    /\b(?:train(?:s|ed|ing)?|fine-?tun\w*|feed(?:s|ing)?|teach(?:es|ing)?|improv\w* (?:the |your |an? )?(?:model|ai)|(?:model|ai) (?:\w+ )?smarter|learn from (?:what|my|our))\b/
  ],
  on: [
    /打开|开启|启用|激活|开通|(?:怎么|咋|在哪|哪里|哪儿|如何|要|想)开|开(?:一)?下|开关|开记忆/,
    /\b(?:turn|switch|flip)\b.{0,30}\b(?:back )?on\b|\b(?:enabl\w*|activat\w*|start(?:ed|ing)?|switch|lets? (?:you|momo))\b/
  ],
  off: [
    /(?<!开)关(?!于|系|心|注|键|机|门|灯)|停(?:用|掉|止|了|喽)|禁(?:用|止)|取消|别(?:再)?(?:记|存)|不(?:要|想|让|准|愿).{0,8}(?:记(?!错|性|岔)|存)/,
    /\b(?:turn|switch|shut)\b.{0,30}\b(?:off|down)\b|\b(?:disabl\w*|stop\w*|opt(?:ing)? out|paus\w*)\b|\b(?:don['’]?t|do not|not) (?:want (?:you|momo) to |retain|keep|save|store)\w*|(?<!\byou (?:(?:really|still|even|just|clearly|obviously|probably) )?)\b(?:don['’]?t|do not) remember\w*|(?<!\bdo )\bnot remember\w*/
  ],
  wantRemember: [
    /(?:让|叫|想|希望|能).{0,4}(?:你|momo)?.{0,6}(?:一直|以后|都|长期|能|开始|之后).{0,4}记(?:得|住|着|事)|(?:不记事|没记忆|记不住我)/,
    /\b(?:want|like|get|let)s? (?:you|momo) (?:to )?(?:start |always |actually )*remember\w*\b/
  ],
  forget: [/忘(?:掉|记|了)?/, /\b(?:forget|drop|unlearn)\b/],
  one: [
    /[一某单](?:条|件|个|项|句|样)|单独|哪条|有个|某些/,
    /\b(?:one|single|specific|particular|individual|certain|a (?:memory|fact|detail)|something|that)\b/
  ],
  wrong: [/错|岔|不对|有误|过时|不准/, /\b(?:wrong|incorrect|outdated|mistaken?|inaccurate|out of date)\b/],
  fix: [/改|修|更正|纠正|编辑/, /\b(?:chang\w*|updat\w*|edit\w*|fix\w*|correct\w*|amend)\b/],
  change: [
    /改|换|重设|重新设|设(?:置|定|个|一)|更新|修改|调(?!教|侃|皮)|自定义|定制/,
    /\b(?:chang\w*|updat\w*|reset\w*|set(?:ting)?|swap\w*|switch\w*|edit\w*|new|pick\w*|choos\w*|renam\w*|customi[sz]\w*|adjust\w*|modif\w*|different|another|option)\b/
  ],
  logout: [
    /退出.{0,5}(?:登[录陆]|[账帐][号户]|momo|app|软件)|(?:登[录陆]|[账帐][号户]|momo|登着).{0,8}退出|登出|下线|退号|退登|忘了退|[号它].{0,3}退(?:了|掉)/,
    /\b(?:log|sign)(?:s|ged|ging|ed|ing)?[ -](?:\w+ ){0,5}?(?:out|off)\b|\blogout\b|\bsign-?out\b|\bend my session\b|\bswitch accounts?\b/
  ],
  login: [/登/, /\b(?:log|sign)(?:ged|ed|ging|ing|s)?[ -]?(?:in|on|into)\b|\bin use\b|\bsessions?\b/],
  otherDevice: [
    /(?:别的|其他|其它|另一|另外|旧|老|那|丢|哪些|哪几|几|多少|别人|朋友|所有).{0,8}(?:手机|设备|平板|电脑|地方|浏览器)|(?:手机|平板|设备|电脑).{0,6}(?:丢|偷|不见|借|卖了)|踢|远程|解绑|登录(?:的)?设备|设备管理/,
    /\b(?:other|another|old|lost|stolen|that|which|what|all|my|friend['’]s|else)\b.{0,24}\b(?:phones?|devices?|tablets?|laptops?|computers?|browsers?|places|sessions|somewhere)\b|\b(?:remotely|unlink|unpair)\b|\bother sessions\b/
  ],
  persona: [
    /名字|称呼|性格|人设|语气|风格|声音|音色|嗓音|说话方式/,
    /\b(?:name|nickname|voices?|personality|style|tone|character|sound different|rename|(?:way|how) you (?:talk|speak|sound))\b/
  ],
  complaint: [
    /投诉|举报|告状|意见反馈|反馈.{0,3}(?:入口|渠道|地方)|反馈意见|(?:给|向|跟|和|对)(?:你们?|momo|开发|官方|产品).{0,8}(?:意见|建议|反馈|反映)|(?:意见|建议|反馈|吐槽).{0,4}给(?:你们|momo|开发|官方|产品)|转人工|(?:找|联系)(?:一下|你们的?|个|到)?.{0,2}(?:客服|人工|官方|开发者|工作人员)/,
    /\b(?:complain\w*|gripes?|feedback|(?:leave|submit|send|make|give) (?:you |momo |the team )?(?:a |some )?suggestions?|(?:give|send) the team|report (?:a |an )?(?:problem|issue|bug|you|momo)|unhappy with (?:you|momo)|(?:contact|reach|talk to|speak to|email) (?:the |your |momo['’]?s? )?(?:support|developers?|team|staff|customer service|a human|company))\b/
  ],
  what: [
    /什么(?!地方|时候)|哪些(?!地方)|哪类|哪几|啥(?!地方|时候)|哪方面|会不会|会.{0,20}吗/,
    /\b(?:what|which|list|kinds?|sorts?|categor(?:y|ies)|types?)\b/
  ],
  // The user names Momo, the page, or themselves as somebody who talks to it.
  momo: [
    /momo|你|咱俩|咱们|我们的(?:聊天|对话|消息)|这(?:里|儿|个app|个软件)|app|后台/,
    /\b(?:momo|you|your|this app|the app|here|our (?:chats?|conversations?|messages?))\b/
  ]
} satisfies Record<string, [RegExp, RegExp]>;
type Idea = keyof typeof ideas;
type Has = (...wanted: Idea[]) => boolean;

// The first match wins, so the narrower topic stands before the wider one.
const rules: [ProductTopic, (has: Has, text: string) => boolean][] = [
  ['lost_password', has => has('code') || (has('password') && (has('forgot') || has('lockedOut')))],
  ['password', has => has('password') && has('change')],
  [
    'devices',
    (has, text) =>
      has('otherDevice') &&
      (has('logout') || has('login') || /踢|解绑|\bkick|\bunlink/.test(text)) &&
      !/切换|这台/.test(text)
  ],
  ['devices', has => has('account', 'login', 'where') && !has('logout')],
  ['logout', has => has('logout')],
  ['close_account', has => has('account') && has('close') && !has('strongData')],
  ['close_account', has => has('unregister')],
  ['training', has => has('train') && (has('chat') || has('data'))],
  [
    'recordings',
    has =>
      has('voice') &&
      (has('keep') || has('send') || has('delete') || has('who') || has('party')) &&
      !has('persona', 'change')
  ],
  [
    'recordings',
    (has, text) => /录音(?:不|吗|没)|(?<![记登])录下|\brecord(?:ed|ing)?\b.{0,16}\b(?:me|my voice|calls?)\b/.test(text)
  ],
  ['export', has => has('export') && (has('chat') || has('data') || has('memory')) && !has('party')],
  [
    'forget_one',
    (_, text) =>
      /(?:让|叫|要)(?:你|momo).{0,4}忘(?!了?我)|\b(?:make|get|have|let|want) (?:you|momo) (?:to )?forget\b(?! me\b)/.test(
        text
      )
  ],
  [
    'forget_one',
    (_, text) =>
      !/聊天|对话|历史|消息/.test(text) &&
      /(?:的|这条|那条)记录.{0,4}(?:删|清|忘)|(?:删|清|去掉).{0,4}(?:这|那)条记录/.test(text)
  ],
  ['forget_one', has => has('memory') && has('one') && (has('delete') || has('fix') || has('forget') || has('off'))],
  ['forget_one', has => has('memory') && has('wrong') && (has('fix') || has('whereEntry')) && has('momo')],
  ['forget_one', has => has('memory') && has('fix') && !has('on') && !has('off')],
  [
    'retention',
    (has, text) =>
      has('long') &&
      (has('chat') || has('data')) &&
      (has('keep') || has('delete') || /期限|年限|\b(?:expir|retention)/.test(text)) &&
      // “I want everything about me gone forever” asks nothing.
      !/^(?!.*(?:\?|\b(?:how|when|will|do|does|is|are|can)\b)).*\bforever\b/.test(text)
  ],
  ['memory_off', has => has('off') && (has('longMemory') || has('memory')) && !has('delete')],
  ['memory_on', has => has('longMemory', 'on')],
  ['memory_on', has => has('wantRemember', 'whereEntry')],
  ['forget_one', has => has('forget', 'momo', 'whereEntry') && has('memory')],
  [
    'kept',
    (has, text) =>
      has('what') &&
      !(['long', 'party', 'on', 'off', 'delete', 'see', 'place'] as const).some(idea => has(idea)) &&
      (/\p{Script=Han}/u.test(text)
        ? has('longMemory') ||
          (/什么|哪些|哪类|哪几|啥|哪方面/.test(text) && (has('memory') || has('keep')) && has('momo'))
        : (has('longMemory') ||
            (has('momo') &&
              /\b(?:remember|memori[sz]e|retain|save|store|keep|collect|know|learn)\b.{0,30}\b(?:about (?:me|users?|people|somebody|someone)|long[- ]term)\b/.test(
                text
              ))) &&
          !/\bbased on\b|\bwhat (?:(?:do|did) )?you (?:still )?(?:remember|know)\b/.test(text))
  ],
  ['receivers', has => has('party') && (has('chat') || has('data') || has('momo')) && (has('send') || has('what'))],
  ['receivers', has => has('send', 'who') && (has('chat') || has('strongData')) && !has('see')],
  ['erase_chat', has => has('delete', 'chat') && !has('strongData')],
  ['erase_all', has => has('delete', 'strongData')],
  ['erase_all', has => has('delete', 'all', 'momo') && has('data')],
  ['readers', has => (has('who', 'see') || has('private')) && (has('chat') || has('strongData'))],
  ['stored', has => has('place') && (has('chat') || has('data') || has('keep'))],
  ['stored', has => has('keep', 'where') && (has('chat') || (has('data') && has('momo')))],
  ['stored', has => has('where', 'strongData')],
  [
    'agent',
    (has, text) =>
      has('persona', 'change') &&
      !/我的?(?:名字|称呼)|\bmy (?:name|nickname)\b/.test(text) &&
      ((has('momo') &&
        (has('whereEntry') ||
          /\b(?:can i|possible)\b|(?:能不能|可不可以|可以|能)(?!.{0,6}给我).{0,6}[换改].{0,4}(?:名字|声音|音色)/.test(
            text
          ))) ||
        /说话(?:方式|风格).{0,6}设[置定]|(?:换|改|调).{0,2}(?:声音|音色|名字|语气).{0,2}设[置定]|\bvoice settings?\b/.test(
          text
        ))
  ],
  [
    'complaint',
    (has, text) =>
      has('complaint') &&
      (has('momo') || /\bthe team\b|找谁/.test(text) || (has('whereEntry') && /\p{Script=Han}/u.test(text)))
  ]
];

// ── What it is not ─────────────────────────────────────────────────────────────────────────────────────────────
// Something that belongs to another app, a workplace, a lock or somebody else. Naming Momo as well keeps the question.
const elsewhere = [
  /微信|(?<![a-z])qq|拼多多|闲鱼|百度|网盘|滴滴|携程|豆包|12306|小米|华为|钉钉|飞书|抖音|快手|小红书|微博|朋友圈|淘宝|京东|支付宝|美团|饿了么|外卖|快递|网易|b站|知乎|豆瓣|银行|信用卡|会员卡|[社医]保|电话卡|手机号|宽带|驾照|护照|身份证|营业执照|签证|健身|wi-?fi|无线|路由|邮箱|邮件|游戏|王者|原神|steam|相册|照片|视频|短信|通讯录|icloud|苹果|安卓系统|(?:公司|单位)?电脑(?:的)?(?:开机|密码|文件|桌面)|开机密码|锁屏|门锁|门禁|保险[箱柜]|密码[箱锁本]|行李箱|报表|excel|ppt|文档(?!带)|论文|作业|代码|硬盘|u盘|录音笔|会议|开会|物业|房东|邻居|餐厅|酒店|商家|学校|学籍|学信网|老师|群聊|群里|家长群|前任|前男友|前女友|客户|老板|领导|部门|(?:我们|他们|她们|我|他|她)公司|公司(?:的|让|要|系统|电脑|规定)|(?:我们?|他|她)单位|通知|我家|猫|狗|孩子的|我孩子|闹钟|日记|衣柜|房间|冰箱|柜子|奶奶|爷爷/,
  /\b(?:whatsapp|wechat|instagram|facebook|messenger|telegram|discord|snapchat|tiktok|twitter|reddit|linkedin|gmail|outlook|e-?mails?|google|icloud|apple id|iphones?|android|windows|macbook|browser history|netflix|spotify|youtube|hulu|amazon|ebay|paypal|venmo|uber|airbnb|tinder|hinge|signal|roblox|siri|alexa|steam|slack|zoom|bank\w*|credit cards?|gym|wi-?fi|router|notifications?|photos?|sales reports?|reports|spreadsheets?|excel|office|boss|clients?|landlord|neighbou?rs?|school|teachers?|exes|ex|group chat|texts|diary|journal|marathon|dog|puppy|cat|kids?|locker|gran(?:dma|dpa|ny)?|tax\w*|receipts?|closet|fridge|work (?:laptop|computer|password|account|email))\b/
] as const;
const aboutMomo = [
  /momo|这个?(?:app|软件|应用|产品)|你们|贵公司|贵司|你这(?:儿|里|边)|在你|跟你聊|和你聊/,
  /\bmomo\b|\bthis app\b|\byour (?:company|servers?|staff|team|employees)\b|\bchat(?:s|ting)? with you\b|\byou guys\b/
] as const;
// Somebody else did it, or it already happened: a story, not a question.
const others = [
  /^(?:他|她|它|他们|她们|朋友|同事|同学|室友|老公|老婆|对象|我?(?:妈|爸|哥|姐|弟|妹|儿子|女儿|闺蜜))(?!.{0,16}(?:你|momo))/,
  /^(?:he|she|they|my (?:mom|mum|dad|friend|sister|brother|wife|husband|partner|colleague|roommate|boyfriend|girlfriend))\b(?!.*\b(?:you|momo)\b)/
] as const;
const done = [
  /(?:删|清|导|改|换|注销|退出|关|卸载)(?:掉|出|完|除|空|光)?了(?!吗|么|没|吧|怎么|咋|呗|要|能|还|会|呢|以后|之后|是不是)[^?？怎咋哪能会]*$/,
  /\bi (?:just |already |finally |have |['’]ve )*(?:deleted|erased|cleared|changed|exported|cancel+ed|closed|logged out|signed out|removed)\b[^?]*$/
] as const;
// How the companion itself remembers, forgets or feels. That is a conversation.
const companionship = [
  /你(?:还|会不会|是不是|有没有|都|真的)?.{0,4}(?:记得|忘(?:了|记|掉))(?:我|吗|么|了?没|昨天|上次|之前|那)(?!.*(?:设置|在哪|打开|开启))|你.{0,3}记(?:住|下)了|记忆力|我.{0,3}记性|记性.{0,4}(?:差|不好|好|变)|想忘|忘不掉|忘不了|忘掉一个人|忘记一个人|有没有(?:什么)?想忘|提醒我|你觉得|你喜欢|帮我(?:记住|记一下|记下)|要是.{0,6}(?:忘了|没有记忆)/,
  /\bdo you (?:still )?remember\b|\byou remember (?:that|when|what|the)\b|\bremind me\b|\bdo you (?:ever|think|like|feel)\b|\bhave you ever\b|\bremember (?:that|when) (?:i|we)\b|\bmiss me\b|\b(?:when|before|after|if) i (?:log|sign) (?:off|out)\b|\b(?:will|would) you (?:ever )?forget me\b/
] as const;
const asking = [
  /怎么|如何|怎样|咋|哪|谁|什么|啥|多久|多长|多少|几[天个台条]|吗|么|嘛|呢|[不没]有?$|[不没]啊$|能不能|可不可以|[会参与是]不|有没有|是否|能否|行不行|可以|能|办法|步骤|流程|入口|按钮|还是|帮我|替我|给我|麻烦|请|我想|我要|想|希望|不想|需要|(.)[不没]\1|一下|呗|吧|啊|呀|点哪|[?？]/,
  /\?|\b(?:how|where|what|which|who(?:se)?|when|can|could|do|does|did|is|are|will|would|may|should|any way|steps|help|please|need|want|like to|rather|tell me|show me|list|name|locked out|forgot|wonder\w*|curious|worried|don['’]?t remember|can['’]?t remember)\b/
] as const;
const order = [
  /^(?:帮我?|替我|给我|麻烦|请|把|删|清|导出|下载|注销|退出|关|打开|开启|停用|投诉|别再?记|不要记|改|换|查看|登录?口令|登录?密码)|(?:删除|清空|导出|注销)$/,
  /^(?:please |momo,? )*(?:delete|erase|wipe|clear|export|download|remove|close|deactivate|log|sign|turn|disable|enable|stop|forget|back up|change|reset|switch|cancel|view|show)\b/
] as const;
// The product or the people behind it, without a written answer.
const unknown = [
  /(?:你们|momo|这个?(?:app|软件|应用|产品)).{0,14}(?:多少.{0,3}人|几个人|多大规模|公司|团队|创始人|老板是|投资|融资|盈利|赚钱|收费|免费|多少钱|价格|会员|订阅|优惠|上线|发布|版本|更新|开源|备案|总部|地址|招人|招聘|用户量|多少用户|模型|哪国|合作|官网|支持|新功能|计划|出.{0,6}版|鸿蒙)|(?:你|momo)(?:是|由|被)?.{0,3}(?:谁|哪家|哪个公司|什么公司|哪里).{0,4}(?:做|开发|研发|造|设计|写|训练|发明)(?:的|出来)?|谁(?:做|开发|研发|造|设计|发明)(?:了|的|出)?(?:你|momo)|你(?:要|收)?(?:收费|花钱|付费|免费)|你.{0,6}(?:什么时候|哪年|哪天).{0,4}(?:上线|发布|更新|推出)|你.{0,8}(?:哪个|什么|哪种|啥)(?:版本|大?模型|语言模型)|下次.{0,4}更新|学生优惠|^会员(?:多少钱|怎么)|客服电话|你.{0,4}(?:背后|底层)的?(?:大)?模型|你们公司|(?:哪个|什么|哪种)(?:版本的)?大?模型/,
  /^(?:pric(?:e|es|ing)|cost|version|release date)\s*\?*$|\bwhen\b.{0,20}\b(?:next|new) (?:version|update|release)\b|\bare you (?:planning to )?launch\w*\b|\b(?:your|momo['’]?s?|this app['’]?s?) (?:company|founders?|ceo|investors?|funding|pric(?:e|es|ing)|headquarters|roadmap|release|source code|business model|(?:latest |next )?(?:version|update))\b|\b(?:momo|this app)\b.{0,40}\b(?:cost|charge|free|premium|paid|subscription|releas\w*|launch\w*|come out|version|model|company|team|founded|open[ -]source|support)\b|\b(?:how much|is there a (?:paid|premium|free))\b.{0,24}\b(?:premium|momo|this app|version|plan|subscription|do you (?:cost|charge))\b|\b(?:who|which company|what company)\b.{0,16}\b(?:made|built|created|developed|owns|runs|designed|funds|invested in|is behind)\b.{0,12}\b(?:you|momo|this app)\b|\b(?:how (?:big|many people)|size of)\b.{0,30}\b(?:your|momo|team behind|company behind)\b|\b(?:which|what) (?:ai |language |version of )?(?:the )?(?:model|llm|version|gpt)\b.{0,24}\b(?:you|momo|this)\b|\bare you (?:based on )?(?:chat)?gpt\b|\bare you (?:guys )?hiring\b/
] as const;

const annoyed =
  /(?<!麻)烦|气死|生气|无语|受够|崩溃|讨厌|\b(?:annoy\w*|frustrat\w*|fed up|ugh|angry|sick of|hate|unhappy with (?:you|momo|this))\b/i;
const low =
  /难过|难受|伤心|(?<!积)累(?!积|计)|焦虑|压力|失落|委屈|心情(?:不好|很差|糟)|不开心|害怕|担心|\b(?:sad|upset|tired|exhausted|anxious|worried|stressed|scared|awful|rough day|lonely)\b/i;
export const feelingIn = (text: string): Feeling | undefined =>
  annoyed.test(simplified(text)) ? 'annoyed' : low.test(simplified(text)) ? 'low' : undefined;
const forMe =
  /帮我|替我|给我(?!一份)|帮忙(?!指)|麻烦你?|(?:^|[，,])(?:把|删|清|导出|注销|退出)|(?:删|清|注销|导|退)(?:一下|了?吧|了?呗)|\b(?:for me|please (?:delete|erase|wipe|clear|export|close|remove|log|sign)|(?:can|could|would) you (?:please )?(?:delete|erase|wipe|clear|export|close|remove|log|sign|shut))\b/i;
const actions = new Set<ProductTopic>([
  'memory_on',
  'memory_off',
  'forget_one',
  'erase_chat',
  'erase_all',
  'export',
  'password',
  'logout',
  'devices',
  'agent',
  'close_account'
]);

// ── Whether Momo is meant ─────────────────────────────────────────────────────────────────────────────────────
// The rules read loose words, and “留着”, “记得” or “退出” belong to any life. So an answer needs one of two signs: Momo,
// or what was said to it, is named; or the whole message is made of the words such a question is made of. A person, a
// place or a name outside the lists (他, 户口, 拼多多) then keeps the written answer away without anybody foreseeing it.
const named = [
  /momo|这个?(?:app|软件|应用|产品)|你们|贵公司|贵司|你[这那](?:儿|里|边)|(?:跟|和|对)你.{0,4}(?:聊|说|讲|唠|拉|吐槽|打|写)(?:过)?的|(?:跟|和)你的(?:聊天|对话|消息)|你(?:长期)?(?:记|存)(?:的|着|住的|下来的|错|岔|反)|(?:让|叫|教|不想|想让|想要)你.{0,6}记|(?:换|改|调).{0,3}你的|你的?(?:说话|声音|音色|语气|名字|称呼|人设|性格|长期记忆|记忆)|(?:记|存)(?:到|在|进)长期记忆|登着你|(?:做|开发|研发|造|设计|发明)(?:了|出|的)?你(?!的)/,
  /\bmomo\b|\bthis app\b|\byour (?:company|servers?|staff|team|employees|(?:long[- ]term )?memory|voice|name)\b|\byou guys\b|\b(?:stuff|things|what|everything|messages?|text) i(?:['’]ve| have)? (?:just |ever |been )?(?:told|tell|telling|sa(?:id|y)|type|sen[dt]|share) (?:to |with )?you\b|\b(?:chat\w*|talk\w*|conversations?|speak\w*) (?:to|with) you\b|\byou(?:['’]ve| have)? (?:got )?(?:know|ha(?:ve|d)|(?:remember|sav|stor)\w*|keep|kept|hold) (?:\w+ ){0,2}(?:on|about) me\b|\babout me\b.{0,30}\byou\b|\byou (?:remembered|saved|noted)\b|\b(?:made|built|created|developed|designed|owns|runs) you\b|\bare you (?:based on )?(?:chat)?gpt\b/
] as const;
const zhWords = `
  请问 想问 想了解 麻烦 劳烦 帮忙 告诉 怎么 怎么样 怎样 咋 咋样 如何 哪 哪里 哪儿 哪些 哪类 哪种 哪边 哪家 什么
  什么时候 啥 啥时候 谁 多久 多长 多少 几 能 能不能 能否 可以 可不可以 能够 会 会不会 是 是不是 是否 有 有没有 没
  没有 不 吗 么 嘛 呢 呀 啊 吧 呗 哦 噢 哈 啦 喽 了 的 地 得 着 过 把 被 给 让 叫 对 跟 和 与 或 或者 还是 以及 在
  到 从 向 往 用 拿 去 来 想 要 希望 需要 打算 准备 请 帮 替 一下 下 一 个 条 段 次 件 项 点 步 样 些 台 部 这 那 此
  其他 其它 其中 另 另外 别 别的 所有 全部 全 一切 都 也 还 再 就 才 只 先 后 以后 之后 以前 之前 然后 现在 当前
  目前 已经 刚 刚才 刚刚 一直 永久 永远 彻底 完全 单独 整个 统统 一键 自动 手动 直接 安全 具体 一般 平时 到底 究竟
  真的 旧 新 老 原来 本来 某 每 又 很 太 好 大 我 我们 咱 咱们 咱俩 你 你们 它 自己 本人 关于 东西 内容 事 事情 app
  软件 应用 产品 网站 网页 页面 界面 用户 账号 账户 帐号 帐户 号 密码 口令 恢复码 登 登录 登陆 登出 登入 登上 退
  退出 下线 注销 注销掉 销户 销号 销毁 销掉 撤销 注册 绑定 解绑 设备 手机上 远程 踢 另一个手机 借朋友手机 朋友手机
  别的手机 其他手机 旧手机 老手机 那台手机 这台手机 哪些手机 另一台电脑 别的电脑 其他电脑 旧电脑 那台电脑 这台电脑
  哪台电脑 设 设置 设定 入口 按钮 按 菜单 选项 开关 功能 列表 步骤 流程 方法 方式 办法 渠道 地方 位置 操作 弄 搞 整
  办 找 找回 找到 找不到 看 看到 看得到 看不到 看见 查 查看 读 翻 聊 聊天 对话 会话 消息 历史 记录 数据 资料 信息
  隐私 个人 文件 文档 备份 副本 拷贝 份 导 导出 下载 打包 存 保存 保留 保管 存储 储存 留 搁 放 删 删除 清 清空 清除
  清掉 清理 抹 干净 去掉 移除 消失 不见 记 记忆 长期 长期记忆 记住 记得 记着 记错 记下来 忘 忘掉 忘记 想不起
  想不起来 改 更改 更新 更换 更正 修改 修正 换 重置 重设 重新 编辑 调 调整 选 纠正 错 有误 过时 开 打开 开启 启用
  激活 关 关闭 关掉 停 停用 停止 禁用 禁止 取消 语音 录 录音 音频 声音 音色 嗓音 说 说话 讲 话 发 发送 打字 字 输入
  写 传 分享 卖 公司 第三方 外部 服务 服务商 服务器 厂商 接收 接收方 接口 云 云端 本地 本机 数据库 工作人员 员工
  管理员 后台 人工 真人 别人 有人 其他人 团队 官方 客服 训练 模型 ai 语料 改进 优化 名字 名称 称呼 昵称 语气 性格
  人设 风格 自定义 投诉 举报 反馈 意见 建议 反映 问题 联系 期限 年限 时间 过期 到期 天 月 年 掉 里 上 下来 出来 进来
  中 内 于 并 儿 多 可 性 谢谢 不好意思 冒昧 应该 要是 如果 当 走什么流程 国家 机房 落 最后 处理 交给 转给 经过 单位
  喜好 生日 权限 悄悄话 偷看 后台的人 开发 背后 按住 说完 藏 指个路 简单 定期 死活 好几次 真 公用 用完 切换 状态
  管理 一件 一条 这种 一股脑 留下 唠 拉 参与 参不参与 调教 数据集 问 继续 剩 原声 算法 好像 范围 输 单条 哪个键
  对话框 电脑上 手里 手上 带走 存成 岔 记岔 进 登进 登不进来 一干二净 哎呀 记不起来 记不起 这边 那边 哪几家 谁家
  打的 长点记性 记性 失效 丢 找谁 几台 只有 除了 吐槽 不爽 旁人 收费 免费 价格 多少钱 钱 花钱 付费 用的 哪家公司 做
  会员 学生优惠 版本 发布 上线 下次`;
const enWords = `
  a an the this that these those it its i i'm i'd i've i'll me my mine we our us you you're you've you'd your yours
  one any anything all every everything each some something single individual specific particular certain other
  another else both of in on at to from for with without about into off out over up down back again by as if when
  once while after before than then so and or but not no don't doesn't didn't can can't cannot could couldn't would
  will won't shall may might must do does did done is isn't are aren't was were be been being am has have had having
  get got getting want wanted need like let make take put give use go please pls thank thanks kindly hey hi hello ok
  okay there here where what who whose which how how's what's where's who's there's it's possible able way option
  setting menu page screen button switch toggle flip link section place somewhere anywhere find show see look check
  tell know wonder just only still currently now today already later ever never always actually really exactly fully
  completely entirely absolutely permanently properly safely forever good new old previous past earlier current
  latest same different first period policy step process momo app account password passcode passphrase recovery code
  log login logout sign signin signout session device remote remotely kick registration chat chatting conversation
  message history thread text type say said write wrote told send sent talk word stuff thing data info information
  detail record content personal private privacy file copy format export download downloadable save store storage
  storing keep kept hold retain retention expire expiry delete deletion deleting erase erasing wipe wiping clear
  remove removing purge rid gone disappear vanish close closing deactivate cancel shut terminate unregister memory
  memories memorize memorized remember forget forgetting forgot forgotten fact wrong incorrect incorrectly mistake
  outdated fix correct edit change changing update updating set reset pick choose turn enable disable activate stop
  stopping pause feature voice audio recording recorded clip note sound name rename call style tone personality
  company companies vendor provider service server cloud locally local staff employee team anyone anybody someone
  somebody people person human read reading access view train training model ai complaint complain feedback report
  suggestion contact support long term long-term auto week month year time lose lost location list besides receive
  share sharing third party parties price pricing cost premium plan version release date days sort kind category
  categories pass through outside forward forwarded peek speech turned speaking start seem rather memorizing opt tap
  press bit rest losing logged logging recover locked because slip mind whole official channel cancelling cancelled
  end customize feed dataset smart smarter fine tune tuning pardon ask firm business businesses handed whether
  member load loads guide amend sorry terribly own bot running run big behind much investor founder hiring right
  live between switched many around instead hang dear honestly think teach learn happen machine easy most more
  nobody lots based gpt llm language made owned free charge`;
const listed = (text: string) => text.trim().split(/\s+/);
// Longest first, so that 设备 is not read as 设 and something unknown.
const zhWord = new RegExp(
  listed(zhWords)
    .sort((a, b) => b.length - a.length)
    .join('|'),
  'g'
);
const enWord = new Set(listed(enWords));
// The bare word may be anybody's phone. “My other phone” is where Momo is still logged in.
const enOther =
  /\b(?:other|old|lost|another|which|what|second) (?:phone|device|tablet|laptop|computer)s?\b|\bon my (?:phone|tablet|computer)\b|\bwhat should i do\b/g;
const isListed = (word: string) =>
  enWord.has(word) ||
  ["'s", 's', 'es', 'd', 'ed', 'ing'].some(end => word.endsWith(end) && enWord.has(word.slice(0, -end.length)));
// What is said besides the question.
const besides = (compact: string, language: 0 | 1) =>
  language
    ? (
        compact
          .replace(enOther, ' ')
          .replaceAll('’', "'")
          .match(/\p{L}[\p{L}\p{N}']*|\d{3,}/gu) ?? []
      )
        .filter(word => !isListed(word))
        .join(' ')
    : compact.replace(zhWord, ' ').replace(/[^\p{L}\p{N}]+|(?<!\d)\d{1,2}(?!\d)/gu, '');
// Deleting, closing or taking along everything is also how people leave, and no list tells every farewell. So these four
// go by the shape of the message. Greetings aside, every clause has to be about the account or what was said here, in the
// few words such a request is made of. “我” may own it or want it done and is never what is deleted. Anything more about
// the speaker, a mood or a reason included, goes to the reply model, which can point at the same answers.
const leaving = new Set<ProductTopic | 'unknown'>(['erase_chat', 'erase_all', 'close_account', 'export']);
const alternatives = (source: string) =>
  listed(source)
    .sort((a, b) => b.length - a.length)
    .join('|');
// Taken out one by one, never matched as a whole, so that a repeated word cannot make this slow.
const courtesy = [
  /你好|嗨|哈喽|momo|请问|麻烦|劳驾|劳烦|拜托|帮个?忙|谢谢|谢啦|多谢|感谢|辛苦|不好意思|打扰|冒昧|想?问|对了|那个|嗯|哎|急|好吗|好不好|可以吗|行吗|行不行|一下|一句|[你啊呀哦呢了吧哈]/g,
  /\b(?:hi|hello|hey|there|momo|please|pls|thanks?|thank you|so much|a lot|in advance|sorry|to (?:ask|bother)(?: you)?|excuse me|ok(?:ay)?|quick question|if (?:you would|you['’]d) be so kind|if (?:possible|you can))\b/g
] as const;
// What there is to delete, close or take along. What Momo holds and what was said to it count, a bare “一切” does not.
const owned = [
  new RegExp(
    '你(?:这里|这儿|这边|那里|那儿|那边|手里)?(?:存|记|保存|记录|收集|留|知道|掌握)(?:着|下|住|过|了|得)?的?(?:关于)?(?:我的?)?(?:所有|全部|那些)?(?:东西|内容|事情?|一切)|关于我的(?:所有|全部)?(?:东西|内容|事情?|一切)|' +
      '(?:我|咱俩|咱们|我们)?(?:昨天|前天|刚才|刚刚|刚|上次|之前|以前)?(?:(?:跟|和|对|在)你(?:这里|这儿)?)?(?:聊|说|讲|唠|发|打|写)(?:过|了)?的(?:那些|这些|所有|全部)?(?:内容|话|东西|字|消息)?|' +
      alternatives(
        '聊天记录 聊天历史 聊天内容 聊天 对话框 对话 会话 历史消息 历史记录 历史 消息 记录 个人资料 个人数据 个人信息 数据 资料 信息 隐私 账号 账户 帐号 帐户 注册 号'
      ),
    'g'
  ),
  new RegExp(
    [
      "(?:every(?:thing)?(?: last)?(?: bit| thing)?|anything|all|what|whatever|stuff|things|a file)(?: of)?(?: the| my)?(?: stuff| things| data| messages)? (?:that )?(?:i(?:['’]ve| have)? (?:ever |just )?(?:told|said|shared|written|wrote|typed|sent)(?: to| with)?(?: you| here)?|we(?:['’]ve| have)? (?:ever )?(?:said|talked about|discussed)|you(?:['’]ve| have)? (?:got |ever )?(?:have|know|hold|keep|kept|saved?|stored?|collected|remember)?(?: (?:on|about) me)|(?:stored|saved|kept) (?:on|about) me)",
      "you(?:['’]ve| have)? (?:got|have|know|hold|keep|kept|saved?|stored?) (?:on|about) me",
      '(?:chats?|conversations?|threads?|messages?|history|logs?|data|info(?:rmation)?|details|records?|accounts?|registration)(?: gone)?'
    ]
      .map(source => `\\b(?:${source})\\b`)
      .join('|'),
    'g'
  )
] as const;
const leavingPhrases = [
  /(?<=\s)(?:我|也|都|全)*不(?:想|想要|要)留?了?|一点|(?<=\s)都?不[剩留]|先?留着|能不能|可不可以|可以|能否|可否|是否|有没有|行不行|才能|怎么样|会怎么?样|会发生什么|(?<=[删清销关导掉除空了\s])(?:之后|以后|后)(?!面)|(?:它们?|数据|东西)?(?:就|也|都|还|真的)*会(?:不会)?(?:就|也|都|真的|彻底)*(?:消失|不见)(?:了|掉)?[吗么嘛]?|(?:帮|给|替|让|教|告诉)我|我(?=想|要|需要|希望|打算|准备|可以|能|该|应该|怎么|咋|如何|在哪|的|这|那|自己的|全部|所有|以前|之前|在(?:你|momo|这)|把)|自己的|不(?=$)|(?:到|在|从)?(?:手机|电脑|网页)上|到本地/g,
  /\b(?:for (?:me|good)|(?:help|tell|show|give|send) me|let me know|with (?:me|you)|(?:can|could|do|may|might|would|if|when|once|after|how|where) i(?: (?:can|could|would|should|do|might))?|i(?: just| really)? (?:want|need|wish|(?:would|['’]d) (?:like|love))(?: to)?|i['’]d (?:like|love)(?: to)?|i(?:['’]m| am) (?:trying|looking|hoping) to|(?:does|do|will|would|is|are) (?:it|they|that)(?: all)?(?: (?:just|really|then))* (?:disappear|vanish|go away|gone)|what happens(?: to)?|get rid of|be so kind as to|as a file|at once|my own|on my (?:phone|computer))\b/g
] as const;
const leavingWords = [
  new RegExp(
    alternatives(
      `请问 麻烦 请 你好 谢谢 momo app 软件 应用 网站 页面 界面 你们 你 咱俩 咱们 我们的 这里 这儿 这边 那里 那儿 那边 里面 里 上 中 怎么 怎样
      如何 咋 咋样 哪里 哪儿 哪个 哪 什么 啥 多久 吗 么 嘛 呢 啊 呀 吧 呗 哦 噢 啦 了 的 地 得 着 过 把 将 给 跟 和 与 或 在 到 从 成 让 被 是
      想要 想 要 需要 希望 打算 准备 能 会 有 可 删除 删掉 删 清空 清除 清理 清掉 清 抹掉 抹去 抹 移除 去掉 销毁 注销 销户 销号 销掉 销 撤销
      停用 关闭 关掉 导出 导 下载 备份 打包 拷贝 保存 存 拿到 拿 要 带走 弄 搞 整 操作 处理 点 按 找不到 找 藏 掉 完 干净 下来 出来 出 来 下
      全部 所有 全 都 统统 彻底 完全 永久 永久性 一键 一次性 一次 一起 单独 直接 自动 手动 一下 个人 完整 以前 之前 刚才 刚刚 过去 昨天 前天
      上次 今天 最近 旧 老 某 那些 这些 哪些 那 这 段 条 次 个 些 份 部分 单个 单条 一 功能 入口 按钮 选项 设置 流程 步骤 方法 办法 方式 地方 位置
      文件 副本 格式 文档 如果 要是 还 就 也 再 并 留下`
    ),
    'g'
  ),
  new Set(
    listed(`a an the this that these those it its all any every bit each whole entire entirely absolutely completely permanently
      fully old past previous earlier one some single specific particular certain of in on at to from for with into as and or
      please kindly thanks thank you your my our hey hi hello ok momo app is are there there's where where's what what's how
      how's which can could would may might do does be able possible any way ways option options button setting settings
      menu page here link feature function tool process procedure steps step place section right directly now just simply quickly
      get got have having make request find see need like delete deleting deleted erase erasing wipe wiping clear clearing
      remove removing removed purge scrub close closing shut down deactivate cancel cancelling terminate unregister export
      exporting download downloading downloadable save saving copy copies back up backup take file files format pdf csv json
      chat conversation message account yesterday's today's personal so if then`)
  )
] as const;
const leavingOp = [
  /删|清|抹|移除|去掉|销|停用|关[闭掉]|导|下载|备份|打包|拷贝|存|拿|带走|弄|搞|整|操作|处理|怎么|怎样|如何|咋|哪|有没有|会.{0,6}(?:消失|不见|怎|发生)/,
  /\b(?:delet\w*|eras\w*|wip\w*|clear\w*|remov\w*|purge|scrub|clos\w*|shut|deactivate|cancel\w*|terminate|unregister|export\w*|download\w*|sav\w*|cop(?:y|ies)|back ?up|take|how|where|which|what|disappear|vanish|go away|gone)\b/
] as const;
function onlyLeaves(compact: string, language: 0 | 1) {
  let thing = false;
  for (const clause of compact.split(language ? /[,.!?;:\n]+\s*|\s[-–—]+\s/ : /[,，。.!！?？;；:：、~～…\n]+/)) {
    if (!clause.replace(courtesy[language], '').trim()) continue;
    const named = clause.replace(owned[language], ' ');
    thing ||= named !== clause;
    if (named === clause && !leavingOp[language].test(clause)) return false;
    const plain = named.replace(leavingPhrases[language], ' ');
    const rest = language
      ? (plain.replaceAll('’', "'").match(/\p{L}[\p{L}\p{N}']*|\d+/gu) ?? []).filter(word => !leavingWords[1].has(word))
      : plain.replace(leavingWords[0], ' ').match(/[\p{L}\p{N}]+/gu);
    if (rest?.length) return false;
  }
  // “怎么注销” names no account, and nothing else either.
  return thing || (!language && /注销|销户|销号/.test(compact) && !/所有|全/.test(compact));
}
function meansMomo(topic: ProductTopic | 'unknown', compact: string, language: 0 | 1) {
  if (leaving.has(topic)) return onlyLeaves(compact, language);
  const mood = compact.replace(annoyed, ' ').replace(low, ' ').replace('今天', ' ');
  return named[language].test(compact) || !besides(mood, language);
}

// “Momo, how do I …” calls it by name, which says nothing about what is asked.
const calling =
  /^(?:(?:hey|hi|hello|ok|嗨|你好|喂)[\s,，]*)?momo(?:\s*[,，.!！~～:：]+\s*|(?=你))|[,，]\s*momo(?=[?？.。!！~～\s]*$)/i;
// Half a sentence (“换口令以后”) or something already done (“改完口令了”) starts like a request and is none.
const aside = /(?:以后|之后|以前|之前|时候?|后)[。.…～~，,]*$|^[改换删导关开退清注设][完好].{0,12}了[。.！!…～~]*$/;

function read(input: string) {
  const text = simplified(input.normalize('NFKC'))
    .trim()
    .toLowerCase()
    .replaceAll('您', '你')
    .replace(calling, '')
    .trim();
  const language = /\p{Script=Han}/u.test(text) ? 0 : 1;
  const compact = language ? text : text.replace(/\s+/g, '');
  const has: Has = (...wanted) => wanted.every(idea => ideas[idea][language].test(compact));
  // Not a question about Momo, however many of its words it uses.
  const ordinary =
    !text ||
    text.length > 160 ||
    // Somebody in danger or saying goodbye needs a reply to that, not a list of steps.
    inDistress(input) ||
    others[language].test(compact) ||
    companionship[language].test(compact) ||
    // “Telegram 怎么注销账号” is Chinese and the name in it is not.
    ((elsewhere[language].test(compact) || elsewhere[1].test(text)) && !aboutMomo[language].test(compact));
  return { compact, language, has, ordinary } as const;
}
// “你平时会记我说的话？”, “我讲的话你是不是全都记着啊”: the whole message asks whether everything is kept.
const keepsAll = [
  /^(?:那么?|对了|话说|所以)?(?:你|您|momo)(?:平时|平常|一直|以后|会不会|会|是不是|都|全|真的?)*[记存留录](?:着|下来?|录|住)?我(?:平时|平常)?(?:[跟和对]你)?[说讲聊发]过?的?(?:每句话|话|东西|事|内容)?(?:[吗么吧不]|没有?)?[啊呀呢]?$/,
  /^(?:那么?|对了|话说|所以)?我(?:平时|平常)?(?:[跟和对]你)?[说讲聊发]过?的(?:每一?句话?|话|东西|事|内容)?(?:你|您|momo)(?:平时|平常|一直|以后|会不会|会|是不是|都|全|真的?)+[记存留录](?:着|下来?|录|住)?(?:[吗么吧不]|没有?)?[啊呀呢]?$/
];
const asksIfAllKept = (input: string) => {
  const text = simplified(input.normalize('NFKC')).toLowerCase().trim();
  if (text.length > 40) return false;
  const said = text.replace(/[\s,，。.!！?？~～…]+/g, '');
  return keepsAll.some(rule => rule.test(said)) && /[?？]$|是不是|会不会|[吗么吧不没有][啊呀呢]?$/.test(text);
};
export function productQuestion(input: string, before: readonly string[] = []): ProductQuestion | undefined {
  const found = ruledQuestion(input) ?? (asksIfAllKept(input) ? { topic: 'kept', asked: false } : undefined);
  // “你不会告诉别人吧” names neither Momo nor a chat, and the answer is who can read along.
  if ((found && found.topic !== 'unknown') || !asksForSecrecy(input, before) || inDistress(input)) return found;
  const feeling = feelingIn(input.normalize('NFKC'));
  return { topic: 'readers', asked: false, ...(feeling ? { feeling } : {}) };
}
function ruledQuestion(input: string): ProductQuestion | undefined {
  const { compact, language, has, ordinary } = read(input);
  if (ordinary) return;
  // “The password, I really forgot it” asks for help without a question word.
  const ordered = (order[language].test(compact) && !aside.test(compact)) || has('password', 'forgot');
  if (!asking[language].test(compact) && !ordered) return;
  const topic =
    done[language].test(compact) && !ordered ? undefined : rules.find(([, rule]) => rule(has, compact))?.[0];
  if (!topic && !unknown[language].test(compact)) return;
  if (!meansMomo(topic ?? 'unknown', compact, language)) return;
  const feeling = feelingIn(compact);
  return {
    topic: topic ?? 'unknown',
    asked: !!topic && actions.has(topic) && (forMe.test(compact) || (!!language && ordered)),
    ...(feeling ? { feeling } : {})
  };
}

// No rule matched, but it reads like a question and touches what Momo keeps, sends or lets the user change. The reply
// model is then given the list of written answers and may name one by its number (see the companion prompt). Wide on
// purpose: people have more ways to ask than rules can hold, and a wrong guess here only costs a few lines of prompt.
const near = [
  /(?:你|这[里儿]|聊天|我们聊)[^,，。]{0,10}(?:告诉(?!我[^妈爸老家男女对同朋闺孩])|秘密|保密|安全|说出去)|(?:[能会被]|可以|有人|别人|谁)[^,，。]{0,6}看(?:得?到|得?见)|记|忘|存|留|搁|保管|数据|资料|信息|隐私|聊天记录|对话|会话|删|清空|抹|销|导|备份|文件|退|登|账|帐|号|密码|口令|录|声|语音|训练|模型|机器|投诉|意见|反馈|告状|客服|公司|单位|第三方|服务器|软件|功能|设置|开关|按钮|哪个键|权限|后台|旁人|外人|瞅|偷看|接口|管理员|的聊天|打的字|跟你.{0,4}的|momo|你们/,
  /\byou(?: \w+){0,3} (?:tell (?:anyone|anybody|someone|somebody|others|people|my \w+)|keep (?:a |my |this )?secrets?)\b|\b(?:confidential|safe (?:here|with you|to (?:talk|say|tell|share|type|open))|remember\w*|memor\w*|forget|hold on|hang on|sto(?:re|red|ring)|sav(?:e|ed|ing)|kept|keep|sit(?:ting)?|still be|data|privacy|private|info\w*|record\w*|chats?|conversations?|messages?|history|type|typed|delet\w*|eras\w*|clear|wipe\w*|export|download|copy|file|log\w*|sign\w*|account|password|passcode|voice|sound\w*|name|style|train\w*|learn|model|complain\w*|unhappy with|gripes?|feedback|support|compan(?:y|ies)|business(?:es)?|firms?|third part(?:y|ies)|servers?|app|feature|settings?|screen|button|switch|staff|people|peek|see|momo|get into)\b/
] as const;
export function maybeAboutProduct(input: string) {
  const { compact, language, ordinary } = read(input);
  if (ordinary) return false;
  return near[language].test(compact) && (asking[language].test(compact) || order[language].test(compact));
}
// A page, a menu or a contact of Momo's named in a draft. The model is never given a real one, so it made this up.
// Advice about another app or a computer may name its own menus.
const entry =
  /(?:点击?|打开|进入|前往|找到|选择|访问|去)[^。！？!?\n]{0,16}(?:设置|菜单|选项|按钮|页面|个人中心|隐私中心|帮助中心|官网|网站|应用商店)|(?:设置|菜单|个人中心|隐私中心|帮助中心)(?:里|中|页|界面)|(?:联系|咨询|拨打|致电|发邮件给?)[^。！？!?\n]{0,8}(?:客服|支持|团队|热线|邮箱|电话)|[\w.+-]@[\w-]+\.\w|https?:\/\/|\b(?:go to|open|tap|click|visit|find|under|in)\b[^.!?\n]{0,30}\b(?:settings?|menu|options?|button|page|profile|help cent(?:er|re)|website|privacy (?:tab|section))\b|\b(?:contact|email|call|reach out to)\b[^.!?\n]{0,20}\b(?:support|customer service|team|us)\b/i;
const own: Idea[] = ['chat', 'strongData', 'memory', 'account', 'password', 'voice', 'complaint', 'persona'];
export function namesAnEntry(input: string, draft: string) {
  const { language, has } = read(input);
  // Calling Momo by name counts here: an invented page is worse than one more “I am not sure”.
  const about =
    aboutMomo[language].test(simplified(input.normalize('NFKC')).toLowerCase()) ||
    (has('momo') && own.some(idea => has(idea)));
  return about && entry.test(simplified(draft));
}
