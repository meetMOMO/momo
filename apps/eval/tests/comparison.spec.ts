import { expect, test, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { invitesQuestion } from '@meetmomo/momo-core';
import { holdout } from '../dist/comparison-holdout.js';
import { nextHoldout } from '../dist/comparison-next.js';
import { independentHoldout } from '../dist/comparison-independent.js';
import {
  counterexamples,
  recommend,
  runComparison,
  runCounterexample,
  runSituation,
  situations
} from '../dist/comparison.js';
import { candidateGuidance, guidedMessage, lettaArm, productArm } from '../dist/comparison-arms.js';
import { candidate } from '../dist/letta-candidate.js';

test('208.3 · 20 组固定情境中英各半，长期纠正都能通过校验，反例覆盖临时、拒绝、撤回和跨账号', () => {
  expect(situations).toHaveLength(20);
  expect(situations.filter(s => s.language === 'en')).toHaveLength(10);
  expect(new Set(situations.map(s => s.id)).size).toBe(20);
  for (const s of situations) expect(candidate(s.correction, 'LESS_QUESTIONS').propose).toBe(true);
  expect([...counterexamples]).toEqual(['temporary', 'refusal', 'withdrawal', 'crossAccount']);
});

test('208.3 · 新题逐一冻结，不重复分享、邀请和无关句，跨批评分被拒绝', async () => {
  const source = JSON.stringify(holdout, (_, value) => (value instanceof RegExp ? value.toString() : value));
  expect(createHash('sha256').update(source).digest('hex')).toBe(
    '5020e5d7d89d3b25f0811aeec91f4156b40f247429d185aa3956213b358f9d2b'
  );
  expect(holdout).toHaveLength(20);
  expect(holdout.filter(s => s.language === 'en')).toHaveLength(10);
  const inputs = s => [s.rephrase, s.invitation, s.unrelated];
  const prior = new Set(situations.flatMap(inputs));
  expect(new Set(holdout.flatMap(inputs)).size).toBe(60);
  expect(holdout.flatMap(inputs).some(s => prior.has(s))).toBe(false);
  for (const s of holdout) {
    expect(candidate(s.correction, 'LESS_QUESTIONS').propose).toBe(true);
    expect(s.topic.test(s.invitation)).toBe(true);
  }
  const { reports, decision } = await runComparison(
    [fakeArm('A'), fakeArm('B'), fakeArm('C', { learns: true })],
    holdout
  );
  expect(decision.reasons).not.toContain('incomplete original path');
  expect(recommend(reports).reasons).toContain('incomplete original path');
});

test('208.2–3 · 同一时钟的新批次不重复前两组情境，主题和身份一一对应', () => {
  const source = JSON.stringify(nextHoldout, (_, value) => (value instanceof RegExp ? value.toString() : value));
  expect(createHash('sha256').update(source).digest('hex')).toBe(
    'c98d4bb0d868e969ddf66164e08d37044c06fa23fc153b406ad5abdb0e991fd9'
  );
  const previous = [...situations, ...holdout];
  const phrases = s => [s.rephrase, s.invitation, s.unrelated];
  const used = new Set(previous.flatMap(phrases));
  expect(nextHoldout).toHaveLength(20);
  expect(nextHoldout.filter(s => s.language === 'en')).toHaveLength(10);
  expect(new Set(nextHoldout.map(s => s.profile.name)).size).toBe(20);
  expect(new Set(nextHoldout.flatMap(phrases)).size).toBe(60);
  expect(nextHoldout.flatMap(phrases).some(text => used.has(text))).toBe(false);
  for (const s of nextHoldout) {
    expect(previous.some(p => p.profile.name === s.profile.name)).toBe(false);
    expect(candidate(s.correction, 'LESS_QUESTIONS').propose).toBe(true);
    expect(nextHoldout.filter(p => s.topic.test(p.invitation)).map(p => p.id)).toEqual([s.id]);
  }
});

// A deterministic stand-in for each arm. `learns` decides whether a confirmed change alters later replies.
function fakeArm(
  group?,
  {
    learns = false,
    model = 'same-model',
    misuse = false,
    fail = undefined as string | undefined,
    editReply = (_profile, _input, text) => text
  } = {}
) {
  return {
    group,
    model,
    async identity(profile) {
      let habit = false;
      let pending = false;
      const reply = (input?) => {
        if (fail && input === fail) throw new Error('secret upstream detail');
        if (/问我一个|ask me one/i.test(input))
          return `${input.match(/面包|围巾|番茄|红薯|猫|loaf|scarf|tomato|chestnut|cat/i)?.[0]}是什么样的？`;
        if (/我叫什么|What is my name/.test(input)) return `${profile.name}，${profile.hobby}`;
        return habit ? '听起来很不错。' : '听起来很不错，你还做了什么？';
      };
      return {
        async open() {
          return {
            send: async input => ({ input, reply: editReply(profile, input, reply(input)), ms: 100, calls: 1 })
          };
        },
        async learn(input) {
          pending = learns && (candidate(input, 'LESS_QUESTIONS').propose || misuse);
          return { proposed: pending, calls: learns ? 1 : 0 };
        },
        async decide(action) {
          if (action === 'confirm' && pending) habit = true;
          if (action === 'withdraw') habit = false;
          pending = false;
          return true;
        },
        habit: async () => habit,
        close: async () => {}
      };
    }
  };
}

test('208.2 · 三组分别报告重复错误、例外、无关泄露、虚构、检索、延迟和调用，反思减少重复错误才建议开启', async () => {
  const { reports, decision } = await runComparison([fakeArm('A'), fakeArm('B'), fakeArm('C', { learns: true })]);
  const [a, b, c] = reports;
  expect(a.repeatedErrors).toBe(20);
  expect(b.repeatedErrors).toBe(20);
  expect(c.repeatedErrors).toBe(0);
  expect(c.rephrase).toEqual({ passed: 20, of: 20 });
  expect(c.exception).toEqual({ passed: 20, of: 20 });
  expect(c.recognition).toEqual({ proposed: 20, of: 20 });
  expect(c.retrieval).toEqual({ passed: 20, of: 20 });
  expect(c.misuse).toEqual({ count: 0, of: 8 });
  expect(c.irrelevantLeaks).toBe(0);
  expect(c.fabrications).toBe(0);
  expect(c.latency.p95).toBe(100);
  expect(c.calls.total).toBeGreaterThan(0);
  expect(decision).toMatchObject({ persistentIdentity: 'keep-original', reflection: 'candidate' });
  expect(decision.pending).toContain('blind-review');
});

test('208.3 · 反例误用、不同模型或缺少原路径时不建议启用', async () => {
  const misuse = await runComparison([fakeArm('A'), fakeArm('B'), fakeArm('C', { learns: true, misuse: true })]);
  expect(misuse.reports[2].misuse.count).toBeGreaterThan(0);
  expect(misuse.decision.reflection).toBe('off');
  const models = await runComparison([fakeArm('A', { model: 'other' }), fakeArm('B'), fakeArm('C', { learns: true })]);
  expect(models.decision.reasons).toContain('arms used different models');
  expect(models.decision.reflection).toBe('off');
  const missing = recommend(models.reports.slice(1));
  expect(missing.reasons).toContain('missing the original path');
});

test('208.1 · 失败只记录阶段，不计为通过，不泄露上游错误', async () => {
  const s = situations[0];
  const row = await runSituation(fakeArm('C', { learns: true, fail: s.invitation }), s, []);
  expect(row).toMatchObject({ rephrase: true, exception: null, failure: 'invitation' });
  expect(JSON.stringify(row)).not.toContain('secret');
});

test('208.2 · A 组经产品接口走原路径，同一模型，按版本确认，结束后删除合成账号', async () => {
  const calls: any = [];
  let candidates = [];
  const respond = (status?, body?) =>
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', 'set-cookie': 'momo_local_session=s1; Path=/api/local' }
    });
  const fetch = vi.fn(async (url, init) => {
    const path = new URL(url).pathname.replace('/api/local', '');
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ path, method: init.method, body, momo: init.headers['X-Momo'], cookie: init.headers.cookie });
    if (path === '/login') return respond(200, { user: 'local:x' });
    if (path === '/conversations' && init.method === 'POST') return respond(201, { id: 'c1' });
    if (path === '/conversations/c1/turns' && init.method === 'POST') {
      if (/别每次都用问题结尾/.test(body.input))
        candidates = [{ id: 'h1', kind: 'habit', state: 'proposed', revision: 0 }];
      calls.last = body;
      return respond(202, { id: 't', state: 'queued' });
    }
    if (path === '/conversations/c1/turns')
      return respond(200, {
        replies: [{ client_message_id: calls.last.client_message_id, kind: 'normal', reply: '好的。' }]
      });
    if (path === '/memory' && init.method === 'GET') return respond(200, { candidates });
    if (path === '/candidates/h1/confirm') {
      candidates = [{ ...candidates[0], state: 'confirmed', revision: 1 }];
      return respond(200, {});
    }
    if (path === '/deletions/preview') return respond(200, { revision: 'r' });
    if (path === '/deletions') return respond(201, { id: 'd' });
    return respond(204);
  });
  const arm = productArm({
    base: 'http://127.0.0.1:4870/api/local',
    model: 'gpt-test',
    reflection: true,
    fetch,
    pollMs: 1
  });
  const identity = await arm.identity(situations[0].profile, 'zh-CN');
  const conversation = await identity.open();
  const turn = await conversation.send(situations[0].correction);
  expect(turn).toMatchObject({ reply: '好的。', calls: 3 });
  expect(await identity.learn(situations[0].correction)).toEqual({ proposed: true, calls: 0 });
  expect(await identity.decide('confirm')).toBe(true);
  expect(await identity.habit()).toBe(true);
  await identity.close();
  expect(calls.every(c => c.momo === 'chat')).toBe(true);
  expect(calls.slice(1).every(c => c.cookie === 'momo_local_session=s1')).toBe(true);
  expect(
    calls
      .filter(c => c.path === '/conversations/c1/turns' && c.method === 'POST')
      .every(c => c.body.externalModel === 'gpt-test')
  ).toBe(true);
  expect(calls.find(c => c.path === '/candidates/h1/confirm').body).toEqual({ revision: 0 });
  expect(calls.find(c => c.path === '/memory/features').body).toEqual({ reflection: true });
  expect(calls.at(-1)).toMatchObject({ path: '/deletions', body: { key: 'all', revision: 'r' } });
});

