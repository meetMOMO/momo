import { expect, test } from 'vitest';
import { corrections, proposals } from '../dist/index.js';

// A city is saved without asking and turns the one on record into a former address. 杭州 is on record. `null` ends it
// without a new one, and `undefined` leaves it alone.
const at = new Date('2026-12-31T04:00:00Z');
const city = (input: string, known: string | null = '杭州') =>
  proposals(input, at, null, undefined, known).find(f => f.key === 'city')?.value;

test.each(
  (
    '杭州 大理 乐山 黄山 延边 金边 河内 德里 新德里 卡尔加里 海口 驻马店 瓦房店 名古屋 大同 来宾 太原 公主岭 芝加哥 不来梅 ' +
    '巴塞罗那 图们 河间 函馆 本溪 昆山 义乌 敦煌 香港 澳门 台北 高雄 纽约 悉尼 四日市 胡志明市 朝阳市 吉林市 燕郊'
  ).split(' ')
)('102.7 · 说「我住在%s」，城市照记', value => {
  for (const said of [`我住在${value}`, `我搬到${value}了`, `我最近搬到${value}啦`, `我现在住在${value}啊`])
    expect(city(said), said).toBe(value);
});
test.each([
  ...[
    ['北京市朝阳区', '北京'],
    ['浙江省杭州市西湖区', '杭州'],
    ['天津和平区', '天津'],
    ['大连中山区', '大连'],
    ['杭州市区', '杭州'],
    ['香港中环', '香港'],
    ['北京五环外', '北京'],
    ['杭州郊外', '杭州'],
    ['江苏昆山', '昆山'],
    ['苏州昆山', '苏州'],
    ['台州天台', '台州'],
    ['北海道函馆', '函馆'],
    ['吉林长春', '长春'],
    ['美国纽约', '纽约']
  ],
  // The same city, written in another way.
  ...[
    ['臺北', '台北'],
    ['廣州', '广州'],
    ['瀋陽', '沈阳'],
    ['三藩市', '旧金山'],
    ['雪梨', '悉尼'],
    ['上 海', '上海']
  ]
])('102.7 · 说「我住在%s」，记成「%s」', (place, value) => {
  for (const said of [`我住在${place}`, `我搬到${place}了`]) expect(city(said, null), said).toBe(value);
});

const remarks = (
  '嘛 而已 不是杭州 比较冷 真舒服 挺热闹 好多年 快三年 已经三年 特别潮 房租贵 空气差 交通堵 真的累 好无聊 很方便 离家远 ' +
  '压力大 节奏快 一个人 有点闷 可开心了 天天下雨 夏天热 冬天冷 人太多 没朋友 不容易 习惯了 感觉累 太热啦 没暖气 想回家 觉得闷 ' +
  '工作忙 好孤独 还不错 也挺好 没亲戚 四五年 十来年 二十年 多年 半年多 快一年'
).split(' ');
test('102.7 · 城市后面跟着别的话，只记城市本身，或者不记', () => {
  const kept = remarks.filter(remark => {
    const values = ['北京', '上海', '成都', '苏州', '武汉'].map(place => [place, city(`我住在${place}${remark}`)]);
    for (const [place, value] of values) expect([place, undefined], remark).toContain(value);
    return values.every(([place, value]) => value === place);
  });
  expect(kept.length).toBeGreaterThanOrEqual(40);
});

