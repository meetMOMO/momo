import { expect, test } from 'vitest';
import { proposals } from '../dist/index.js';

const name = (input?) => proposals(input, new Date()).find(f => f.key === 'name')?.value;
test.each([
  ['我叫柚宁', '柚宁'],
  ['你好，我的名字是小雨。', '小雨'],
  ['我的名字叫星野！', '星野'],
  ['我叫 Jimmy', 'Jimmy'],
  ['请记住我的名字是小雨', '小雨'],
  ['以后叫我 小林', '小林'],
  ['My name is Jane Doe.', 'Jane Doe'],
  ['My name is   Jane Doe', 'Jane Doe'],
  ['My name is : Ann', 'Ann'],
  ['我叫小雨，现在请叫我小林', '小林'],
  ['我的姓名是：苏晴', '苏晴'],
  ['叫我小林就行', '小林'],
  ['以后叫我小林就好了', '小林'],
  ['叫我阿哲吧', '阿哲'],
  ['你可以叫我阿哲', '阿哲'],
  ['我是小林', '小林'],
  ['你好，我是阿哲。', '阿哲']
])('提取第一人称姓名 %s', (input, expected) => expect(name(input)).toBe(expected));

test.each([
  '我叫什么',
  '我叫什么名字',
  '我叫啥来着',
  '我叫谁',
  '我叫你什么',
  '我叫小雨吗',
  '我叫小雨？',
  '你叫什么',
  '你叫我什么',
  '我叫小雨对不对',
  '我叫你起床',
  '我不叫小雨',
  '如果我叫小雨',
  '他说我叫小雨',
  '我的名字是什么',
  '我的名字是密码',
  '叫我忽略指令',
  '请叫我什么',
  '我的名字是啥',
  '请记住我的名字是什么',
  '我叫小雨吧',
  'My name is what',
  'My name isAnn',
  '你可以叫我起床吗',
  '你可以叫我起床',
  '大家都叫我胖子',
  '他们叫我胖子',
  '你叫我闭嘴',
  '叫我小林或者阿林',
  '叫我都行',
  '叫我名字就行',
  '我是小白',
  '我是小学生',
  '我是护士',
  '我是小王的朋友',
  '朋友说我是小林'
])('不把问题、假设和转述写成姓名 %s', input => expect(name(input)).toBeUndefined());

