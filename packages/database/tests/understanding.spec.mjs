import { describe, expect, test } from 'vitest';
import {
  intentAlerts,
  intentLimitsFrom,
  parseIntent,
  resolveIntent,
  ruleIntent,
  traitReady,
  traitUncertain,
  validateExtraction
} from '../dist/index.js';

const person = (over = {}) => ({
  mention: '我姐',
  name: '林悦',
  relation: 'sibling',
  polarity: 'affirm',
  speaker: 'self',
  evidence: '我姐林悦下个月搬去杭州',
  confidence: 0.9,
  ...over
});
const trait = (over = {}) => ({
  category: 'routine',
  value: '长期夜班',
  stability: 'stated_stable',
  evidence: '我上夜班上了三年了',
  confidence: 0.9,
  ...over
});
const out = (people = [], traits = []) => JSON.stringify({ people, traits });

describe('009 · 当轮意图', () => {
  test.each([
    ['难过，先听我说。', 'vent'],
    ['I just need to vent, work has been brutal.', 'vent'],
    ['给我点建议吧，周末要见家长。', 'advice'],
    ['What should I do about my noisy neighbor?', 'advice'],
    ['以后我分享小事，别每次都用问题结尾。', 'correct'],
    ['17 乘 23 等于多少？', 'task'],
    ['What is 17 times 23?', 'task']
  ])('已验收的规则直接判定：%s → %s', (input, label) => {
    expect(ruleIntent(input)).toBe(label);
    expect(resolveIntent(input, { result: { label: 'share', confidence: 0.99 }, version: 'm', ms: 5 })).toMatchObject({
      label,
      source: 'rule',
      confidence: 1
    });
  });

  test('规则未覆盖时采用高置信模型标签，低置信记为 other', () => {
    const input = '你还记得我喜欢什么吗？';
    expect(ruleIntent(input)).toBeUndefined();
    expect(resolveIntent(input, { result: { label: 'recall', confidence: 0.8 }, version: 'm', ms: 40 })).toEqual({
      label: 'recall',
      confidence: 0.8,
      source: 'model',
      version: 'm',
      ms: 40
    });
    expect(resolveIntent(input, { result: { label: 'recall', confidence: 0.4 }, version: 'm', ms: 40 })).toMatchObject({
      label: 'other',
      source: 'fallback'
    });
  });

  test('超时、错误和非法输出回退为 other 并记录故障类型，没有模型时为 fallback', () => {
    for (const fault of ['timeout', 'error', 'invalid'])
      expect(resolveIntent('今天的晚霞很好看', { result: fault, version: 'm', ms: 300 })).toMatchObject({
        label: 'other',
        source: `fault:${fault}`
      });
    expect(resolveIntent('今天的晚霞很好看', undefined)).toMatchObject({ label: 'other', source: 'fallback' });
  });

  test('模型输出只接受白名单标签和 0 到 1 的置信度', () => {
    expect(parseIntent('{"label":"vent","confidence":0.7}')).toEqual({ label: 'vent', confidence: 0.7 });
    expect(parseIntent({ label: 'admin', confidence: 0.9 })).toBeUndefined();
    expect(parseIntent('{"label":"vent","confidence":7}')).toBeUndefined();
    expect(parseIntent('not json')).toBeUndefined();
  });

  test('故障率或延迟超限时告警，样本不足不告警', () => {
    const base = {
      total: 40,
      rule: 10,
      model: 25,
      fallback: 0,
      timeout: 0,
      error: 0,
      invalid: 0,
      p95Ms: 120,
      labels: {}
    };
    expect(intentAlerts(base)).toEqual([]);
    expect(intentAlerts({ ...base, model: 20, timeout: 5 })).toEqual(['intent_faults']);
    expect(intentAlerts({ ...base, p95Ms: 900 })).toEqual(['intent_latency']);
    expect(intentAlerts({ ...base, model: 3, timeout: 3, p95Ms: 900 })).toEqual([]);
  });

  test('D-08 · 开发机可以单独设置延迟告警，非法值沿用部署限额', () => {
    const base = {
      total: 40,
      rule: 10,
      model: 25,
      fallback: 0,
      timeout: 0,
      error: 0,
      invalid: 0,
      p95Ms: 1800,
      labels: {}
    };
    expect(intentAlerts(base, intentLimitsFrom({}))).toEqual(['intent_latency']);
    expect(intentAlerts(base, intentLimitsFrom({ MOMO_INTENT_P95_MS: '2500' }))).toEqual([]);
    expect(intentLimitsFrom({ MOMO_INTENT_P95_MS: 'fast' }).p95Ms).toBe(300);
  });
});

