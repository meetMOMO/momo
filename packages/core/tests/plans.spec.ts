import { expect, test } from 'vitest';
import {
  amendAsked,
  amendReply,
  daysNamed,
  doneMarks,
  movedNote,
  noteInList,
  noteIsOver,
  noteLine,
  offAnswer,
  offQuestion,
  planChange,
  planOfNote,
  plansSaid,
  samePlan,
  saysOffAgain,
  speaksOf
} from '../dist/index.js';

// Tuesday 2027-01-12, 10:00 in Shanghai.
const at = new Date('2027-01-12T02:00:00Z');
const zone = 'Asia/Shanghai';
const plans = (input: string, when = at) => plansSaid(input, when, zone).map(({ proposal }) => proposal);

test.each([
  ['周五晚上跟老同学吃饭 他从外地过来', '2027-01-15', '跟老同学吃饭'],
  ['出版社周四要收插图终稿 还差两页', '2027-01-14', '出版社收插图终稿'],
  ['店里说周日全体大扫除 谁都跑不掉', '2027-01-17', '店里全体大扫除'],
  ['我堂哥23号办酒 喊我早点过去帮忙', '2027-01-23', '我堂哥办酒'],
  ['还有后天下午客栈退房 靠湖那间', '2027-01-14', '客栈退房'],
  ['女儿班里有个汇演 下周四晚上七点 我说好了去', '2027-01-21', '女儿班里汇演'],
  ['对了周四上午我要去配眼镜 镜片全花了', '2027-01-14', '去配眼镜'],
  ['累死了先躺了啊后天还得去彩排呢', '2027-01-14', '去彩排'],
  ['好吧 周五夜班', '2027-01-15', '夜班'],
  ['那周六中午我跟他去吃烤鸭 他周日走', '2027-01-16', '跟他去吃烤鸭'],
  ['那个驾校的说周日上午练车', '2027-01-17', '驾校练车'],
  ['情人节那天我想带她去海边 先记一下', '2027-02-14', '带她去海边'],
  ['下周五校友聚会三十来个人 我负责签到', '2027-01-22', '校友聚会'],
  ['约了周六下午三点拔火罐 哈哈', '2027-01-16', '拔火罐'],
  ['后天上午九点喊我一声 有个会', '2027-01-14', '开会'],
  ['我女儿说下周三出差让我去给她看两天孩子', '2027-01-20', '去给她看两天孩子'],
  ['导师让25号前交开题报告 帮我列个提纲', '2027-01-25', '导师让交开题报告']
])('106.8 · 顺口说的安排等用户确认：%s', (input, date, title) => {
  expect(plans(input)).toEqual([{ date, title }]);
});

test.each([
  // Somebody else's, and work that is being done today.
  '他下周四要去趟银行',
  '我堂弟下周三请假去考驾照',
  '隔壁组周五团建 我们组加班',
  '他们公司周五年会抽手机 羡慕',
  '今天要加班',
  '今天要贴两百多张标签',
  // Dreams, films, wishes, what is not settled yet, and words for somebody else.
  '昨晚梦到他把车都租好了 周六去草原',
  '那部剧里他们周六结婚 我哭死',
  '要是周日天气好就去放风筝',
  '好想周末去泡温泉',
  '周六去不去爬山呢',
  '周六或者周日去看展',
  '帮我写个请假条 就说周四家里来客人',
  // Over, usual, or only the weather.
  '周五那家店排队排了两小时',
  '我每个月15号还信用卡',
  '周四开始降温 记得加衣服',
  '昨天说好周四去看房 结果又黄了',
  // The 20th of the old calendar is another day.
  '我爸生日是农历20号',
  // Health stays out, and so does everything said by somebody in danger.
  '周四下午去医院做胃镜',
  '我不想活了 周六去海边',
  '周五去派出所做笔录',
  '周二去产检 顺路取个快递',
  '下周三去摘节育环 完了和闺蜜喝奶茶',
  '周六去还信用卡 欠了三万八',
  '周日跟前夫谈抚养费',
  '周日做弥撒 我妈让我去',
  '周日上午教堂礼拜 我姐拉我去',
  '我周日要去教堂',
  '周四下午去探监',
  // Told of somebody else, over, or never going to happen.
  '他喝完说 我叫陈默 我明天要去南极看企鹅',
  '群里有人说要去兰州开会 后天走',
  '有个大姐没买到 说下周二再来',
  '明天发工资的是隔壁那家',
  '周五我要登基了 你们都来',
  '去年这会儿我说周六去看海 结果没去成',
  '周三开会的时候他骂我',
  '周日看电影睡着了',
  '明天要去面试，不过取消了',
  '今晚叫我出门，结果放我鸽子',
  '今晚十一点催我放下手机',
  '我们领导下周二去外地开会，终于没人盯着我了',
  '他说周日来看我，我才不信呢',
  '客户说周三上门 我说行 结果他又变卦了'
])('106.4 106.8 · 别人的、没定的和不该记的，不当成安排：%s', input => {
  expect(plans(input)).toEqual([]);
});