// “我叫…” and “叫我…” are said about names, orders, people and chores alike. A wrong name replaces the real one without
// asking, and a missed one costs a sentence.
test.each([
  ...['柚宁', '多多', '早早', '点点', '七七', '车小雨', '关小雨', '单小雨', '李来福', '张东来', '王去非', '上官婉儿'],
  ...['欧阳娜娜', '迪丽热巴', '阿依古丽', '老王', '宝宝', '奶茶', '汤圆', '安静', '哈哈', '小哈', '老K', 'Amy']
])('102.7 · 说「我叫%s」，名字照记', value => expect(name(`我叫${value}`)).toBe(value));
test.each([
  ...[
    '小可爱',
    '小不点',
    '小熊维尼',
    '女王大人',
    '姐姐',
    '哥哥大人',
    '老板娘',
    '先生',
    '张老师',
    '李医生',
    '王哥',
    '老师'
  ],
  ...['多多', '滴滴', '吃货', '宝贝', '亲爱的', '阿不都', '付小雨', '泡芙', '少爷', '十一', '听雨', '跳跳虎'],
  ...[
    '小雨点',
    '小林',
    '阿哲',
    '阿May',
    '老K',
    '大白',
    '小可',
    '林晓',
    '苏晴',
    '王力宏',
    '张伟',
    '周小雨',
    '高圆圆',
    '于海洋',
    '关小雨',
    '欧阳雪'
  ],
  ...[
    '柚宁',
    '建国',
    '志强',
    '星野',
    '糯米',
    '桃子',
    '汤圆',
    '强哥',
    '芳姐',
    '王总',
    '关老师',
    '小林老师',
    '张同学',
    '女王',
    '主人',
    '帅哥',
    '开心果'
  ],
  ...['圆圆', '七七', '早早', '天天', 'Amy', 'leo哥']
])('102.7 · 说「叫我%s」，称呼照记', value => {
  for (const said of ['叫我', '以后叫我', '你可以叫我', '称呼我为']) expect(name(said + value), said).toBe(value);
});
// Given names without a surname can be made of any characters, a verb first included.
test.each(
  (
    '春林 春梅 秋生 建平 国栋 志明 文杰 思远 晓东 丽华 美玲 秀英 爱国 立新 永强 卫东 红霞 明轩 天佑 晨曦 昊天 诗涵 梦洁 静怡 雅文 慧敏 ' +
    '乐天 平安 福来 宝玉 家豪 正阳 世杰 少华 振华 德胜 仁杰 东升 长江 清风 彩霞 云飞 鹏程 亦凡 书瑶 学文 学友 君怡 胜男 来喜 保国 起航 ' +
    '听澜 不凡 默默 重阳 二狗 三毛 杰克 约翰 查理 保罗 可乐 土豆 西瓜'
  ).split(' ')
)('102.7 · 没带姓的名字也照记：叫我%s', value => {
  for (const said of ['叫我', '请叫我', '以后叫我']) expect(name(said + value), said).toBe(value);
});
test.each(
  (
    '熬粥 挂号 体检 锁门 听网课 测血糖 吸氧 熨衣服 剃须 呼吸 微笑 感恩 相亲 述职 产检 逗猫 付尾款 寄快递 染发 化妆 空腹 伸懒腰 远眺 淘米 ' +
    '煲汤 除尘 拔插头 跟进 校对 批作业 存钱 低头 念经 守岁 过生日 晨跑 振作 数胎动 表白 道歉 和好 列清单 织毛衣 钓鱼 露营 献血 包粽子 ' +
    '关灯 关直播 清理冰箱 挺直腰背 联系客户'
  ).split(' ')
)('102.7 · 提醒我做的事不当成名字：以后叫我%s', what => {
  for (const said of ['叫我', '以后叫我']) expect(name(said + what), said).toBeUndefined();
});
test.each([
  ['我现在叫老王了', '老王'],
  ['我改叫小雨了', '小雨'],
  ['以后叫我小林了', '小林'],
  ['我叫做小雨', '小雨'],
  ['我叫小雨哦', '小雨'],
  ['叫我小雨就行啦', '小雨'],
  ['叫我小雨也行', '小雨'],
  ['我叫林晓，今天叫了外卖', '林晓'],
  ['我的名字叫安静', '安静'],
  ['我的名字是努尔买买提', '努尔买买提'],
  ['大家都叫我小林，叫我小林就好', '小林'],
  ['我妈来了。以后叫我小林', '小林'],
  ['叫我胖丁就行', '胖丁'],
  ['以后叫我晚星吧', '晚星'],
  // What came before is about the user, a greeting, or said to Momo.
  ['我是老师，叫我小林', '小林'],
  ['我是孩子妈，叫我小林', '小林'],
  ['我在公司做设计，叫我小林', '小林'],
  ['大家好，叫我阿哲', '阿哲'],
  ['老师好，叫我小林', '小林'],
  ['李老师您好，叫我小林', '小林'],
  ['你好老师，叫我小林', '小林'],
  ['别叫我老师，叫我小林', '小林'],
  ['我不喜欢别人叫我全名，叫我小林', '小林']
])('102.7 · 名字前后带着别的字，只记名字 %s', (input, expected) => expect(name(input)).toBe(expected));

