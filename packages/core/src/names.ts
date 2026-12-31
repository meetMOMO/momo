// What the user says their name is. A name is saved without asking and ends the old one, so what could be either a name
// or something else is left out: they can always say “我的名字是…”.

// “我是…” introduces a job or a role far more often than a name. Accept only a nickname shape, minus common words.
const nickname =
  /^我是([小阿](?![白孩偷三弟妹姐编哥丑贩姨飘伯婆公妈爸爷叔学号组区时里队众厨工兵民受攻])\p{Script=Han})$/u;
// “叫我小林就行” ends with permission, not with part of the name.
const permission = /(?:[就也](?:行|好|可以|成|是)[了啦]?|即可|好[了啦]|都行|都可以|吧|啦)[哦噢喔哈]?$/;

// “我叫…” also orders food or a car, sends for somebody and shouts. What is longer than a full name is a sentence too.
const person =
  '(?:爸爸|妈妈|爷爷|奶奶|姥[姥爷]|外[公婆]|叔叔|阿姨|舅舅|哥哥|姐姐|弟弟|妹妹|老[公婆师板]|孩子|儿子|女儿|同[学事]|朋友|室友|邻居|闺蜜|对象|[男女]友' +
  '|人|大[家伙]|医生|护士|警察|保安|司机|师傅|服务员|客服|前台|经理|领导|房东|中介|家[里人政教]|楼[上下]|隔壁)';
const number = '[一两二三四五六七八九十几半]';
const sentence = [
  '[你我他她它您咱]|自己|谢谢|\\p{Script=Han}{5}',
  // Somebody does something: “我叫小林来修”, “叫我老公接电话”.
  '^(?:[爸妈哥姐弟妹]|[小老阿大]\\p{Script=Han}|[a-z]+)[来去过帮给送接修拿取陪吃喝睡买带开关等看别不先快跑走做打换把跟说在也想要还交请闭写洗收付退找问]',
  // Words that are in nobody's name: “我叫王芳过来”.
  '.(?:过[来去]|起[床来]|出[来去门发]|进[来去]|回[来去家]|[上下][来去楼班课车]|帮忙|一起|吃[饭药]|睡觉|喝.|开[门车会灯]|关[门灯]|打[球车扫]|加班|搬家)',
  '.(?:请[客假]|[付还转]钱|买[单菜]|结账|道歉|认错|闭嘴|住[手口]|快点|排队|签[字到]|报[名警]|做饭|洗[碗澡]|干活|集合|别.)$|.{2}[滚睡走停买写]$'
];
const sentFor = new RegExp(
  [
    ...sentence,
    `^(?:[爸妈]|${person})|(?:师傅|保安|客服|前台|司机|服务员|阿姨|医生|护士|老师|老板|公司|工|嫂)$`,
    '外卖|快递|送|餐|^(?:跑腿|同城|代驾|滴滴|打车|拼车|网约|顺风车|出租|的士|[专快拖货]车|货拉拉|消防|救[护援命兵]|物业|保洁|维修|开锁|搬[家运]|电梯|技师|按摩|律师|美甲|直升机)|.{2}车$|^(?:大声|小声|齐[了人全]|暂停)',
    '^(?:顺丰|京东|[圆中申]通|韵达|德邦|达达|盒马|叮咚|饿了|美团|麦当劳|肯德基|必胜客|星巴克|瑞幸|喜茶|沙县|优步|高德$|(?:uber|lyft|grab|taxi)$)',
    '^(?:[早午晚][饭点]|夜宵|宵夜|下午茶|盒饭|炒[饭面]|烧烤|烤|炸|火锅|香锅|黄焖|披萨|汉堡|寿司|米[线粉饭]|牛排|薯条|小龙虾|鸭脖|麻辣|煎饼|生煎|啤酒|饮料|水果|鲜花|零食|桶装|加[急菜])',
    // 车 is a surname as well, and 点点 a pet name.
    '^车(?:子?$|[来去回过到接走上在])|^[人号好饭菜酒水早绝屈面粥粉鸡鸭药]$',
    `^${number}?[个份杯辆碗瓶些]|^${number}[点位单声次遍]|^点(?!点)|^好[几多]|^很|半天`,
    '^(?:[醒停错破得着到住过疼痛喊唤嚷苦]|完(?!颜)|出声|上(?!官))|的|啦$|[就也](?:行|好|可以)$'
  ].join('|'),
  'iu'
);

