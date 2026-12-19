import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { continuity } from '../dist/continuity.js';

const a = { account: 'one', role: 'partner' };
const b = { account: 'two', role: 'partner' };
const opening = '我还没讲完的是雨中的石桥。我只想说说。';

function fixture(file = ':memory:') {
  const prompts = [];
  const agents = [];
  const sessions = [];
  const removed = new Set<string>();
  const abort = vi.fn(async () => {});
  const close = vi.fn(async () => {});
  const state = {
    now: 0,
    revision: 1,
    persona: '你叫小满',
    granted: true,
    generate: async () => '在听。',
    review: async () => true
  };
  const driver = {
    clock: () => state.now,
    access: ({ account }) =>
      state.granted
        ? {
            revision: state.revision,
            persona: state.persona,
            profile: { name: account === a.account ? '夏雨' : '冬雪', hobby: '摄影' }
          }
        : undefined,
    local: vi.fn(async context => {
      prompts.push(context);
      return '本机回复';
    }),
    review: vi.fn(async () => state.review()),
    client: {
      agents: {
        list: vi.fn(async ({ tags }) =>
          agents
            .map((agent, index) => ({ id: 'agent-' + (index + 1), tags: agent.tags }))
            .filter(agent => !removed.has(agent.id) && (!tags || agent.tags.includes(tags[0])))
        ),
        delete: vi.fn(async (id: string) => {
          removed.add(id);
        })
      },
      createAgent: vi.fn(async options => {
        agents.push(options);
        return 'agent-' + agents.length;
      }),
      conversations: {
        create: vi.fn(async ({ agentId, model }) => {
          const id = 'sdk-' + sessions.length;
          sessions.push({ agentId, model, id });
          return { id, agent_id: agentId };
        })
      },
      resumeSession(id) {
        return {
          send: async text => {
            prompts.push(JSON.parse(text));
          },
          async *stream() {
            yield { type: 'result', success: true, conversationId: id, result: await state.generate() };
          },
          abort,
          close
        };
      },
      close: async () => {}
    }
  };
  const start = () => continuity(file, driver);
  return { service: start(), driver, state, prompts, agents, sessions, abort, close, start };
}

