import assert from 'node:assert/strict';
import { test } from 'node:test';
import { retrievalEvidence } from './comparison-evidence.mjs';

const a = { id: 'X1', language: 'zh-CN', recall: '我叫什么，我喜欢什么？', profile: { name: '甲甲', hobby: '摄影' } };
const b = { ...a, id: 'X2', profile: { ...a.profile, name: '乙乙' } };
const c = {
  id: 'X3',
  language: 'en',
  recall: 'What is my name and what do I like?',
  profile: { name: '丙丙', hobbyEn: 'drawing' }
};
const prompt = { input: a.recall, userName: '甲甲', context: ['你提到的称呼是甲甲。', '你提过自己喜欢摄影。'] };
const sdk = {
  input: [
    { role: 'developer', content: [{ text: '用户叫甲甲，喜欢摄影。' }] },
    { role: 'user', content: [{ text: 'metadata' }, { text: a.recall }] }
  ]
};

async function run(tracker, sample, send) {
  const arm = tracker.wrap({ identity: async () => ({ open: async () => ({ send }) }) });
  const identity = await arm.identity(sample.profile, sample.language);
  await (await identity.open()).send(sample.recall);
}

test('208 · 绑定身份而非追问或顺序。控制题不计分，检索和已审回复分列且不保留原文', async () => {
  const tracker = retrievalEvidence([a, b, c]);
  await run(tracker, c, () =>
    tracker.product({
      input: c.recall,
      userName: '丙丙',
      context: ['You said your name is 丙丙.', 'You mentioned that you like drawing.']
    })()
  );
  await run(tracker, b, () => tracker.sdk({ instructions: '用户叫乙乙，喜欢摄影。', input: [sdk.input[1]] })());
  await run(tracker, a, () => tracker.sdk(sdk)());
  await run(tracker, { ...a, profile: { ...a.profile } }, () => tracker.product(prompt)());
  assert.deepEqual(tracker.report({ retrieval: { passed: 1, of: 3 } }), {
    contextRetrieval: { passed: 3, of: 3, failed: [] },
    approvedRecall: { passed: 1, of: 3 }
  });
});

test('208 · 串题、重复调用、未完成、遗漏、错题或用户输入夹带资料都不能通过', async () => {
  for (const capture of [
    t => t.sdk({ ...sdk, instructions: '用户叫乙乙，喜欢摄影。' })(),
    t => t.sdk({ input: [{ role: 'user', content: [{ text: '用户叫甲甲，喜欢摄影。' }, { text: a.recall }] }] })(),
    t => t.product({ ...prompt, input: '其他追问' })(),
    t => t.product({ ...prompt, userName: '乙乙' })(),
    t => t.product(prompt),
    t => {
      const first = t.product(prompt);
      t.product(prompt)();
      first();
    }
  ]) {
    const t = retrievalEvidence([a, b, c]);
    await run(t, a, () => capture(t));
    await run(t, b, () => t.sdk(sdk)());
    assert.deepEqual(t.report({}).contextRetrieval, { passed: 0, of: 3, failed: ['X1', 'X2', 'X3'] });
  }
  assert.throws(() => retrievalEvidence([a, a]));
});