test('106.8 · 去教堂拍照和喝喜酒照常提出', () => {
  expect(plans('我周六要去教堂拍照')).toHaveLength(1);
  expect(plans('周六去教堂参加婚礼')).toHaveLength(1);
});

test('106.8 · 标题里不留账号、证件号和电话', () => {
  for (const input of [
    '周四给房东转房租 账号 6217001234567890123',
    '周六下午约了师傅来修水管 13900001111',
    '周五上午去车管所 320102198813324321'
  ])
    for (const { title } of plans(input)) expect(title, input).not.toMatch(/\d{5}/);
  expect(plans('周六下午约了师傅来修水管 13900001111')).toHaveLength(1);
});

const saved = [
  { id: 'dinner', title: '跟老同学吃饭', date: '2027-01-14' },
  { id: 'hike', title: '和社团去爬山', date: '2027-01-17' },
  { id: 'class', title: '邻居拉我去上剑道课', date: '2027-01-16' },
  { id: 'visit', title: '过来住几天', date: '2027-02-01' }
];
const change = (input: string, recent?: string) => planChange(input, saved, at, zone, recent);

test.each([
  ['周四那顿挪周五吧 他加班', 'dinner', '2027-01-15'],
  ['明天有事 吃饭提前到今晚', 'dinner', '2027-01-12'],
  ['周日爬山我去不了了', 'hike', undefined],
  ['爬山不爬了 脚疼', 'hike', undefined],
  ['那个剑道取消了 老师没空', 'class', undefined],
  ['老同学把我鸽了', 'dinner', undefined],
  ['我妈2月1号不来了 嫌远', 'visit', undefined],
  ['老同学说周四晚上不行了 家里有事', 'dinner', undefined],
  // His train was cancelled, and he comes two days later.
  ['老同学说他那趟车取消了 改成周六到', 'dinner', '2027-01-16'],
  ['爬山去不成了 帮我写个说明给大家', 'hike', undefined],
  // Why it moved stands beside it, and a word of the title may be short.
  ['老同学没抢到座 改到周六了 那我这几天都有啥', 'dinner', '2027-01-16'],
  ['我妈说饭改到周六晚上了 她要值班', 'dinner', '2027-01-16'],
  ['老同学说 manager 周四出差 改到周六了', 'dinner', '2027-01-16']
])('106.9 · 改期和取消说得再短，也找得到是哪件：%s', (input, id, to) => {
  expect(change(input)).toEqual({ id, ...(to ? { to } : {}) });
});

test('106.9 · 刚说过的那件，不说名字也算；说的是别的，就不算', () => {
  expect(change('挪到下周五 还是老时间', 'class')).toEqual({ id: 'class', to: '2027-01-22' });
  expect(change('算了不去了', 'hike')).toEqual({ id: 'hike', recent: true });
  expect(change('拍照我发消息改了 改到下周三', 'class')).toBe('unclear');
  expect(change('算了不去了')).toBe('unclear');
  expect(change('不对 我又看了一眼短信 是周五', 'dinner')).toEqual({ id: 'dinner', to: '2027-01-15', slip: true });
  expect(change('我看错了 短信上写的是周五', 'dinner')).toEqual({ id: 'dinner', to: '2027-01-15', slip: true });
  expect(change('记岔了，周六。周五他要值班', 'dinner')).toEqual({ id: 'dinner', to: '2027-01-16', slip: true });
});