test.each(
  // What kind of building or room, and what kind of area.
  (
    '出租屋 出租房 合租房 老房子 单间 别墅 平房 地下室 顶层 三室一厅 四合院 城中村 老破小 民宿 青旅 寝室 员工宿舍 工地 养老院 车里 厂里 ' +
    '主卧 客厅 床上 老宅 祖宅 大宅 房间 车间 宾馆 电子厂 休养所 仓库 高铁站 天台 天台上 楼顶天台 老城区 开发区 高新区 大学城 园区 县城 小县城 ' +
    '小镇 镇上 村里 山里 山上 岛上 郊外 大城市 小城市 一线城市 省会 乡镇 北方 东边 城南 国内 草原上 古镇 古城 城镇 小城 山沟 本市 邻市 东郊 郊县 ' +
    // Next to what, and with whom.
    '江边 河边 路边 地铁口 五环外 校外 不远处 新的地方 远一点的地方 爸妈身边 父母那 我妈那 哥们那 男朋友那 你心里 奶奶家 火星 ' +
    // Something that is called after a city, or only near one.
    '南京路 南京西路 北京路附近 昆明湖边 苏州河边 三亚湾 中山公园旁边 永康路 龙泉驿 新北区 北海道 华盛顿州 纽约州 南京饭店 重庆火锅店楼上 兰州拉面楼上 ' +
    '南京银行楼上 威尼斯水城 北京大学 天津大厦 上海附近 上海人家 来宾酒店 安宁的小区 日照很好的房间 ' +
    // Two places, a visit, and a time that is over.
    '杭州和上海 北京上海 南京还是杭州 上海朋友家 杭州养病 杭州看病 南京三天了 南京的时候 南京那年 南京以前 ' +
    // Places that are no city. Some name one as well as something else.
    '江北 东城 鼓楼 乌镇 同里 马耳他 北达科他 大厂 外高桥 朝阳 吉林 海南 吉林省'
  ).split(' ')
)('102.7 · 说「我住在%s」，不当成城市', value => {
  expect(city(`我住在${value}`, null), value).toBeUndefined();
  // A move there does not bring a city either.
  expect(city(`我搬到${value}了`, null) ?? undefined).toBeUndefined();
});
test.each(['我搬来不久', '我搬来很久了', '我搬来半年了', '我搬来找工作', '我搬来上班', '我搬去养老了', '我住在哪啊'])(
  '102.7 · 搬来多久、来做什么，不当成城市 %s',
  input => expect(city(input)).toBeUndefined()
);
test('102.7 · 没有记过城市时，「我家在」后面是地点也不记', () => {
  const home = (input: string) => proposals(input, at).map(f => f.value);
  for (const input of ['我家在江边', '我家在镇上', '我家在山里', '我家在城中村', '我家在南京路'])
    expect(home(input), input).toEqual([]);
  expect(home('我家在成都啊')).toEqual(['成都']);
});