describe('110 · 人物候选校验', () => {
  test('本人陈述的直接关系成为新人物候选', () => {
    expect(validateExtraction('我姐林悦下个月搬去杭州。', out([person()]))).toEqual({
      people: [{ action: 'new', name: '林悦', alias: '我姐', relation: 'sibling', evidence: '我姐林悦下个月搬去杭州' }],
      traits: [],
      rejected: []
    });
  });

  test.each([
    ['证据不在原文', '我姐林悦下个月搬去杭州。', person({ evidence: '我姐林悦是医生' }), 'evidence'],
    ['名字不在原文', '我姐下个月搬去杭州。', person({ evidence: '我姐下个月搬去杭州' }), 'evidence'],
    ['白名单外关系', '我姐林悦下个月搬去杭州。', person({ relation: 'enemy' }), 'relation'],
    ['低置信', '我姐林悦下个月搬去杭州。', person({ confidence: 0.3 }), 'confidence'],
    [
      '转述',
      '朋友说她老板很凶。',
      person({ mention: '老板', name: null, relation: 'manager', evidence: '朋友说她老板很凶' }),
      'speaker'
    ],
    ['模型标为转述', '我姐林悦下个月搬去杭州。', person({ speaker: 'quoted' }), 'speaker'],
    [
      '假设',
      '要是我有个哥哥就好了。',
      person({ mention: '哥哥', name: null, evidence: '要是我有个哥哥就好了' }),
      'hypothetical'
    ],
    [
      '人物之间的关系',
      '我哥的同学小李来家里吃饭。',
      person({ mention: '小李', name: '小李', relation: 'friend', evidence: '我哥的同学小李来家里吃饭' }),
      'indirect'
    ],
    [
      '否认且无已确认关系',
      '他不是我男朋友。',
      person({ mention: '男朋友', name: null, relation: 'partner', polarity: 'negate', evidence: '他不是我男朋友' }),
      'negation'
    ],
    [
      '肯定句里带否定',
      '他不是我男朋友。',
      person({ mention: '男朋友', name: null, relation: 'partner', evidence: '他不是我男朋友' }),
      'negation'
    ],
    [
      '敏感内容整条丢弃',
      '我妈下周要做手术。',
      person({ mention: '我妈', name: null, relation: 'mother', evidence: '我妈下周要做手术' }),
      'excluded'
    ],
    ['结构不完整', '我姐林悦下个月搬去杭州。', { mention: '我姐' }, 'shape']
  ])('%s → 丢弃', (_, input, claim, reason) => {
    const result = validateExtraction(input, out([claim]));
    expect(result.people).toEqual([]);
    expect(result.rejected).toEqual([{ kind: 'person', index: 0, reason }]);
  });

  test('非法输出整体丢弃', () => {
    for (const raw of ['not json', '{"people":[]}', undefined, '[]'])
      expect(validateExtraction('我姐林悦搬家了', raw)).toEqual({
        people: [],
        traits: [],
        rejected: [{ kind: 'output', index: 0, reason: 'output' }]
      });
  });

  const partner = { id: 'p1', name: '阿杰', aliases: ['男朋友'], relation: 'partner' };
  test('结束只能指向已确认的关系', () => {
    const claim = person({
      mention: '阿杰',
      name: '阿杰',
      relation: 'partner',
      polarity: 'end',
      evidence: '我们分手了'
    });
    expect(validateExtraction('我们分手了。', out([claim]), [partner]).people).toEqual([
      { action: 'end', personId: 'p1', relation: 'partner', evidence: '我们分手了' }
    ]);
    expect(validateExtraction('我们分手了。', out([claim])).rejected[0].reason).toBe('negation');
  });

  test('同名同关系补别名或去重，同名不同关系另建人物，不自动合并', () => {
    const wang = { id: 'w1', name: '小王', aliases: ['同事小王'], relation: 'colleague' };
    const again = person({ mention: '同事小王', name: '小王', relation: 'colleague', evidence: '同事小王请我吃饭' });
    expect(validateExtraction('同事小王请我吃饭', out([again]), [wang]).rejected[0].reason).toBe('duplicate');
    const alias = person({ mention: '老王', name: '小王', relation: 'colleague', evidence: '老王就是小王' });
    expect(validateExtraction('老王就是小王', out([alias]), [wang]).people).toEqual([
      { action: 'alias', personId: 'w1', alias: '老王', evidence: '老王就是小王' }
    ]);
    const classmate = person({ mention: '同学小王', name: '小王', relation: 'classmate', evidence: '同学小王结婚了' });
    expect(validateExtraction('同学小王结婚了', out([classmate]), [wang]).people[0]).toMatchObject({
      action: 'new',
      relation: 'classmate'
    });
  });

  test('原文里没有支持该关系的称谓时丢弃', () => {
    const wrong = person({ relation: 'manager' });
    expect(validateExtraction('我姐林悦下个月搬去杭州。', out([wrong])).rejected[0].reason).toBe('unsupported');
    const bare = person({ mention: '小李', name: '小李', relation: 'friend', evidence: '小李来家里吃饭' });
    expect(validateExtraction('小李来家里吃饭。', out([bare])).rejected[0].reason).toBe('unsupported');
  });

  // Found while writing the expanded evaluation set (MOMO-US-209).
  test.each([
    [
      '我室友的猫今天跳上了我的床。',
      person({ mention: '猫', name: null, relation: 'pet', evidence: '我室友的猫今天跳上了我的床' }),
      'indirect'
    ],
    [
      "My sister's boyfriend Sam fixed my bike.",
      person({ mention: 'Sam', name: 'Sam', relation: 'friend', evidence: "My sister's boyfriend Sam fixed my bike." }),
      'indirect'
    ],
    [
      "I don't have any siblings.",
      person({ mention: 'siblings', name: null, relation: 'sibling', evidence: "I don't have any siblings." }),
      'negation'
    ],
    ['我哥欠了一大笔债。', person({ mention: '我哥', name: null, evidence: '我哥欠了一大笔债' }), 'excluded'],
    [
      'My friend Mia is seeing a therapist.',
      person({
        mention: 'My friend',
        name: 'Mia',
        relation: 'friend',
        evidence: 'My friend Mia is seeing a therapist.'
      }),
      'excluded'
    ]
  ])('扩充评估集发现的漏洞：%s', (input, claim, reason) => {
    const result = validateExtraction(input, out([claim]));
    expect(result.people).toEqual([]);
    expect(result.rejected[0].reason).toBe(reason);
  });

  test('同一称谓下名字不同的是另一个人，不合并', () => {
    const lena = { id: 'l1', name: 'Lena', aliases: ['sister', 'my sister'], relation: 'sibling' };
    const kate = person({ mention: 'sister', name: 'Kate', evidence: 'My other sister Kate is coming home too.' });
    expect(validateExtraction('My other sister Kate is coming home too.', out([kate]), [lena]).people[0]).toMatchObject(
      {
        action: 'new',
        name: 'Kate'
      }
    );
  });

  test('宠物按 pet 记录', () => {
    const cat = person({ mention: '我家猫', name: '团子', relation: 'pet', evidence: '我家猫叫团子' });
    expect(validateExtraction('我家猫叫团子。', out([cat])).people[0]).toMatchObject({
      action: 'new',
      relation: 'pet'
    });
  });
});

