import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Stream a synthetic Responses result through the actual SDK, without an external model.
export function respond(res: import('node:http').ServerResponse, model: string, reply: string) {
  const id = 'msg_' + randomUUID();
  const response = {
    id: 'resp_' + randomUUID(),
    object: 'response',
    model,
    created_at: Math.floor(Date.now() / 1000),
    status: 'in_progress',
    output: []
  };
  const part = { type: 'output_text', text: reply, annotations: [] };
  const item = { id, type: 'message', role: 'assistant', status: 'completed', content: [part] };
  let sequence = 0;
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  function emit(type: string, data: object) {
    res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, sequence_number: sequence++, ...data }) + '\n\n');
  }
  const ref = { item_id: id, output_index: 0, content_index: 0 };
  emit('response.created', { response });
  emit('response.output_item.added', { output_index: 0, item: { ...item, content: [], status: 'in_progress' } });
  emit('response.content_part.added', { ...ref, part: { ...part, text: '' } });
  emit('response.output_text.delta', { ...ref, delta: reply });
  emit('response.output_text.done', { ...ref, text: reply });
  emit('response.content_part.done', { ...ref, part });
  emit('response.output_item.done', { output_index: 0, item });
  emit('response.completed', {
    response: {
      ...response,
      status: 'completed',
      output: [item],
      usage: { input_tokens: 20, output_tokens: 5, total_tokens: 25 }
    }
  });
  res.end();
}

// Only point at a preinstalled loopback model. No cloud fallback, pulls or SDK credentials.
export async function localModel(name: string, port = '11434') {
  assert.match(port, /^\d{1,5}$/);
  const origin = 'http://127.0.0.1:' + port;
  async function digest() {
    const res = await fetch(origin + '/api/tags', { redirect: 'error', signal: AbortSignal.timeout(5000) });
    const { models } = (await res.json()) as {
      models: { name: string; digest: string; size: number; remote_host?: string; remote_model?: string }[];
    };
    const value = models.find(m => m.name === name && !m.remote_host && !m.remote_model && m.size > 0)?.digest;
    assert.ok(value && /^[a-f0-9]{64}$/.test(value), 'Missing local model: ' + name);
    return value;
  }
  const expected = await digest();
  return {
    name,
    digest: expected,
    async reply(body: any) {
      const messages = body.input.map(item => ({
        role: item.role === 'user' ? 'user' : 'system',
        content: typeof item.content === 'string' ? item.content : item.content.map(part => part.text).join('\n')
      }));
      if (body.instructions) messages.unshift({ role: 'system', content: body.instructions });
      const res = await fetch(origin + '/api/chat', {
        method: 'POST',
        redirect: 'error',
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(60000),
        body: JSON.stringify({
          model: name,
          messages,
          stream: false,
          think: false,
          options: { num_ctx: 8192, num_predict: 160, temperature: 0 }
        })
      });
      const result: any = await res.json();
      assert.ok(res.ok && result.model === name && result.done_reason === 'stop' && result.message?.content?.trim());
      assert.equal(await digest(), expected);
      return result.message.content;
    }
  };
}