test('119.9 · 日子记错了，和改期分得开', () => {
  expect(change('爬山是周六不是周日 我记错了')).toEqual({ id: 'hike', to: '2027-01-16', slip: true });
  expect(change('我更正一下：爬山不是周日，是周六')).toEqual({ id: 'hike', to: '2027-01-16', slip: true });
  expect(change('爬山改到周六')).toEqual({ id: 'hike', to: '2027-01-16' });
  // Another plan of the same people.
  expect(change('老同学搬家是下周三 我说错了')).toBeUndefined();
  expect(change('老同学搬家是下周四 我上次讲的下周三不对', 'dinner')).toBeUndefined();
});

test.each([
  '老同学的雨伞不见了',
  '烤肉不吃了 太咸',
  '外卖取消了',
  '同事的饭局黄了',
  '饭局取消了',
  '爬山没取消',
  '爬山取消了吗',
  '爬山取消了没',
  '我今晚不行了 困死',
  '我怕爬山取消',
  '我同事说他不吃饭了 减肥',
  '要不爬山改到周六吧',
  '如果下雨 爬山就取消',
  '昨晚梦见爬山取消了',
  '帮我写一句 爬山取消了',
  '明天不下雨了',
  '我周六不加班了',
  '周四我同学不来上班了'
])('106.9 · 说的不是哪件安排，就什么都不动：%s', input => {
  const found = change(input);
  expect(found === 'unclear' ? undefined : found).toBeUndefined();
});

const own = [
  { id: 'pot', title: '跟小夏吃火锅', date: '2027-01-14' },
  { id: 'climb', title: '和老余爬山', date: '2027-01-16' },
  { id: 'film', title: '看电影', date: '2027-01-15' },
  { id: 'school', title: '开家长会', date: '2027-01-13' },
  { id: 'talk', title: '参加面试', date: '2027-01-18' }
];
test.each([
  '老余周六加班 来不了公司聚餐',
  '隔壁班家长会改到周五了',
  '老余他儿子的婚礼推到下周六了',
  '电影院周五有活动 改到周六了',
  '家长群里吵起来了 有人说周三不去了',
  '我弟的面试取消了',
  '我同事的面试改到周四了',
  '他面试被放鸽子了',
  '小林说他面试不去了',
  '我妈爬山不去了',
  '别的队爬山改到下周日了',
  '小夏的面试取消了',
  '同桌说他周五不看电影了 要写作业',
  '快递员说今天不来了',
  '那家店以后再也不来了',
  '小夏面试没过 改到周五再去',
  '小夏她老公没空 改到周五了',
  '公司招人的那场面试没人来 又鸽了',
  // It takes place all the same.
  '小夏来不了了，换成小王',
  '小夏不去了，我自己去',
  '小夏临时加班 来不了了，换成小王',
  // The end of a talk, and a day that is no plan.
  '明天再说吧，困了',
  '改天再说吧，先去洗澡了',
  '算了 这事算了 不想说了',
  '情人节不是周六，是下周三'
])('106.9 · 别人的安排、有人顶上和收尾的话，碰不到自己的安排：%s', input => {
  for (const { id } of own) {
    const found = planChange(input, own, at, zone, id);
    expect(found === 'unclear' ? undefined : found, id).toBeUndefined();
  }
});
// Who cannot come stands in the piece before.
const dinner = [{ id: 'team', title: '公司聚餐', date: '2027-01-16' }];
test.each([
  '老余周六加班 来不了公司聚餐',
  '小李感冒了 公司聚餐来不了',
  '我同事感冒了 去不了公司聚餐了',
  '小王家里有事 公司聚餐不去了'
])('106.9 · 前半句说的是别人，后半句来不了的就是那个人：%s', input => {
  expect(planChange(input, dinner, at, zone, 'team')).toBeUndefined();
});

test.each([
  '我妈病了 公司聚餐去不了了',
  '老板让我加班 公司聚餐去不了了',
  '小李感冒了 我也去不了公司聚餐了',
  '周六加班 去不了公司聚餐了'
])('106.9 · 因为别人去不成的是自己，照样拿掉：%s', input => {
  expect(planChange(input, dinner, at, zone, 'team')).toEqual({ id: 'team' });
});

