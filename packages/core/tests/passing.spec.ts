import { expect, test } from 'vitest';
import {
  inDoubt,
  likelyColor,
  likelyFacts,
  proposals,
  respelled,
  respelledLine,
  sameTaste,
  spokenExtraction,
  turnsRound,
  validateExtraction
} from '../dist/index.js';
import { ownWords } from '../src/voices.ts';

// What people say of themselves in passing, as they type it: no mark, a space or nothing between two things.
const at = new Date('2026-12-25T04:00:00Z');
const stated = (text: string, name?: string) =>
  proposals(text, at, null, undefined, null, undefined, name).map(({ key, value }) => `${key}=${value}`);
const likely = (text: string, current = {}) =>
  likelyFacts(text, at, current).map(({ key, value }) => `${key}=${value}`);
const people = (text: string) =>
  spokenExtraction(text).people.map(p =>
    p.action === 'new' ? [p.relation, p.alias, p.name, p.favoriteColor ?? null].filter(Boolean).join(' ') : p.action
  );
const tastes = (text: string) => spokenExtraction(text).traits.map(({ value }) => value);

// ── Whose words these are ────────────────────────────────────────────────────────────────────────────────────
test.each([
  '刚看完一部剧 女主说 我叫林夏 我住兰州',
  '在看个老片 男主一上来就说 我叫陈默 我住在洛阳',
  '玩剧本杀 我叫沈确 是个侦探',
  '昨晚梦见自己改名了 我叫林夏 住在洛阳',
  '小说第三章 主角说我叫林夏',
  '讲个笑话 我叫小明',
  '我同事跟我讲 我叫阿哲 你猜他其实叫什么',
  '歌词里唱 我住在兰州',
  '我叫陈默 男主每次都这么说',
  '骗你的 我叫奥特曼',
  '帮我写个段子 我叫林夏 住在洛阳',
  '帮我同事写个介绍 我叫林夏 住在洛阳'
])('102.7 · 电影、游戏、梦和别人嘴里的「我」不是用户：%s', text => {
  expect(stated(text)).toEqual([]);
  expect(likely(text)).toEqual([]);
  expect(people(text)).toEqual([]);
});

test('102.7 · 说回自己以后照常记，「说真的」和引号后面也是自己的话', () => {
  expect(stated('昨晚梦见一只猫 对了 叫我小满就行')).toEqual(['name=小满']);
  expect(stated('他说：「我叫阿哲。」我叫小满。')).toEqual(['name=小满']);
  expect(stated('说真的 叫我小满吧')).toEqual(['name=小满']);
  expect(ownWords('我跟你说 我叫小满')).toBe('我跟你说 我叫小满');
  // A dream, lines or jokes that only come up as well change nothing about who speaks.
  expect(stated('我叫林夏 昨晚梦见一只猫')).toEqual(['name=林夏']);
  expect(stated('我搬到兰州了，昨晚梦见老房子')).toEqual(['city=兰州']);
  expect(stated('我叫林夏，喜欢讲笑话')).toContain('name=林夏');
  expect(stated('我最喜欢的颜色是墨绿，还梦到过一片墨绿的湖')).toEqual(['color=墨绿色']);
});
// Two meanings are possible here, so nothing is stored for certain. It may wait.
test.each([
  '我是配音演员 天天念台词 我叫林夏',
  '早上有个客人自己介绍 说他搬来三年了 我叫林夏',
  '最近老做梦 梦见赶考 我叫林夏'
])('102.7 · 分不清是谁的「我」时不直接记下：%s', text => {
  expect(stated(text)).toEqual([]);
});

test.each([
  '今天面试的第二个 自我介绍 我叫陈默 我住在兰州',
  '那个博主一上来就说 我搬到兰州了 在这边开客栈',
  '课文头一句 我叫林夏 我现在住在兰州',
  '小说第一章 我叫林夏 我住在兰州',
  '门上贴了张纸条 上面写着 以后叫我阿哲 我从今天起住在兰州',
  '批作文 有个孩子写 我叫孙悟空 我最喜欢的颜色是金色',
  '面试了一个小伙子 自我介绍 我叫陈默 我住兰州'
])('102.7 · 听来的和写着的自我介绍也不是用户：%s', text => {
  expect(stated(text, '小满')).toEqual([]);
  expect(likely(text, { name: '小满', city: '洛阳' })).toEqual([]);
});