// “叫我…” also says what to wake or remind the user for, and no list has every verb: “叫我戴口罩”, “叫我复诊”. So the
// words have to look like something people are called: 小林, 林晓, 强哥, 多多, 柚宁, Amy.
const surname =
  '(?:欧阳|上官|司马|诸葛|慕容|令狐|皇甫|[王李张刘陈杨赵黄周吴徐孙胡朱高林何郭马罗梁宋郑谢韩唐冯董萧程曹袁邓许傅沈曾彭吕苏卢蒋蔡贾丁魏薛叶阎余潘杜夏钟汪田任姜范方石姚谭廖邹熊金陆郝孔白崔康毛邱秦江史顾侯邵孟龙万段雷钱汤尹黎武乔贺赖龚庞樊兰殷洪翁庄严牛芦俞章鲁葛韦毕聂柳邢岳梅莫骆覃柯阮丘伍苗祁耿倪颜尤冉褚齐]|于(?!是))';
const called = new RegExp(
  `^(?:${[
    '[小阿老大](?:\\p{Script=Han}{1,2}|[a-z]+)|[小阿]\\p{Script=Han}{3}',
    `(?:${surname}|[付关戴单安温](?=小))\\p{Script=Han}{1,2}`,
    `(?:${surname}\\p{Script=Han}?|[付关戴单安温]|[小老]\\p{Script=Han})(?:[总工导队]|老师|医生|同学|先生|女士|小姐|太太|师傅|经理|老板|教授|博士|律师|主任)`,
    '(?:\\p{Script=Han}{1,2}|[a-z]+)(?:[哥姐叔姨爷]|哥哥|姐姐|大人|宝宝|宝贝)|(\\p{Script=Han})\\1',
    // Whole words, and characters for plants, animals, food and weather that are in names and in no chore.
    '(?:爸爸|妈妈|哥哥|姐姐|弟弟|妹妹|爷爷|奶奶|叔叔|阿姨|老[公婆师板]|老板娘|先生|女士|同学|学[长姐弟妹霸]|师[父傅兄姐弟妹]|[队班船]长|管理员|主人|陛下|殿下|皇上|娘娘|[王少]爷|少侠|女[王皇神侠]|男神|[王公]子|公主|仙[女子]|天使|美女|帅哥|亲爱的|宝[贝宝]|吃货|胖[子虎]|跳跳虎|开心果|泡芙|布丁|听[雨风]|十[一三])',
    '[柚星晴雨月云雪霜露雾霖溪河湖海江川峰岚林森木树叶花草竹兰梅菊荷莲桃杏梨李橙柠檬莓果瓜豆米糯麦谷芽苗糖茶奶酪蜜饼糕团圆汤子鱼鸟猫狗兔熊虎龙凤鹿鹤鲸鹏燕雀蝶萤狐狸羊琪瑶琳琅玉珠玲珑瑾瑜璇萱蓉芙芸芷若薇蕾茜茉莉娜婷娟妮妍姗婉嫣轩宇浩辰晓昕昊旭阳晖曦墨青蓝紫彤丹诺哲睿俊杰磊鑫淼涵雅欣怡悦佳嘉可宁安然夏秋冬南北野舟瓷沐知忆]{2,3}',
    "[a-z]+(?:[ '-][a-z]+)*"
  ].join('|')})$`,
  'iu'
);
// What starts something to do. After “就行” any other word will do, so this is all that is left to go by.
const chore = new RegExp(
  [
    ...sentence,
    // “叫我妈” may be a call home. “叫我姐姐” and “叫我老师” are what to be called.
    `^[爸妈](?:$|[^爸妈咪比])|^${person}(?!$|娘|大人|儿|们)|^[表堂亲][哥姐弟妹]|^老[爸妈弟妹]|^[大小][姨舅姑伯婶]`,
    '^小(?:[心声睡憩便解步口坐聚费测考结组憋等跑]|点[声心儿])|^大(?:[声胆方口步笑哭喊叫扫便概致度气喘干吃睡量约意体多半])|^老(?:[实早想是]|地方)',
    '^(?:胡[说闹扯吃来搞思]|周[一二三四五六日天末报会记]|何[必苦不时况]|马上|郑重|谢[谢绝罪幕]|许[愿个多]|曾经|程序|任[性务何由]|方[便案]|白[天日]|段考|万一|钱包|严[肃格谨厉禁]|高[兴考效冷调速]|顾[家着及好]|康复|洪水|毕业|田径|钟点|贺[电喜])',
    '^(?:安[静心排慰全检装定抚]|温[习书柔暖]|单[独纯]|[关付]小[费火声灯门]|泡[脚澡]|滴[^滴]|点[^点]|早[^早安晨]|多[喝吃睡休穿运锻注看读练走陪]|少[喝吃睡熬玩说看抽花点]|好好.|天天.)',
    '^(?!吃货|拿铁|买买|滚滚|听[雨风]$|学[长姐弟妹霸]|跳跳虎|说说|开心果|亲爱)' +
      '[吃喝睡醒写背洗做买卖拿取接送倒浇喂遛溜交还找换走滚看说唱玩等刷拖扫晒晾抢缴赶搬退敷剪擦煮切闭填停戒选订丢扔涂铲带戴开穿脱充站坐动活抬抹摸抱亲量称算吹梳理管护' +
      '回查约追躲分复反挪转汇赔掏放闪忌保盖防抄改提预检登集出签面考默爬骑拉撸打去到住输用服补眯躺休调更备重续熄系振睁抓忘求拒答收下囤举报投炒记攒省断煎炖蒸腌热整铺叠修搭' +
      '帮替代顶值巡弹练朗录发演参聚逛散透通遮按捶揉贴卸刮漱尿憋蹲跪罚排拼结赴哄催返入升加学读试尝猜想问讲聊画歇忍冷认注坚努减健游运锻节控照留处负准搞弄养办拍陪劝夸谈救跑跳吵争抽继再专' +
      '推敲翻挑拜扭扯扣捏挤探描拆捡挖勇自狠淡死松缓快慢午夜晨深直旅辅核确验盘]',
    '^(?:先(?!生)|主持|同意|表演|对账|创业|化疗|冥想|瑜伽|年检|家访|码字|总结|清醒|乐观|低调|谦虚|诚实|珍惜|解冻|冰敷|关(?:空|煤|[水机火电窗])|上(?!官))',
    `^(?:[今明每后][天早晚]|[早晚]上|[上中下]午|半夜|到[点时]|${number}点)|.{2}(?<!不|雨)点$|^起`,
    '名$|昵称|[外绰]号|随[便意]|^[这那]'
  ].join('|'),
  'iu'
);