test.each([
  ['小夏来不了了', 'pot', undefined],
  ['小夏感冒了 来不了了', 'pot', undefined],
  ['小夏把我鸽了', 'pot', undefined],
  ['小夏说高铁停运了 改成周六上午到', 'pot', '2027-01-16'],
  ['小夏说火锅吃不成了 她出差', 'pot', undefined],
  ['小夏不来了 她出差', 'pot', undefined],
  ['他们把面试改到周四了', 'talk', '2027-01-21'],
  ['家长会改到周五了', 'school', '2027-01-15'],
  ['爬山改天再说吧', 'climb', undefined],
  ['爬山的事算了', 'climb', undefined],
  ['爬山又改回下周日了', 'climb', '2027-01-24'],
  ['爬山挪回下周日', 'climb', '2027-01-24'],
  ['爬山变回下周日', 'climb', '2027-01-24'],
  ['爬山还是下周日', 'climb', '2027-01-24']
])('106.9 · 说的是自己那件，照样改：%s', (input, id, to) => {
  expect(planChange(input, own, at, zone)).toEqual({ id, ...(to ? { to } : {}) });
});

test('119.6 · 说的是别的考试，或者自己也拿不准，不当成日子记错了', () => {
  const interview = [{ id: 'one', title: '参加面试', date: '2027-01-16' }];
  for (const input of [
    '老师说考试不是周六，是周日',
    '小林说他记错了，聚会是周日',
    '面试好像不是周六，可能是周日',
    '我以为面试是周日'
  ])
    expect(planChange(input, interview, at, zone, 'one'), input).toBeUndefined();
  expect(planChange('面试不是周六，是周日', interview, at, zone)).toEqual({ id: 'one', to: '2027-01-17', slip: true });
});

test('106.8 · 再说一遍还是同一件', () => {
  const dinner = { title: '跟老同学吃饭', date: '2027-01-14' };
  expect(samePlan(dinner, { title: '跟老同学吃火锅', date: '2027-01-14' })).toBe(true);
  expect(samePlan(dinner, { title: '跟老同学吃饭', date: '2027-01-21' })).toBe(false);
  expect(samePlan(dinner, { title: '交房租', date: '2027-01-14' })).toBe(false);
});

test('106.10 · 让我记住的话里说的哪天，从写下的那天算起', () => {
  const written = new Date('2027-01-04T02:00:00Z');
  const note = '周三上午十点面试';
  expect(daysNamed(note, written, zone)).toEqual(['2027-01-06']);
  expect(noteIsOver(note, written, new Date('2027-01-06T02:00:00Z'), zone)).toBe(false);
  expect(noteIsOver(note, written, new Date('2027-01-07T02:00:00Z'), zone)).toBe(true);
  // What happened on a day, or goes on after it, is not over with it.
  expect(noteIsOver('备用钥匙周三放在抽屉里了', written, at, zone)).toBe(false);
  expect(noteIsOver('猫不吃鸡肉', written, at, zone)).toBe(false);
});

// One plan on each of these days, and what the message calls off is another thing on the same day.
const week = [
  { id: 'concert', title: '去听音乐会', date: '2027-01-16' },
  { id: 'dinner', title: '跟老周吃饭', date: '2027-01-14' },
  { id: 'hair', title: '剪头发', date: '2027-01-12' },
  { id: 'show', title: '陪我妈看展', date: '2027-01-17' }
];
test('119.11 · 别人来不了、每周都做的事今天偷懒、那天的另一件事取消，都不算记着的那件', () => {
  for (const input of [
    '小赵周六加班，来不了我家',
    '我表弟周六要值班，来不了了',
    '我邻居周六有事，不来我这儿了',
    '我同事说他周六不去了',
    '我闺蜜周日不去了',
    '老周周四不来上班了',
    '我一般周二去打球，今天懒得动',
    '平时周二都去游泳 今天不去了',
    '我每周六都去健身 这周六不去了',
    '今天不去跑步了 下雨',
    '周四的瑜伽课取消了',
    '周日的牙医取消了',
    '今天的晨跑就算了 起不来'
  ])
    expect(planChange(input, week, at, zone), input).toBeUndefined();
});