test.each([
  ...['我搬到南京了', '我搬去南京啦', '我搬来南京了', '我搬回南京了', '我搬往南京了', '我搬南京了', '我搬到了南京'],
  ...['我上周搬到南京了', '我上个月搬去南京了', '我去年搬到南京了', '最近我搬到南京了', '我刚搬到南京，有点不习惯'],
  ...['我终于搬到南京了！', '我已经搬到南京了', '我又搬回南京了', '我搬到南京三天了', '我是上个月搬到南京的'],
  ...['我从杭州搬到南京了', '我们全家搬到南京了', '我和老婆搬到南京了', '我搬到南京工作了', '我搬到南京定居了'],
  ...['我搬家了，现在住南京', '我搬家了！现在住在南京', '我换城市了，现在在南京', '我离开杭州了，现在在南京'],
  ...[
    '我不住在杭州了，现在住南京',
    '我不在杭州了，来南京了',
    '我从杭州搬走了，现在在南京',
    '我搬到上海，后来又搬到南京了'
  ],
  ...[
    '我现居南京',
    '我定居南京了',
    '我移居南京了',
    '我在南京定居了',
    '我在南京安家了',
    '我回南京住了',
    '我来南京定居了'
  ],
  ...['我現在住在南京', '我搬到南京了，老婆还住在杭州', '我住在南京，在上海上班'],
  ...['I live in Nanjing now.', 'I moved to Nanjing last week', "I've just moved from Hangzhou to Nanjing"],
  ...[
    "I don't live in Hangzhou anymore, I moved to Nanjing.",
    'I’m living in Nanjing with two cats',
    'We moved to Nanjing'
  ]
])('102.7 · 说自己搬了家，现居地换成新的城市 %s', input => expect(city(input)).toBe('南京'));
test.each([
  ...['我不住在杭州了', '我不住杭州了', '我搬离杭州了', '我从杭州搬走了', 'I no longer live in Hangzhou.'],
  ...[
    '我搬到国外了',
    '我搬回老家了',
    '我搬到另一个城市了',
    '我搬到浙江了',
    '我搬到加拿大了',
    '我搬到安吉县了',
    'I moved to Canada'
  ]
])('102.7 · 搬走了，新的地方说不清，旧的城市不再当成现居地 %s', input => {
  expect(city(input)).toBeNull();
  // Without a city on record there is nothing to end.
  expect(city(input, null)).toBeUndefined();
});
test.each([
  // Not yet, or not for certain.
  ...[
    '我下个月搬到南京',
    '我要搬到南京了',
    '我快搬到南京了',
    '我明天搬到南京',
    '我准备搬到南京',
    '我可能搬到南京',
    '我想去南京定居'
  ],
  ...[
    '我搬到南京吗',
    '我搬到南京好不好',
    '我搬到南京就好了',
    '我搬到南京吧',
    '我搬去南京不太现实',
    '如果我搬到南京了',
    '我以为我搬到南京了'
  ],
  ...['我没搬到南京', '我不想搬到南京', '我差点搬到南京了', '我搬到南京了，开玩笑的'],
  // Somebody or something else.
  ...[
    '我弟搬到南京了',
    '我妈搬到南京了',
    '我公司搬到南京了',
    '朋友搬到南京了',
    '他说我搬到南京了',
    '我弟搬家了，现在住南京'
  ],
  ...['我搬家了，在南京找的搬家公司', '我老家在南京', '我是南京人'],
  // A visit, and what was before.
  ...[
    '我在南京',
    '我人在南京',
    '我回南京了',
    '我到南京了',
    '我在南京出差',
    '我去南京住了三天',
    '我在南京住院',
    '我搬到南京出差了'
  ],
  ...[
    '我离开杭州了',
    '我离开杭州了，来南京出差',
    '我以前住在南京',
    '我小时候住南京',
    '我住过南京',
    '我在南京住过三年',
    '我搬到南京前住在杭州'
  ],
  // Within the city, or without a word about where.
  ...['我搬家了', '我搬家了，新家很大', '我搬到出租屋了', '我搬到二楼了', '我搬到朝阳区了', '我不住在南京了'],
  ...[
    'I want to live in Nanjing',
    'I used to live in Nanjing',
    'My brother lives in Nanjing',
    'I am moving to Nanjing next month'
  ],
  ...[
    'I moved to Nanjing for a week',
    'I moved to tears',
    'I live in a small town',
    'If I live in Nanjing',
    'I live in Paris and London'
  ]
])('102.7 · 没有搬、还没搬、说的是别人或者只是去一趟，现居地不变 %s', input => {
  expect(city(input)).toBeUndefined();
});

test('105.4 · 更正和补记日期时，地点也不当成城市，原来记错的还能改对', () => {
  const read = (input: string) => corrections(input, at, 'Asia/Shanghai');
  for (const input of [
    '我昨天搬到出租屋了',
    '我昨天搬到南京路了',
    '我昨天搬到南京了，今天又搬回杭州了',
    '我其实是12月3日搬到公司宿舍的',
    '我不是住在杭州，是住在出租屋',
    '说错了，不是杭州，是城中村',
    '说错了，不是杭州，是乌镇',
    '说错了，是江边不是杭州'
  ])
    expect(read(input), input).toEqual([]);
  for (const input of ['说错了，不是杭州，是浦东', '说错了，是浦东不是杭州'])
    expect(read(input), input).toEqual([{ kind: 'value', wrong: '杭州', value: '上海' }]);
  expect(read('说错了，不是杭州，是燕郊')).toEqual([{ kind: 'value', wrong: '杭州', value: '燕郊' }]);
  expect(read('我昨天搬到燕郊了')).toMatchObject([{ kind: 'dated', value: '燕郊', date: '2026-12-30' }]);
  for (const input of ['我昨天搬到南京啦', '昨天我搬到南京了', '我昨天从杭州搬到南京了', '我昨天搬到南京了，好累']) {
    expect(read(input), input).toEqual([{ kind: 'dated', value: '南京', date: '2026-12-30', declaration: true }]);
    // The day is known, so the move does not count from the message.
    expect(proposals(input, at), input).toEqual([]);
  }
  expect(read('说错了，不是出租屋，是杭州')).toEqual([{ kind: 'value', wrong: '出租屋', value: '杭州' }]);
});

