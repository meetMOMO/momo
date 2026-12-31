// What the user says their name is. A name is saved without asking and ends the old one, so what could be either a name
// or something else is left out: they can always say “我的名字是…”.

// “我是…” introduces a job or a role far more often than a name. Accept only a nickname shape, minus common words.
const nickname =
  /^我是([小阿](?![白孩偷三弟妹姐编哥丑贩姨飘伯婆公妈爸爷叔学号组区时里队众厨工兵民受攻])\p{Script=Han})$/u;
// “叫我小林就行” ends with permission, not with part of the name.
const permission = /(?:[就也](?:行|好|可以|成|是)[了啦]?|即可|好[了啦]|都行|都可以|吧|啦)[哦噢喔哈]?$/;

// “我叫…” also orders food or a car, sends for somebody and shouts. “叫我…” also says what to wake or remind the user
// for. No list has every verb, so what is longer than a full name is taken for a sentence too.
const person =
  '(?:爸爸|妈妈|爷爷|奶奶|姥[姥爷]|外[公婆]|叔叔|阿姨|舅舅|哥哥|姐姐|弟弟|妹妹|老[公婆师板]|孩子|儿子|女儿|同[学事]|朋友|室友|邻居|闺蜜|对象|[男女]友' +
  '|人|大[家伙]|医生|护士|警察|保安|司机|师傅|服务员|客服|前台|经理|领导|房东|中介|家[里人政教]|楼[上下]|隔壁)';
const number = '[一两二三四五六七八九十几半]';
const sentence = [
  '[你我他她它您咱]|自己|谢谢|\\p{Script=Han}{5}',
  // Somebody does something: “我叫小林来修”, “叫我妈接电话”.
  '^(?:[爸妈哥姐弟妹]|[小老阿大]\\p{Script=Han}|[a-z]+)[来去过帮给送接修拿取陪吃喝睡买带开关等看别不先快跑走做打换把跟说在也想要还交请闭写洗收付退找问]',
  // Words that are in nobody's name: “我叫王芳过来”.
  '.(?:过[来去]|起[床来]|出[来去门发]|进[来去]|回[来去家]|[上下][来去楼班课车]|帮忙|一起|吃[饭药]|睡觉|喝[酒水]|开[门车会]|关[门灯]|打[球车扫]|加班|搬家)'
];
const sentFor = new RegExp(
  [
    ...sentence,
    `^(?:[爸妈]|${person})|(?:师傅|保安|客服|前台|司机|服务员|阿姨|医生|护士|老师|老板|公司|工|嫂)$`,
    '外卖|快递|送|餐|^(?:跑腿|同城|代驾|滴滴|打车|拼车|网约|顺风车|出租|的士|[专快拖货]车|货拉拉|消防|救[护援命兵]|物业|保洁|维修|开锁|搬家|电梯)',
    '^(?:[早午晚][饭点]|夜宵|宵夜|下午茶|盒饭|炒[饭面]|烧烤|烤|火锅|披萨|麻辣烫|加[急菜]|麦当劳|肯德基|美团|(?:uber|lyft|grab|taxi)$)',
    // 车 is a surname as well, and 点点 a pet name.
    '^车(?:子?$|[来去回过到接走上在])|^[人号好饭菜酒水早绝屈]$',
    `^${number}?[个份杯辆碗瓶些]|^${number}[点位单声次遍]|^点(?!点)|^好[几多]|^很|半天`,
    '^(?:[醒停错破得着到住过疼痛喊唤嚷苦]|完(?!颜)|出声|上(?!官))|的|啦$|[就也](?:行|好|可以)$'
  ].join('|'),
  'iu'
);
const toldTo = new RegExp(
  [
    ...sentence,
    // “叫我妈” may be a call home. “叫我姐姐” and “叫我老师” are what to be called.
    `^[爸妈](?:$|[^爸妈咪比])|^${person}(?!$|娘|大人|儿|们)`,
    '^(?:早[睡起点些]|多[喝吃睡休穿运锻注看读练走陪]|少[喝吃睡熬玩说看抽花点]|快[点些睡去走起来吃]|赶[紧快]|先(?!生)|再|继续|按时|准[时点]|定时)',
    '^(?:好好.|认真|注意|小[心声]|坚持|努力|冷静|安静|听[话歌课见]|休息|学习|[复预]习|运动|锻炼|减肥|健身|跑步|散步|游泳|跳[舞绳操])',
    '^(?:出[来去发门]|进[来去]|[上下][来去班课楼车线床]|开[会车门灯始]|关[灯门机窗火电]|放[下松弃心假学]|练[琴字歌球车习舞功]|读书|带[上好伞饭着孩]|收[衣拾快])',
    '^(?:打[卡车球扫针电包]|泡[脚澡]|化妆|护肤|体检|量[体血]|测血|付[钱款账费]|充[电值]|续费|报名|值班|请假|干[活嘛吗杯]|想[想办起]|离[开职]|住[手嘴]|加[油班衣把钱微]|记[住下好账])',
    '^(?:签[到字名]|排队|挂号|辞职|改[名口正]|忍|[省存借花赚]钱|投[票资]|搞定|处理|负责|安排|准备|节食|控制|照顾|留[下心意]|解释|道歉|认错|相亲|结婚|生[孩娃气]|发[誓呆消朋]|熬夜|[午晚]睡|拍照|保密|养生|补[水课考]|点[外菜餐歌]|有事)|.{2}(?<!不)点$|^[起早]$',
    // Hardly any name starts with one of these.
    '^(?!吃货|拿铁|买买|滚滚)[吃喝睡醒写背洗做买卖拿取接送倒浇喂遛交还找换走滚看说唱玩等刷拖扫晒抢缴赶搬退敷剪擦煮切闭填停戒选订丢扔涂铲]',
    `^(?:[今明每后][天早晚]|[早晚]上|[上中下]午|周末|半夜|到[点时]|${number}点)`,
    '^(?:(?:[大小全本真原网]|英文)名$|昵称|[外绰]号|随[便意]|[这那])'
  ].join('|'),
  'iu'
);