test('119.11 · 说出是哪件、跟谁，或者只说了那天，就知道要取消的是哪件', () => {
  for (const [input, id] of [
    ['音乐会不去了', 'concert'],
    ['音乐会我去不成了，奶奶摔了一跤', 'concert'],
    ['周六我不去了', 'concert'],
    ['周六不去了 我爸住院了', 'concert'],
    ['我跟老周那顿饭黄了', 'dinner'],
    ['老周周四来不了了', 'dinner'],
    ['今天头发不剪了', 'hair'],
    ['我妈周日去不了了 感冒', 'show']
  ] as const)
    expect(planChange(input, week, at, zone), input).toEqual({ id });
  // Only what was talked about just before says which one it is.
  expect(planChange('算了不去了', week, at, zone, 'dinner')).toEqual({ id: 'dinner', recent: true });
  // The title says that it is with somebody, and not with whom.
  const treat = [{ id: 'treat', title: '请他吃个饭', date: '2027-01-12' }];
  expect(planChange('小顾刚打电话 说今晚不行了 家里有人住院', treat, at, zone)).toEqual({ id: 'treat' });
  for (const input of ['电梯今晚不行了', '我手机今晚不行了 没电'])
    expect(planChange(input, treat, at, zone), input).toBeUndefined();
  expect(planChange('小顾刚打电话 说今晚不行了', week, at, zone)).toBeUndefined();
});

test('119.11 · 那句问跟在回应后面，也认得出是在问', () => {
  const plan = { title: '和社团去爬山', date: '2027-01-17' };
  for (const language of ['zh-CN', 'en'] as const)
    expect(amendAsked(`膝盖要紧，先歇着。${offQuestion(language, plan)}`), language).toBe('off');
  expect(offQuestion('zh-CN', plan)).toBe('要取消 2027-01-17（周日）的「和社团去爬山」吗？回「对」我就取消。');
  expect(offQuestion('en', plan)).toMatch(/^Should I cancel “和社团去爬山” on .*\? Say “yes” and I will cancel it\.$/);
  expect(amendAsked('奶奶要紧。')).toBeUndefined();
});

test('119.9 · 要不要取消，回答取消就是同意', () => {
  const plan = { title: '和社团去爬山', date: '2027-01-17' };
  for (const language of ['zh-CN', 'en'] as const) {
    expect(amendAsked(amendReply(language, { kind: 'off', ...plan }))).toBe('off');
    expect(amendAsked(amendReply(language, { kind: 'dropped', ...plan }))).toBeUndefined();
  }
  // What they asked to have remembered about it is over too, and every answer begins the way it is looked for later.
  const notes = ['周日和社团去爬山 带两瓶水'];
  const both = amendReply('zh-CN', { kind: 'dropped', ...plan, notes });
  expect(both).toBe(
    '取消了，2027-01-17（周日）的「和社团去爬山」不再算你的安排。你让我记住的「周日和社团去爬山 带两瓶水」也不再当成要做的事，想删掉就到「记忆与数据」。'
  );
  expect(amendReply('en', { kind: 'dropped', ...plan, notes })).toBe(
    'Cancelled: “和社团去爬山” on 2027-01-17 (Sun) no longer counts as a plan. The plan in what you asked me to remember, “周日和社团去爬山 带两瓶水”, no longer counts either. You can delete those words under “Memory & data”.'
  );
  for (const answer of [both, amendReply('en', { kind: 'dropped', ...plan })])
    expect(doneMarks.some(mark => answer.startsWith(mark))).toBe(true);
  for (const yes of ['对', '取消', '取消吧', '嗯 取消', 'yes']) expect(offAnswer(yes), yes).toBe('yes');
  for (const no of ['不用', '别取消', '先不取消', 'no']) expect(offAnswer(no), no).toBe('no');
  for (const other of ['取消什么', '你猜', '明天去看电影']) expect(offAnswer(other), other).toBeUndefined();
});

