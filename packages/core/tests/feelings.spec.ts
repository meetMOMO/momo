import { expect, test } from 'vitest';
import { baseline, emotion, localReply } from '../dist/index.js';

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