// “我妈打电话来，叫我相亲”: whoever came before “叫我” told the user to do something. “叫我小林就行” is still for Momo.
export const tellers = /老板|领导|老师|医生|公司|客户|房东|物业|人家|有人|别人|大家|电话|消息/;
// “我是老师” is about the user, “老师好” is a greeting, and “别叫我老师” is for Momo.
export const forMomo =
  /^我[是在](?!.*被)|^(?:请|你|以后|就)*(?:别|不要|不用)再?叫我|^我不(?:喜欢|想|习惯).{0,4}叫我|^(?:[你您]们?好|嗨|哈喽)|^.?(?:各位|大家|老师|同学|朋友|医生|领导|们|[早晚]上|[上下中]午|[你您])+好[呀啊哇]?$/;

// Only an explicit introduction can set the name. A question mark is optional in chat.
export function declaredName(input: string, afterOthers = false) {
  const short = input.match(nickname)?.[1];
  if (short) return short;
  if (afterOthers && /^(?:叫我|称呼我)/.test(input) && !permission.test(input)) return;
  const text = /叫我|称呼我/.test(input) ? input.replace(permission, '') : input;
  const allowed = text !== input && !/[^行好以成是吧]啦[哦噢喔哈]?$/.test(input);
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
  if (/叫我|称呼我/.test(lead) && (chore.test(name) || !(called.test(name) || (allowed && name.length < 5)))) return;
  if (/我(?:现在|改)?叫/.test(lead) && sentFor.test(name)) return;
  return name;
}