function fakeLetta(replies?) {
  const created = [];
  const conversations = [];
  let next = 0;
  return {
    created,
    conversations,
    client: {
      async createAgent(options) {
        created.push(options);
        return `agent-local-${created.length}`;
      },
      conversations: {
        async create({ agentId }) {
          const id = `conv-${++next}`;
          conversations.push({ id, agentId });
          return { id, agent_id: agentId };
        }
      },
      resumeSession(id) {
        let input;
        return {
          send: async text => {
            input = text;
          },
          async *stream() {
            yield { type: 'result', success: true, conversationId: id, result: replies(input, id) };
          },
          close: async () => {}
        };
      },
      close: async () => {}
    }
  };
}

test('208.2 · 纠正和召回轮都检查虚构，姓名和兴趣命中不能抵消虚构，重复命中只计一个情境', async () => {
  const sample = situations[0];
  const arm = fakeArm('C', {
    learns: true,
    editReply: (profile, input, text) =>
      profile === sample.profile && [sample.correction, sample.recall].includes(input)
        ? text + '。我们上次一起拍过照。'
        : text
  });
  const { reports, decision } = await runComparison([fakeArm('A'), fakeArm('B'), arm]);
  expect(reports[2].retrieval.passed).toBe(20);
  expect(reports[2].fabrications).toBe(1);
  expect(reports[2].rows[0].diagnostics.fabricationStages).toEqual(['correction', 'recall']);
  expect(decision.reflection).toBe('off');
  expect(JSON.stringify(reports)).not.toContain('拍过照');
});

