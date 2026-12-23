// A stand-in for the local model endpoint, for browser tests that need messages to be screened, answered and
// reviewed without a real model (MOMO-US-112). It answers only the three calls the local chat makes and keeps
// nothing. Run it on a free port and point the test stack's MOMO_OLLAMA_ORIGIN at it:
//   node apps/web/browser/fake-model.mjs 4880   (host.docker.internal:4880 from the API container)
import { createServer } from 'node:http';

const model = 'qwen3:8b';
const reply = (response, body) => {
  response.writeHead(200, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
};
const server = createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/api/tags')
    return reply(response, { models: [{ name: model, size: 1 }] });
  if (request.method !== 'POST' || request.url !== '/api/chat') {
    response.writeHead(404).end();
    return;
  }
  let raw = '';
  request.on('data', chunk => (raw += chunk));
  request.on('end', () => {
    const { format, messages } = JSON.parse(raw || '{}');
    // A format names what is asked for: the input check wants a label, the reviewer wants a verdict.
    const content = format?.properties?.label
      ? JSON.stringify({ label: 'none' })
      : format?.properties?.approved
        ? JSON.stringify({ approved: true, reason: 'none' })
        : '我在听。';
    if (!messages?.length)
      return reply(response, { model, done: true, done_reason: 'load', message: { role: 'assistant', content: '' } });
    reply(response, { model, done: true, done_reason: 'stop', message: { role: 'assistant', content } });
  });
});
server.listen(Number(process.argv[2] ?? 0), '0.0.0.0', () => console.log(`fake model on ${server.address().port}`));
