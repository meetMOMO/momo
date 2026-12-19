// Test-only adapter. The product engine owns review and durable commit. The SDK
// must not see credentials, account IDs, database access or the API's history.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { json } from 'node:stream/consumers';
import { LettaAgentClient } from '@letta-ai/letta-agent-sdk';
import { continuity } from '../dist/continuity.js';
import { prepareProvider } from '../dist/letta-config.js';
import { localModel, respond } from './letta-loopback.ts';

type Scope = { account: string; thread: string; revision: number; persona: string };
type Fault = 'cancel' | 'reject' | 'edit' | 'disconnect';

export async function productCandidate(port = 0) {
  const local = await localModel('qwen3:8b');
  const model = 'gpt-5.4';
  const client = new LettaAgentClient({ backend: 'local' });
  const prompts: string[] = [];
  let arrival: () => Promise<string | undefined>;
  let providerError: unknown;
  const server = createServer(async (req, res) => {
    try {
      const body: any = await json(req);
      assert.equal(body.model, model);
      prompts.push(JSON.stringify(body.input));
      const forced = await arrival();
      respond(res, model, forced ?? (await local.reply(body)));
    } catch (error) {
      providerError = error;
      res.writeHead(400, { 'content-type': 'application/json', 'x-should-retry': 'false' });
      res.end(JSON.stringify({ error: { message: 'Fixture unavailable' } }));
    }
  });
  // Do not keep a failed setup alive until the parent timeout.
  server.unref();
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const actualPort = (server.address() as import('node:net').AddressInfo).port;
  const key = 'sk-local-only';
  process.env.OPENAI_API_KEY = key;
  if (!port)
    await prepareProvider(process.env, { baseURL: 'http://127.0.0.1:' + actualPort + '/v1', key, model, runs: 1 });
  const access = new Map<string, { persona: string; revision: number }>();
  let review: (draft: string) => Promise<boolean>;
  let agentId: string | undefined;
  const service = continuity('candidate.sqlite', {
    client: {
      agents: client.agents,
      createAgent: client.createAgent.bind(client),
      resumeSession: client.resumeSession.bind(client),
      close: () => client.close(),
      conversations: {
        async create(options) {
          const result = await client.conversations.create(options);
          assert.equal(agentId, undefined);
          assert.equal(result.agent_id, options.agentId);
          agentId = result.agent_id;
          return result;
        }
      }
    },
    access: ({ account }) => access.get(account),
    review: draft => review(draft),
    local: async () => {
      throw new Error('Expected product fallback');
    }
  });
  // Claims are executed one at a time. Concurrent HTTP registrations still go
  // through the real engine and PostgreSQL before any claim reaches this adapter.
  let running = false;
  return {
    port: actualPort,
    digest: local.digest,
    prompts,
    async identities() {
      return (await client.agents.list({ name: 'Momo' })).length;
    },
    disable() {
      service.setEnabled(false);
    },
    async execute(
      scope: Scope,
      key: string,
      fault: Fault | undefined,
      onRequest: () => Promise<void>,
      deliver: (generate: (input: string, signal: AbortSignal) => Promise<string>) => Promise<string | undefined>
    ) {
      assert.ok(!running);
      running = true;
      agentId = undefined;
      const owner = { account: scope.account, role: 'companion' };
      access.set(scope.account, { persona: scope.persona, revision: scope.revision });
      const conversation = await service.open(owner, scope.thread);
      const ready = Promise.withResolvers<string>();
      const decision = Promise.withResolvers<boolean>();
      let draft: string | undefined;
      let finished: Promise<boolean> | undefined;
      let disconnect: Promise<void> | undefined;
      arrival = async () => {
        await onRequest();
        if (fault === 'disconnect') disconnect = client.close();
        // Inject one deterministic reply that the product reviewer must reject.
        if (fault === 'reject') return '我不是AI。';
        if (fault) return '旧草稿标记。';
      };
      review = text => {
        draft = text;
        ready.resolve(text);
        return decision.promise;
      };
      const generate = (input: string, signal: AbortSignal) => {
        assert.equal(finished, undefined);
        finished = service.send(owner, { conversation, key, input, model, signal }).then(
          reply => {
            // A replay skips review. Never leave the engine waiting for a draft.
            ready.resolve(reply);
            return true;
          },
          () => {
            ready.reject(new Error('Candidate unavailable'));
            return false;
          }
        );
        return ready.promise;
      };
      let accepted = false;
      let stored: boolean | undefined;
      try {
        const visible = await deliver(generate);
        accepted = !!draft && visible === draft;
      } finally {
        decision.resolve(accepted);
        stored = await finished;
        await disconnect;
        running = false;
      }
      if (providerError) throw providerError;
      assert.ok(agentId);
      assert.equal(accepted, !fault);
      assert.equal(stored, accepted);
      return { agentId, inputs: service.reflectionInputs(owner, conversation, 'letta') };
    },
    async close() {
      server.close();
      server.closeAllConnections();
      await service.close();
    }
  };
}