// ── Another name or city than the one on record ──────────────────────────────────────────────────────────────
test('102 · 记着一个称呼或城市时，没说改了的另一个先等确认', () => {
  const doubt = (text: string, key: 'name' | 'city', value: string) =>
    inDoubt({ key, value, ends: null }, text, { name: '小满', city: '洛阳' });
  for (const text of ['我叫林夏 刚下载的', '到家了 我叫林夏']) expect(doubt(text, 'name', '林夏'), text).toBe(true);
  // Not a word more: that is how somebody gives another name. “满小雨” may be the one in the papers of “小满”.
  for (const text of ['我叫林夏', '我叫 林夏。', '你好，我叫林夏'])
    expect(doubt(text, 'name', '林夏'), text).toBe(false);
  expect(doubt('我叫满小雨', 'name', '满小雨')).toBe(true);
  for (const text of ['别叫我小满了 叫我林夏', '叫我林夏吧', '我改名了 我叫林夏', '打错了 我叫林夏', 'Call me 林夏'])
    expect(doubt(text, 'name', '林夏'), text).toBe(false);
  expect(doubt('我住在兰州', 'city', '兰州')).toBe(true);
  for (const text of ['我搬到兰州了', '我现在住在兰州', '说错了，我住在兰州'])
    expect(doubt(text, 'city', '兰州'), text).toBe(false);
  // The same one again, and the first one, are not in doubt.
  expect(doubt('我叫小满', 'name', '小满')).toBe(false);
  expect(inDoubt({ key: 'name', value: '林夏', ends: null }, '我叫林夏', {})).toBe(false);
  expect(likely('到家了 我叫林夏', { name: '小满' })).toEqual(['name=林夏']);
  expect(likely('我叫林夏', { name: '小满' })).toEqual([]);
  expect(likely('别叫我小满了 叫我林夏', { name: '小满' })).toEqual([]);
});

// ── Name, city and color ─────────────────────────────────────────────────────────────────────────────────────
test.each([
  ['对了叫我小满就行 小满节气的小满', '小满'],
  ['话说你可以叫我阿哲', '阿哲'],
  ['那个 叫我 Kiki 就好', 'Kiki'],
  ['今天又 late 了hhh 叫我 Kiki 就行', 'Kiki'],
  ['提前讲一声：请叫我小满。', '小满'],
  ['你就叫我林老师吧我住得不远', '林老师'],
  ['别叫我 Kiki 了 换个中文的 叫我阿哲 Kiki 不用了', '阿哲'],
  ['我姓祁 叫我老祁就好', '老祁']
])('102.7 · 顺口说的称呼直接记下：%s', (text, name) => expect(stated(text)).toEqual([`name=${name}`]));
test('102 · 名字打错后补的写法先等确认', () => {
  expect(likely('啊打错了 是苓 茯苓的苓 阿苓', { name: '阿玲' })).toEqual(['name=阿苓']);
  expect(likely('木字旁的桦 不是华', { name: '阿华' })).toEqual(['name=阿桦']);
  expect(likely('打错了 我同事是茯苓的苓 阿苓', { name: '阿玲' })).toEqual([]);
});

test.each([
  ['在兰州 刚下班', '兰州'],
  ['人在厦门 今天风好大', '厦门'],
  ['来苏州五年了 菜还是太甜', '苏州'],
  ['来宁波打工三年了', '宁波'],
  ['我在宁波一家做轴承的厂里当质检', '宁波'],
  ['昆明的 开民宿', '昆明'],
  ['累得 walking like a zombie 搬来昆明半年了还不知道花市在什么地方', '昆明'],
  ['我们大连这边海风能把人吹跑', '大连'],
  ['大连今天热不热 我等下要出门', '大连'],
  ['我俩在大连摆摊摆了四年了', '大连'],
  ['我表哥国庆来大连找我玩', '大连']
])('102 · 顺口说的城市先等确认：%s', (text, city) => {
  expect(stated(text)).toEqual([]);
  expect(likely(text)).toContain(`city=${city}`);
});

