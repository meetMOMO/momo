import { WebSocketServer, type WebSocket } from 'ws';
import type { WSContext, WSEvents } from 'hono/ws';

// What every voice connection shares (MOMO-US-603): small messages only, no compression, and a peer that is gone or
// does not read is dropped, so that nothing piles up here.
export const voiceSockets = () =>
  new WebSocketServer({ noServer: true, maxPayload: 16 * 1024, perMessageDeflate: false, clientTracking: true });

// The program as `serve` takes it, with voice. An upgrade that is answered with anything else, such as an event stream,
// never has its body read, so it is ended here. A real voice connection has no body.
export const withVoice = (app: { fetch: (request: Request, env?: unknown) => Response | Promise<Response> }) => ({
  async fetch(request: Request, env?: unknown) {
    const response = await app.fetch(request, env);
    if (request.headers.has('upgrade')) await response.body?.cancel();
    return response;
  },
  websocket: { server: voiceSockets() }
});

const helloMs = 10_000;
const maxUnread = 256 * 1024;

export type Line = {
  send(message: object): void;
  sound(frame: Uint8Array): void;
  close(code?: number, reason?: string): void;
  // For how long nothing came. A lost network is only noticed by that.
  readonly silentMs: number;
  readonly gone: boolean;
};
export type Peer = {
  // JSON messages, already parsed. Anything else that is not binary closes the connection.
  message(value: Record<string, unknown>): void;
  sound(frame: Uint8Array): void;
  closed(): void;
};
// `greeted` is called once the peer has introduced itself. Until then the connection only has a few seconds.
// With `beat` it also gets that message with every ping. A page or an app never sees a ping, so without one it could not
// tell a quiet connection from a dead one.
export function connect(open: (line: Line, greeted: () => void) => Peer, pingMs = 30_000, beat?: object): WSEvents {
  let peer: Peer | undefined;
  let hello: NodeJS.Timeout | undefined;
  let ping: NodeJS.Timeout | undefined;
  let alive = true;
  let last = performance.now();
  let gone = false;
  const stop = () => {
    gone = true;
    // Closed by the other side, and not given up on here.
    if (alive) last = performance.now();
    clearTimeout(hello);
    clearInterval(ping);
    peer?.closed();
    peer = undefined;
  };
  return {
    onOpen(_, ws: WSContext) {
      const raw = ws.raw as WebSocket;
      const write = (data: string | Uint8Array) => {
        if (raw.readyState !== raw.OPEN) return;
        if (raw.bufferedAmount > maxUnread) return raw.terminate();
        raw.send(data);
      };
      hello = setTimeout(() => raw.close(4408, 'hello'), helloMs);
      raw.on('pong', () => {
        alive = true;
        last = performance.now();
      });
      ping = setInterval(() => {
        if (!alive) return raw.terminate();
        alive = false;
        raw.ping();
        if (beat) write(JSON.stringify(beat));
      }, pingMs);
      peer = open(
        {
          send: message => write(JSON.stringify(message)),
          sound: write,
          close: (code = 1000, reason = '') => raw.close(code, reason),
          get silentMs() {
            return performance.now() - last;
          },
          get gone() {
            return gone;
          }
        },
        () => clearTimeout(hello)
      );
    },
    onMessage({ data }, ws) {
      last = performance.now();
      if (typeof data !== 'string') return void (data instanceof ArrayBuffer && peer?.sound(new Uint8Array(data)));
      let value: unknown;
      try {
        value = JSON.parse(data);
      } catch {
        return ws.close(4400, 'message');
      }
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return ws.close(4400, 'message');
      peer?.message(value as Record<string, unknown>);
    },
    onClose: stop,
    onError: stop
  };
}

// How often one login may connect. A device that fails keeps trying, and must not keep the server busy.
export function connectionLimiter(now = () => Date.now(), max = 20, windowMs = 60_000) {
  const seen = new Map<string, number[]>();
  return (login: string) => {
    const at = now();
    const recent = (seen.get(login) ?? []).filter(time => at - time < windowMs);
    if (recent.length >= max) return false;
    recent.push(at);
    seen.set(login, recent);
    if (seen.size > 10_000) seen.delete(seen.keys().next().value!);
    return true;
  };
}