// Tuesday 2027-01-12. Each of these had a day, a title or a person that was not said.
test.each([
  // The exact day beside a holiday is the one that counts.
  ['情人节聚餐，定在十三号', '2027-02-13', '聚餐'],
  ['情人节去哈尔滨 票是十二号的', '2027-02-12', '哈尔滨'],
  ['情人节聚餐 改成十五号了', '2027-02-15', '聚餐'],
  ['我姐国庆回来，票买的是三十号', '2027-01-30', '我姐回来'],
  // Who comes stands in the title.
  ['我姐周五回来', '2027-01-15', '我姐回来'],
  ['我妈说周六过来住几天', '2027-01-16', '我妈过来住几天'],
  ['小满来北京了 她周六来找我', '2027-01-16', '小满来找我'],
  ['我朋友阿宁要来出差 她周六来找我', '2027-01-16', '我朋友阿宁来找我'],
  // What a sentence ends with is no part of it, and a place that ends like that is whole.
  ['周五去剪头发哈', '2027-01-15', '剪头发'],
  ['周六拍照嘛', '2027-01-16', '拍照'],
  ['周四下午面试嗯', '2027-01-14', '面试'],
  ['周五去酒吧', '2027-01-15', '去酒吧'],
  ['周五我先生来接我', '2027-01-15', '我先生来接我'],
  ['周六 team lunch', '2027-01-16', 'team lunch']
])('106.8 · 日子、标题和说的是谁都照原话：%s', (input, date, title) => {
  expect(plans(input)).toEqual([{ date, title }]);
});

test('106.8 · 「她」是谁，上一条消息里说了就写上', () => {
  const said = (before: string) =>
    plansSaid('她周六来找我', at, zone, [], [before]).map(({ proposal }) => proposal.title);
  expect(said('小满来北京了')).toEqual(['小满来找我']);
  expect(said('我小姑子放假了')).toEqual(['我小姑子来找我']);
  expect(said('今天好冷')).toEqual(['她来找我']);
});

test.each([
  // What is being done now, and what is done every day.
  '我先去洗头了，明天还要早起',
  '睡了，明早还得遛狗',
  '晚安 明早还要送娃上学',
  '不说了我去做饭了 明天还要上班',
  '明天要交周报 每周都得交',
  'going to bed, tomorrow I have to walk the dog',
  // The end of a sentence whose beginning is missing.
  '时间定下来了 周六',
  '周五全组留下来',
  '这周日程有变 我要去开会',
  '周五回来'
])('106.8 · 手上的事、每天的事和半句话不是安排：%s', input => {
  expect(plans(input)).toEqual([]);
});

test('106.8 · 帮别人做一次的事照样算', () => {
  expect(plans('周六去帮朋友喂猫')).toEqual([{ date: '2027-01-16', title: '帮朋友喂猫' }]);
});

test('106.4 · 跟病痛一起说的看医生不提，换个日子再说也不提', () => {
  const told = '牙疼得不行 周五去看牙医';
  const said = (input: string, ...before: string[]) => plansSaid(input, at, zone, [], before);
  expect(said(told)).toEqual([]);
  expect(said('不对 是周六去看牙医', told)).toEqual([]);
  expect(said('周六下午三点看牙', '好的', told)).toEqual([]);
  // Something else on that day is still heard, and so is a visit that nobody complained about.
  expect(said('周六跟老同学吃饭', told)).toHaveLength(1);
  expect(said('周五去看牙医')).toHaveLength(1);
});

test('106.11 · 记着的原话说的是不是这件安排，共一个词不算', () => {
  expect(speaksOf('周五下午三点家长会', '开家长会')).toBe(true);
  expect(speaksOf('周五带伞去公司', '公司年会')).toBe(false);
  expect(speaksOf('dentist on Friday', 'dentist')).toBe(true);
});

test('106.9 106.10 · 只记成了原话的安排，也能改期', () => {
  const written = new Date('2027-01-11T02:00:00Z');
  expect(planOfNote('周五下午三点家长会', written, at, zone)).toMatchObject({ date: '2027-01-15' });
  expect(movedNote('周五下午三点家长会', written, '2027-01-16', zone)).toBe('1月16日下午三点家长会');
  // The same day said twice goes as one.
  for (const text of ['周五15号保养', '15号（周五）保养', '周五十五号保养'])
    expect(movedNote(text, written, '2027-01-16', zone), text).toBe('1月16日保养');
  expect(movedNote('下周五二十二号车要年审', written, '2027-01-25', zone)).toBe('1月25日车要年审');
  expect(movedNote('周五15号楼开会', written, '2027-01-16', zone)).toBe('1月16日15号楼开会');
  // Nothing to move: no day, more than one, or over.
  expect(planOfNote('猫不吃鸡肉', written, at, zone)).toBeUndefined();
  expect(planOfNote('周五家长会，周六爬山', written, at, zone)).toBeUndefined();
  expect(planOfNote('周一家长会', new Date('2027-01-04T02:00:00Z'), at, zone)).toBeUndefined();
});

