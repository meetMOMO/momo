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
