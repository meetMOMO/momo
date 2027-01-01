// The robot of a chat group, for looking at the notices to the people on duty. It answers as Feishu does: 200 to
// everything, and only the body says whether the message was taken. Under /refuses it throws every message away.
import { createServer } from 'node:http';

export function fakeGroup(port = 0) {
  const taken = [];
  const server = createServer(async (request, response) => {
    let raw = '';
    for await (const chunk of request) raw += chunk;
    const json = body => response.setHeader('Content-Type', 'application/json').end(JSON.stringify(body));
    if (request.method !== 'POST') return json(taken);
    if (request.url.startsWith('/refuses')) return json({ code: 19024, msg: 'Key Words Not Found' });
    taken.push(JSON.parse(raw).content.text);
    json({ code: 0 });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ server, taken, port: server.address().port }));
  });
}
