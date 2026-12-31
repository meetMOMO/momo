import { expect, test } from 'vitest';
import { corrections, proposals } from '../dist/index.js';

// A city is saved without asking and turns the one on record into a former address.
const at = new Date('2026-12-31T04:00:00Z');
const city = (input: string) => proposals(input, at, null, undefined, '杭州').find(f => f.key === 'city')?.value;

test.each([
  ...[
    '杭州',
    '大理',
    '乐山',
    '黄山',
    '江北',
    '东城',
    '西城区',
    '房山区',
    '浦东新区',
    '香港中环',
    '天津和平区',
    '北京五环外'
  ],
  ...[
    '延边',
    '定边',
    '金边',
    '河内',
    '德里',
    '新德里',
    '卡尔加里',
    '同里',
    '汶上',
    '海口',
    '驻马店',
    '瓦房店',
    '名古屋'
  ],
  ...[
    '拱墅',
    '鼓楼',
    '大同',
    '来宾',
    '太原',
    '公主岭',
    '中关村',
    '乌镇',
    '城关镇',
    '芝加哥',
    '马耳他',
    '不来梅',
    '巴塞罗那'
  ],
  // These share a character with a building, a suburb or somebody.
  ...[
    '图们',
    '河间',
    '河北河间',
    '沧州河间',
    '函馆',
    '北海道函馆',
    '天台县',
    '台州天台',
    '燕郊',
    '燕郊镇',
    '三河燕郊',
    '北京燕郊'
  ],
  ...[
    '峨边',
    '盐边',
    '马边',
    '北达科他',
    '新疆和田县',
    '大厂',
    '石排',
    '大馆',
    '山阴',
    '古田',
    '外高桥',
    '本溪',
    '城固',
    '新宅镇'
  ]
])('102.7 · 说「我住在%s」，城市照记', value => {
  for (const said of [`我住在${value}`, `我搬到${value}了`, `我最近搬到${value}啦`, `我现在住在${value}啊`])
    expect(city(said), said).toBe(value);
});

test.each([
  // What kind of building or room.
  ...[
    '出租屋',
    '出租房',
    '合租房',
    '杭州出租屋',
    '老房子',
    '单间',
    '别墅',
    '平房',
    '地下室',
    '顶层',
    '三室一厅',
    '四合院'
  ],
  ...['城中村', '老破小', '民宿', '青旅', '寝室', '员工宿舍', '工地', '养老院', '车里', '厂里', '主卧', '客厅', '床上'],
  // What kind of area.
  ...[
    '老城区',
    '开发区',
    '高新区',
    '大学城',
    '园区',
    '县城',
    '小县城',
    '小镇',
    '镇上',
    '村里',
    '山里',
    '山上',
    '岛上',
    '郊外'
  ],
  ...['大城市', '小城市', '一线城市', '另一个城市', '省会', '乡镇', '北方', '东边', '城南', '国内', '外省', '草原上'],
  // Next to what, with whom, how long and what for.
  ...[
    '江边',
    '河边',
    '路边',
    '地铁口',
    '五环外',
    '校外',
    '不远处',
    '新的地方',
    '远一点的地方',
    '爸妈身边',
    '父母那',
    '我妈那'
  ],
  ...[
    '老宅',
    '祖宅',
    '老宅子',
    '大宅',
    '古镇',
    '古城',
    '城镇',
    '小城镇',
    '小城',
    '山沟',
    '山顶',
    '外市',
    '外县',
    '本市',
    '邻市',
    '外国'
  ],
  ...[
    '东郊',
    '市郊',
    '远郊',
    '郊县',
    '杭州郊外',
    '北京南郊',
    '天台',
    '天台上',
    '楼顶天台',
    '哥们那',
    '房间',
    '车间',
    '宾馆',
    '电子厂',
    '休养所',
    '仓库',
    '高铁站'
  ],
  ...[
    '杭州陪读',
    '杭州养病',
    '杭州看病',
    '杭州治病',
    '杭州结婚',
    '杭州带娃',
    '杭州带孩子',
    '杭州做生意',
    '杭州开店',
    '杭州备考',
    '杭州考研',
    '杭州读大学'
  ],
  ...['男朋友那', '你心里', '奶奶家', '杭州很久', '杭州工作', '上海发展', '杭州定居', '杭州和上海', '火星']
])('102.7 · 说「我住在%s」，不当成城市', value => {
  for (const said of [`我住在${value}`, `我搬到${value}了`]) expect(city(said), said).toBeUndefined();
});
test.each(['我搬来不久', '我搬来很久了', '我搬来半年了', '我搬来找工作', '我搬来上班', '我搬去养老了', '我住在哪啊'])(
  '102.7 · 搬来多久、来做什么，不当成城市 %s',
  input => expect(city(input)).toBeUndefined()
);
test('102.7 · 没有记过城市时，「我家在」后面是地点也不记', () => {
  const home = (input: string) => proposals(input, at).map(f => f.value);
  for (const input of ['我家在江边', '我家在镇上', '我家在山里', '我家在城中村'])
    expect(home(input), input).toEqual([]);
  expect(home('我家在成都啊')).toEqual(['成都']);
});

test('105.4 · 更正和补记日期时，地点也不当成城市，原来记错的还能改对', () => {
  const read = (input: string) => corrections(input, at, 'Asia/Shanghai');
  for (const input of [
    '我昨天搬到出租屋了',
    '我其实是12月3日搬到公司宿舍的',
    '我不是住在杭州，是住在出租屋',
    '说错了，不是杭州，是城中村',
    '说错了，是江边不是杭州'
  ])
    expect(read(input), input).toEqual([]);
  expect(read('说错了，不是杭州，是燕郊')).toEqual([{ kind: 'value', wrong: '杭州', value: '燕郊' }]);
  expect(read('我昨天搬到燕郊了')).toMatchObject([{ kind: 'dated', value: '燕郊', date: '2026-12-30' }]);
  expect(read('我昨天搬到杭州啦')).toEqual([{ kind: 'dated', value: '杭州', date: '2026-12-30', declaration: true }]);
  expect(read('说错了，不是出租屋，是杭州')).toEqual([{ kind: 'value', wrong: '出租屋', value: '杭州' }]);
});
