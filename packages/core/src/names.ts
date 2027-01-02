import { asWritten, simplified } from './language.js';

// What the user says their name is. A name is saved without asking and ends the old one, so what could be either a name
// or something else is left out: they can always say “我的名字是…”.

// “我是…” introduces a job or a role far more often than a name. Accept only a nickname shape, minus common words.
const nickname =
  /^我是([小阿](?![白孩偷三弟妹姐编哥丑贩姨飘伯婆公妈爸爷叔学号组区时里队众厨工兵民受攻])\p{Script=Han})$/u;
// “叫我小林就行” ends with permission, not with part of the name.
const permission = /(?:[就也](?:行|好|可以|成|中|是|得)[了啦]?|即可|好[了啦]|都行|都可以|吧|啦)[哦噢喔哈]?$/;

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

// What people are called in more than three characters: 小熊维尼, 欧阳娜娜, 关小雨老师.
export const surname =
  '(?:欧阳|上官|司马|诸葛|慕容|令狐|皇甫|[王李张刘陈杨赵黄周吴徐孙胡朱高林何郭马罗梁宋郑谢韩唐冯董萧程曹袁邓许傅沈曾彭吕苏卢蒋蔡贾丁魏薛叶阎余潘杜夏钟汪田任姜范方石姚谭廖邹熊金陆郝孔白崔康毛邱秦江史顾侯邵孟龙万段雷钱汤尹黎武乔贺赖龚庞樊兰殷洪翁庄严牛芦俞章鲁葛韦毕聂柳邢岳梅莫骆覃柯阮丘伍苗祁耿倪颜尤冉褚齐]|于(?!是))';
// Characters that are in many names and in no chore.
export const inNames =
  '柚星晴雨月云雪霜露雾霖溪河湖海江川峰岚林森木树叶花草竹兰梅菊荷莲桃杏梨李橙柠檬莓果瓜豆米糯麦谷芽苗糖茶奶酪蜜饼糕团圆汤子鱼鸟猫狗兔熊虎龙凤鹿鹤鲸鹏燕雀蝶萤狐狸羊琪瑶琳琅玉珠玲珑瑾瑜璇萱蓉芙芸芷若薇蕾茜' +
  '茉莉娜婷娟妮妍姗婉嫣轩宇浩辰晓昕昊旭阳晖曦墨青蓝紫彤丹诺哲睿俊杰磊鑫淼涵雅欣怡悦佳嘉可宁安然夏秋冬南北野舟瓷沐知忆梓一国建志强伟芳敏艳军涛霞桂英铭凡鸣凯博辉斌彬毅琴琦琛璐瑞皓祺禹翔菲蕊萌萍豪逸锋韵颖馨' +
  '麟栀楠桐樱沁泽洛淇渊澜灿煜熙玥珂珊铁柱';
const fullName = new RegExp(`^${surname}\\p{Script=Han}{1,2}$`, 'u');
const called = new RegExp(
  `^(?:${[
    '[小阿老大](?:\\p{Script=Han}{1,2}|[a-z]+)|[小阿]\\p{Script=Han}{3}',
    `(?:${surname}|[付关戴单安温](?=小))\\p{Script=Han}{1,2}`,
    `(?:${surname}\\p{Script=Han}?|[付关戴单安温]|[小老]\\p{Script=Han})(?:[总工导队]|老师|医生|同学|先生|女士|小姐|太太|师傅|经理|老板|教授|博士|律师|主任)`,
    '(?:\\p{Script=Han}{1,2}|[a-z]+)(?:[哥姐叔姨爷]|哥哥|姐姐|大人|宝宝|宝贝)|(\\p{Script=Han})\\1',
    // Whole words, and characters that are in many names and in no chore.
    '(?:爸爸|妈妈|哥哥|姐姐|弟弟|妹妹|爷爷|奶奶|叔叔|阿姨|老[公婆师板]|老板娘|先生|女士|同学|学[长姐弟妹霸]|师[父傅兄姐弟妹]|[队班船]长|管理员|主人|陛下|殿下|皇上|娘娘|[王少]爷|少侠|女[王皇神侠]|男神|[王公]子|公主|仙[女子]|天使|美女|帅哥|亲爱的|宝[贝宝]|吃货|胖[子虎]|跳跳虎|开心果|泡芙|布丁|听[雨风]|十[一三])',
    `[${inNames}]{2,3}`,
    "[a-z]+(?:[ '-][a-z]+)*"
  ].join('|')})$`,
  'iu'
);
// “叫我难过” and “叫我很无奈” say what something did to the user.
const feeling =
  '(?:难[过受堪]|为难|伤心|心[疼痛酸寒累动]|头[疼痛大]|害怕|生气|失望|感[动慨]|后悔|尴尬|担心|着急|郁闷|无[语奈助]|佩服|羡慕|惊[讶喜]|吃惊|意外|恶心|崩溃|绝望|欣慰|迷[茫惑]|纠结|受罪|笑死|好[找等])';