// A former address that is saved as the current one turns the real one into the past.
test.each([
  // Left the office, the house or the city for a day. Where the trip goes is no new home.
  ...['我离开公司了，去上海', '我不在公司了，在上海见客户', '我离开家了，到上海了', '我刚离开酒店，去上海'],
  ...['我离开杭州了，去南京参加婚礼', '我离开杭州了，到南京了，明天回', '我离开杭州了，去南京了，周一回来'],
  // A remark about how to get somewhere from the new home.
  ...['我搬家了，到上海坐高铁二十分钟', '我搬家了，去上海更近了', '我搬家了，去南京方便多了', '我搬走了，去上海更方便'],
  ...['我搬家了，去上海看展方便了', '我搬家了，到南京办手续'],
  // It was so then, and it is over.
  ...['我去年住在北京', '去年我住在北京', '我去年一直住在北京', '我上个月还住在南京', '我年初住在北京'],
  ...['我去年住在上海，今年回来了', '我去年搬到北京，今年又回杭州了', '我去年搬到北京了，年底又回来了'],
  ...['我搬到北京三个月就搬回来了', '我搬到北京半年就回来了', '我搬到北京了，没多久就回来了'],
  ...['我住在苏州那几年过得很开心', '我住在苏州那段时间很开心', '我住在苏州那三年很开心'],
  // A stay with an end.
  ...['我在三亚住一个月就回去', '我在北京住两个月就回来', '我在北京住了一个月了，项目结束就回去'],
  ...['我住在大理民宿里发呆', '我搬到南京了，出差来的']
])('102.7 · 只是去一趟、以前住过或者住一阵就回，现居地不变 %s', input => expect(city(input)).toBeUndefined());
test.each([
  ['我住在上海，去年住在苏州', '上海'],
  ['我上个月住南京，现在住上海', '上海'],
  ['我从去年开始住在北京', '北京'],
  ['我去年搬到北京了', '北京'],
  ['我在北京住了三年了', '北京'],
  ['我搬家了，去南京了', '南京'],
  ['我不在杭州了，现在在南京工作', '南京'],
  ['我离开杭州了，去南京定居了', '南京'],
  ['我搬到南京了，现在回家很方便', '南京'],
  ['我搬到南京了，又回去上班了', '南京'],
  ['我住在南京，今年回老家过年', '南京'],
  ['我搬到南京了，现在想回杭州', '南京'],
  ['我最近搬家，搬到南京了', '南京'],
  ['我搬家到南京了', '南京']
])('102.7 · 和上面只差几个字，说的是现在住在哪 %s', (input, value) => expect(city(input)).toBe(value));