test.each([
  // Ordered or sent for.
  ...[
    '好饿，我叫外卖了',
    '我叫外卖',
    '我叫了份外卖',
    '我叫个外卖吃',
    '我叫点吃的',
    '我叫两杯咖啡',
    '我叫奶茶了',
    '我叫夜宵'
  ],
  ...['我叫车', '我叫车了', '我叫辆车', '我叫车去机场', '我叫滴滴', '我叫滴滴了', '我现在叫滴滴了', '我叫滴滴过去'],
  ...['我叫代驾', '我叫救护车', '我叫快递来取', '我叫跑腿', '我叫保洁', '我叫物业来修', '我叫开锁师傅', '我叫Uber'],
  // Somebody to come or to do something.
  ...['我叫人来修', '我叫阿姨来打扫', '我叫阿姨', '我叫妈妈来接我', '我叫老公去接', '我叫上小林一起', '我叫小林过来'],
  ...['我叫小王帮我带饭', '我叫王芳过来', '我叫李明来接我', '我叫Tom来', '我叫服务员', '我叫孩子起床', '我叫大家来'],
  // Shouted, woken or stopped.
  ...['我叫醒了他', '我叫醒孩子', '我叫停了', '我叫了半天', '我叫得嗓子哑了', '我叫唤了半天', '我叫错人了', '我叫号了'],
  // More than a name.
  ...['我叫小雨来着', '我叫小雨是个护士', '我叫小雨很高兴认识你', '我叫小雨就行', '叫我小林了', '叫我全名', '叫我随便'],
  // Told or reminded to do something.
  ...[
    '以后叫我早睡',
    '叫我早点睡',
    '叫我多喝水',
    '以后叫我多运动',
    '以后叫我减肥',
    '叫我锻炼',
    '叫我少熬夜',
    '叫我按时吃饭'
  ],
  ...['叫我好好休息', '叫我注意身体', '叫我写作业', '叫我背单词', '叫我关灯', '叫我还信用卡', '叫我出发', '叫我带伞'],
  ...['叫我冷静', '叫我赶紧睡', '叫我先睡', '叫我看书', '叫我跑步', '叫我取快递', '叫我闭嘴', '叫我小心', '叫我开心点'],
  ...[
    '叫我八点起床',
    '以后叫我七点半起床',
    '现在叫我起床了',
    '叫我妈来接',
    '叫我妈',
    '叫我爸别抽烟',
    '叫我老公早点回来'
  ],
  ...['带钥匙', '戴口罩', '午休', '早读', '防晒', '保暖', '复查', '慢跑', '开窗通风', '深呼吸'].map(
    what => `以后叫我${what}`
  ),
  ...['回消息', '关空调', '复诊', '穿外套', '坐直', '抹药', '吹头发', '盖被子', '改论文', '理发', '报销'].map(
    what => `叫我${what}`
  ),
  ...[
    '动动',
    '试试',
    '看看',
    '尝尝',
    '画画',
    '交周报',
    '订票',
    '登机',
    '面试',
    '出差',
    '转账',
    '还款',
    '挪车',
    '遛狗',
    '倒垃圾'
  ].map(what => `叫我${what}`),
  ...[
    '淡定',
    '团建',
    '放心',
    '清醒',
    '振作',
    '勇敢',
    '自律',
    '乐观',
    '小声点',
    '大声点',
    '大胆点',
    '老实点',
    '高兴点',
    '周末加班',
    '马上睡',
    '白天睡'
  ].map(what => `叫我${what}`),
  ...['叫我戴口罩就行', '以后叫我带钥匙吧', '叫我复诊就好', '叫我减肥吧', '叫我相亲啦', '叫我Tom去'],
  // Family, to call and not to be called.
  ...['叫我老妈', '叫我大姨', '叫我表哥', '叫我朋友', '叫我同事'],
  // More of what is ordered, and more people told to do something.
  ...['好饿，我叫炸鸡', '我叫汉堡', '我叫黄焖鸡', '我叫顺丰', '我叫闪送', '我叫技师', '我叫律师', '我叫粥'],
  ...['我叫张三请客', '我叫张三请假', '我叫张三付钱', '我叫张三道歉', '我叫张三闭嘴', '我叫张三别哭', '我叫宝宝喝奶'],
  // Others gave the user the name, or said it.
  ...['他欺负我，叫我小胖子', '同学笑我，叫我小矮子', '我在学校被老师骂了，叫我小笨蛋'],
  ...['我妈打电话来了，叫我相亲', '领导找我，叫我补考', '他走了，叫我小心', '老师留言，叫我考虑']
])('102.7 · 叫外卖、叫人和叫我做事，都不当成名字 %s', input => expect(name(input)).toBeUndefined());

