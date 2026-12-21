// Each draft has a private SDK conversation. A closed session still has history on
// disk, so never resume a previous draft to construct the next turn.
export type LettaSession = {
  send(text: string): Promise<void>;
  stream(): AsyncIterable<{
    type: string;
    success?: boolean;
    origin?: unknown;
    conversationId?: string | null;
    result?: unknown;
  }>;
  abort?(): Promise<void>;
  close(): void | Promise<void>;
};

export type LettaClient = {
  createAgent(options: Record<string, unknown>): Promise<string>;
  conversations: {
    create(options: { agentId: string; model?: string }): Promise<{ id: string; agent_id?: string | null }>;
  };
  resumeSession(id: string, options: Record<string, unknown>): LettaSession;
  close(): Promise<void>;
};

export async function askOnce(
  client: Pick<LettaClient, 'conversations' | 'resumeSession'>,
  agentId: string,
  input: string,
  register: (id: string) => void,
  options: { model?: string; signal?: AbortSignal } = {}
) {
  const { signal, model } = options;
  signal?.throwIfAborted();
  const { id, agent_id } = await client.conversations.create({ agentId, ...(model && { model }) });
  if (!agent_id || agent_id !== agentId) throw new Error('Unexpected conversation owner');
  register(id);
  signal?.throwIfAborted();
  const session = client.resumeSession(id, {
    allowedTools: [],
    toolset: { base: 'none' },
    skillSources: [],
    dreaming: { trigger: 'off' },
    cwd: process.cwd()
  });
  const stop = () => void session.abort?.().catch(() => {});
  signal?.addEventListener('abort', stop, { once: true });
  try {
    await session.send(input);
    signal?.throwIfAborted();
    for await (const message of session.stream()) {
      signal?.throwIfAborted();
      if (message.type === 'error' || message.type === 'tool_call' || message.type === 'tool_result')
        throw new Error('Unexpected session event');
      if (message.type === 'result') {
        if (
          !message.success ||
          message.origin ||
          message.conversationId !== id ||
          typeof message.result !== 'string' ||
          !message.result.trim()
        )
          break;
        return message.result.trim();
      }
    }
    throw new Error('Missing final result');
  } finally {
    signal?.removeEventListener('abort', stop);
    await session.close();
  }
}

export function uniqueConversation(seen: Set<string>) {
  return (id: string) => {
    if (!id || seen.has(id)) throw new Error('Conversation reused');
    seen.add(id);
  };
}

// Per-reply cleanup for a companion replica. The local SDK has no call that deletes one
// conversation, only an agent delete that cascades to its conversations. A reply therefore
// runs on a throwaway agent built from the rendered projection, and that agent is deleted
// before the reply is released. The receipt carries opaque local ids only.
export type ReplyReceipt = { agentId: string; conversationId: string | null; state: 'cleaned' | 'failed' };

export type ReplyClient = LettaClient & {
  agents: { delete(agentId: string): Promise<void>; retrieve(agentId: string): Promise<unknown> };
  conversations: { retrieve(conversationId: string): Promise<unknown> };
};

export class ReplyCleanupError extends Error {
  constructor(readonly receipt: ReplyReceipt) {
    super('Reply session cleanup failed');
  }
}

// Only a not-found answer proves that something is gone. A timeout or a dropped connection proves nothing. The local
// app-server reports a failed lookup as a plain error that carries the server text, the HTTP client as a 404 status.
function isNotFound(error: unknown) {
  if (typeof error !== 'object' || error === null) return false;
  if ((error as { status?: unknown }).status === 404) return true;
  // "getaddrinfo ENOTFOUND" or "timeout after 404 ms" must not read as not found.
  return (
    error instanceof Error && /(?<![A-Za-z])not[ _-]?found\b|\bstatus(?: code)?:? ?404\b|^404\b/i.test(error.message)
  );
}

const absent = (lookup: Promise<unknown>) =>
  lookup.then(
    () => false,
    error => {
      if (isNotFound(error)) return true;
      throw error;
    }
  );

// Delete the agent, then prove that the agent and its conversation no longer resolve.
export async function discardReply(
  client: Pick<ReplyClient, 'agents' | 'conversations'>,
  agentId: string,
  conversationId: string | null
): Promise<ReplyReceipt> {
  let state: ReplyReceipt['state'] = 'failed';
  try {
    await client.agents.delete(agentId);
    const gone = await absent(client.agents.retrieve(agentId));
    const closed = conversationId === null || (await absent(client.conversations.retrieve(conversationId)));
    if (gone && closed) state = 'cleaned';
  } catch {
    // Not proven gone: the receipt stays failed. Deleting again is safe.
  }
  return { agentId, conversationId, state };
}

export async function replyOnce(
  client: ReplyClient,
  agentOptions: Record<string, unknown>,
  input: string,
  register: (id: string) => void,
  options: { signal?: AbortSignal; receipt?: (receipt: ReplyReceipt) => void } = {}
) {
  const agentId = await client.createAgent(agentOptions);
  let conversationId: string | null = null;
  let reply: string | undefined;
  let failure: unknown;
  try {
    reply = await askOnce(
      client,
      agentId,
      input,
      id => {
        conversationId = id;
        register(id);
      },
      { signal: options.signal }
    );
  } catch (error) {
    failure = error;
  }
  const receipt = await discardReply(client, agentId, conversationId);
  options.receipt?.(receipt);
  // A reply is released only after its session is gone.
  if (receipt.state !== 'cleaned') throw new ReplyCleanupError(receipt);
  if (reply === undefined) throw failure;
  return { reply, receipt };
}