// “叫我…” also says what to wake or remind the user for: “叫我戴口罩”, “叫我复诊”. Up to three characters are a name unless
// they start something to do: names are made of any characters, and no list of them is long enough for 春林 and 志明.
const chore = new RegExp(
  [
    ...sentence,
    // “叫我妈” may be a call home. “叫我姐姐” and “叫我老师” are what to be called.
    `^[爸妈](?:$|[^爸妈咪比])|^${person}(?!$|娘|大人|儿|们)|^[表堂亲][哥姐弟妹]|^老[爸妈弟妹]|^[大小][姨舅姑伯婶]`,
    '^(?:同事|室友|邻居|对象|[男女]友|客服|前台|服务员|房东|中介|家[里人]|大[家伙]|人)$',
    '^小(?:[心声睡憩便解步口坐聚费测考结组憋等跑]|点[声心儿])|^大(?:[声胆方口步笑哭喊叫扫便概致度气喘干吃睡量约意体多半])|^老(?:[实早想是]|地方)',
    '^(?:胡[说闹扯吃来搞思]|周[一二三四五六日天末报会记]|何[必苦不时况]|马上|郑重|谢[谢绝罪幕]|许[愿个多]|曾经|程序|任[性务何由]|方[便案]|白[天日]|段考|万一|钱包|严[肃格谨厉禁]|高[兴考效冷调速]|顾[家着及好]|康复|洪水|毕业|田径|钟点|贺[电喜]|江边|金额)',
    '^(?:安[静心排慰全检装定抚]|温[习书柔暖]|单[独纯]|[关付]小[费火声灯门]|泡[脚澡]|滴[^滴]|点[^点]|早[^早安晨]|多[喝吃睡休穿运锻注看读练走陪]|少[喝吃睡熬玩说看抽花点]|好好.|天天.)',
    '^(?!吃货|拿铁|买买|滚滚|听[雨风澜白兰雪]$|学[长姐弟妹霸文军友明兵武]|跳跳虎|说说|开心果|亲爱|约[翰瑟]|保[国民]$|默默|重阳|扎西|查理|保罗|拉姆|努尔)' +
      '[吃喝睡醒写背洗做买卖拿取接送倒浇喂遛溜交还找换走滚看说唱玩等刷拖扫晒晾抢缴赶搬退敷剪擦煮切闭填停戒选订丢扔涂铲带戴开穿脱充站坐动活抬抹摸抱亲量称算吹梳理管护' +
      '回查约追躲分复反挪转汇赔掏放闪忌保盖防抄改提预检登集出签面考默爬骑拉撸打去到住输用服补眯躺休调更备重续熄系睁抓忘求拒答收下囤举报投炒记攒省断煎炖蒸腌热整铺叠修搭' +
      '帮替代顶值巡弹练朗录发演参聚逛散透通遮按捶揉贴卸刮漱尿憋蹲跪罚排拼结赴哄催返入升加学读试尝猜想问讲聊画歇忍冷认注坚努减健游运锻节控照留处负准搞弄养办拍陪劝夸谈救跑跳吵争抽继再专' +
      '推敲翻挑拜扭扯扣捏挤探描拆捡挖勇自狠淡死松缓快慢午夜深直旅辅核确验盘' +
      '熬挂锁听测吸熨剃喷拔逗撤寄染烫禁伸眨踢淘焖煲摆除批存趴烧熏晃捂堵缝搓甩抖拎拽扛扎捞捆绑涮焯烘煨冲沏灌舀夹掰剥削剁砍劈锯钉焊埋割摘磨洒撒抠掐拧掀挠踩踏跨蹦滑潜划驾乘挡避藏逃拦截骂训捐借租押欠讨递领列织钓献祭观擀榨斟碰吆挣赚占翘旷誊绘编组吊吞擤迈绕辞询忏悔赎噤稳撑妥鼓]',
    '^(?:晨[跑练读起间]|振[作奋]|付[款钱费尾账清]|化[妆疗验]|念[经书诗稿课佛]|守[岁夜时规]|体[检测]|过(?:生日|来|去|年|节|马路|安检)|低头|远眺|针灸|秒杀|空腹|祷告|随礼|拜[年佛访]|采[购访集]|归[还档]|申[请报]|支付|传[文话照资真]|泡[豆枸面茶]|包(?:粽|饺|书)|数(?:胎|零|钱)|设(?:闹|置|定)|随份)',
    '^(?:呼吸|微笑|感恩|奋斗|努力|加油|包容|相亲|述职|年审|产检|表白|道歉|和好|露营|美容|护肤|专[心注]|跟进|校对|乖乖.)',
    // What it is done to: “叫我查收邮件”.
    '^(?![小阿大老]).+(?:作业|头发|衣服|孩子|房间|资料|文件|邮件|快递|垃圾|手机|电脑|身份证|信用卡|护照|房租|[水电话学]费|发票|合同|报告|简历|论文|单词|[早午晚][饭餐]|被子|床单|窗户)$',
    `^(?:[很好真太更特]{1,2}${feeling}|${feeling}(?:$|[死坏]))`,
    '^(?:先(?!生)|联系|清[理洗]|组装|垃圾|鼓[起励]|挺直|定投|细嚼|关热|主持|同意|表演|对账|团建|创业|化疗|冥想|瑜伽|年检|家访|码字|总结|清醒|乐观|低调|谦虚|诚实|珍惜|解冻|冰敷|关(?:空|煤|[水机火电窗门灯直])|上(?!官))',
    `^(?:[今明每后][天早晚]|[早晚]上|[上中下]午|半夜|到[点时]|${number}点)|.{2}(?<!不|雨)点$|^起(?!航)`,
    '名$|昵称|[外绰]号|随[便意]|^[这那]'
  ].join('|'),
  'iu'
);