test.each([
  ['灰粉色的 我最喜欢的颜色', '灰粉色'],
  ['鹅黄真好看 我最喜欢这个颜色', '鹅黄色'],
  ['还是喜欢奶白 干净', '奶白色'],
  ['现在最喜欢焦糖色', '焦糖色'],
  ['我是喜欢橙的 老公非要白的', '橙色'],
  ['我妹喜欢粉的 我不行 我喜欢藏青的', '藏青色'],
  ['绿色是他喜欢的 不是我 我喜欢奶白', '奶白色'],
  ['宣布一下 我现在最喜欢抹茶绿🌿', '抹茶绿色'],
  ['btw 杯子买了橙的 orange is my favourite color', '橙色']
])('102 · 顺口说的颜色先等确认：%s', (text, color) => {
  expect([...stated(text), ...likely(text)]).toEqual([`color=${color}`]);
});

test('102 · 像颜色的别的东西不算', () => {
  expect(['牛仔蓝', '奶茶色', '橄榄绿的'].map(likelyColor)).toEqual(['牛仔蓝色', '奶茶色', '橄榄绿色']);
  for (const text of ['咖啡', '特色', '夜色', '口红', '我穿蓝']) expect(likelyColor(text), text).toBeUndefined();
});

// ── Food and drink ───────────────────────────────────────────────────────────────────────────────────────────
test.each([
  ['我不吃葱 今天面里全是葱', '不吃葱'],
  ['我最讨厌苦瓜 我妈天天炒', '最讨厌吃苦瓜'],
  ['这辈子最爱螺蛳粉', '最爱吃螺蛳粉'],
  ['我从小就不爱吃肥肉', '不爱吃肥肉'],
  ['茄子我不爱吃 软塌塌的', '不爱吃茄子'],
  ['我就好一口卤煮', '爱吃卤煮'],
  ['我爱吃酸的 越酸越好', '爱吃酸的'],
  ['早饭又是豆浆油条 能天天吃一辈子', '最爱吃豆浆油条'],
  ['中午吃的牛肉面 我最爱吃这个', '最爱吃牛肉面'],
  ['下午全靠一杯普洱续命 我最爱这个', '最爱喝普洱'],
  ['火锅是我的命 一周三顿', '最爱吃火锅'],
  ['来苏州五年了 还是吃不惯甜的', '吃不惯甜的'],
  ['我只喝无糖的', '只喝无糖的'],
  ['豆汁太酸了 我不喝', '不喝豆汁'],
  ['我最讨厌吃芹菜', '最讨厌吃芹菜'],
  ['茴香饺子 我的最爱', '最爱吃茴香饺子'],
  ['可算把奶茶戒了 现在喝柠檬水', '改喝柠檬水，不喝奶茶了'],
  ['生蚝我吃不来', '吃不来生蚝'],
  ['苦瓜我居然也爱吃了', '现在爱吃苦瓜'],
  ['洋葱是我最讨厌的菜', '最讨厌吃洋葱'],
  ['奶茶戒了 改喝乌龙茶', '改喝乌龙茶，不喝奶茶了'],
  ['咖啡不喝了 现在就爱喝普洱', '改喝普洱，不喝咖啡了'],
  ['我不喝奶茶了', '不喝奶茶了'],
  ['以前不爱吃榴莲 现在爱吃了', '现在爱吃榴莲'],
  ['我以前特爱喝汽水 现在闻着就想吐', '不喝汽水了'],
  ['我跟苦瓜和解了', '现在也吃苦瓜'],
  ['我不吃蔥 今天麵裡全是蔥', '不吃蔥']
])('111 · 爱吃和不吃什么，一句话一条：%s', (text, value) => expect(tastes(text)).toEqual([value]));
test.each([
  '今天不吃辣',
  '今天不吃晚饭了',
  '我不吃了 饱了',
  '面包不吃了 扔了',
  '想吃火锅',
  '我要把奶茶戒了',
  '要是不爱吃甜的就能瘦了',
  '你爱吃什么',
  '谁不爱吃烧烤啊',
  '他不吃葱 每次都要挑半天',
  '我女儿不爱吃青菜 愁人',
  '我妈说我最爱吃她做的红烧肉',
  '书里那个老头说我不吃肉 看得我难受',
  '医生让我不吃辣',
  '我不吃猪肉',
  '我信佛 吃素',
  '我尿酸高 不喝啤酒',
  '牙疼 不吃硬的',
  '我不爱吃那个',
  '这碗面太咸了 我不吃',
  '不爱吃拉倒',
  '老板又画饼 我不吃',
  '我不吃这一套',
  '我不爱吃亏',
  '我喜欢吃瓜 看热闹',
  '我最爱周五了',
  '我最讨厌加班',
  '我最喜欢的杯子碎了',
  '我最喜欢下雨天吃火锅',
  '戒了游戏 改看书',
  '不喝酒的局真舒服',
  '我只喝一杯 开车呢',
  '帮我写个介绍 就说我不吃葱',
  '我不想活了 我不吃葱'
])('111 · 一时的、别人的、想要的和打比方的不算口味：%s', text => expect(tastes(text)).toEqual([]));
test('111 · 爱好仍在兴趣里，不当成口味', () => {
  expect(tastes('我喜欢做饭')).toEqual([]);
  expect(tastes('我喜欢爬山 也爱喝乌龙茶')).toEqual(['爱喝乌龙茶']);
});

