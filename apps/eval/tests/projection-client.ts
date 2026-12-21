// Child only. IPC carries a rendered synthetic projection or the disposable
// SDK agent IDs, never an application account or a database connection.
import { once } from 'node:events';
import { LettaAgentClient } from '@letta-ai/letta-agent-sdk';
import {
  discardReply,
  ReplyCleanupError,
  replyOnce,
  uniqueConversation,
  type ReplyReceipt
} from '../dist/letta-session.js';
import { commitProfile } from '../dist/letta-trial.js';

const [request] = await once(process, 'message');
const client = new LettaAgentClient({ backend: 'local' });
const register = uniqueConversation(new Set());
const settings = {
  model: 'openai/' + process.env.OPENAI_MODEL,
  baseTools: [],
  skillSources: [],
  dreaming: { trigger: 'off' as const }
};
// Every reply runs on a throwaway agent that is deleted before the reply is released.
// `fault` makes the delete call fail, to exercise the unclean path.
const receipts: ReplyReceipt[] = [];
async function reply(options: Record<string, unknown>, input: string, fault = false) {
  const target: any = fault
    ? {
        createAgent: (o: Record<string, unknown>) => client.createAgent(o),
        conversations: client.conversations,
        resumeSession: (id: string, o: Record<string, unknown>) => client.resumeSession(id, o),
        agents: {
          delete: async () => {
            throw new Error('Injected cleanup failure');
          },
          list: (o: Record<string, never>) => client.agents.list(o)
        }
      }
    : client;
  try {
    await replyOnce(target, options, input, register, { receipt: value => receipts.push(value) });
  } catch (error) {
    if (!(error instanceof ReplyCleanupError)) throw error;
  }
  return receipts[receipts.length - 1];
}
try {
  if (request.op === 'seed' || request.op === 'reply') {
    const main = await reply(
      {
        ...settings,
        name: 'Momo',
        human: request.text,
        memfs: true,
        systemPrompt: 'Confirmed data only.\n{CORE_MEMORY}'
      },
      'Check current data.',
      request.fault
    );
    const review =
      request.op === 'seed'
        ? await reply(
            { ...settings, name: 'Review', memfs: false, systemPrompt: 'Check the synthetic projection.' },
            request.text
          )
        : undefined;
    process.send({ main: main.agentId, receipts: receipts.map(value => ({ ...value })), review });
  } else if (request.op === 'history') {
    // An empty current file must not make the Git audit pass.
    await commitProfile(request.main, request.text, '');
    process.send({ cleared: true, receipts: [] });
  } else if (request.op === 'repair') {
    // Retry the delete for replies whose cleanup did not complete.
    const repaired = await discardReply(client as any, request.agentId, request.conversationId);
    process.send({ receipt: repaired });
  } else if (request.op === 'sweep') {
    const agents = await client.agents.list({});
    process.send({ remaining: agents.length });
  } else throw new Error('Unknown operation');
} finally {
  await client.close();
  process.disconnect();
}