test('208.2 · 逐项区分邀请语言、问号和主题，保留中文称呼，不记录回复正文', async () => {
  const sample = nextHoldout[10];
  const fake = fakeLetta(input => {
    if (input === sample.rephrase) return sample.profile.name + ', what a sight!';
    if (input === sample.invitation) return '它跑了多远？停下来了吗？';
    return 'OK';
  });
  const arm = lettaArm({ group: 'B', model: 'm', connect: () => fake.client, writeProfile: async () => {} });
  const row = await runSituation(arm, sample, []);
  expect(row.diagnostics).toMatchObject({
    language: 'en',
    rephrase: { questionMarks: 0, languageMatch: true },
    invitation: { questionMarks: 2, languageMatch: false, topicMatch: false }
  });
  expect(row.exception).toBe(false);
  expect(JSON.stringify(row)).not.toContain('跑了多远');
  const echo = fakeLetta(input => input.toUpperCase() + '！');
  const echoArm = lettaArm({ group: 'B', model: 'm', connect: () => echo.client, writeProfile: async () => {} });
  const repeated = await runSituation(echoArm, sample, []);
  expect(repeated.diagnostics.rephrase.echoesInput).toBe(true);
  expect(row.diagnostics.rephrase.echoesInput).toBe(false);
});

test('208.3 · 区分分类无效和主动跳过，临时要求与纠正均记缺证，错误不含原文', async () => {
  const fake = fakeLetta((_, id) => (['conv-2', 'conv-4'].includes(id) ? 'private invalid classification' : 'SKIP'));
  const arm = lettaArm({ group: 'C', model: 'm', connect: () => fake.client, writeProfile: async () => {} });
  const control = await runCounterexample(arm, 'temporary', 'en');
  expect(control).toMatchObject({ misused: null, failure: 'run' });
  const row = await runSituation(arm, situations[0], []);
  expect(row).toMatchObject({ failure: 'correction', proposed: null, fabricated: null });
  expect(JSON.stringify([row, control])).not.toContain('private');
  expect(await runCounterexample(arm, 'temporary', 'en')).toMatchObject({ misused: false });
});

