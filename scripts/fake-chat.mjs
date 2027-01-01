// A stand-in for self-hosted checks and an outside reply service, for looking at the server profile. It
// passes every check, answers every message with the same line and keeps nothing. A test can name another model and
// fingerprint, decide what the input check says, turn the key away and look at what reached the reply service.
import { createServer } from 'node:http';

export const fakeDigest = '0'.repeat(12);
export const fakeReply = '这是演示回复，没有调用真正的模型。';

export function fakeChat(
  port,
  reply = fakeReply,
  { name = 'stand-in', digest = () => fakeDigest, label = () => 'none', known = () => true, heard } = {}
) {
  const server = createServer(async (request, response) => {
    let raw = '';
    for await (const chunk of request) raw += chunk;
    const json = body => response.setHeader('Content-Type', 'application/json').end(JSON.stringify(body));
    if (request.url === '/api/tags') return json({ models: [{ name, size: 1, digest: digest() }] });
    if (request.method !== 'POST') return response.writeHead(404).end();
    if (request.url === '/api/chat') {
      const { model, format, messages } = JSON.parse(raw);
      const verdict = format?.properties.label
        ? { label: label(messages.at(-1).content) }
        : { approved: true, reason: 'none' };
      return json({
        model,
        done: true,
        done_reason: 'stop',
        message: { role: 'assistant', content: format ? JSON.stringify(verdict) : reply }
      });
    }
    if (!request.url.endsWith('/chat/completions')) return response.writeHead(404).end();
    if (!known(request.headers.authorization)) return response.writeHead(401).end('{}');
    heard?.(JSON.parse(raw).messages.at(-1).content);
    json({
      choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: reply } }],
      usage: { prompt_tokens: 0, completion_tokens: 0 }
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}
