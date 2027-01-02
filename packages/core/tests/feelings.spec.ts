import { expect, test } from 'vitest';
import { baseline, emotion, localReply, wantsQuiet } from '../dist/index.js';

const tones = (input: string) => {
  const state = emotion(input, baseline, 0);
  return { state: state.tone, reply: localReply(input, state.tone).tone };
};

test.each([
  '我好崩溃',
  '好烦啊，周末还要加班',
  '气死我了',
  '我真的好委屈',
  '感觉自己很没用',
  '我快疯了，要不要跟她摊牌？',
  'I feel awful about it.'
])('005 · 没有「难过」一类词的直接感受，当轮和状态都按难过处理 %s', input =>
  expect(tones(input)).toEqual({ state: 'gentle', reply: 'gentle' })
);

test.each([
  '分手了',
  '我和男朋友分手了',
  '我被裁员了怎么办？',
  '今天被领导骂了',
  '面试挂了',
  '我考研没考上',
  '我妈住院了',
  '我家猫走丢了',
  '我睡不着',
  '升职了，但是和女朋友分手了',
  '我奶奶走了',
  '姥姥昨天走了',
  '我爷爷走了三年了',
  '我家猫丢了',
  '养了八年的狗没了',
  '狗狗没抢救过来',
  '我爸没救回来',
  '医生说可能是肿瘤',
  '我妈查出来肺癌',
  '检查结果是恶性的',
  'I got fired today',
  'We broke up',
  '我爷爷走了，我还没来得及回去',
  '奶奶走了，送她最后一程',
  '外婆走了，回老家奔丧',
  '我爸走了，去年的事',
  'We lost the baby',
  'I lost my job',
  'we lost our place',
  'My dad is gone',
  'My dog is gone forever',
  'My dad is in the hospital'
])('005 · 难事只让当轮温和，不替用户断定情绪 %s', input =>
  expect(tones(input)).toEqual({ state: 'warm', reply: 'gentle' })
);

test.each([
  '我升职了',
  '考过了！',
  '我拿到offer了',
  '我被录取了',
  '我找到工作了',
  '房子租好了',
  '我终于毕业了',
  'I got promoted',
  'I finally passed my exam'
])('005 · 喜讯当轮明快，同样不写入状态 %s', input => expect(tones(input)).toEqual({ state: 'warm', reply: 'bright' }));

test.each([
  '他被裁员了',
  '我朋友分手了',
  '朋友最近很惨，被裁员了',
  '我同事升职了',
  '如果分手了怎么办',
  '分手了吗？',
  '我在看《分手了》',
  '终于分手了',
  '没那么烦了',
  '我不生气',
  '麻烦你了',
  '系统又崩溃了',
  '我先挂了',
  '我没用过这个',
  '我妈在住院部上班',
  '我爸出院了',
  '没拿到offer',
  '我拿到offer了，但是家里不同意',
  '我已经毕业了',
  'I graduated in June.',
  '我先走了',
  '他走了',
  '我走了啊，明天见',
  '我妹走了',
  '我妈走了个后门',
  '我爸走了，去上班了',
  '外婆走了，回乡下去了',
  '奶奶走了，送她上的高铁',
  '爷爷走了。坐早班车回去的',
  'my dad is gone for the weekend',
  'My dog is gone to the groomer',
  'we lost our way but found a great cafe',
  '纸巾没了',
  '猫把杯子丢了',
  '孩子把碗摔了',
  '医生说不是肿瘤',
  '检查结果没有恶性的',
  '最近陷入了恶性循环',
  '钱包丢了又找到了',
  'I won’t go',
  "I won't go",
  'My friend got fired'
])('005 · 他人、假设、否定、疑问和同形词保持中性 %s', input =>
  expect(tones(input)).toEqual({ state: 'warm', reply: 'warm' })
);

test('005 · 倾听中提到的好结果是经过，不结束倾听，也不庆祝', () => {
  const requested = { input: '先听我说', ageMs: 60_000 };
  expect(localReply('后来我被录取了', 'warm', [requested])).toEqual({ tone: 'gentle', mode: 'listen' });
});

// A mood is carried for hours and over conversations. Nobody is met with cheer because of what they said before.
test.each([
  '我奶奶走了',
  '今天下班被人一路跟着',
  '老板当着大家的面说了我半天',
  '他把东西都搬走了',
  '今天路上有点堵',
  'The vet called back'
])('005.11 · 之前的好心情不让这一句也欢快 %s', input => {
  const before = emotion('今天好开心，抢到演唱会的票了', emotion('我成功了', baseline, 0).vad, 60_000).vad;
  const { tone } = emotion(input, before, 60_000);
  expect(tone).toBe('bright');
  expect(localReply(input, tone).tone).not.toBe('bright');
});
test.each(['今天很开心', '好消息，我转正了', '我喜欢你陪我聊天', 'I am happy', 'I am so glad you asked'])(
  '005.11 · 这一句自己是高兴的，照样欢快 %s',
  input => expect(localReply(input, 'bright').tone).toBe('bright')
);