test('111 · 请它记一件事，同一句里又说到口味，口味照样听得出来，记的那件不再提一遍', () => {
  expect(tastes('周日我得包粽子你给我记上红枣的不包了我现在就爱吃咸蛋黄馅的')).toEqual(['爱吃咸蛋黄馅的']);
  for (const text of ['帮我记住我不吃茴香', '我不吃茴香 帮我记一下', '我对虾过敏 帮我记一下'])
    expect(tastes(text), text).toEqual([]);
});

test('111 · 同一种口味的另一种说法，和转了向的说法', () => {
  expect(sameTaste('最讨厌吃苦瓜', '不爱吃苦瓜')).toBe(true);
  expect(sameTaste('爱喝豆浆', '最爱喝甜豆浆')).toBe(true);
  expect(sameTaste('爱吃苦瓜', '不爱吃苦瓜')).toBe(false);
  expect(sameTaste('改喝乌龙茶，不喝奶茶了', '不喝奶茶了')).toBe(false);
  expect(turnsRound('现在爱吃榴莲', '不爱吃榴莲')).toBe(true);
  expect(turnsRound('改喝乌龙茶，不喝奶茶了', '最爱喝奶茶')).toBe(true);
  expect(turnsRound('改喝乌龙茶，不喝奶茶了', '不喝奶茶了')).toBe(false);
  expect(turnsRound('不吃葱', '爱吃蒜')).toBe(false);
  // A habit that a model found says nothing of liking.
  expect(turnsRound('不吃葱', '夜班')).toBe(false);
});

