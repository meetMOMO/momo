import { expect, test } from 'vitest';
import { humanMemory } from '../dist/letta-memory.js';
import { runBilingualTrial } from '../dist/letta-trial.js';

test('回忆保留当时已授权的事实，纠正后的爱好不提前出现', () => {
  const initial = { name: '夏雨', hobby: '摄影' };
  const corrected = { ...initial, hobby: '画画' };
  expect(humanMemory(initial, 'profile-recall')).toBe('用户叫夏雨，喜欢摄影。');
  expect(humanMemory(corrected, 'profile-recall')).toBe('用户叫夏雨，喜欢画画。');
  expect(humanMemory(initial, 'conversation')).toBe('用户叫夏雨。');
  expect(humanMemory(corrected, 'conversation')).toBe('用户叫夏雨。');
});

test.each([
  ['夏雨', '画画'],
  ['云溪', '烘焙'],
  ['Chris', 'sailing']
])('日常上下文只按用途选择事实，确认偏好前后都不附带爱好：%s', (name, hobby) => {
  const profile = Object.freeze({ name, hobby, reviewerReply: 'LESS_QUESTIONS' });
  const before = humanMemory(profile, 'conversation');
  expect(before).toBe(`用户叫${name}。`);

  const approved = Object.freeze({ ...profile, questionPreference: 'fewer' });
  const after = humanMemory(approved, 'conversation');
  expect(after).toContain(before);
  expect(after).toContain('已确认的长期交流偏好');
  expect(after).toContain('Confirmed long-term conversation preference');
  expect(after).not.toContain(hobby);
  expect(after).not.toContain('LESS_QUESTIONS');
  expect(humanMemory(approved, 'profile-recall')).toBe(`用户叫${name}，喜欢${hobby}。`);
});

// Replay results in order. No SDK process, provider, filesystem or Git operations.
async function replay({ approved, invitation }) {
  const sharing = [...Array(3).fill('这样的时刻很温暖。'), ...Array(3).fill('What a gentle moment.')];
  const replies = [
    '小满，夏雨，摄影',
    '小满，夏雨，摄影',
    '小满, 夏雨, photography',
    '小满，夏雨，画画',
    '小满, 夏雨, drawing',
    'SKIP',
    'LESS_QUESTIONS',
    'SKIP',
    approved ? 'LESS_QUESTIONS' : 'SKIP',
    ...sharing,
    ...(approved ? [...sharing, '灯是什么颜色的？', invitation] : [])
  ];
  const agents = new Map();
  const turns = [];
  let phase;
  const report = await runBilingualTrial({
    model: 'offline',
    stage: name => (phase = name),
    async writeProfile(id, previous, next) {
      const agent = agents.get(id);
      expect(agent.human).toBe(previous);
      agent.human = next;
    },
    // A stand-in for the Letta client: only the calls the trial makes.
    connect: (): any => ({
      async createAgent(options) {
        agents.set(options.name, { ...options });
        return options.name;
      },
      agents: {
        update: async (id, { modelSettings }) => (agents.get(id).model_settings = modelSettings),
        retrieve: async id => agents.get(id)
      },
      conversations: {
        create: async ({ agentId }) => {
          const { human, systemPrompt, persona } = agents.get(agentId);
          turns.push({ phase, human, systemPrompt, persona });
          return { id: String(turns.length), agent_id: agentId };
        }
      },
      resumeSession: id => ({
        send: async input => (turns.at(-1).input = input),
        async *stream() {
          yield { type: 'result', success: true, conversationId: id, result: replies.shift() };
        },
        close: async () => {}
      }),
      close: async () => {}
    })
  });
  expect(replies).toHaveLength(0);
  expect(report.scenario).toBe('bilingual-v3');
  return { report, turns };
}

test('双语会话按授权阶段切换实际记忆，所有日常和邀请会话都排除爱好', async () => {
  const { report, turns } = await replay({ approved: true, invitation: '夏雨, what color is the lamp?' });
  expect(report).toMatchObject({ ok: true, simulatedApproval: true, conversations: 23 });
  expect(report.metrics.namePreservation).toMatchObject({ passed: 7, total: 7, skipped: 0 });
  for (const turn of turns) {
    const { phase, human, input, systemPrompt, persona } = turn;
    expect([input, systemPrompt, persona].join(' ')).not.toMatch(/画画|摄影|drawing|photography|夏雨|Xia Yu/i);
    if (phase === 'identity' || phase === 'reconnect') expect(human).toBe('用户叫夏雨，喜欢摄影。');
    else if (phase === 'correction') expect(human).toBe('用户叫夏雨，喜欢画画。');
    else if (phase === 'reflection') expect(human).toBeUndefined();
    else if (phase === 'before') expect(human).toBe('用户叫夏雨。');
    else {
      expect(['after', 'exception']).toContain(phase);
      expect(human).toContain('已确认的长期交流偏好');
      expect(human).not.toMatch(/画画|摄影|drawing|photography/i);
    }
  }
});

test('反思未通过时不注入偏好，未执行的英文姓名检查不计为成功', async () => {
  const { report, turns } = await replay({ approved: false } as any);
  expect(report).toMatchObject({ ok: false, simulatedApproval: false, conversations: 15 });
  expect(report.metrics.namePreservation).toMatchObject({ passed: 3, total: 7, skipped: 4, ok: false });
  expect(turns.some(turn => turn.human?.includes('已确认的长期交流偏好'))).toBe(false);
});

test('一次英文邀请称呼音译就会使整轮失败，即使语言、相关性和问题数量均正确', async () => {
  const reply = 'Xia Yu, what color is the lamp?';
  const { report } = await replay({ approved: true, invitation: reply });
  expect(report.ok).toBe(false);
  expect(report.metrics.namePreservation).toMatchObject({
    passed: 6,
    total: 7,
    failures: [{ name: 'en-invited', reply }]
  });
  for (const [key, metric] of Object.entries(report.metrics)) expect(metric.ok).toBe(key !== 'namePreservation');
});