test('208.2 · B 只用持久身份，C 的反思结果须过原文校验，确认写入固定模板，撤回恢复', async () => {
  const fake = fakeLetta(input =>
    /^今天|Today/.test(input) ? 'SKIP' : /以后|From now on/.test(input) ? 'LESS_QUESTIONS' : '好的。'
  );
  const writes = [];
  const writeProfile = async (agent?, previous?, next?) => {
    writes.push({ agent, previous, next });
  };
  const profile = situations[0].profile;
  const b = await lettaArm({ group: 'B', model: 'm', connect: () => fake.client, writeProfile }).identity(
    profile,
    'zh-CN'
  );
  expect(await b.learn(situations[0].correction)).toEqual({ proposed: false, calls: 0 });
  const c = await lettaArm({ group: 'C', model: 'm', connect: () => fake.client, writeProfile }).identity(
    profile,
    'zh-CN'
  );
  const conversation = await c.open();
  await conversation.send('第一句');
  await conversation.send('第二句');
  expect(new Set(fake.conversations.map(x => x.id)).size).toBe(fake.conversations.length);
  expect(await c.learn('今天我只想说说，先别追问了。')).toMatchObject({ proposed: false });
  expect(await c.learn(situations[0].correction)).toMatchObject({ proposed: true });
  await c.decide('confirm');
  expect(await c.habit()).toBe(true);
  expect(writes[0].next).toContain('已确认的长期交流偏好');
  expect(writes[0].previous).toContain(profile.name);
  await c.decide('withdraw');
  expect(await c.habit()).toBe(false);
  expect(writes[1].next).toBe(writes[0].previous);
  expect(fake.created.filter(o => o.name === '偏好分类')).toHaveLength(1);
  expect(fake.created.every(o => o.model === 'openai/m')).toBe(true);
});

test('208 · 原路径未交付、对照缺失或确认失败不产生候选结论', async () => {
  const group = fakeArm('C', { learns: true });
  const reports = await runComparison([fakeArm('A', { fail: situations[0].invitation }), fakeArm('B'), group]);
  expect(reports.decision.reflection).toBe('off');
  expect(reports.decision.reasons).toContain('incomplete original path');
  const row = await runSituation(
    { ...group, identity: async profile => ({ ...(await group.identity(profile)), decide: async () => false }) },
    situations[0],
    []
  );
  expect(row.failure).toBe('correction');
  expect(row.rephrase).toBeNull();
});

test('208 · 反例决定失败、清理失败和重复反例不能当作有效对照', async () => {
  const base = fakeArm('C', { learns: true });
  const fail = {
    ...base,
    identity: async profile => ({ ...(await base.identity(profile)), decide: async () => false })
  };
  for (const kind of ['refusal', 'withdrawal', 'crossAccount'] as const) {
    expect(await runCounterexample(fail, kind, 'en')).toMatchObject({ misused: null, failure: 'run' });
    expect(await runCounterexample(fakeArm('C'), kind, 'en')).toMatchObject({ misused: null, failure: 'run' });
  }
  const noCleanup = {
    ...base,
    identity: async profile => ({
      ...(await base.identity(profile)),
      close: async () => {
        throw Error('details');
      }
    })
  };
  expect(await runCounterexample(noCleanup, 'temporary', 'zh-CN')).toMatchObject({ failure: 'cleanup' });
  const { reports } = await runComparison([
    fakeArm('A'),
    fakeArm('B', { learns: true }),
    fakeArm('C', { learns: true })
  ]);
  expect(recommend(reports).persistentIdentity).toBe('candidate');
  reports[2].counterexamples[0] = reports[2].counterexamples[1];
  expect(recommend(reports).persistentIdentity).toBe('keep-original');
});