// “叫我自强吧” gives permission. Two characters that start like something to do are a name after all when the second one is
// what names end in. Only these: what people can be told to do is far too much to list.
const givenEnd =
  /^(?:\p{Script=Han}[强明红山柔冬云凡国恩元福宇峰朴真业军东文华平义新志中青仲航月之星风梦海蝉眉秋玉剑达仁贤德诚勇忠刚毅俊杰雄鹏鹤鸿雁燕凤龙麟竹梅兰荷莲菊桐楠柏杨柳杏梨枫蓉蕾薇雪雨雷霞霜露川江河湖溪泉澜波涛洋岩岭岳峦林森春夏晴晨曦辉晖晓夕宁安康泰祥瑞吉庆祺荣昌盛隆邦远舟帆尘渊澈颜然敏慧娜婷娟莹颖英萍芳芬芝珍珠琳琪瑶瑜瑾璇璐伦松朗祖锋墨鸣]|自立|温柔|安定|求是|[抱归守]一|[提添]香|弄影|[写画如]意|问天|理想|弹指|登科|入画)$/u;
// What people are told to do all the same: “叫我起床吧”, “叫我登山就行”.
const knownChore = new RegExp(
  `^(?:${[
    feeling,
    '[毕创开就停营结失转复歇作置敬]业|[说声证写查表问注]明|[加逞增变]强|[认较当写]真|[出回归离]国|[祝享祈送求惜]福|[感报谢]恩|[参从行]军|[导返续]航|[修描纹皱刮拔洗]眉|描红|放松|祭祖|磨墨',
    '[爬登上下进开]山|[下出赶]海|[赏坐]月|追星|[吹透通放兜避]风|做梦|[作写发看行码读语课]文|[更刷换上翻创尝]新|[摆放躺拉铺磨抹]平|[过越]冬|[到送下表传转抵直]达|踏青|[练舞]剑|励志',
    '[铲扫除看堆玩滑]雪|[避躲挡淋]雨|[请问报]安|[走跑躲离推看望]远|[吸除扫掸拂]尘|划船|舞龙|集中|过江|[打做试]?工|[学自复预练补]习|当然',
    '跳[江河湖海桥楼崖井]|[去寻]死|干活|打杂|跑腿|背锅|滚蛋|走人|卷铺盖|辞职|赔钱',
    '[今明后昨每][天早晚年日]|[早晚][上点]|[上中下]午|半夜|[上下这本]周|周末|[月年][初底末后]|回头|待会|一会|稍[后等]|[准及]时|提前|两[次遍声]|自己|别的|都行',
    '外卖|快递|儿子|女儿|取消|[保删][存密除]|联网|叫车|[点投]票|表态|解释|说明|评论|回复|弯腰|掉头|低头|转身|止步|靠边|站好|起立|排队|集合|罚站|[左右]转|后退|[挺稳]住|道谢|感谢|[致祝][谢歉贺酒寿]|安[息眠]|[进出回过上下起][来去]|离[开婚职]|暂停|停止|结束|开始|完[成事]|[绕指带问让]路|[见做][人面事]|安静|冷静|清醒|振作|坚持|努力|成熟|独立|懂事|长大|争气|听话|原谅|忘[记掉]|认真|专[心注]|自[信律]',
    '盛饭|装修|配[镜药]|洁牙|艾灸|按摩|针灸|体检|产检|生娃|备[孕课份]|结婚|诵经|磕头|烧[香纸]|还愿|许愿|拜[年佛]|[清归]零|跟进|出[差摊诊]|述职|加班|相亲|举报|分[类手]|[休请放]假|活动|运动|锻炼|健身|减肥|跑步|散步|起床|睡觉|早[起睡]'
  ].join('|')})$`
);

