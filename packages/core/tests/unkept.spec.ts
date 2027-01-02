import { expect, test } from 'vitest';
import {
  asksBesides,
  forgetRequest,
  noteProblem,
  noteRequest,
  notToKeep,
  withName,
  withoutKeeping
} from '../dist/index.js';

// MOMO-US-115 AC11 and 12: said not to keep it, and the half of a message that a note takes.
const now = [
  '我俩又吵起来了 这个别记哈',
  '你听听就行啊 别往里记',
  '今天差点跟组长干架 不用记',
  '我闺女早恋这事儿可别给我存下来',
  '随口一说啊 你甭记',
  '工资条的数别留底啊',
  '这种小事就不用帮我记了',
  '说说而已 不用往心里记 也别存',
  '你當沒聽見就行 別記錄'
];
const before = ['那个 刚说的那段你就别记了呗', '上面那句不用存', '刚才讲我二姨那段别留着', '刚才那个你别记啊'];
test('115.11 · 不让记的话认得出来，说的是这一句还是上一句也分得开，不当成请它删除', () => {
  for (const text of [...now, ...before]) {
    expect(notToKeep(text), text).toBeDefined();
    expect(forgetRequest(notToKeep(text)!.rest), text).toBeUndefined();
    expect(noteRequest(text), text).toBeUndefined();
  }
  for (const text of before) expect(notToKeep(text)!.before, text).toBe(true);
  expect(notToKeep('我俩又吵起来了 这个别记哈')).toEqual({ before: false, rest: '我俩又吵起来了' });
  // What else the message says can still ask to have something deleted.
  expect(forgetRequest(notToKeep('这个别记 忘掉我的名字')!.rest)).toBe('kept');
});

test('115.11 · 「那个你别记了」前面那一句，可能点了早就记着的事', () => {
  for (const [input, old] of [
    ['换地方了 东门在施工 那个你别记了', '东门在施工'],
    ['A3 门坏了 那条莫记了', 'A3 门坏了']
  ] as const)
    expect(notToKeep(input), input).toMatchObject({ before: false, old });
  for (const input of ['那个你别记了', '东门在施工 这个你别记', '东门在施工 那个你别记', '我昨天跟他吵了一架 你别记了'])
    expect(notToKeep(input)?.old, input).toBeUndefined();
});

test('115.11 · 说别人、别的东西和记性的话不算', () => {
  for (const text of [
    '我同事让我别记她的名字 说怕领导看到',
    '老师说这段不用记 考试不考',
    '我妈老说别记仇',
    '他手机号我懒得记 太长了',
    '今天开会没带本子 啥也没记',
    '冰箱里别留剩菜 我妈总念叨',
    '我不想留长头发了 太热',
    '快递放门口 别留门卫那',
    '你听听这个笑话 有一天小明去买菜',
    '别忘了吃饭啊你 哦你不用吃',
    '忘掉我的名字'
  ])
    expect(notToKeep(text), text).toBeUndefined();
});

test('115.11 · 草稿里说记下了、删掉了的去掉，别的原样留着', () => {
  const good = '吵完心里堵着吧。先去喝口水。';
  expect(withoutKeeping('zh-CN', good)).toBe(good);
  expect(withoutKeeping('zh-CN', `我记住了。${good}`)).toBe(good);
  expect(withoutKeeping('zh-CN', '好的，已经删掉了。')).toBe('好，这个我不记。');
  expect(withoutKeeping('zh-CN', '好，不记。你接着说。')).toBe('好，不记。你接着说。');
});

test.each([
  ['今天累瘫了哈哈 对了记一下 周四上午交水费', '周四上午交水费'],
  ['记一下啊 床单要买一米八的', '床单要买一米八的'],
  ['气死我了真是。记一下，合同要带两份复印件', '合同要带两份复印件'],
  ['鞋柜宽八十公分 记一下 你觉得买白的好看不', '鞋柜宽八十公分'],
  ['鱼缸三天换一次水 帮我记一下哈 然后你说它会不会冷', '鱼缸三天换一次水'],
  ['帮我记住 周末要把阳台的纱窗拆下来洗', '周末要把阳台的纱窗拆下来洗'],
  ['行 那你记一下吧 充电宝借给二楼的小姑娘了', '充电宝借给二楼的小姑娘了'],
  ['剪了 好秃hhh 明天要带原件 记一下', '明天要带原件'],
  ['请记住：不知道的时候，直接说不知道', '不知道的时候，直接说不知道'],
  ['点了 周三晚上那顿饭也记上 地方他定', '周三晚上那顿饭'],
  ['把周五交报告记一下 地点在三楼', '周五交报告'],
  ['哈尔滨那边周五开会 记一下', '哈尔滨那边周五开会'],
  ['6号交水费 记一下', '6号交水费'],
  ['omg 周三两点半复试！！！在三号楼 帮我记', '周三两点半复试！！！在三号楼']
])('115.12 · 只记该记的那一半 %s', (input, text) => expect(noteRequest(input)).toEqual({ kind: 'note', text }));

