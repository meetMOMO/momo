import { createServer, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

// A server with the pages that the app opens. WKWebView has no WebDriver, so each page asks here for work: a function of
// the test, that runs in the page and whose result comes back.
const worker = `
const page = location.pathname + (window === top ? '' : ' frame');
for (;;) {
  const { id, values } = await (await fetch('/work?' + new URLSearchParams({ page }))).json();
  const done = await import('/work/' + id + '.js').then(({ default: run }) => run(...values)).then(
    value => ({ value }),
    error => ({ error: String(error) })
  );
  await fetch('/work/' + id, { method: 'POST', body: JSON.stringify(done) });
}`;

// As deploy/server/Caddyfile has it. Only the frames are not allowed there.
const policy =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; style-src 'self' " +
  "'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' blob: data:; manifest-src 'self'; " +
  "base-uri 'none'; form-action 'self'; frame-src *";

type Work = { code: string; values: unknown[]; done: (result: { value?: unknown; error?: string }) => void };

export class Stub {
  // Every page and frame that was asked for, with its cookies.
  readonly visits: { path: string; cookie: string }[] = [];
  // What a proxy answers while the server behind it is away.
  away = false;
  private readonly works: Work[] = [];
  private readonly free = new Map<string, ServerResponse[]>();
  private readonly waiting = new Map<string, number[]>();
  private readonly server = createServer(async (request, response) => {
    const url = new URL(request.url!, 'http://stub');
    const id = Number(/^\/work\/(\d+)/.exec(url.pathname)?.[1] ?? -1);
    if (url.pathname === '/work') {
      const page = url.searchParams.get('page')!;
      this.free.set(page, [...(this.free.get(page) ?? []), response]);
      // The page may be gone before there is something to do.
      response.on('close', () =>
        this.free.set(
          page,
          this.free.get(page)!.filter(other => other !== response)
        )
      );
      this.hand(page);
    } else if (id >= 0 && request.method === 'POST') {
      this.works[id]!.done(JSON.parse(Buffer.concat(await request.toArray()).toString()));
      response.end();
    } else if (id >= 0 || url.pathname === '/worker.js') {
      response.setHeader('content-type', 'text/javascript').end(id < 0 ? worker : this.works[id]!.code);
    } else if (url.pathname === '/login') {
      response.setHeader('set-cookie', 'session=momo; Path=/; HttpOnly; SameSite=Lax').end();
    } else {
      this.visits.push({ path: url.pathname, cookie: request.headers.cookie ?? '' });
      response.writeHead(this.away ? 502 : 200, { 'content-type': 'text/html', 'content-security-policy': policy });
      response.end('<!doctype html><title>Momo</title><script type="module" src="/worker.js"></script>');
    }
  });

  private hand(page: string) {
    const [id] = this.waiting.get(page) ?? [];
    const response = this.free.get(page)?.find(one => !one.writableEnded);
    if (id === undefined || !response) return;
    this.waiting.get(page)!.shift();
    response.end(JSON.stringify({ id, values: this.works[id]!.values }));
  }
  async listen(port = 0) {
    this.server.listen(port, '127.0.0.1');
    await once(this.server, 'listening');
    return (this.server.address() as AddressInfo).port;
  }
  async close() {
    this.server.close();
    this.server.closeAllConnections();
    await once(this.server, 'close');
  }

  // Runs in the page, so it cannot use anything around it but `values`.
  async in<T, V extends unknown[]>(page: string, run: (...values: V) => T, ...values: V): Promise<Awaited<T>> {
    const { promise, resolve } = Promise.withResolvers<{ value?: unknown; error?: string }>();
    const id = this.works.push({ code: `export default ${run};`, values, done: resolve }) - 1;
    this.waiting.set(page, [...(this.waiting.get(page) ?? []), id]);
    this.hand(page);
    const { value, error } = await Promise.race([promise, late(`${page} does not answer`)]);
    if (error) throw new Error(`${page}: ${error}`);
    return value as Awaited<T>;
  }
}

const late = (what: string) =>
  new Promise<never>((_, reject) => setTimeout(() => reject(new Error(what)), 10_000).unref());

export async function until<T>(what: string, look: () => T | Promise<T>): Promise<NonNullable<T>> {
  for (const end = Date.now() + 15_000; Date.now() < end; await new Promise(next => setTimeout(next, 100))) {
    const seen = await look();
    if (seen) return seen;
  }
  throw new Error(`Never seen: ${what}`);
}