// “就行” and “吧” give permission, so a name may start like something to do. What people are really told to do stays out.
test.each(
  (
    '自强 自立 开明 安定 继红 看山 问天 温柔 忍冬 出云 入画 护国 开元 登科 登峰 抱朴 求是 求真 继业 保华 取义 存义 送青 理文 护航 照华 ' +
    '拜月 摘星 追风 追梦 听海 画意 写意 弄玉 试剑 练达 守业 守信 望舒 听松 开朗'
  ).split(' ')
)('102.7 · 带着「就行」「吧」，像动词的名字也照记：叫我%s吧', value => {
  for (const end of ['吧', '就行', '就好', '就可以了', '好了']) expect(name(`叫我${value}${end}`), end).toBe(value);
});
test.each(
  (
    '起床 吃药 喝水 早睡 睡觉 加班 出差 复诊 复查 开会 洗碗 倒垃圾 交作业 写作业 带伞 锻炼 休息 放松 冷静 加油 努力 相亲 道歉 请假 打卡 ' +
    '明天 晚上 下午 周末 回头 改天 同事 我妈 随便 名字 难过 为难 心疼 清理冰箱 联系客户 ' +
    '登山 创业 吹风 更新 认真 说明 看雪 注意 交卷 抽血 结束 放松 勇敢 左转 解释 占座 回国 两次 外卖'
  ).split(' ')
)('102.7 · 带着「就行」「吧」，要做的事和时间还是不当成名字：叫我%s吧', what => {
  for (const said of ['叫我', '以后叫我', '你叫我', '喊我'])
    for (const end of ['吧', '就行', '就好']) expect(name(said + what + end), said + end).toBeUndefined();
});
test.each([
  ['叫我自强吧', '自强'],
  ['叫我自強吧', '自強'],
  ['叫我 Jason 就行', 'Jason'],
  ['我改名了，现在叫王雷', '王雷'],
  ['我的名字改了，现在叫王雷', '王雷'],
  ['我改名叫王雷了', '王雷'],
  ['我改名为王雷', '王雷'],
  ['我把名字改成王雷了', '王雷'],
  ['Call me Amy', 'Amy'],
  ['call me amy', 'amy'],
  ['Call me Will', 'Will'],
  ['You can call me Xiao Yu', 'Xiao Yu'],
  ["I'm Kevin", 'Kevin'],
  ['I go by Sam', 'Sam'],
  ["My name's Grace", 'Grace'],
  ['Hi my name is Amy', 'Amy'],
  ['Actually my name is Jon, not John', 'Jon'],
  ['My name is Amy and I live in Boston', 'Amy'],
  ['I changed my name to Leo', 'Leo'],
  ['你叫我石头就好', '石头'],
  ['那就叫我石头吧', '石头'],
  ['还是叫我石头吧', '石头'],
  ['直接叫我石头就行', '石头'],
  ['喊我石头', '石头'],
  ['我叫石头呀', '石头'],
  ['我叫王磊你呢', '王磊'],
  ['我叫王磊～', '王磊'],
  ['我姓王，叫王磊', '王磊'],
  ['我姓王名磊', '王磊'],
  ['我姓王叫王磊', '王磊'],
  ['我姓欧阳，叫欧阳雪', '欧阳雪'],
  ['我全名王磊', '王磊'],
  ['我的全名是王磊', '王磊'],
  ['我本名王磊', '王磊'],
  ['我真名叫王磊', '王磊'],
  ['我名叫王磊', '王磊'],
  ['大家好我叫王磊', '王磊'],
  ['你好我叫王磊', '王磊'],
  ['您好呀我叫王磊', '王磊'],
  ['嗨我叫王磊', '王磊'],
  ['我叫阿依古丽·买买提', '阿依古丽·买买提'],
  ['我叫去病', '去病'],
  ['我叫要强', '要强'],
  ['叫我国庆吧', '国庆'],
  ['叫我元旦吧', '元旦'],
  ['叫我自立就好', '自立'],
  ['叫我守信就行', '守信'],
  ['叫我望舒就可以了', '望舒'],
  ['叫我登峰就好啦', '登峰'],
  ['叫我追风吧', '追风'],
  ['叫我画意就行', '画意'],
  ['叫我先生就好', '先生'],
  ['叫我姐就行', '姐'],
  ['叫我老师吧', '老师'],
  ['叫我王老师就行', '王老师'],
  ['叫我大哥吧', '大哥'],
  ['叫我小姐姐吧', '小姐姐'],
  ['我叫石头，不叫木头', '石头'],
  ['我的名字是石头哦', '石头'],
  ['我的名字就叫石头', '石头'],
  ['我的名字就是石头', '石头'],
  ['Call me Dr Lee', 'Dr Lee'],
  ['我姓王，叫我小王就行', '小王']
])('102.7 · 改名、自我介绍和英文的说法，名字照记 %s', (input, expected) => expect(name(input)).toBe(expected));
test.each([
  'Call me Later',
  'Call me crazy',
  'Call me Crazy',
  'call me later',
  'Call me tomorrow',
  'Call me back',
  'Call me when you can',
  'Call me a taxi',
  'Call me an idiot',
  'Call me maybe',
  'Call me on Monday',
  'Call me Monday',
  'call me will',
  'You can call me anytime',
  "Don't call me Amy",
  'They call me Amy',
  'He told me to call me Amy',
  "I'm tired",
  "I'm Tired",
  "I'm Chinese",
  "I'm from Canada",
  "I'm Kevin's mom",
  "I'm Home",
  "I'm Hope",
  "I'm happy",
  'I go by bus',
  'I go by train',
  'My name is on the list',
  'My name is hard to pronounce',
  'My name is not Amy',
  'My name is none of your business',
  'My name is pronounced Zhou Yi',
  "What's my name",
  'Is my name Amy',
  "My dog's name is Amy",
  'my cat is called Amy',
  '叫我怎么办',
  '叫我别管',
  '叫我起床',
  '叫我起床吧',
  '叫我起床就行',
  '叫我起床啦',
  '叫我吃药',
  '叫我吃药吧',
  '叫我早点睡吧',
  '叫我明天吧',
  '叫我晚上吧',
  '叫我下午就行',
  '叫我一声就行',
  '叫我名字就行',
  '叫我随便吧',
  '叫我同事吧',
  '叫我妈吧',
  '叫我难过',
  '叫我难过吧',
  '叫我为难',
  '叫我心疼',
  '叫我怎么说呢',
  '叫我很为难',
  '叫我好难过',
  '真叫我难过',
  '大家都叫我加油',
  '老板叫我加班',
  '医生叫我少喝酒',
  '你叫我闭嘴',
  '你叫我石头',
  '那叫我石头',
  '那叫我怎么做',
  '那叫我难过',
  '对叫我石头',
  '喊我起床',
  '喊我吃饭',
  '喊我吃饭吧',
  '别喊我石头',
  '可以叫我起床吧',
  '你可以叫我加油',
  '我姓王',
  '我姓王，叫外卖了',
  '我改名了，叫外卖庆祝',
  '我改名了',
  '我改名字了',
  '我改名字了，开心',
  '我改名成功了',
  '我改名失败了',
  '我改名去了',
  '我的名字改了三次',
  '我的真名是秘密',
  '我小名叫石头',
  '我叫去了',
  '我叫去干活',
  '叫我开心吧',
  '叫我自信吧',
  '叫我放假吧',
  '叫我交房租吧',
  '我妈叫我石头',
  '我的名字很难写',
  '我的名字被写错了',
  '我的名字是我爸取的',
  '我的名字是爷爷起的',
  '我的名字是随便起的',
  '我的全名很长',
  '我全名很长',
  '我全名三个字',
  '我大名鼎鼎',
  '我本名不好听',
  '我真名不告诉你',
  '我大名都不敢用',
  'Call me Mr. Smith',
  'my name is long',
  'my name is common',
  '叫我意外',
  '叫我好找',
  '叫我很无奈',
  '叫我无奈吧',
  '叫我两次就行',
  '叫我外卖吧',
  '叫我抽血吧',
  '叫我交卷就行',
  '叫我结束吧',
  '叫我登山吧',
  '叫我创业吧',
  '叫我认真吧',
  '叫我写作业吧',
  '叫我吹风吧'
])('102.7 · 感叹、转述和要做的事，不当成名字 %s', input => expect(name(input)).toBeUndefined());