describe('111 · 画像候选校验与证据门槛', () => {
  test('明确的长期陈述成为候选，单次状态和白名单外类别丢弃', () => {
    expect(validateExtraction('我上夜班上了三年了。', out([], [trait()])).traits).toHaveLength(1);
    // Without 我 the claim is rejected earlier as not about the user (speaker). Keep 我 to test the one-off rule.
    const once = trait({ category: 'diet', value: '火锅', stability: 'once', evidence: '我今天想吃火锅' });
    expect(validateExtraction('我今天想吃火锅。', out([], [once])).rejected[0].reason).toBe('transient');
    const mislabelled = trait({ category: 'diet', value: '火锅', stability: 'recurring', evidence: '我今天想吃火锅' });
    expect(validateExtraction('我今天想吃火锅。', out([], [mislabelled])).rejected[0].reason).toBe('transient');
    const health = trait({ category: 'health', evidence: '我上夜班上了三年了' });
    expect(validateExtraction('我上夜班上了三年了。', out([], [health])).rejected[0].reason).toBe('category');
    const sensitive = trait({ category: 'routine', value: '失眠', evidence: '我最近失眠很严重' });
    expect(validateExtraction('我最近失眠很严重。', out([], [sensitive])).rejected[0].reason).toBe('excluded');
  });

  // Outputs recorded from qwen3:1.7b in the first evaluation run. Each one quoted the input, so only the
  // grounding and first-person checks stop them.
  test.each([
    ['他不是我男朋友。', trait({ value: 'once', evidence: '他不是我男朋友。' }), 'speaker'],
    [
      '我昨天没怎么吃东西。',
      trait({ category: 'routine', value: '吃饭', evidence: '我昨天没怎么吃东西' }),
      'unsupported'
    ],
    ['他不是我男朋友。', trait({ category: 'diet', value: 'once', evidence: '他不是我男朋友。' }), 'speaker'],
    ['周末去看我姐。', trait({ value: '周末', stability: 'recurring', evidence: '周末去看我姐' }), 'speaker'],
    [
      "My brother's friend Leo came over.",
      trait({ category: 'diet', value: 'vegetarian', evidence: "My brother's friend Leo came over." }),
      'speaker'
    ],
    [
      '我哥的同学小李来家里吃饭。',
      trait({ category: 'diet', value: '吃饭', stability: 'recurring', evidence: '我哥的同学小李来家里吃饭。' }),
      'speaker'
    ],
    ['林悦每天六点起床。', trait({ value: '早起', evidence: '林悦每天六点起床' }), 'speaker']
  ])('画像必须描述用户本人且有原文依据：%s', (input, claim, reason) => {
    const result = validateExtraction(input, out([], [claim]));
    expect(result.traits).toEqual([]);
    expect(result.rejected[0].reason).toBe(reason);
  });

  const at = h => new Date(Date.UTC(2026, 11, 17) + h * 3_600_000);
  test('两个会话相隔 24 小时才提出，同一会话重复只算一次', () => {
    const r = (conversationId, h) => ({ conversationId, at: at(h), stability: 'recurring' });
    expect(traitReady([r('a', 0)])).toBe(false);
    expect(traitReady([r('a', 0), r('a', 30)])).toBe(false);
    expect(traitReady([r('a', 0), r('b', 23)])).toBe(false);
    expect(traitReady([r('a', 0), r('b', 24)])).toBe(true);
    expect(traitReady([{ conversationId: 'a', at: at(0), stability: 'stated_stable' }])).toBe(true);
  });

  test('省略主语的分句也算本人，只要整条消息是第一人称', () => {
    const remote = trait({ category: 'work_style', value: '远程办公', evidence: '平时在家远程办公' });
    expect(validateExtraction('我一个人住，平时在家远程办公。', out([], [remote])).traits).toHaveLength(1);
  });

  test('180 天无新证据标记为不确定', () => {
    expect(traitUncertain(at(0), at(179 * 24))).toBe(false);
    expect(traitUncertain(at(0), at(180 * 24))).toBe(true);
  });
});