test('115.12 · 说了不是让它记，就什么都不记；同一句里问的另外回答', () => {
  for (const text of [
    '不是让你记 我是问你咋想的',
    '我是问你 不是让你记',
    '我就问问 没叫你记啊',
    '周三的课我也记下来了'
  ])
    expect(noteRequest(text), text).toBeUndefined();
  for (const text of ['鞋柜宽八十公分 记一下 你觉得买白的好看不', '帮我记住周五去换锁，你说要不要提前打电话？'])
    expect(asksBesides(text), text).toBe(true);
  for (const text of [
    '帮我记住周五去换锁',
    '你能帮我记一下周五去换锁吗',
    '帮我记住周五去换锁，到时候提醒我可以吗',
    '你记住了吗'
  ])
    expect(asksBesides(text), text).toBe(false);
});

test('115.12 · 「她」「这家」是谁：只有一个人说得通才写进括号，原话不动', () => {
  const told = (note: string, ...said: string[]) => withName(note, said);
  expect(told('她不吃香菜', '她不吃香菜 记一下', '我小姑子回来了')).toBe('她（我小姑子）不吃香菜');
  // Two fit, and nobody guesses.
  expect(told('她不吃香菜', '记一下 她不吃香菜', '我妈和我婆婆都来了')).toBe('她不吃香菜');
  // Whoever tells it is not who it is about.
  expect(told('他周五来修灯', '你记一下 他周五来修灯', '房东说灯坏了')).toBe('他周五来修灯');
  expect(told('其他人三点到', '记一下 其他人三点到', '约了表哥')).toBe('其他人三点到');
});

test('115.12 · 替别人跑一趟医院、期限旁边有钱数的可以记，钱数不记；自己的病和钱照旧不记', () => {
  expect(noteRequest('周四上午去医院给我姐送饭 记一下')).toEqual({ kind: 'note', text: '周四上午去医院给我姐送饭' });
  const rent = noteRequest('帮我记一下 房租三千二 每月五号交');
  expect(rent).toMatchObject({ kind: 'note', less: true });
  expect(rent!.kind === 'note' && rent!.text).not.toMatch(/三千二/);
  for (const text of ['记一下 明天去医院取我的化验单', '帮我记住周五去医院陪我妈化疗', '工资一号发 一个月八千 记一下'])
    expect(noteRequest(text), text).toEqual({ kind: 'sensitive' });
  expect(noteProblem('我对花生过敏')).toBe('sensitive');
});

test('115.4 · 别人腿不好、胳膊不行，也算身体的事，不记', () => {
  for (const text of ['三楼的大爷腿不好 东西得提上去', '我同事胳膊一直不太好'])
    expect(noteProblem(text), text).toBe('sensitive');
  for (const text of ['桌子腿不好装', '他腿长跑得快']) expect(noteProblem(text), text).toBeUndefined();
});

test('115.11 · 「恁白记」「恁白存」也是不让记', () => {
  for (const text of ['俺今天挨批了 这个恁白记', '俺随口一说 恁白存']) expect(notToKeep(text), text).toBeDefined();
  // What 这个 points at is in this message, so the one before it is left alone.
  expect(notToKeep('她把门禁号都跟我讲了 9#0000 这个你别记')).toMatchObject({ before: false });
  expect(notToKeep('这个你别记 顺嘴一说')).toMatchObject({ before: true });
  // 白 elsewhere still says that it was for nothing.
  for (const text of ['背了一晚上白记了', '昨天的笔记白记了']) expect(notToKeep(text), text).toBeUndefined();
});