// “我妈打电话来，叫我相亲”: whoever came before “叫我” told the user to do something. “叫我小林就行” is still for Momo.
export const tellers =
  /老板|领导|老师|医生|公司|客户|房东|物业|人家|有人|别人|大家|电话|消息|[前丈](?:夫|妻|任)|[婆公]婆|公公|岳[父母]|爷爷|奶奶|外[公婆]|姥[姥爷]|[姑姨舅叔伯婶][姑姨舅叔伯婶妈父]|亲戚|班里|[男女]生/;
// “我是老师” is about the user, “老师好” is a greeting, and “别叫我老师” is for Momo.
export const forMomo =
  /^我[是在](?!.*被)|^(?:请|你|以后|就)*(?:别|不要|不用)再?叫我|^我不(?:喜欢|想|习惯).{0,4}叫我|^(?:[你您]们?好|嗨|哈喽)|^.?(?:各位|大家|老师|同学|朋友|医生|领导|们|[早晚]上|[上下中]午|[你您])+好[呀啊哇]?$/;

// “我叫…”, “我的全名是…”, “我改名叫…”. A 小名 or an English name is one more name, and would end the one on record.
const own =
  `my name(?:['’]s| is)(?=\\s*(?::\\s*)?\\p{Script=Han})|` +
  '我(?:现在|改)?叫[做作]?|我(?:的)?(?:名字|姓名|昵称)就?(?:是|叫做?)|我(?:的)?(?:全名|大名|本名|真名)(?:就?是|就?叫做?)?|我名叫|(?:我|本人)姓\\p{Script=Han}{1,2}?(?:名叫?|叫)' +
  '|我(?:已经|刚刚?|最近)?改名(?:字)?(?:叫做?|为|成(?!功))|我(?:把|的)名字改(?:叫|[成为])了?|(?:请|帮我)把我?的?(?:名字|昵称|称呼)[改换](?:叫|[成为])';
