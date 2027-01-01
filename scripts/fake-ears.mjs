// A stand-in for our own speech recognition (deploy/voice) in the server drill, and the recordings it gets. What it hears
// is worked out from the sound: whoever made the recording knows the sentence too, and no file has to hold it. The last
// sample of a recording says what becomes of it.
import { createHash, randomInt } from 'node:crypto';
import { createServer } from 'node:http';
import { buffer } from 'node:stream/consumers';

// The first two are answered in the same way. What happens then is up to whoever spoke.
export const fates = ['discarded', 'sent', 'refused', 'garbled', 'cancelled'];
export const sentence = pcm => `${createHash('sha256').update(pcm).digest('hex').slice(0, 20)} 是录音里说的话`;

// A made-up voice, another one each time. Its first 0.1 seconds repeat, so any piece of a recording can be recognised.
export const rate = 16_000;
export function voice() {
  const unit = new Float32Array(rate / 10);
  // Noise, which nothing can compress. Each sample lies a little above a whole 16-bit number and becomes that one however
  // it is rounded.
  for (let i = 0; i < unit.length; i++) unit[i] = (randomInt(256, 8192) + 0.25 + randomInt(200) / 1000) / 32_768;
  // At another rate the noise is gone. A level that stays for 15 ms is still there. No text has these two bytes in turn.
  return unit.fill((randomInt(0x21, 0x3f) * 256 + randomInt(0x81, 0xff)) / 32_768, unit.length * 0.85);
}
// As the page sends it. 90 seconds is as long as a recording gets.
export function recording(unit, fate = 'sent', seconds = 90) {
  const pcm = Buffer.alloc(seconds * rate * 4, Buffer.from(unit.buffer));
  pcm.writeFloatLE(fates.indexOf(fate) / 8, pcm.length - 4);
  return pcm;
}
// `/say` writes into the log of whatever it runs in. `/` tells how many recordings came, wait, and were given up.
export function fakeEars(port) {
  const seen = { heard: 0, waiting: 0, left: 0 };
  const server = createServer(async (request, response) => {
    const body = await buffer(request).catch(() => undefined);
    if (!body) return;
    if (request.url === '/') return response.end(JSON.stringify(seen));
    if (request.url === '/say') {
      console.log(body.toString());
      return response.end();
    }
    if (request.url !== '/transcribe') return response.writeHead(404).end();
    seen.heard++;
    const text = sentence(body);
    const fate = fates[body.readFloatLE(body.length - 4) * 8];
    if (fate === 'refused') return response.writeHead(500).end(JSON.stringify({ error: text }));
    // The rest of the answer never comes.
    const half = `{"text":"${text}"`;
    if (fate === 'garbled') return response.end(half);
    if (fate !== 'cancelled') return response.end(`${half}}`);
    seen.waiting++;
    response.once('close', () => seen.left++).write(half);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}