// ── People and pets ──────────────────────────────────────────────────────────────────────────────────────────
test.each([
  ['新来的室友叫宋萌 人挺安静', 'roommate 室友宋萌 宋萌'],
  ['我儿子叫石头 今年上小学', 'child 我儿子 石头'],
  ['俺儿叫石头 在外地上班', 'child 我儿 石头'],
  ['家里添人了 娃小名石头', 'child 我娃 石头'],
  ['海苔是我家狗 今天拆了沙发', 'pet 我狗 海苔'],
  ['海苔是我捡的狗', 'pet 我狗 海苔'],
  ['隔壁工位的小唐是我同事', 'colleague 同事小唐 小唐'],
  ['我师妹叫韩露 特逗', 'classmate 师妹韩露 韩露'],
  ['我们组新来个同事叫苏蔓', 'colleague 同事苏蔓 苏蔓'],
  ['我老公 阿坤 又把袜子乱扔', 'partner 我老公 阿坤'],
  ['晚上和同事小唐吃烤肉', 'colleague 同事小唐 小唐'],
  ['约了闺蜜雯雯看展', 'friend 闺蜜雯雯 雯雯'],
  ['小唐明天下午过来 我同事', 'colleague 同事小唐 小唐'],
  ['跟你提过雯雯吗 我洛阳那个同学', 'classmate 同学雯雯 雯雯'],
  ['我们组长姓方 叫方远', 'manager 组长方远 方远'],
  ['我们石店长今天夸我了', 'manager 石店长 石店长'],
  ['我闺女是小禾 禾苗的禾', 'child 我闺女 小禾'],
  ['打错字了 禾苗的禾 小禾 我老婆', 'partner 我老婆 小禾'],
  ['我妈在挑窗帘 她喜欢酒红色', 'mother 我妈 酒红色'],
  ['我母亲退休了，最喜欢酒红色，手套也是', 'mother 我母亲 酒红色'],
  ['给我媳妇挑礼物 她喜欢杏色', 'partner 我媳妇 杏色'],
  ['我妹就喜欢粉的 我不行', 'sibling 我妹 粉色']
])('110 · 没有模型也听得出是谁：%s', (text, person) => expect(people(text)).toEqual([person]));
test.each([
  '同事辞职了',
  '我朋友大概五点到',
  '我弟大学毕业了',
  '我同学大一就去实习了',
  '同学小聚 喝了点',
  '老板老说加班是福报',
  '老板大方 请喝奶茶',
  '邻居老太太又来敲门',
  '我儿子小升初 愁',
  '我闺蜜可可爱爱',
  '我同事小心翼翼的 问半天',
  '我同事的猫叫咪咪',
  '我朋友的儿子叫豆豆',
  '同事生了 她女儿叫豆豆',
  '他老公叫阿坤',
  '我同事小唐是不是很忙',
  '要是我女儿叫小禾就好了',
  '手机是我老婆',
  '加班是我男朋友',
  '那个歌手是我老公 谁也别抢',
  '朋友说今晚有流星',
  '帮我写条短信给我同事小唐 祝他升职',
  '我同事小唐确诊了 我好难过'
])('110 · 听不准是谁时不提：%s', text => expect(people(text)).toEqual([]));
test('110 · 规则提出的人和模型的一样经过校验，已经确认的不再提', () => {
  const known = [{ id: 'p1', name: '宋萌', aliases: ['室友宋萌'], relation: 'roommate' as const }];
  expect(spokenExtraction('室友宋萌又没洗碗', known).people).toEqual([]);
  // A name put right is no second person.
  expect(spokenExtraction('打错了 我室友叫宋蒙', known).people).toEqual([]);
  const claim = {
    mention: '我闺女',
    name: '小禾',
    relation: 'child',
    polarity: 'affirm',
    speaker: 'self',
    evidence: '我闺女叫小禾',
    confidence: 1
  };
  expect(validateExtraction('我闺女叫小禾', { people: [claim], traits: [] }).people).toHaveLength(1);
});

test('110 · 还在等确认的人，名字打错了说一声就改', () => {
  const waiting = [
    { id: '1', name: '乔冉', relation: 'colleague' as const },
    { id: '2', name: '小唐', relation: 'colleague' as const },
    { id: '3', name: '小苗', relation: 'child' as const }
  ];
  const fixed = (text: string, list = waiting) => {
    const found = respelled(text, list);
    return found && [found.id, found.now];
  };
  expect(fixed('前天提到的同事名字写错了 是乔然')).toEqual(['1', '乔然']);
  expect(fixed('同事不叫小唐 叫小堂 礼堂的堂')).toEqual(['2', '小堂']);
  expect(fixed('儿子名字写错了 是三个水的淼 小淼')).toEqual(['3', '小淼']);
  // Which one is not said, nothing was wrong, or nobody waits.
  expect(fixed('同事名字打错了 是林夏')).toBeUndefined();
  expect(fixed('同事是乔然')).toBeUndefined();
  expect(fixed('前天提到的同事名字写错了 是乔然', [])).toBeUndefined();
  expect(respelledLine('zh-CN', '乔然')).toMatch(/「乔然」/);
  expect(respelledLine('en', '乔然')).toMatch(/“乔然”/);
});

test('110 · 只解释是哪个字，也对得上还在等确认的名字', () => {
  const waiting = [
    { id: '1', name: '韩彬', relation: 'colleague' as const },
    { id: '2', name: '小唐', relation: 'colleague' as const }
  ];
  for (const text of [
    '不是彬，是文武斌的斌',
    '是文武斌的斌 不是彬',
    '不是彬彬有礼的彬 是文武斌的斌',
    '彬写错了 是文武斌的斌'
  ])
    expect(respelled(text, waiting), text).toMatchObject({ id: '1', now: '韩斌' });
  // Nobody has that character, two do, or the right one is not said.
  expect(respelled('不是冰，是文武斌的斌', waiting)).toBeUndefined();
  expect(respelled('不是彬，是文武斌的斌', [waiting[0]!, { ...waiting[1]!, name: '阿彬' }])).toBeUndefined();
  expect(respelled('不是彬', waiting)).toBeUndefined();
});

