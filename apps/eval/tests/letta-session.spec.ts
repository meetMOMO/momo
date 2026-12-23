import { expect, test } from 'vitest';
import { ReplyCleanupError, discardReply, replyOnce, uniqueConversation } from '../dist/letta-session.js';

// In-memory SDK stand-in. Deleting an agent removes its conversations, as the local backend does.
const missing = () => Object.assign(new Error('Not Found'), { status: 404 });

function fake({
  deleteFails = false,
  keepsAgent = false,
  keepsConversation = false,
  result = 'OK',
  conversationError = undefined as Error | undefined,
  agentError = undefined as Error | undefined
} = {}) {
  const agents = new Set<string>();
  const conversations = new Map<string, string>();
  const calls: string[] = [];
  let n = 0;
  const client: any = {
    createAgent: async () => {
      const id = 'agent-' + ++n;
      agents.add(id);
      return id;
    },
    conversations: {
      create: async ({ agentId }: { agentId: string }) => {
        const id = 'conv-' + ++n;
        conversations.set(id, agentId);
        return { id, agent_id: agentId };
      },
      retrieve: async (id: string) => {
        if (conversationError) throw conversationError;
        if (!conversations.has(id)) throw missing();
        return { id };
      }
    },
    agents: {
      delete: async (id: string) => {
        calls.push('delete ' + id);
        if (deleteFails) throw new Error('delete failed');
        if (!keepsAgent) agents.delete(id);
        if (!keepsConversation) for (const [conv, owner] of conversations) if (owner === id) conversations.delete(conv);
      },
      retrieve: async (id: string) => {
        if (agentError) throw agentError;
        if (!agents.has(id)) throw missing();
        return { id };
      }
    },
    resumeSession: (id: string) => ({
      send: async () => {
        calls.push('send ' + id);
      },
      stream: async function* () {
        yield { type: 'result', success: true, conversationId: id, result };
      },
      close: () => {
        calls.push('close ' + id);
      }
    })
  };
  return { client, agents, conversations, calls };
}

const run = (env: ReturnType<typeof fake>) => {
  const receipts: any[] = [];
  const result = replyOnce(env.client, {}, 'hi', uniqueConversation(new Set()), { receipt: r => receipts.push(r) });
  return { result, receipts };
};

test('every reply deletes its agent and conversation and returns a receipt', async () => {
  const env = fake();
  for (let i = 0; i < 3; i++) {
    const { result, receipts } = run(env);
    const { reply, receipt } = await result;
    expect(reply).toBe('OK');
    expect(receipt).toMatchObject({ state: 'cleaned' });
    expect(receipts).toEqual([receipt]);
    // The session is closed before the agent is deleted, and nothing is left afterwards.
    expect(env.calls.slice(-2)).toEqual(['close ' + receipt.conversationId, 'delete ' + receipt.agentId]);
    expect(env.agents.size).toBe(0);
    expect(env.conversations.size).toBe(0);
  }
});

test('a failed reply is still cleaned, and the original error survives', async () => {
  const env = fake({ result: '   ' });
  const { result, receipts } = run(env);
  await expect(result).rejects.toThrow('Missing final result');
  expect(receipts).toHaveLength(1);
  expect(receipts[0].state).toBe('cleaned');
  expect(env.agents.size).toBe(0);
  expect(env.conversations.size).toBe(0);
});

test.each([
  ['delete call fails', { deleteFails: true }],
  ['agent still listed', { keepsAgent: true }],
  ['conversation still readable', { keepsConversation: true }]
])('uncleaned session (%s) withholds the reply and records a failed receipt', async (_name, options) => {
  const env = fake(options);
  const { result, receipts } = run(env);
  const error = await result.then(
    () => undefined,
    e => e
  );
  expect(error).toBeInstanceOf(ReplyCleanupError);
  expect(error.receipt.state).toBe('failed');
  expect(receipts).toEqual([error.receipt]);
});

test.each([
  ['conversation lookup fails with a transient error', { conversationError: new Error('socket hang up') }],
  ['conversation lookup answers 5xx', { conversationError: Object.assign(new Error('Bad Gateway'), { status: 502 }) }],
  ['agent lookup times out', { agentError: new Error('timeout') }],
  ['agent lookup cannot resolve the host', { agentError: new Error('getaddrinfo ENOTFOUND localhost') }],
  ['conversation lookup times out after 404 ms', { conversationError: new Error('timeout after 404 ms') }]
])('%s: absence is not proven, the reply is withheld and the receipt is failed', async (_name, options) => {
  const env = fake(options);
  const { result, receipts } = run(env);
  const error = await result.then(
    () => undefined,
    e => e
  );
  expect(error).toBeInstanceOf(ReplyCleanupError);
  expect(receipts).toEqual([error.receipt]);
  expect(error.receipt.state).toBe('failed');
});

test('a text-only not-found from the local app-server counts as absent', async () => {
  const env = fake();
  const plain = (text: string) => async () => {
    throw new Error(text);
  };
  env.client.agents.retrieve = plain('Failed to retrieve agent: agent not found');
  // The HTTP client's text form of a 404 without a body.
  env.client.conversations.retrieve = plain('404 status code (no body)');
  const { reply, receipt } = await run(env).result;
  expect(reply).toBe('OK');
  expect(receipt.state).toBe('cleaned');
});

test('a failed cleanup can be retried and then reports cleaned', async () => {
  const env = fake({ deleteFails: true });
  const { result } = run(env);
  const { receipt } = await result.catch(e => e);
  expect(env.agents.size).toBe(1);
  env.client.agents.delete = async (id: string) => {
    env.agents.delete(id);
    for (const [conv, owner] of env.conversations) if (owner === id) env.conversations.delete(conv);
  };
  expect(await discardReply(env.client, receipt.agentId, receipt.conversationId)).toMatchObject({ state: 'cleaned' });
  expect(env.agents.size).toBe(0);
});