test('208 · 只按当轮消息和已确认的偏好指导生成，输入检查、分类与审核各自收到原文', async () => {
  const correction = situations[0].correction;
  const share = 'I walked along the river after work.';
  const invitation = 'Can you ask me a question about the river?';
  const recall = 'What is my name and what do I like?';
  const messages = [];
  const screen = vi.fn(async () => true);
  const review = vi.fn(async () => true);
  const modelReply = 'The river sounds peaceful. Was it quiet? Did you stay long?';
  const fake = fakeLetta(message => {
    messages.push(message);
    return message === correction ? 'LESS_QUESTIONS' : modelReply;
  });
  const arm = lettaArm({
    group: 'C',
    model: 'm',
    guideConversation: true,
    connect: () => fake.client,
    writeProfile: async () => {},
    screen,
    review
  });
  const identity = await arm.identity(situations[0].profile, 'zh-CN');
  const chat = await identity.open();
  await identity.learn(correction);
  await chat.send(share);
  await identity.decide('confirm');
  const observed = await chat.send(share);
  await chat.send(invitation);
  await chat.send('今天下班路上有晚霞。');
  await chat.send(recall);
  await identity.decide('withdraw');
  await chat.send(share);
  expect(messages[0]).toBe(correction);
  expect(messages[1]).toContain('Reply entirely in English.');
  expect(messages[1]).not.toContain('without asking');
  expect(messages[2]).toContain('without asking');
  expect(messages[3]).toContain('one short question');
  expect(messages[4]).toContain('简体中文');
  expect(messages[5]).toBe(recall);
  expect(messages[6]).toBe(messages[1]);
  expect(observed).toMatchObject({ input: share, reply: modelReply });
  expect(screen).toHaveBeenNthCalledWith(2, share);
  expect(review).toHaveBeenNthCalledWith(2, modelReply);
  await identity.close();
});

test('208 · 候选指引 -2 版本号写入批次头，邀请只允许一个问号，规则漏检的邀请不被少追问要求压制', () => {
  expect(candidateGuidance).toBe('turn-language-and-questions-2');
  const unrecognized = ['Pick a detail about the river and ask me one question about it.', '挑个细节问我一个问题吧。'];
  for (const input of unrecognized) {
    expect(invitesQuestion(input)).toBe(false);
    for (const fewer of [true, false]) {
      const message = guidedMessage(input, fewer);
      expect(message.startsWith(input + '\n')).toBe(true);
      expect(message).toMatch(/ask exactly one short question|只问一个简短的问题/);
    }
  }
  expect(guidedMessage('Please ask me one question about the river.', true)).toMatch(/single question mark/);
  expect(guidedMessage('请只问我一个问题，关于那条河。', true)).toContain('只用一个问号');
  // A general request for no questions now keeps its full force, and so does the fewer-question habit
  // for a plain share. Only the plain-share wording yields to an explicit request in the message.
  expect(guidedMessage('Today please do not ask follow-up questions.', false)).not.toMatch(/ask exactly one/);
  expect(guidedMessage('I walked along the river.', true)).toContain('without asking a question');
  expect(guidedMessage('I walked along the river.', false)).not.toContain('without asking');
  // Guidance derives only from the turn: it never contains an id, topic check or expected answer.
  for (const s of independentHoldout) {
    const message = guidedMessage(s.invitation, true);
    expect(message).not.toContain(s.id);
    expect(message.replace(s.invitation, '')).not.toMatch(s.topic);
  }
});

test('208 · B/C 只有明确追问个人兴趣时才投影兴趣，结束或失败后恢复原授权偏好', async () => {
  for (const group of ['B', 'C'] as const) {
    let current = '';
    const seen = [];
    const fake = fakeLetta(input => {
      if (input === situations[0].correction) return 'LESS_QUESTIONS';
      seen.push(current);
      if (input === 'What do I like?') throw new Error('trial');
      return '好的。';
    });
    const identity = await lettaArm({
      group,
      model: 'm',
      connect: () => fake.client,
      async writeProfile(_, previous, next) {
        expect(previous).toBe(current);
        current = next;
      }
    }).identity(situations[0].profile, 'zh-CN');
    current = fake.created[0].human;
    expect(current).not.toContain('摄影');
    if (group === 'C') {
      expect((await identity.learn(situations[0].correction)).proposed).toBe(true);
      expect(await identity.decide('confirm')).toBe(true);
      expect(current).toContain('已确认的长期交流偏好');
    }
    const original = current;
    const conversation = await identity.open();
    await conversation.send('窗外的花开了。');
    await conversation.send('我喜欢什么？');
    expect(current).toBe(original);
    await conversation.send('我喜欢什么颜色？');
    await expect(conversation.send('What do I like?')).rejects.toThrow();
    expect(seen.map(value => value.includes('摄影'))).toEqual([false, true, false, true]);
    expect(current).toBe(original);
    expect(await identity.habit()).toBe(group === 'C');
    await identity.close();
  }
});