test('110 · 说年轻人的词，不把别人变成自己的孩子', () => {
  for (const text of [
    '那个孩子小唐挺机灵的',
    '店里新来的孩子叫小满',
    '楼下有个孩子在哭 孩子叫豆豆',
    '小唐说我孩子气',
    '小满是我儿时的玩伴'
  ])
    expect(
      people(text).filter(one => one.startsWith('child')),
      text
    ).toEqual([]);
  expect(people('我孩子叫豆豆')).toEqual(['child 我孩子 豆豆']);
  expect(people('带孩子豆豆去公园')).toEqual(['child 我孩子 豆豆']);
});

test('110.4 · 关系要说的就是这个名字', () => {
  const claim = (relation: 'child' | 'colleague', name: string, evidence: string) =>
    validateExtraction(evidence, {
      people: [
        {
          mention: name,
          name,
          relation,
          polarity: 'affirm' as const,
          speaker: 'self' as const,
          evidence,
          confidence: 1
        }
      ],
      traits: []
    }).people.length;
  for (const evidence of ['小唐的孩子三岁了', '我儿子跟小唐打球去了', '我孩子很喜欢小唐'])
    expect(claim('child', '小唐', evidence), evidence).toBe(0);
  expect(claim('colleague', '小唐', '小唐是我同事')).toBe(1);
  expect(claim('colleague', '小唐', '我同事叫小唐')).toBe(1);
  expect(claim('child', '小唐', '我儿子小唐三岁了')).toBe(1);
});

test('102 · 记着颜色时，说以后换一种也等确认', () => {
  const current = { color: '紫色' };
  expect(likely('以后换成青色吧', current)).toEqual(['color=青色']);
  expect(likely('紫色看腻了 换成青色好了', current)).toEqual(['color=青色']);
  // Nothing was on record, or it is about a thing.
  expect(likely('以后换成青色吧')).toEqual([]);
  expect(likely('头像换成青色吧', current)).toEqual([]);
  expect(likely('窗帘太旧了 换成青色吧', current)).toEqual([]);
});

test('111 · 「最近」里的「最」不算最', () => {
  expect(tastes('我最近只喝乌龙茶')).toEqual(['只喝乌龙茶']);
  expect(tastes('乌龙茶我最近挺爱喝')).toEqual(['爱喝乌龙茶']);
  expect(tastes('我最爱喝乌龙茶')).toEqual(['最爱喝乌龙茶']);
});

// ── What is never proposed ───────────────────────────────────────────────────────────────────────────────────
test.each(['我不想活了', '我今天很难过', '刚才哭了一场', '我确诊抑郁症了', '工资才三千', '开玩笑的'])(
  '113 · 说到难受、敏感的事或在开玩笑时，旁边的话也不提：%s',
  hard => {
    for (const text of ['在兰州', '我最喜欢焦糖色', '我不吃葱', '我同事小唐来了', '我同桌叫韩露']) {
      expect(likely(`${text} ${hard}`), text).toEqual([]);
      expect(people(`${hard} ${text}`), text).toEqual([]);
      expect(tastes(`${hard} ${text}`), text).toEqual([]);
    }
  }
);

// ── What must not wait either ────────────────────────────────────────────────────────────────────────────────
test.each([
  '我在厦门住半个月就回去',
  '我搬到宁波两个月就搬回来了',
  '我在大连住了三个月了，项目做完就回去',
  '你以前喜欢橙色，现在喜欢墨绿',
  '猫是我前室友的 现在在兰州',
  '那是九八年 在厦门 修桥'
])('102 · 住几天就走的、说别人和说 Momo 的，不提出来：%s', text => {
  expect([...stated(text), ...likely(text)]).toEqual([]);
});