// The name in the papers. “叫我小雷就行，我全名王雷” does not ask to be called that.
export const inPapers = /[全大本真]名|\b(?:full|real) name\b/i;
// “你可以叫我…”, “还是叫我…”, “那就喊我…”.
const asked =
  '(?:请|以后|从(?:今天|现在|今)(?:起|开始)|现在|就|也?可以|也|直接|还是|平时|改|[你您]们?|那|嗯|好的?|对|行|都可以){0,5}(?:[叫喊]我(?:的(?:小名|名字))?|称呼我为?)';
export const wished = /[叫喊]我|称呼我|\bcall me\b/i;
// “别叫我小雷了，我全名王雷” gives up the name on record.
export const unwished = /(?:别|不要|不用|不想)再?[叫喊]我/;
const declaration = new RegExp(
  `^((?:(?:请|帮我)?记住\\s*(?::\\s*)?)?(?:${own}|${asked})\\s*(?::\\s*)?)([\\p{Script=Han}a-zA-Z][\\p{Script=Han}·a-zA-Z]{0,11}|[a-zA-Z]{1,12}(?:[ '-][a-zA-Z]{1,12}){1,2})\\.?$`,
  'iu'
);
// “你叫我闭嘴” and “平时叫我胖子” tell what somebody said. Without permission after it, this is no introduction.
const reported = /(?:[嗯对好行那也]|都可以|直接|还是|平时)就?[叫喊]我|(?<!以后)[你您]们?[叫喊]我/;
// Somebody else came up before: “我爸喝多了，就叫我废物”. “以后叫我小林” and “请叫我小林” are still for Momo.
const byOthers = /^(?:就|现在)*(?:[叫喊]我|称呼我)/;

