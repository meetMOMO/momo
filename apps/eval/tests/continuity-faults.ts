import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type ServerResponse } from 'node:http';
import { json } from 'node:stream/consumers';
import { LettaAgentClient } from '@letta-ai/letta-agent-sdk';
import { continuity } from '../dist/continuity.js';
import { prepareProvider } from '../dist/letta-config.js';

// Runs in an isolated child. Trigger faults only after the actual SDK request arrives.
export async function interruptions(respond: (res: ServerResponse, model: string, reply: string) => void) {
  const owner = { account: 'synthetic', role: 'one' };
  const model = 'gpt-5.4';
  let revision = 1;
  let client = new LettaAgentClient({ backend: 'local' });
  let trigger: () => void = () => {};
  const requests: string[] = [];
  const server = createServer(async (req, res) => {
    const body: any = await json(req);
    requests.push(JSON.stringify(body.input));
    trigger();
    respond(res, body.model, requests.at(-1).includes('干扰项') ? '不应复现的草稿' : '已提交的回复');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseURL = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/v1`;
  const key = 'sk-test-local-only';
  process.env.OPENAI_API_KEY = key;
  await prepareProvider(process.env, { baseURL, key, model, runs: 1 });
  function start() {
    return continuity('faults.sqlite', {
      client,
      access: () => ({ revision, persona: revision === 1 ? '小满' : '小寒' }),
      review: async () => true,
      local: async () => {
        throw new Error('Unexpected local dispatch');
      }
    });
  }
  let service = start();
  try {
    process.send('receipt');
    const conversation = await service.open(owner, 'main');
    const send = (key: string, input: string, signal?: AbortSignal) =>
      service.send(owner, { conversation, key, input, model, signal });
    const create = client.createAgent.bind(client);
    client.createAgent = async options => {
      await create(options);
      throw new Error('Lost receipt');
    };
    await assert.rejects(send('lost', '干扰项'), /Lost receipt/);
    await service.close();
    client = new LettaAgentClient({ backend: 'local' });
    service = start();
    process.send('rebind');
    await send('first', '我还没讲完的是河边的花。我只想说说。');
    assert.equal((await client.agents.list({ name: 'Momo' })).length, 1);
    for (const event of ['cancel', 'disable', 'role', 'disconnect']) {
      process.send(event);
      const controller = new AbortController();
      const count = requests.length;
      let disconnect: Promise<void> | undefined;
      trigger = () => {
        if (event === 'cancel') controller.abort();
        if (event === 'disable') service.setEnabled(false);
        if (event === 'role') revision++;
        if (event === 'disconnect') disconnect = client.close();
      };
      await assert.rejects(send(event, '我还没讲完的是干扰项。', controller.signal));
      await disconnect;
      assert.equal(requests.length, count + 1);
      trigger = () => {};
      if (event === 'disconnect') {
        await service.close();
        client = new LettaAgentClient({ backend: 'local' });
        service = start();
      }
      service.setEnabled(true);
      process.send(event + '-resume');
      await assert.rejects(send(event, '我还没讲完的是干扰项。'), /conflict/);
      await send(event + '-resume', '我接着说');
      assert.equal(requests.length, count + 2);
      const prompt = requests.at(-1);
      assert.doesNotMatch(prompt, /干扰项|不应复现的草稿/);
      if (revision === 1) assert.match(prompt, /河边的花/);
      else assert.doesNotMatch(prompt, /河边的花|小满/);
      assert.ok(service.reflectionInputs(owner, conversation, 'letta').every(input => !input.includes('干扰项')));
    }
    process.send('recovered');
  } finally {
    await service.close();
    server.close();
    server.closeAllConnections();
  }
}