test.each([
  ...['浦东', '浦东新区', '陆家嘴', '闵行区'].map(place => [place, '上海']),
  ...['海淀', '西城区', '中关村', '望京'].map(place => [place, '北京']),
  ...[
    ['拱墅', '杭州'],
    ['九龙', '香港'],
    ['新界', '香港'],
    ['天河区', '广州'],
    ['武昌', '武汉'],
    ['沙坪坝', '重庆'],
    ['杭州萧山', '杭州']
  ]
])('102.7 · 说「我住在%s」，记成它所在的「%s」', (place, value) => {
  for (const said of [`我住在${place}`, `我搬到${place}了`]) expect(city(said, '南京'), said).toBe(value);
});
test.each(['浦东机场附近', '九龙湖', '海淀黄庄', '静安寺', '武昌火车站旁边', '天河机场附近', '朝阳区', '鼓楼区'])(
  '102.7 · 「%s」不是名单上的那个区，现居地不变',
  place => {
    for (const said of [`我住在${place}`, `我搬到${place}了`]) expect(city(said), said).toBeUndefined();
  }
);
test.each([
  ...['我搬到乌镇了', '我搬到阳朔了', '我搬到安吉了', '我从杭州搬到婺源了', '我不住杭州了，搬到安吉了'],
  ...['I moved to Texas last month', 'I moved to Santa Fe from Hangzhou', 'I moved from Hangzhou to Boulder last month']
])('102.7 · 搬到名单上没有的地方，旧的城市不再当成现居地 %s', input => {
  expect(city(input)).toBeNull();
  expect(city(input, null)).toBeUndefined();
});
test.each([
  ...(
    '前排 后排 阳台 书房 隔壁桌 新工位 新公司 公司附近 城东 市中心 郊区 爸妈家 女友家 手软 腰疼 半夜 凌晨 天黑 吐血 崩溃 怀疑人生 精疲力尽 ' +
    '现在 最后 一半 微信 抖音 新群 这里 别处 高处 单身公寓 合租 三环 集装箱 帐篷 教堂 便宜点的 南山 朝阳 沙发 角落 工位 座位 散架 生气 春节 云端 桌面'
  )
    .split(' ')
    .map(place => `我搬到${place}了`),
  ...[
    'I moved to Linux',
    'I moved to Google',
    '我搬到乌镇玩了',
    'I moved to Marketing',
    'I moved to Plan B',
    'I moved to the suburbs',
    'I moved to Mondays'
  ]
])('102.7 · 搬到的是一间屋、一段时间或者别的东西，现居地不变 %s', input => expect(city(input)).toBeUndefined());

test.each([
  ['坐标杭州', '杭州'],
  ['我们一家三口都住在洛阳', '洛阳'],
  ['我老公跟我住在洛阳', '洛阳'],
  ['刚搬到南京，什么都不熟', '南京'],
  ['终于搬到南京了', '南京'],
  ['人也搬到南京了', '南京'],
  ['搬家了，现在住南京', '南京'],
  ['我毕业以后就搬到北京了', '北京'],
  ['我住喺九龍', '香港'],
  ['我搬咗去台北', '台北'],
  ['I live in Paris and the rent is high', '巴黎'],
  ["I've been living in Paris for six years", '巴黎'],
  ['I moved to London from Paris', '伦敦'],
  ['I moved to Brooklyn', '纽约']
])('102.7 · 换个说法讲自己住在哪，也记得住 %s', (input, value) => expect(city(input, null)).toBe(value));
test.each([
  ...['我女儿毕业以后就搬到北京了', '我毕业以后搬到北京', '毕业以后我想搬到北京', '我弟换工作了，刚搬到南京'],
  ...['公司说要搬，刚搬到南京', '刚搬到南京的同事很好', '我老公住在洛阳', '坐标在哪', '我喺香港返工'],
  ...['been living in hell', 'I moved to Boston and then back to NYC', 'I live in Paris and London']
])('102.7 · 说的是别人、打算或者两个地方，不记 %s', input => expect(city(input, null)).toBeUndefined());

test.each([
  ['我住温州 开了个小鞋厂', '温州'],
  ['我搬家了 现在住南京', '南京'],
  ['我朋友搬到北京 我还在上海住', '上海'],
  ['上个星期才搬到徐州', '徐州'],
  ['搬家啦！新家在嘉兴', '嘉兴']
])('102.7 · 用空格代替逗号，或者先说搬了家，也听得出现在住哪：%s', (input, expected) =>
  expect(city(input)).toBe(expected)
);
test('102.7 · 「家住石家庄」在没有记过城市时记下，说别人的不记', () => {
  expect(city('家住石家庄，今天雾霾很重', null)).toBe('石家庄');
  expect(city('家住石家庄，今天雾霾很重')).toBeUndefined();
  expect(city('我同学小明，家住石家庄', null)).toBeUndefined();
  expect(city('家住农村', null)).toBeUndefined();
});
test.each([
  '他才搬到徐州',
  '才搬到徐州就后悔了',
  '明天去上海 住三天',
  '我在上海 出差',
  '我想搬到南京 还没定',
  '新家在嘉兴，下个月搬',
  '搬家啦！新家在五楼',
  '听说你搬家啦，新家在嘉兴'
])('102.7 · 空格后面是别的事时不换掉现居地：%s', input => expect(city(input)).toBeUndefined());