const declarationEnglish =
  /^(?:(?:hi|hello|hey|so|well|and|but|oh|no|yes|yeah|ok|okay|actually|momo|by the way) ){0,3}(?:(my (?:(?:new|real|full|first) )?name(?:['’]s| is)(?: now| actually)?)|(i(?:['’]m| am)(?! called )|it['’]?s(?= [a-z]{1,12} here\b))|(?:you (?:can|may|could) )?(?:(?:please|just) ){0,2}call me|i(?:['’]ve| have)? (?:(?:just|recently) )?changed my name to|i(?:['’]m| am) called|i go by)(?=[ :])/i;
// “Call me later”, “call me crazy”, “my name is on the list”.
const notEnglishName =
  /^(?:an?|the|my|your|his|her|their|our|what\w*|who|how|when\w*|where|why|if|once|after|before|at|on|in|by|for|to|as|so|too|very|not|no|none|never|always|often|also|up|out|over|back|again|later|soon|now|today|tonight|tomorrow|sometimes?|anytime|any|asap|maybe|please|first|something|anything|nothing|names?|(?:mon|tues|wednes|thurs|fri|satur|sun)day|this|that|next|every|taxi|uber|cab|mom|mum|dad|crazy|mad|insane|old|stupid|dumb|silly|weird|strange|selfish|paranoid|naive|lazy|cheap|picky|spoiled|boring|fat|ugly|lucky|biased|jealous|romantic|sentimental|cynical|hard|difficult|easy|pronounced|spelled|spelt|written|misspelled|mentioned|missing|listed|ready|long|short|common|rare|unusual|unique|simple|beautiful|chinese|secret|private|wrong|right|still|just|really|there|here|taken|gone|(?:mrs?|ms|miss|dr|sir|madam)(?! ))\b/i;
// Said in lower case, or after “I’m”, only what is hardly anything but a name.
const firstNames = new Set(
  (
    'aaron adam alan alex alice alicia amanda amy andrea andrew andy angela anna anne annie anthony ashley barbara ben benjamin beth betty brandon brian bruce cathy charles charlie ' +
    'charlotte chris christina christine christopher cindy claire connor daniel daisy david debbie dennis diana diane donna doris dorothy dylan eddie edward elaine eleanor elena elizabeth ella ' +
    'ellen emily emma eric erica ethan eva evan evelyn fiona frances fred gary george gloria greg hannah harry heather helen henry ian irene isabella ivan jacob jake james jamie jane janet jason ' +
    'jasmine jeff jennifer jenny jeremy jerry jesse jessica jim jimmy joanna joe john johnny jonathan joseph josh joshua joyce judy julia julian julie justin karen kate katherine kathy katie ' +
    'keith kelly ken kenny kevin kim kyle larry laura lauren leo leon leonard leslie linda lisa logan louis lucas lucy luke lydia maggie marcus margaret maria marie martin mary matt matthew ' +
    'megan melissa michael michelle mike molly monica nancy natalie nathan nicholas nicole nina noah nora oliver olivia oscar patricia patrick paul peter philip phoebe rachel rebecca richard ' +
    'robert robin roger ronald ryan sally sam samantha samuel sandra sara sarah sean sharon sophia sophie stella stephanie stephen steve steven susan tania ted teresa terry theresa thomas tiffany ' +
    'tim timothy tina todd tom tommy tony tracy tyler vanessa vicky victor victoria vincent vivian walter wendy william yvonne zoe'
  ).split(' ')
);
// What may follow a name. Anything else belongs to another sentence: “I'm called Bossy at work”, “I go by Costco after work”.
const afterName =
  /^(?:$|(?:so|for (?:short|now)|too|ok|okay|last|recently|legally|lol|haha|again|here|what|nice|from|by the way|btw|if|thanks?|now|please|instead|these days|today|remember|and (?!\w+['’]s\b))(?: |$))/i;
// “I'm” also begins what somebody is or likes: “I'm Amy and Ben's mom”, “I'm Harry Potter fan”.
const afterMe = /^(?:$|(?:again|here|what|nice|from|by the way|btw|but|and (?:i|i['’]m|my|this|we))(?: |$))/i;
function declaredEnglish(input: string): string | undefined {
  const text = input.replaceAll(/\s+/g, ' ');
  const lead = declarationEnglish.exec(text);
  if (!lead) return;
  const [, mine, me] = lead;
  // “My name is Katherine but call me Kate” without a comma.
  const wish = mine || me ? text.search(/ (?:and|but|so) (?:you can )?(?:(?:please|just) ){0,2}call me /i) : -1;
  if (wish > 0) return declaredEnglish(text.slice(wish + 1));
  const said = text
    .slice(lead[0].length)
    .replace(/^ ?:? ?/, '')
    .replace(/\.$/, '');
  const words = said.split(' ', 5);
  const common = firstNames.has(words[0]!.toLowerCase().split(/['’-]/)[0]!);
  let name: string;
  if (mine)
    name = said.split(
      / (?:and|but|what|nice|from|by the way|btw|if|thanks?|now|please|instead|these days|last name)\b/i
    )[0]!;
  else {
    // A name is written with a capital. In lower case, or after “I'm”, only what is hardly anything else is one.
    if (!common && (me || !/^[A-Z]/.test(words[0]!))) return;
    const size = Math.min(3, [...words.slice(1), ''].findIndex(word => !/^[A-Z]/.test(word)) + 1);
    name = words.slice(0, size).join(' ');
    const rest = said.slice(name.length + 1);
    const ends = me ? afterMe.test(rest) : afterName.test(rest) || (common && !/^or\b/i.test(rest));
    if (!ends) return;
  }
  if (!/^[a-z]{1,12}(?:[ '-][a-z]{1,12}){0,2}$/i.test(name) || notEnglishName.test(name) || /['’]s\b/.test(name))
    return;
  return name;
}

// Only an explicit introduction can set the name. A question mark is optional in chat.
export function declaredName(typed: string, afterOthers = false) {
  // The rules know simplified characters. The name stays as it was written.
  const input = simplified(typed);
  const short = input.match(nickname)?.[1];
  if (short) return asWritten(typed, short);
  const english = declaredEnglish(input);
  if (english) return english;
  // “我叫王磊～”, “我叫王磊，你呢” without the pause. “俺叫” and “我個名叫” are 我叫.
  const whole = input
    .replace(/(?<![~])~{1,9}$/, '')
    .replace(/[你您]呢$/, '')
    .replace(
      /^(?:(?:大家|[你您]们?)好[啊呀]?|嗨|哈喽|hi|hello|嗯|那[个個]|不[过過]|但是?|对了|话说|然后|还有|反正|[行啊哦诶欸哎]){1,3} ?(?=[我俺你您叫喊以])/i,
      ''
    )
    .replace(/^(?:俺|我[个個](?=名))/, '我');
  // “我叫王建国今年六十八了” without a pause: 今年 is in nobody's name.
  const age = whole.search(/今年(?:才|刚|都|已经|快)?[\d一二三四五六七八九十]/);
  // “你就叫我老梁吧我住得不远”: the permission ends it where no mark does. “叫我阿宁 Nina 不用了”: so does another name.
  const ends =
    /^.{0,6}[叫喊]我.{1,5}?(?:[就也](?:行|好|可以|成)|吧)(?=\p{Script=Han})(?![了啦哦啊呀嘛呗哈的])/u.exec(whole) ??
    /^.{0,6}[叫喊]我\p{Script=Han}{2,4}(?= [a-z])/iu.exec(whole);
  const said = age > 0 ? whole.slice(0, age) : (ends?.[0] ?? whole);
  const calls = /[叫喊]我|称呼我/.test(said);
  if (afterOthers && byOthers.test(said) && !permission.test(said)) return;
  const text = calls || /^(?:请|帮我)把/.test(said) ? said.replace(permission, '').trimEnd() : said;
  const allowed = text !== said && !/[^行好以成是得吧]啦[哦噢喔哈]?$/.test(said);
  const match = text.match(declaration);
  if (!match) return;
  const lead = match[1]!;
  if (!allowed && reported.test(lead)) return;
  let name = match[2]!.replace(/(?<=[^哈]{2})[哦噢喔哟咯哈呀]$/, '');
  // “我姓王名磊”.
  const surnamed = /姓(\p{Script=Han}{1,2})名/u.exec(lead)?.[1];
  if (surnamed && !name.startsWith(surnamed)) name = surnamed + name;
  // “我现在叫老王了” is a change of name. “我叫外卖了” says that something was done.
  if (/现在|改|以后/.test(lead)) name = name.replace(/[了啦]$/, '');
  if (!name || name.length > 24 || /^[了字声法]|[了·]$/.test(name)) return;
  if (
    /秘密|保密|[起取改写念读]的$|什么|怎么|怎样|哪(?!吒)|为啥|啥|谁|几岁|多少|是不是|对不对|记得|知道|名字|称呼|姓名|或|还是|很高兴|认识[你大]|^(?:你|他|她|它|我|不(?!凡)|没|别|让|请|要(?!强)|来(?![喜顺弟娣福])|去(?!病)|陪|帮|给|起床|起来|吃饭|睡觉|回家|回去|过去|出去|出门|上班|加班|一声|一下)|(?:吗|嘛|呢|么|吧|啊|呀|对吗|对吧|好不好)$|^(?:what|who|how)\b/i.test(
      name
    )
  )
    return;
  // “我全名三个字” and “我大名鼎鼎” say no name.
  if (/[全大本真]名$/.test(lead) && !fullName.test(name)) return;
  if (calls) {
    // “称呼我为夜雨” is never about something to do.
    if (/称呼我/.test(lead)) return name.length > 4 && !called.test(name) ? undefined : asWritten(typed, name);
    if (knownChore.test(name) || (chore.test(name) && !(allowed && givenEnd.test(name)))) return;
    if (name.length > (allowed ? 4 : 3) && !called.test(name)) return;
  }
  // “我的名字是” and “叫我” are followed by a name. After the others the rest of the sentence can come without a pause.
  else if (!/^[^改换]*(?:名字|姓名|昵称)/.test(lead) && sentFor.test(name)) return;
  if (/[改换]/.test(lead) && /^[中英日韩外][文语]$|^(?:拼音|繁体|简体|大写|小写)|名$/.test(name)) return;
  return asWritten(typed, name);
}