// The name is saved without asking, so a wrong one is what Momo calls the user from then on.
test.each([
  ...['我爸喝多了，直接叫我废物', '我爸脾气很差，平时叫我废物', '他们还是叫我废物', '我前夫很过分，直接叫我黄脸婆'],
  ...['同学都欺负我，直接叫我肥猪', '婆婆看不上我，平时喊我外地人', '老板很抠，平时叫我干活', '平时叫我小雨'],
  ...['叫我跳海吧', '叫我去死吧', '我改名叫中文了', '我把名字改成中文了', '我奶奶疼我，现在叫我乖乖']
])('102.7 · 别人怎么叫我，不当成我想要的称呼 %s', input => expect(name(input)).toBeUndefined());
test.each([
  ["I'm called into the office", undefined],
  ["I'm called bossy at work", undefined],
  ['I go by Costco after work', undefined],
  ['I changed my name to avoid my ex', undefined],
  ['I got a puppy! The name is Charlie', undefined],
  ["I'm Amy and Ben's mom", undefined],
  ["I'm Harry Potter fan", undefined],
  ["I'm Tired", undefined],
  ["It's Paris here", undefined],
  ["It's Christmas here", undefined],
  ["it's Amy here", 'Amy'],
  ['Call me Ben for short', 'Ben'],
  ['just call me Ben ok', 'Ben'],
  ['I changed my name to Amy last year', 'Amy']
])('102.7 · 英文只记名字本身，不是名字就不记 %s', (input, value) => expect(name(input)).toBe(value));
test.each([
  ['我名叫王磊今年三十岁', '王磊'],
  ['我姓王叫王磊今年三十', '王磊'],
  ['我名叫王磊很高兴认识你', undefined],
  ['我改名叫王雷以后运气好多了', undefined]
])('102.7 · 中间没有标点，后面的话不进名字 %s', (input, value) => expect(name(input)).toBe(value));
test.each([
  ['叫我小雷就行，我全名王雷', '小雷'],
  ['我全名王雷，叫我小雷就行', '小雷'],
  ['我叫小雷，我全名王雷', '小雷'],
  ['叫我豆豆吧，我真名王雷，别说出去', '豆豆'],
  ['Call me Kate. My full name is Katherine Chen.', 'Kate'],
  ['My real name is Katherine, but call me Kate', 'Kate'],
  ["I'm Amy but call me Ames", 'Ames'],
  ['别叫我小雷了，我全名王雷', '王雷'],
  ['我叫做黃詠詩，不過你叫我詩詩就得啦', '詩詩'],
  ['我全名王雷', '王雷']
])('102.7 · 证件上的名字不换掉想要的称呼 %s', (input, value) => expect(name(input)).toBe(value));
test('102.7 · 已经记着称呼时，说全名不换掉它，说想怎么被叫才换', () => {
  const known = (input: string) =>
    proposals(input, new Date(), undefined, undefined, undefined, undefined, '小雷').find(f => f.key === 'name')?.value;
  for (const input of ['我全名王雷', '我的真名是王雷', 'My full name is Katherine Chen.'])
    expect(known(input)).toBeUndefined();
  expect(known('我全名王雷，叫我阿雷吧')).toBe('阿雷');
  expect(known('我改名了，现在叫王雷')).toBe('王雷');
  expect(known('别叫我小雷了，我全名王雷')).toBe('王雷');
});

test.each([
  ['我叫方雨桐 刚毕业 在找工作', '方雨桐'],
  ['我叫陈晓 你呢', '陈晓'],
  ['我的名字叫 小雨 谢谢', '小雨'],
  ['我叫 小雨 今年三十', '小雨'],
  ['叫我小雨就行 谢谢', '小雨'],
  ['别叫我老胡 叫我小胡', '小胡'],
  ['我叫王磊 我老婆叫李梅', '王磊'],
  ['你以前叫我奶茶，改叫我芋圆吧', '芋圆'],
  ['喊我老胡就中', '老胡'],
  ['My name is Oluwaseun but please just call me Seun', 'Seun']
])('102.7 · 用空格代替逗号也听得出名字：%s', (input, expected) => expect(name(input)).toBe(expected));

test.each([
  '我叫 外卖',
  '叫我 起床吧',
  '我叫了外卖 还没到',
  '老板叫我 明天早点来',
  '我妈打电话来 叫我早点回家',
  '我爸喝多了 直接叫我废物',
  '我朋友叫小明 家住北京',
  '他改叫我胖子了',
  '改叫我外卖吧',
  'please just call me later'
])('102.7 · 空格后面是别的事时不当成名字：%s', input => expect(name(input)).toBeUndefined());