test('106.10 · 原话里的「明天」给模型时写明是哪天', () => {
  const note = { text: '明天下午交表', at };
  expect(noteLine('zh-CN', note, zone)).toContain('话里的「明天」是 2027-01-13。');
  expect(noteLine('en', { text: 'dentist tomorrow', at }, zone)).toContain('There “tomorrow” is 2027-01-13.');
  expect(noteLine('zh-CN', { text: '3月5号交表', at }, zone)).not.toContain('话里的');
  expect(noteInList('zh-CN', note, zone)).toBe('明天下午交表（2027-01-13）');
  expect(noteInList('zh-CN', { text: '猫不吃鸡肉', at }, zone)).toBe('猫不吃鸡肉');
  // What counts once the plan got another day is told instead.
  const moved = { ...note, now: [{ title: '交表', date: '2027-01-14' }] };
  expect(noteLine('zh-CN', moved, zone)).not.toContain('2027-01-13');
  // One of several plans in it.
  const one = { ...note, now: [{ title: '爬山', off: true as const }] };
  expect(noteLine('zh-CN', one, zone)).toContain('里面的「爬山」后来没有留下，不要当成还要去。');
  expect(noteLine('en', one, zone)).toContain('“爬山” in it is not kept any more.');
  expect(noteInList('zh-CN', moved, zone)).toBe('明天下午交表（后来有变）');
});

// What four strangers showed after that. The sentences here are others of the same kind.
test('106.8 · 请它叫一声，不把旁边的理由当成自己的安排；说了自己有事照常提', () => {
  for (const input of [
    '明早五点叫我一声 表弟要坐早班车',
    '周四六点半喊我一哈 店里有人来装货',
    '后天七点催我起床 邻居要搬家'
  ])
    expect(plans(input), input).toEqual([]);
  expect(plans('后天上午九点叫我一声 我要去配钥匙')).toMatchObject([{ date: '2027-01-14', title: '去配钥匙' }]);
  expect(plans('后天上午九点叫我一声 有个会')).toMatchObject([{ date: '2027-01-14', title: '开会' }]);
});

test('106.8 · 家里人自己要送货、装货，不是用户的安排；上门来的照常算', () => {
  for (const input of ['我姨说她十九号要装货', '我弟说他周五要送货 让我别等', '我叔周四他自己要修车'])
    expect(plans(input), input).toEqual([]);
  expect(plans('店里说周五来装柜子')).toMatchObject([{ date: '2027-01-15' }]);
});

test('106.8 · 标题里不带叹气和「一边……一边」', () => {
  expect(plans('唉一边是加班一边表妹周六要结婚了 喊我过去帮忙')).toMatchObject([{ title: '表妹结婚' }]);
  expect(plans('唉表妹周六要办婚礼了 喊我去帮忙')).toMatchObject([{ title: '表妹办婚礼' }]);
});

test('106.8 · 说了哪天去、哪天回，算去的那天', () => {
  const december = new Date('2026-12-20T02:00:00Z');
  expect(plans('元旦去海边 二号动身 五号回 就在厦门', december)).toMatchObject([{ date: '2027-01-02' }]);
  expect(plans('圣诞去爬山 二十四号走 二十七号回', december)).toMatchObject([{ date: '2026-12-24' }]);
  expect(plans('元旦去看海 三号启程', december)).toMatchObject([{ date: '2027-01-03' }]);
});

test('106.8 · 「圣诞树」是东西，不是哪一天', () => {
  const december = new Date('2026-12-20T02:00:00Z');
  for (const input of ['表妹喊我去江边看圣诞树', '表妹叫我去店里挑圣诞帽'])
    expect(plans(input, december), input).toEqual([]);
  expect(plans('圣诞节去看灯会', december)).toMatchObject([{ date: '2026-12-25' }]);
});