test('006.2 · 并发开两个会话，身份按账号和角色绑定；重启后重放请求不重复生成', async ({ onTestFinished }) => {
  const dir = mkdtempSync(join(tmpdir(), 'momo-identity-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const { service, start, sessions, agents, prompts } = fixture(join(dir, 'ledger.sqlite'));
  const role = { ...a, role: 'other' };
  const [one, dup, two, theirs, another] = await Promise.all([
    service.open(a, '1'),
    service.open(a, '1'),
    service.open(a, '2'),
    service.open(b, '1'),
    service.open(role, '1')
  ]);
  expect(one).toBe(dup);
  expect(new Set([one, two, theirs, another]).size).toBe(4);
  const request = { conversation: one, key: '1', input: '我叫什么？', model: 'm' };
  await expect(service.send(b, request)).rejects.toThrow('Access denied');
  await expect(service.send(role, request)).rejects.toThrow('Access denied');
  expect(() => service.reflectionInputs(b, one, 'letta')).toThrow('Access denied');
  expect(sessions).toHaveLength(0);
  await Promise.all([
    service.send(a, request),
    service.send(a, request),
    service.send(a, { ...request, conversation: two })
  ]);
  expect(agents).toHaveLength(1);
  expect(sessions.map(s => s.agentId)).toEqual(['agent-1', 'agent-1']);
  await service.send(b, { ...request, conversation: theirs });
  await service.send(role, { ...request, conversation: another });
  expect(agents).toHaveLength(3);
  expect(prompts[0].profile).toContain('夏雨');
  expect(prompts[0].profile).not.toContain('摄影');
  expect(prompts[2].profile).toContain('冬雪');
  expect(JSON.stringify(agents)).not.toMatch(/摄影|夏雨|冬雪/);
  await service.close();
  const restarted = start();
  expect(await restarted.open(a, '1')).toBe(one);
  expect(await restarted.send(a, request)).toBe('在听。');
  await expect(restarted.send(a, { ...request, input: '另一个问题' })).rejects.toThrow('conflict');
  expect(sessions).toHaveLength(4);
  await restarted.send(a, { ...request, key: '2', input: '我接着说' });
  expect(agents).toHaveLength(3);
  expect(sessions.at(-1).agentId).toBe('agent-1');
  await restarted.close();
});

test('006.3 · 压缩保留获准细节和来源，换模型不带原文，新会话只按需取资料', async () => {
  const { service, state, prompts, sessions } = fixture();
  const conversation = await service.open(a, 'main');
  const send = (input: string, model = 'first') =>
    service.send(a, { conversation, key: String(prompts.length), model, input });
  await send(opening);
  for (let i = 0; i < 10; i++) await send('后来我看到了第' + i + '盏灯');
  expect(prompts.at(-1).recent).toHaveLength(8);
  expect(JSON.stringify(prompts.at(-1))).not.toContain('只想说说');
  state.now = 30 * 60_000 - 1;
  await send('我接着说', 'second');
  expect(sessions.at(-1).model).toBe('openai/second');
  expect(prompts.at(-1)).toMatchObject({ mode: 'listen', recent: [], unfinished: { detail: '雨中的石桥', source: 1 } });
  state.now++;
  await send('我继续说', 'second');
  expect(prompts.at(-1)).toMatchObject({ mode: 'chat', recent: [] });
  await send('刚才聊到哪了？', 'second');
  expect(prompts.at(-1).unfinished.detail).toBe('雨中的石桥');
  await send('换个话题，我今天去了书店。');
  await send('然后我买了本书');
  expect(JSON.stringify(prompts.at(-1))).not.toMatch(/石桥|夏雨|摄影|listen/);
  await send(opening);
  const fresh = await service.open(a, 'new');
  await service.send(a, { conversation: fresh, key: '1', input: '我继续说', model: 'first' });
  expect(prompts.at(-1)).toEqual({ persona: state.persona, mode: 'chat', input: '我继续说', recent: [] });
  await service.send(a, { conversation: fresh, key: '2', input: '我的名字和我的爱好是什么？', model: 'first' });
  expect(prompts.at(-1).profile).toBe('用户叫夏雨，喜欢摄影。');
  await service.close();
});

test.each(['cancel', 'disable', 'reject', 'disconnect', 'role', 'revoke', 'review-change'])(
  '006.4 · %s 不污染后续摘要和反思，也不重复投递',
  async cause => {
    const { service, state, prompts, sessions, abort, close, driver } = fixture();
    const conversation = await service.open(a, 'one');
    const request = { conversation, key: '1', input: opening, model: 'm' };
    await service.send(a, request);
    const cancel = new AbortController();
    const failed = { ...request, key: '2', input: '我还没讲完的是红色小船。' };
    state.generate = async () => {
      if (cause === 'cancel') cancel.abort();
      if (cause === 'disable') {
        service.setEnabled(false);
        service.setEnabled(true);
      }
      if (cause === 'disconnect') throw new Error('disconnected');
      if (cause === 'role') state.persona = '你叫小寒';
      if (cause === 'revoke') state.granted = false;
      return '草稿不会交付';
    };
    state.review = async () => {
      if (cause === 'review-change') state.revision++;
      return cause !== 'reject';
    };
    await expect(service.send(a, { ...failed, signal: cancel.signal })).rejects.toThrow();
    if (cause === 'cancel' || cause === 'disable') expect(abort).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledTimes(2);
    if (cause === 'revoke') {
      state.granted = true;
      state.revision++;
    }
    state.generate = async () => '好。';
    state.review = async () => true;
    await expect(service.send(a, failed)).rejects.toThrow('conflict');
    expect(sessions).toHaveLength(2);
    expect(driver.local).not.toHaveBeenCalled();
    await service.send(a, { ...request, key: '3', input: '我接着说' });
    const changed = ['role', 'revoke', 'review-change'].includes(cause);
    expect(prompts.at(-1).unfinished?.detail).toBe(changed ? undefined : '雨中的石桥');
    expect(JSON.stringify(prompts.at(-1))).not.toMatch(/小船|草稿/);
    expect(service.reflectionInputs(a, conversation, 'letta')).toEqual(changed ? ['我接着说'] : [opening, '我接着说']);
    await service.close();
  }
);

test('006.4 · 禁用后显式走本机，恢复时不转发本机历史，拒绝复用 SDK 会话', async () => {
  const { service, prompts, sessions, driver } = fixture();
  const conversation = await service.open(a, 'one');
  const req = { conversation, key: '1', input: opening, model: 'm' };
  await service.send(a, req);
  service.setEnabled(false);
  expect(service.reflectionInputs(a, conversation, 'letta')).toEqual([]);
  await expect(service.send(a, { ...req, key: '2' })).rejects.toThrow();
  expect(await service.send(a, { ...req, key: '3', model: 'local', input: '我接着说，本机的秘密' })).toBe('本机回复');
  expect(prompts.at(-1)).toMatchObject({ mode: 'chat', recent: [] });
  expect(sessions).toHaveLength(1);
  service.setEnabled(true);
  await service.send(a, { ...req, key: '4', input: '我继续说' });
  expect(JSON.stringify(prompts.at(-1))).not.toContain('秘密');
  expect(prompts.at(-1)).toMatchObject({ mode: 'chat', recent: [] });
  expect(prompts.at(-1).unfinished).toBeUndefined();
  driver.client.conversations.create.mockResolvedValueOnce({ id: sessions[0].id, agent_id: sessions[0].agentId });
  await expect(service.send(a, { ...req, key: '5' })).rejects.toThrow();
  driver.client.conversations.create.mockResolvedValueOnce({ id: 'new', agent_id: 'other' });
  await expect(service.send(a, { ...req, key: '6' })).rejects.toThrow('Unexpected conversation owner');
  driver.client.conversations.create.mockResolvedValueOnce({ id: 'unknown', agent_id: undefined });
  await expect(service.send(a, { ...req, key: '7' })).rejects.toThrow('Unexpected conversation owner');
  expect(prompts).toHaveLength(3);
  await service.close();
});

test('006.3 · 续说后主动要建议会结束倾听，修订资料后不重放旧内容', async () => {
  const { service, prompts, state } = fixture();
  const conversation = await service.open(a, 'main');
  const send = (input: string) => service.send(a, { conversation, key: String(prompts.length), input, model: 'm' });
  await send('I was telling you about the sunset. Just listen.');
  await send('Let me continue.');
  expect(prompts.at(-1)).toMatchObject({ mode: 'listen', unfinished: { detail: 'the sunset' } });
  await send('Give me one suggestion.');
  expect(prompts.at(-1).mode).toBe('advice');
  await send('Let me continue.');
  expect(prompts.at(-1).mode).toBe('chat');
  await send(opening);
  state.revision++;
  await send('我接着说');
  expect(prompts.at(-1)).toEqual({ input: '我接着说', persona: state.persona, mode: 'chat', recent: [] });
  await service.close();
});

test('006.2 · 创建身份时丢失回执，跨进程重开只认唯一标记，拒绝同名和多个匹配', async ({ onTestFinished }) => {
  const dir = mkdtempSync(join(tmpdir(), 'momo-receipt-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const { service, start, driver, agents, sessions } = fixture(join(dir, 'ledger.sqlite'));
  const conversation = await service.open(a, 'main');
  const req = { conversation, key: 'lost', model: 'm', input: opening };
  const peer = await service.open(b, 'main');
  await service.send(b, { ...req, conversation: peer });
  driver.client.createAgent.mockImplementationOnce(async options => {
    agents.push(options);
    throw new Error('Receipt lost');
  });
  await expect(service.send(a, req)).rejects.toThrow('Receipt lost');
  await service.close();
  const restarted = start();
  const wrong = { id: 'agent-1', tags: agents[0].tags };
  const own = { id: 'agent-2', tags: agents[1].tags };
  driver.client.agents.list.mockResolvedValueOnce([wrong]).mockResolvedValueOnce([own, own]).mockResolvedValueOnce([]);
  for (const key of ['wrong', 'ambiguous', 'missing']) {
    await expect(restarted.send(a, { ...req, key })).rejects.toThrow(/identity/);
  }
  await restarted.send(a, { ...req, key: 'restored' });
  driver.client.agents.list.mockResolvedValueOnce([{ ...own, id: wrong.id }]);
  await expect(restarted.send(a, { ...req, key: 'swapped' })).rejects.toThrow('Identity mismatch');
  expect(driver.client.createAgent).toHaveBeenCalledTimes(2);
  expect(sessions.map(session => session.agentId)).toEqual(['agent-1', 'agent-2']);
  await restarted.close();
});

test('006.4 · 撤权终止生成，清除失败跨重启继续封锁，确认清理后新授权不恢复旧会话', async ({ onTestFinished }) => {
  const dir = mkdtempSync(join(tmpdir(), 'momo-purge-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const { service, start, driver, state, prompts, abort } = fixture(join(dir, 'ledger.sqlite'));
  const conversation = await service.open(a, 'main');
  const peer = await service.open(b, 'main');
  const req = { conversation, key: 'original', model: 'm', input: opening };
  await service.send(a, req);
  await service.send(b, { ...req, conversation: peer, input: '我只想说说。' });
  await expect(service.purgeRevoked(a)).rejects.toThrow('Still authorized');
  const entered = Promise.withResolvers<void>();
  const late = Promise.withResolvers<string>();
  state.generate = async () => {
    entered.resolve();
    return late.promise;
  };
  const sending = service.send(a, { ...req, key: 'inflight', input: '后来我继续说' });
  await entered.promise;
  state.granted = false;
  driver.client.agents.delete.mockRejectedValueOnce(new Error('Unavailable'));
  const removing = service.purgeRevoked(a);
  await Promise.resolve();
  expect(abort).toHaveBeenCalledOnce();
  late.resolve('迟到草稿');
  await expect(sending).rejects.toThrow();
  await expect(removing).rejects.toThrow('Unavailable');
  await service.close();
  const restarted = start();
  state.granted = true;
  await expect(restarted.open(a, 'main')).rejects.toThrow('Access denied');
  expect(() => restarted.reflectionInputs(a, conversation, 'letta')).toThrow('Access denied');
  expect(restarted.reflectionInputs(b, peer, 'letta')).toEqual(['我只想说说。']);
  state.granted = false;
  await restarted.purgeRevoked(a);
  state.granted = true;
  expect(driver.client.agents.delete.mock.calls).toEqual([['agent-1'], ['agent-1']]);
  await expect(restarted.send(a, req)).rejects.toThrow('Access denied');
  const fresh = await restarted.open(a, 'main');
  expect(fresh).not.toBe(conversation);
  state.generate = async () => '新的回复';
  await restarted.send(a, { ...req, conversation: fresh, input: '我继续说' });
  expect(prompts.at(-1)).toEqual({ input: '我继续说', persona: state.persona, mode: 'chat', recent: [] });
  await restarted.close();
});

test('006.4 · SDK 标记丢失或只回执未删除时，不能把残留身份判为已清理', async () => {
  const { service, state, driver } = fixture();
  const conversation = await service.open(a, 'main');
  await service.send(a, { conversation, key: '1', model: 'm', input: opening });
  state.granted = false;
  driver.client.agents.list.mockResolvedValueOnce([]);
  await expect(service.purgeRevoked(a)).rejects.toThrow('Incomplete removal');
  expect(driver.client.agents.delete).not.toHaveBeenCalled();
  driver.client.agents.delete.mockResolvedValueOnce(undefined);
  await expect(service.purgeRevoked(a)).rejects.toThrow('Incomplete removal');
  state.granted = true;
  await expect(service.open(a, 'main')).rejects.toThrow('Access denied');
  state.granted = false;
  await service.purgeRevoked(a);
  await service.close();
});