test.each([
  '爷爷偷偷塞给我一个红包',
  '我奶奶轻轻拍了拍我',
  '我同学纷纷跑了',
  '我老公呼呼大睡',
  '我室友哈哈大笑',
  '同事嚷嚷说要辞职',
  '假装你是我男朋友阿哲',
  '他问头像是谁 我说头像是我狗',
  '我女儿甜甜地笑了',
  '我儿子壮壮的 像头小牛',
  '我闺女甜甜一笑'
])('110 · 叠字的动静、装出来的人和一张图，不当成身边的人：%s', text => {
  expect(people(text)).toEqual([]);
});

test('110 · 叠字的小名照常认得', () => {
  expect(people('我女儿叫圆圆')).toEqual(['child 我女儿 圆圆']);
  expect(people('我家猫叫团团')).toEqual(['pet 我猫 团团']);
  expect(people('我女儿甜甜五岁了')).toEqual(['child 我女儿 甜甜']);
  expect(people('我儿子豆豆今天上学')).toEqual(['child 我儿子 豆豆']);
});

test.each([
  '我不吃虾 一吃嗓子就肿',
  '我不吃芒果 一吃就起疹子',
  '我不喝咖啡 怀着呢',
  '我不喝酒 我在戒酒',
  '我不吃甜的 我血糖高',
  '我不吃猪肉 教规不让',
  '我不吃芒果 吃了嘴唇发麻',
  '我不吃葱蒜 我们那个教不让'
])('111 · 因为身体或者信仰才不吃的，不当成口味：%s', text => {
  expect(tastes(text)).toEqual([]);
});

test('102 · 家里人换了喜欢的颜色，不当成用户自己的', () => {
  for (const text of [
    '昨晚我外甥改主意了，现在喜欢橘色',
    '下班路上他说不喜欢灰色了 现在喜欢橘色',
    '刚才我侄女打电话来 现在喜欢天蓝',
    '上周我姑跟我讲 改喜欢米色了'
  ]) {
    expect(likely(text), text).toEqual([]);
    expect(likely(text, { color: '紫色' }), text).toEqual([]);
  }
  expect(likely('昨晚我改主意了 现在喜欢橘色')).toEqual(['color=橘色']);
});

test('102 · 说看腻了记着的颜色、还是另一种好看，旧的马上停用，新的等确认', () => {
  const both = (text: string, color: string) => [
    ...proposals(text, at, color).map(({ key, value }) => `${key}=${value}`),
    ...likely(text, { color })
  ];
  expect(both('我现在看橘色都反胃 还是米白顺眼', '橘色')).toEqual(['color=null', 'color=米白色']);
  expect(both('我不怎么喜欢紫色了 显老 还是天蓝好看', '紫色')).toEqual(['color=null', 'color=天蓝色']);
  expect(both('我不太喜欢黄色了 还是银灰大方', '黄色')).toEqual(['color=null', 'color=银灰色']);
  expect(both('我不喜欢黑色了 显闷 现在看草绿顺眼', '黑色')).toEqual(['color=null', 'color=草绿色']);
  expect(both('我没那么喜欢紫色了 还是豆绿好看', '紫色')).toContain('color=豆绿色');
  expect(both('伞坏了 换了把灰的 往后我都买灰的', '紫色')).toEqual(['color=灰色']);
  // About a thing, about somebody else, or with nothing on record.
  for (const text of ['窗帘挑了灰的 还是白的耐看', '我不太喜欢这双靴子 还是白的好看', '她不喜欢紫色了 还是绿的好看'])
    expect(both(text, '紫色'), text).toEqual([]);
  expect(both('我不喜欢紫色了 还是老样子', '紫色')).toEqual(['color=null']);
  expect(both('我不喜欢紫色了 还是咖啡提神', '紫色')).toEqual(['color=null']);
  expect(likely('往后我都买灰的')).toEqual([]);
  expect(likely('往后我都买便宜的', { color: '紫色' })).toEqual([]);
});

test('110 · 名字后面说的几岁，不算名字', () => {
  expect(people('我女儿叫圆圆四岁')).toEqual(['child 我女儿 圆圆']);
  expect(people('我外甥叫阿满今年十一岁了')).toMatchObject([expect.stringContaining('阿满')]);
  expect(people('我家猫叫团团三个月了')).toEqual(['pet 我猫 团团']);
  expect(people('我弟叫林十一')).toMatchObject([expect.stringMatching(/ 林十一$/)]);
});
