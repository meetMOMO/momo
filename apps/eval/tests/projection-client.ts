// Child only. IPC carries a rendered synthetic projection or the disposable
// SDK agent IDs, never an application account or a database connection.
import { once } from 'node:events';
import { LettaAgentClient } from '@letta-ai/letta-agent-sdk';
import { askOnce, uniqueConversation } from '../dist/letta-session.js';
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
try {
  if (request.op === 'seed') {
    const main = await client.createAgent({
      ...settings,
      name: 'Momo',
      human: request.text,
      memfs: true,
      systemPrompt: 'Confirmed data only.\n{CORE_MEMORY}'
    });
    const review = await client.createAgent({
      ...settings,
      name: 'Review',
      memfs: false,
      systemPrompt: 'Check the synthetic projection.'
    });
    await askOnce(client, main, 'Check current data.', register);
    await askOnce(client, review, request.text, register);
    process.send({ main, review });
  } else if (request.op === 'read') {
    await askOnce(client, request.main, 'Check current data.', register);
    process.send({ read: true });
  } else if (request.op === 'history') {
    // An empty current file must not make the Git audit pass.
    await commitProfile(request.main, request.text, '');
    process.send({ cleared: true });
  } else if (request.op === 'delete') {
    await client.agents.delete(request.review);
    await client.agents.delete(request.main);
    const agents = await client.agents.list({});
    process.send({ remaining: agents.length });
  } else throw new Error('Unknown operation');
} finally {
  await client.close();
  process.disconnect();
}