test('106.8 · 「克」当「去」说，也听得出是安排', () => {
  expect(plans('后天克县城配眼镜')).toMatchObject([{ date: '2027-01-14' }]);
  expect(plans('今天要克镇上买床单')).toMatchObject([{ date: '2027-01-12' }]);
  expect(plans('今天要克服困难')).toEqual([]);
});

const agreed = [
  { id: 'fit', title: '体检', date: '2027-01-15' },
  { id: 'lamp', title: '师傅来修灯', date: '2027-01-14' },
  { id: 'meal', title: '跟老周吃饭', date: '2027-01-12' }
];
const agreedChange = (input: string, recent?: string) => planChange(input, agreed, at, zone, recent);

test('106.9 · 只说了几号、不等那天了、来不了又说了新日子，都算改期，不问要不要取消', () => {
  expect(agreedChange('体检改十八了')).toEqual({ id: 'fit', to: '2027-01-18' });
  expect(agreedChange('体检挪到二十一了 那天人少')).toEqual({ id: 'fit', to: '2027-01-21' });
  expect(agreedChange('不等周五了 后天就去')).toMatchObject({ id: 'fit', to: '2027-01-14' });
  expect(agreedChange('师傅说周四来不了 家里有事 改到周六')).toEqual({ id: 'lamp', to: '2027-01-16' });
  // No plan is named, or the number is no day.
  expect(agreedChange('密码改十八了')).toBeUndefined();
  expect(agreedChange('不等他了 后天再说')).toBeUndefined();
  // Two plans on one day, and the one they spoke of last is not the one that moves.
  const two = [...agreed, { id: 'post', title: '去寄包裹', date: '2027-01-14' }];
  expect(planChange('师傅说周四来不了 家里有事 改到周六 我周六还得加班', two, at, zone, 'post')).toEqual({
    id: 'lamp',
    to: '2027-01-16'
  });
});

test('119.11 · 每周都有的那件今天不去，不拿当天别的安排来问', () => {
  const today = [{ id: 'shop', title: '跟老周去逛灯具城', date: '2027-01-12' }];
  const off = (input: string) => planChange(input, today, at, zone);
  // 老周 is why, and nothing with him is off.
  expect(off('木工课每周二都有 我今天去不了要帮老周搬沙发')).toBeUndefined();
  expect(off('老周今天去不了 灯具城下回吧')).toMatchObject({ id: 'shop' });
  // With two plans on that day nobody asks which of them, either.
  const both = [...today, { id: 'fix', title: '师傅来修灯', date: '2027-01-12' }];
  expect(planChange('合唱一般是周二练 我今天不去了 外头下冰雹', both, at, zone)).toBeUndefined();
  expect(planChange('我平时早起的 今天起不来了', both, at, zone)).toBeUndefined();
  const trip = [{ id: 'trip', title: '克县城配眼镜', date: '2027-01-12' }];
  expect(planChange('合唱一般是周二练 我今天不克了 外头下冰雹', trip, at, zone)).toBeUndefined();
});

test('119.11 · 「晚上那顿饭取消了」说的是今天', () => {
  expect(agreedChange('晚上那顿饭取消了')).toMatchObject({ id: 'meal' });
  const later = agreed.map(plan => (plan.id === 'meal' ? { ...plan, date: '2027-01-16' } : plan));
  expect(planChange('晚上那顿饭取消了', later, at, zone)).not.toMatchObject({ id: 'meal' });
});

test('119.12 · 问过要不要取消、没有回答，再说一遍不去了，听得出来', () => {
  for (const input of [
    '早就说了他不来了',
    '我昨天就跟你说了不去了',
    '…人家来不了',
    '那个取消了 我讲过的',
    '不是说了不去了嘛',
    "i told you it's off",
    "she's not coming"
  ])
    expect(saysOffAgain(input), input).toBe(true);
  for (const input of [
    '快递来不了',
    '他不去上班',
    '票取消了',
    '叶子黄了一大片',
    '我来不及了',
    '不去想它了',
    'it is off the table now'
  ])
    expect(saysOffAgain(input), input).toBe(false);
});