// MOMO-US-005 AC12: no questions and no advice, until they ask for something.
const quiet = [
  '别问了哈 我自己说会儿',
  '你啥也别问 让我唠叨两句',
  '不用开导我 听我念叨就行',
  '你别劝了 我心里有数',
  '先不用帮我想办法 我就想吐个槽',
  '别给我讲方法了 我说你听',
  '你问得也太多了吧 脑壳疼',
  '一次问这么多 我回哪个啊',
  '能不能少问两句',
  '不想回答问题 就想安静说几句',
  '不需要你出招 陪我听着',
  '你光听着就成 别讲大道理',
  '你別問 讓我說兩句',
  '你不用劝我你听着就行',
  '她说我不懂事 我跟她吵了一架 先别问'
];
test('005.12 · 「你别问 让我说两句」「不用劝我 听着就行」当轮只听，接着说的几句也一样，问了别的就回答', () => {
  for (const text of quiet) {
    expect(localReply(text, 'bright'), text).toMatchObject({ mode: 'listen', tone: 'gentle' });
    const said = [{ input: text, ageMs: 5000 }];
    expect(localReply('其实我就是有点想家', 'warm', said).mode, text).toBe('listen');
    expect(localReply('你说我要不要回去一趟？', 'warm', said).mode, text).not.toBe('listen');
  }
  // Something is asked for in the same breath. It is answered, without a question back.
  for (const text of ['一下问这么多 头都晕了 你帮我写句祝福就行', '别问那么多了 明天穿什么好？']) {
    expect(wantsQuiet(text), text).toBe('questions');
    expect(localReply(text, 'warm').mode, text).not.toBe('listen');
  }
  // No comfort, because they want the truth or a way out.
  for (const text of ['面试又挂了，别老安慰我了，直接说实话', '不要安慰我，告诉我怎么办', '别劝我了 说点真的']) {
    expect(wantsQuiet(text), text).toBe('questions');
    expect(localReply(text, 'warm').mode, text).not.toBe('listen');
  }
});

test('005.12 · 报喜的时候说别问，照样替人高兴', () => {
  for (const text of ['我考上了！别问那么多', '二面过了！你听着就行'])
    expect(localReply(text, 'warm').tone, text).toBe('bright');
  expect(localReply('分手了 别问那么多', 'bright').tone).toBe('gentle');
});

test('005.12 · 说的是别人、或者在请它出主意，照常聊', () => {
  for (const text of [
    '别问 问就是后悔',
    '别劝他了 他自己会想明白的',
    '我劝她别分手 她不听',
    '面试官问了我一堆问题 头都大了',
    '今天客户一下问了好多 我都答上来了',
    '孩子一天到晚问为什么 问得我头疼',
    '你给我出个主意呗 送老妈啥好',
    '你帮我想想办法呗 这锅刷不干净',
    '他让我别问 我就没问',
    '她说 你别问',
    '听歌呢 循环了一下午'
  ])
    expect(wantsQuiet(text), text).toBeUndefined();
});

test('005.13 · 坏消息里带着「高兴」，语气不欢快；真高兴的照样庆祝', () => {
  for (const text of [
    '空欢喜一场 说好的活动又取消了',
    '刚开心没两分钟 房东来消息说要涨房租',
    '本来挺高兴的 结果车票没抢到',
    '白开心了 人家说名单弄错了',
    '乐了一上午 下午通知项目黄了',
    '高兴了十分钟。看到他发的消息',
    '好消息没撑过一晚上'
  ])
    expect(localReply(text, 'bright').tone, text).toBe('gentle');
  for (const text of ['高兴了一整天 到现在还在笑', '开心 今天抢到票了', '今天特别高兴 晚上还吃了火锅', '二面过了！'])
    expect(localReply(text, 'bright').tone, text).toBe('bright');
});

test.each([
  '你还笑得出来',
  '这么高兴干嘛',
  '你倒挺开心的',
  '高兴个什么劲',
  '有什么好高兴的',
  '你开心就好',
  '你就高兴吧',
  '看把你高兴的',
  'What are you so happy about',
  'Glad you find it funny'
])('005.13 · 责怪里的高兴不是好心情：%s', input => {
  expect(emotion(input, baseline, 0).tone).not.toBe('bright');
  expect(localReply(input, 'bright').tone).not.toBe('bright');
});
test.each(['我好开心', '今天真高兴 你也替我高兴吧', '我考上了 太高兴了', 'I am so happy'])(
  '005.13 · 真的高兴照样听得出：%s',
  input => expect(localReply(input, emotion(input, baseline, 0).tone).tone).toBe('bright')
);