// “我妈打电话来，叫我相亲”: whoever came before “叫我” told the user to do something. “叫我小林就行” is still for Momo.
export const mayTell = /老板|领导|老师|医生|公司|客户|房东|物业|人家|有人|别人|大家|电话|消息/;

// Only an explicit introduction can set the name. A question mark is optional in chat.
export function declaredName(input: string, afterOthers = false) {
  const short = input.match(nickname)?.[1];
  if (short) return short;
  if (afterOthers && /^(?:叫我|称呼我)/.test(input) && !permission.test(input)) return;
  const text = /叫我|称呼我/.test(input) ? input.replace(permission, '') : input;
  const match = text.match(
    /^((?:(?:请|帮我)?记住\s*(?::\s*)?)?(?:我(?:现在|改)?叫[做作]?|我(?:的)?(?:名字|姓名|昵称)(?:是|叫做?)|(?:以后|现在|你以后|你们?(?:以后)?(?:可以|就))?(?:就)?(?:请)?(?:叫我|称呼我为?)|请以后叫我|my name is(?=\s))\s*(?::\s*)?)([\p{Script=Han}a-zA-Z]{1,12}|[a-zA-Z]{1,12}(?:[ '-][a-zA-Z]{1,12}){1,2})\.?$/iu
  );
  if (!match) return;
  const lead = match[1]!;
  let name = match[2]!.replace(/(?<=[^哈]{2})[哦噢喔哟咯哈]$/, '');
  // “我现在叫老王了” is a change of name. “我叫外卖了” says that something was done.
  if (/现在|改|以后/.test(lead)) name = name.replace(/[了啦]$/, '');
  if (!name || name.length > 24 || /^了|了$/.test(name)) return;
  if (
    /什么|怎么|怎样|哪个|哪里|为啥|啥|谁|几岁|多少|是不是|对不对|记得|知道|名字|称呼|姓名|或|还是|^(?:你|他|她|它|我|不|没|别|让|请|要|来|去|陪|帮|给|起床|起来|吃饭|睡觉|回家|回去|过去|出去|出门|上班|加班|一声|一下)|(?:吗|嘛|呢|么|吧|啊|呀|对吗|对吧|好不好)$|^(?:what|who|how)\b/i.test(
      name
    )
  )
    return;
  if (/叫我|称呼我/.test(lead) && toldTo.test(name)) return;
  if (/我(?:现在|改)?叫/.test(lead) && sentFor.test(name)) return;
  return name;
}
