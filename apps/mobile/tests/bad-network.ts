import { once } from 'node:events';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import type { TestContext } from 'node:test';

// A bad network between the app and the test server (MOMO-US-612 AC 8). Everything takes `ms` in each direction. TCP
// loses nothing, it only comes late: a lost packet is sent again, each time after twice as long, and holds back all that
// comes after it. `seed` draws the same luck again. How the data falls into packets still differs from run to run.
const packet = 1400;
export async function badNetwork(t: TestContext, origin: string, { ms = 300, loss = 0, seed = 1 }) {
  const { hostname, port } = new URL(origin);
  const sockets = new Set<Socket>();
  const count = { packets: 0, lost: 0 };
  let ways = 0;

  async function carry(from: Socket, to: Socket, opens: boolean) {
    const random = luck(seed * 1000 + ways++);
    // How long one packet is held up before it gets through.
    const stall = (first: number) => {
      count.packets++;
      let held = 0;
      for (let again = first; random() < loss; again *= 2) {
        count.lost++;
        held += again;
      }
      return held;
    };
    const resend = 2 * ms + 200;
    // The handshake of the connection itself.
    if (opens) await delay(stall(1000) + 2 * ms);
    for await (const data of from as AsyncIterable<Buffer>)
      for (let at = 0; at < data.length; at += packet) {
        const held = stall(resend);
        if (held) await delay(held);
        setTimeout(() => to.write(data.subarray(at, at + packet)), ms);
      }
    await delay(stall(resend) + ms);
  }
  const server = createServer(phone => {
    const far = connect(Number(port), hostname);
    for (const [from, to, opens] of [
      [phone, far, true],
      [far, phone, false]
    ] as const) {
      sockets.add(from);
      from.on('error', () => {});
      from.on('close', () => sockets.delete(from));
      void carry(from, to, opens).then(
        () => to.end(),
        () => to.destroy()
      );
    }
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    server.close();
  });
  return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, count };
}

// Mulberry32: the same numbers for the same seed.
function luck(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}
