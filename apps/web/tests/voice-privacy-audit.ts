// Opt-in canary audit for 303 AC8 and 304 AC11, local model leg. Only the physical microphone is
// substituted. Every flow runs in its own fresh browser profile on a directory this file owns, so the profile,
// web storage, requests, console and sockets can all be inspected without touching anything else.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import { chromium, type Page } from '@playwright/test';
import { createServer } from 'vite';
import { playClips, synthesize } from './voice-chat-trial.ts';
import { answer, failure, problems } from '../browser/overlays.ts';

const run = promisify(execFile);
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// Invented, harmless sentences. Each carries distinctive fragments so a scan can find it even when the
// recognizer writes it slightly differently. Nothing here is a crisis phrase.
type Phrase = { text: string; fragments: string[] };
const phrase = (text: string, ...fragments: string[]): Phrase => ({ text, fragments });
export const phrases = {
  direct1: phrase('银杏灯塔的钥匙放在橙色邮筒里', '银杏灯塔', '橙色邮筒'),
  direct2: phrase('紫藤电报局明天换成蓝色门牌', '紫藤电报', '蓝色门牌'),
  direct3: phrase('琥珀风筝站的钟声很像三号铜锣', '琥珀风筝', '三号铜锣'),
  cancel: phrase('翡翠火车票夹在第九本旧地图里', '翡翠火车', '旧地图'),
  failure: phrase('珊瑚气象台昨夜记下了黑色雨伞', '珊瑚气象', '黑色雨伞'),
  callA: phrase('青铜指南针藏在白色灯笼后面', '青铜指南', '白色灯笼'),
  callB: phrase('玫瑰色渡船会在星期四靠岸', '玫瑰色渡', '星期四靠'),
  muted: phrase('靛蓝钢琴盖着一张银色地毯', '靛蓝钢琴', '银色地毯'),
  hangup: phrase('黄铜望远镜被放进了深绿色木箱', '黄铜望远', '深绿色木'),
  memoryOn: phrase('我已经不住在苏州了，现在住杭州。', '不住在苏州', '现在住杭州')
};

export type Hooks = {
  asr(mode: 'live' | 'dead'): void;
  transcripts(): string[];
  mark(): number;
  logSince(mark: number): string;
  counts(): Promise<Record<string, number>>;
  scanDb(needles: string[]): Promise<Record<string, number>>;
  crisis(): Promise<{ turns: number; committed: number; fixedReply: boolean; noSpeech: boolean; audio: number }>;
  dbRows(label: string): Promise<{ turns: number; removed: number }>;
};

type Group = { label: string; phrase: Phrase; expect: 'committed' | 'none'; from: number; to?: number };
type Json = Record<string, unknown>;

function needlesFor(group: Group, transcripts: string[]) {
  const set = new Set<string>();
  // Only what the recognizer returned while this phrase was the one being spoken.
  const heard = transcripts.slice(group.from, group.to ?? transcripts.length);
  for (const text of [group.phrase.text, ...group.phrase.fragments, ...heard]) {
    const n = text.replace(/[\s\p{P}]/gu, '');
    for (const value of [text.trim(), n]) if (value.length >= 4) set.add(value);
  }
  return [...set];
}

const allEncodings = (needle: string) => [
  Buffer.from(needle, 'utf8'),
  Buffer.from(needle, 'utf16le'),
  Buffer.from(encodeURIComponent(needle), 'utf8')
];

function magicKind(head: Buffer) {
  if (head.length >= 12 && head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WAVE')
    return 'wav';
  if (head.toString('latin1', 0, 4) === 'OggS') return 'ogg';
  if (head.toString('latin1', 0, 4) === 'fLaC') return 'flac';
  if (head.toString('latin1', 0, 3) === 'ID3') return 'mp3';
  if (head.length >= 4 && head.readUInt32BE(0) === 0x1a45dfa3) return 'webm';
  if (head.length >= 8 && head.toString('latin1', 4, 8) === 'ftyp') return 'mp4';
  return undefined;
}

async function walk(dir: string, visit: (path: string, size: number) => Promise<void>) {
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await walk(path, visit);
    else if (entry.isFile()) {
      const info = await stat(path).catch(() => undefined);
      if (info) await visit(path, info.size);
    }
  }
}

async function scanProfile(dir: string, needles: string[], control: string) {
  const encoded = needles.flatMap(allEncodings);
  const controlBytes = allEncodings(control);
  let controlFiles = 0;
  const hits = new Map<string, number>();
  const audio: string[] = [];
  let files = 0;
  let bytes = 0;
  await walk(dir, async (path, size) => {
    files++;
    bytes += size;
    if (size > 200_000_000) return;
    const data = await readFile(path).catch(() => undefined);
    if (!data) return;
    const kind = magicKind(data.subarray(0, 16));
    if (kind || /\.(wav|mp3|m4a|ogg|opus|webm|flac|aac|aiff?|pcm|raw|caf)$/i.test(path))
      audio.push(kind ?? 'by-extension');
    if (controlBytes.some(needle => data.includes(needle))) controlFiles++;
    if (encoded.some(needle => data.includes(needle))) {
      const where = relative(dir, path).replace(/[0-9a-f]{8,}/gi, ':id');
      hits.set(where, (hits.get(where) ?? 0) + 1);
    }
  });
  return {
    files,
    bytes,
    controlFiles,
    needleFiles: Object.fromEntries(hits),
    audioFiles: audio.length,
    audioKinds: audio
  };
}

// Sample the sockets of the browser's whole process tree. The profile directory is unique to this flow.
async function sockets(dir: string) {
  const remotes = new Set<string>();
  let samples = 0;
  let udp = 0;
  let seen = 0;
  let stop = false;
  const sample = async () => {
    const pids = new Set<string>();
    try {
      for (const pid of (await run('pgrep', ['-f', dir])).stdout.split('\n')) if (pid) pids.add(pid);
    } catch {
      return;
    }
    if (!pids.size) return;
    const { stdout: table } = await run('ps', ['-axo', 'pid=,ppid=']);
    const children = new Map<string, string[]>();
    for (const line of table.trim().split('\n')) {
      const [pid, ppid] = line.trim().split(/\s+/);
      if (pid && ppid) children.set(ppid, [...(children.get(ppid) ?? []), pid]);
    }
    const queue = [...pids];
    while (queue.length)
      for (const child of children.get(queue.pop()!) ?? []) {
        if (pids.has(child)) continue;
        pids.add(child);
        queue.push(child);
      }
    const out = await run('lsof', ['-nP', '-a', '-i', '-p', [...pids].join(',')], { timeout: 20000 }).then(
      r => r.stdout,
      (error: { stdout?: string }) => error.stdout ?? ''
    );
    samples++;
    seen = Math.max(seen, out.split('\n').length - 2);
    for (const line of out.split('\n').slice(1)) {
      const node = line.match(/\b(TCP|UDP)\s+(\S+?)(?:\s|$)/);
      if (!node) continue;
      const name = node[2]!;
      if (node[1] === 'UDP') udp++;
      const remote = name.includes('->') ? name.split('->')[1]! : undefined;
      if (remote && !/^(127\.0\.0\.1|\[::1\]|localhost)[:]/.test(remote)) remotes.add(remote.replace(/:\d+$/, ':port'));
    }
  };
  const loop = (async () => {
    while (!stop) {
      await sample().catch(() => {});
      await sleep(1500);
    }
  })();
  return {
    async stop() {
      stop = true;
      await loop;
      return { samples, maxSocketsSeen: seen, nonLoopbackRemotes: remotes.size, udpSockets: udp };
    }
  };
}

type Flow = Awaited<ReturnType<typeof openFlow>>;

async function open(api: string, web: { url: string; origin: string }, label: string, hooks: Hooks) {
  const flow = await openFlow(api, web, label, hooks);
  opened.push(flow);
  return flow;
}

async function openFlow(api: string, web: { url: string; origin: string }, label: string, hooks: Hooks) {
  const dir = await mkdtemp(join(tmpdir(), 'momo-voice-audit-'));
  const context = await chromium.launchPersistentContext(dir, { locale: 'zh-CN' });
  const page = context.pages()[0] ?? (await context.newPage());
  const requests: { method: string; origin: string; path: string; ws?: boolean; bytes?: number }[] = [];
  const outside: string[] = [];
  const leaks: string[] = [];
  const statuses = new Map<string, number[]>();
  const consoleRows: { type: string; text: string }[] = [];
  const pageErrors: string[] = [];
  const secret: string[] = [];
  const posts: { client: string; input: string }[] = [];
  const hold: {
    enabled: boolean;
    fetched: Promise<void>;
    resolveFetched: () => void;
    release: Promise<void>;
    go: () => void;
  } = { enabled: false, fetched: Promise.resolve(), resolveFetched() {}, release: Promise.resolve(), go() {} };
  const mark = hooks.mark();
  const transcriptStart = hooks.transcripts().length;
  const network = await sockets(dir);
  const pathOf = (url: URL) => url.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{20,}/gi, ':id');
  await context.exposeBinding('__leak', (_source, kind: string) => void leaks.push(kind));
  await context.addInitScript(() => {
    const report = (kind: string) => void (window as any).__leak(kind);
    const beacon = navigator.sendBeacon?.bind(navigator);
    navigator.sendBeacon = (...args) => (report('sendBeacon'), beacon ? beacon(...args) : false);
    const original = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (init?.keepalive) report('keepalive');
      return original(input, init);
    };
    navigator.mediaDevices.getUserMedia = async () => {
      const audio = new AudioContext();
      const sink = audio.createMediaStreamDestination();
      (window as any).sink = sink;
      const silence = audio.createConstantSource();
      silence.offset.value = 0;
      silence.connect(sink);
      silence.start();
      return sink.stream;
    };
  });
  context.on('request', request => {
    const url = new URL(request.url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return;
    const data = request.postDataBuffer();
    const loop = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) && url.origin === web.origin;
    if (!loop) outside.push(url.protocol + '//' + url.hostname);
    requests.push({ method: request.method(), origin: url.origin, path: pathOf(url), bytes: data?.length });
    secret.push(request.url());
    for (const [name, value] of Object.entries(request.headers())) secret.push(name + ': ' + value);
    // A transcription body is binary PCM. The only request body that may carry text is the message itself.
    if (data && !url.pathname.endsWith('/turns')) secret.push(data.toString('utf8'), data.toString('utf16le'));
    if (data && request.method() === 'POST' && url.pathname.endsWith('/turns')) {
      const body = JSON.parse(data.toString('utf8')) as { client_message_id: string; input: string };
      posts.push({ client: body.client_message_id, input: body.input });
    }
  });
  page.on('websocket', socket => {
    const url = new URL(socket.url());
    requests.push({ method: 'WS', origin: url.origin, path: 'websocket', ws: true });
    if (!['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) || url.host !== new URL(web.url).host)
      outside.push(url.protocol + '//' + url.hostname);
  });
  context.on('response', response => {
    const url = new URL(response.url());
    if (url.origin !== web.origin) return;
    const key = response.request().method() + ' ' + pathOf(url);
    statuses.set(key, [...(statuses.get(key) ?? []), response.status()]);
  });
  context.on('page', next => {
    next.on('console', message => consoleRows.push({ type: message.type(), text: message.text() }));
    next.on('pageerror', error => pageErrors.push(error.message));
  });
  page.on('console', message => consoleRows.push({ type: message.type(), text: message.text() }));
  page.on('pageerror', error => pageErrors.push(error.message));
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== web.origin) return route.abort();
    if (hold.enabled && request.method() === 'POST' && url.pathname === '/api/local/transcribe') {
      hold.enabled = false;
      // The server really receives and recognizes the audio. Only the reply to the page is withheld.
      const response = await route.fetch();
      hold.resolveFetched();
      await hold.release;
      return route.fulfill({ response }).catch(() => {});
    }
    return route.continue();
  });
  const name = randomUUID().replaceAll('-', '');
  const password = randomUUID();
  // Positive controls, so a clean scan means the instrument can see: one value in web storage and one console line.
  const control = 'audit-control-' + randomUUID();
  return {
    label,
    control,
    dir,
    mark,
    transcriptStart,
    context,
    page,
    api,
    web,
    hooks,
    name,
    requests,
    posts,
    statuses,
    outside,
    leaks,
    consoleRows,
    pageErrors,
    secret,
    network,
    password,
    hold,
    groups: [] as Group[],
    dbSnapshots: [] as { when: string; hits: Record<string, Record<string, number>> }[],
    notes: {} as Json
  };
}

const button = (page: Page, label: string) => page.getByRole('button', { name: label, exact: true });
const alerts = (page: Page) => problems(page);
const playable = (page: Page, url: string) =>
  page.evaluate(
    (value: string) =>
      fetch(value).then(
        response => response.ok,
        () => false
      ),
    url
  );
const trackEnded = (page: Page) => page.evaluate(() => !(window as any).sink || !(window as any).sink.stream.active);

async function chooseMenuItem(page: Page, name: string | RegExp) {
  const menu = button(page, '会话与设置');
  if (await menu.isVisible()) await menu.click();
  await page.getByRole('button', { name }).click();
}

async function signIn(f: Flow, memory = false) {
  const headers = { 'X-Momo': 'chat' };
  const login = await f.page.request.post(f.web.url + 'api/local/login', {
    headers,
    data: { user: f.name, password: f.password, register: true }
  });
  assert.ok(login.ok(), 'Trial account unavailable');
  if (memory) {
    const consent = await f.page.request.put(f.web.url + 'api/local/memory', { headers, data: { enabled: true } });
    assert.equal(consent.status(), 204, 'Memory consent unavailable');
  } else {
    // A new account first sees the memory explanation. Skipping it turns nothing on, as the page's own skip does.
    const skip = await f.page.request.post(f.web.url + 'api/local/onboarding', { headers, data: { action: 'skip' } });
    assert.equal(skip.status(), 204, 'Onboarding skip unavailable');
  }
  await f.page.goto(f.web.url + 'local');
  await f.page.evaluate(value => {
    localStorage.setItem('audit-control', value);
    console.log(value);
  }, f.control);
  await button(f.page, '开始聊天').click();
}

async function waitActive(f: Flow) {
  await f.page.waitForFunction(() => (window as any).sink?.stream.active, undefined, { timeout: 30000 });
}

async function waitReplies(f: Flow, count: number) {
  await f.page.waitForFunction(
    ([n, wrong]) =>
      [...document.querySelectorAll<HTMLElement>('article[data-reply-id] .reply-row p')].filter(p => p.textContent)
        .length >= n || !!document.querySelector(wrong),
    [count, failure] as const,
    { timeout: 240000 }
  );
  assert.equal(await alerts(f.page).count(), 0, f.label + ': voice session interrupted');
}

const clips = new Map<string, string>();
const opened: Flow[] = [];
async function clip(p: Phrase) {
  if (!clips.has(p.text)) clips.set(p.text, await synthesize(p.text));
  return clips.get(p.text)!;
}
async function speak(f: Flow, p: Phrase) {
  await playClips(f.page, [await clip(p)], 0.4);
}

function group(f: Flow, label: string, p: Phrase, expect: Group['expect']) {
  const now = f.hooks.transcripts().length;
  const open = f.groups.at(-1);
  if (open && open.to === undefined) open.to = now;
  f.groups.push({ label, phrase: p, expect, from: now });
}

async function snapshotDb(f: Flow, when: string) {
  const hits: Record<string, Record<string, number>> = {};
  for (const g of f.groups) {
    hits[g.label] = await f.hooks.scanDb(needlesFor(g, f.hooks.transcripts()));
  }
  f.dbSnapshots.push({ when, hits });
}

async function storageDump(page: Page) {
  return page.evaluate(async () => {
    const out: any = { local: [], session: [], idb: [], caches: [], workers: 0, binary: 0, bigStrings: 0 };
    const text = (value: unknown, path: string): string => {
      if (typeof value === 'string') {
        if (value.length > 4000) out.bigStrings++;
        return value;
      }
      if (value instanceof Blob || value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
        out.binary++;
        return '[binary]';
      }
      try {
        return JSON.stringify(value, (_k, v) => {
          if (v instanceof Blob || v instanceof ArrayBuffer || ArrayBuffer.isView(v)) {
            out.binary++;
            return '[binary]';
          }
          return v;
        });
      } catch {
        return '[unserializable ' + path + ']';
      }
    };
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!;
      out.local.push([key, text(localStorage.getItem(key), 'local')]);
    }
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i)!;
      out.session.push([key, text(sessionStorage.getItem(key), 'session')]);
    }
    for (const info of (await indexedDB.databases?.()) ?? []) {
      const entry: any = { name: info.name, stores: [] };
      const db = await new Promise<IDBDatabase | undefined>(resolve => {
        const open = indexedDB.open(info.name!);
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => resolve(undefined);
      });
      if (db) {
        for (const store of [...db.objectStoreNames]) {
          const rows = await new Promise<{ key: unknown; value: unknown }[]>(resolve => {
            const result: { key: unknown; value: unknown }[] = [];
            const cursor = db.transaction(store).objectStore(store).openCursor();
            cursor.onsuccess = () => {
              const c = cursor.result;
              if (c) {
                result.push({ key: c.key, value: c.value });
                c.continue();
              } else resolve(result);
            };
            cursor.onerror = () => resolve(result);
          });
          entry.stores.push({ name: store, rows: rows.length, text: rows.map(r => text(r, 'idb')).join('\n') });
        }
        db.close();
      }
      out.idb.push(entry);
    }
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      const keys = await cache.keys();
      let body = '';
      for (const request of keys) {
        const response = await cache.match(request);
        const type = response?.headers.get('content-type') ?? '';
        if (/^(audio|application\/octet)/.test(type)) out.binary++;
        else body += (await response?.text().catch(() => '')) ?? '';
      }
      out.caches.push({ name, entries: keys.length, text: keys.map(k => k.url).join('\n') + body });
    }
    out.workers = (await navigator.serviceWorker?.getRegistrations?.())?.length ?? 0;
    return out;
  });
}

const messages0 = (f: Flow) => f.consoleRows.map(row => row.text).join('\n');
const sanitize = (text: string) => text.replace(/[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{16,}/gi, ':id');

async function finish(f: Flow, tail: string[] = []) {
  await sleep(3000);
  const groups = f.groups;
  const transcripts = f.hooks.transcripts();
  const all = [...new Set(groups.flatMap(g => needlesFor(g, transcripts)))];
  const found = (haystack: string) => all.filter(needle => haystack.includes(needle)).length;
  const storage = await storageDump(f.page).catch(() => undefined);
  const storageText = storage
    ? [...storage.local, ...storage.session].flat().join('\n') +
      storage.idb.map((d: any) => d.stores.map((s: any) => s.text).join('\n')).join('\n') +
      storage.caches.map((c: any) => c.text).join('\n')
    : '';
  const cookies = JSON.stringify(await f.context.cookies());
  const agent = await f.page.evaluate(() => navigator.userAgent).catch(() => '');
  const controlSeen = {
    storage: storageText.includes(f.control),
    console: messages0(f).includes(f.control)
  };
  await snapshotDb(f, 'end');
  const log = f.hooks.logSince(f.mark);
  await f.context.close();
  const socket = await f.network.stop();
  const profile = await scanProfile(f.dir, all, f.control);
  const profileFiles = profile.files;
  await rm(f.dir, { recursive: true, force: true });
  const messages = f.consoleRows.map(row => row.type + ': ' + row.text).join('\n');
  const consoleShapes = new Map<string, number>();
  for (const row of f.consoleRows) {
    const shape = row.type + ': ' + sanitize(row.text).replace(/\d+/g, '#').slice(0, 90);
    consoleShapes.set(shape, (consoleShapes.get(shape) ?? 0) + 1);
  }
  const byPath = new Map<string, number>();
  for (const r of f.requests) byPath.set(r.method + ' ' + r.path, (byPath.get(r.method + ' ' + r.path) ?? 0) + 1);
  return {
    flow: f.label,
    needleCount: all.length,
    chromium: agent.match(/Chrome\/[\d.]+/)?.[0],
    controls: controlSeen,
    browser: {
      requests: f.requests.length,
      nonLoopback: f.outside.length,
      websockets: f.requests.filter(r => r.ws).length,
      websocketsLoopbackOnly: f.requests
        .filter(r => r.ws)
        .every(r => new URL(r.origin).host === new URL(f.web.url).host),
      leaks: f.leaks,
      posts: f.posts.length,
      transcribe: f.requests.filter(r => r.path === '/api/local/transcribe').length,
      speech: f.requests.filter(r => r.path.startsWith('/api/local/speech/') || r.path.startsWith('/api/local/audio/'))
        .length,
      transcribeStatuses: f.statuses.get('POST /api/local/transcribe') ?? [],
      needleInRequests: found(f.secret.join('\n')),
      apiPaths: Object.fromEntries([...byPath].filter(([key]) => key.includes('/api/')))
    },
    console: {
      messages: f.consoleRows.length,
      errors: f.consoleRows.filter(r => r.type === 'error').length,
      pageErrors: f.pageErrors.length,
      shapes: Object.fromEntries(consoleShapes),
      needleHits: found(messages + f.pageErrors.join('\n'))
    },
    storage: storage && {
      localKeys: storage.local.map(([k]: string[]) => sanitize(k)),
      sessionKeys: storage.session.length,
      indexedDb: storage.idb.map((d: any) => ({
        name: sanitize(String(d.name)),
        stores: d.stores.length,
        rows: d.stores.reduce((n: number, s: any) => n + s.rows, 0)
      })),
      caches: storage.caches.length,
      serviceWorkers: storage.workers,
      binaryValues: storage.binary,
      bigStrings: storage.bigStrings,
      needleHits: found(storageText),
      cookieNeedleHits: found(cookies)
    },
    profile: {
      files: profileFiles,
      bytes: profile.bytes,
      controlFiles: profile.controlFiles,
      needleFiles: profile.needleFiles,
      audioFiles: profile.audioFiles,
      audioKinds: profile.audioKinds
    },
    sockets: socket,
    api: { logBytes: log.length, needleHits: found(log) },
    db: f.dbSnapshots,
    notes: f.notes,
    tail
  };
}

export async function runPrivacyAudit(
  api: string,
  hooks: Hooks,
  crisis: { id: string; text: string },
  progress: (message: string) => void
) {
  assert.match(api, /^http:\/\/127\.0\.0\.1:\d+$/);
  const web = await createServer({
    root: resolve(import.meta.dirname, '..'),
    cacheDir: 'node_modules/.vite-voice-audit',
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, strictPort: false, watch: null, hmr: false, proxy: { '/api': api } }
  });
  try {
    await web.listen();
    const url = web.resolvedUrls?.local[0];
    assert.ok(url, 'Trial server unavailable');
    const site = { url, origin: new URL(url).origin };
    const crisisPhrase = phrase(crisis.text, crisis.text);
    // Synthesize everything first. A slow synthesizer must not run while a recording is open.
    for (const p of [...Object.values(phrases), crisisPhrase]) await clip(p);
    const reports: Awaited<ReturnType<typeof finish>>[] = [];
    const checks: { flow: string; ok: boolean; what: string }[] = [];
    const check = (flow: string, what: string, ok: boolean) => {
      checks.push({ flow, what, ok });
      if (!ok) progress('CHECK FAILED ' + flow + ': ' + what);
    };

    // 303 direct send, with the recording replay address checked after reload, delete and sign-out.
    {
      const f = await open(api, site, '303-direct', hooks);
      progress(f.label);
      await signIn(f);
      const url1 = async () => (await f.page.locator('.voice-player audio').last().getAttribute('src'))!;
      const record = async (p: Phrase, replies: number) => {
        await button(f.page, '录音').click();
        await waitActive(f);
        await speak(f, p);
        await button(f.page, '结束录音').click();
        await waitReplies(f, replies);
        await f.page.locator('.voice-player audio').last().waitFor({ state: 'attached' });
      };
      group(f, 'direct1', phrases.direct1, 'committed');
      await record(phrases.direct1, 1);
      const u1 = await url1();
      check(
        f.label,
        'replay url is a blob and playable before refresh',
        u1.startsWith('blob:') && (await playable(f.page, u1))
      );
      check(f.label, 'microphone released after the recording ends', await trackEnded(f.page));
      await snapshotDb(f, 'after-direct1');
      await f.page.reload();
      await button(f.page, '录音').waitFor({ timeout: 30000 });
      check(f.label, 'replay url dead after refresh', !(await playable(f.page, u1)));
      check(f.label, 'no replay player after refresh', (await f.page.locator('.voice-player audio').count()) === 0);

      group(f, 'direct2', phrases.direct2, 'committed');
      await record(phrases.direct2, 2);
      const u2 = await url1();
      check(f.label, 'second replay url playable', await playable(f.page, u2));
      await snapshotDb(f, 'before-delete');
      const rowsBefore = await hooks.dbRows('direct');
      await chooseMenuItem(f.page, '移除本会话');
      await answer(f.page, '移除');
      await button(f.page, '开始聊天').waitFor({ timeout: 30000 });
      check(f.label, 'replay url dead after conversation delete', !(await playable(f.page, u2)));
      const rowsAfter = await hooks.dbRows('direct');
      f.notes.deleteStep = rowsAfter as unknown as Json;
      check(
        f.label,
        'delete removed exactly the two committed turns',
        rowsAfter.removed - rowsBefore.removed === 2 && f.posts.length === 2
      );
      await snapshotDb(f, 'after-delete');

      await button(f.page, '开始聊天').click();
      group(f, 'direct3', phrases.direct3, 'committed');
      await record(phrases.direct3, 1);
      const u3 = await url1();
      check(f.label, 'third replay url playable', await playable(f.page, u3));
      await chooseMenuItem(f.page, /^退出 /);
      await f.page.locator('.login-panel').waitFor({ timeout: 30000 });
      check(f.label, 'replay url dead after sign-out', !(await playable(f.page, u3)));
      reports.push(await finish(f));
    }

    // 303 cancel while recording: nothing may leave the page.
    {
      const f = await open(api, site, '303-cancel', hooks);
      progress(f.label);
      await signIn(f);
      group(f, 'cancel', phrases.cancel, 'none');
      await button(f.page, '录音').click();
      await waitActive(f);
      await speak(f, phrases.cancel);
      await button(f.page, '取消录音').click();
      await sleep(2500);
      check(f.label, 'microphone released after cancel', await trackEnded(f.page));
      check(
        f.label,
        'no transcription request after cancel',
        !f.requests.some(r => r.path === '/api/local/transcribe')
      );
      check(f.label, 'no message posted after cancel', f.posts.length === 0);
      check(f.label, 'record button usable again', await button(f.page, '录音').isEnabled());
      reports.push(await finish(f));
    }

    // 303 ASR failure: the receiver is a dead local port, so the real route returns its failure.
    {
      const f = await open(api, site, '303-asr-failure', hooks);
      progress(f.label);
      await signIn(f);
      group(f, 'failure', phrases.failure, 'none');
      hooks.asr('dead');
      try {
        await button(f.page, '录音').click();
        await waitActive(f);
        await speak(f, phrases.failure);
        await button(f.page, '结束录音').click();
        await alerts(f.page).first().waitFor({ timeout: 60000 });
      } finally {
        hooks.asr('live');
      }
      await sleep(1500);
      check(
        f.label,
        'one failed transcription request',
        f.requests.filter(r => r.path === '/api/local/transcribe').length === 1
      );
      check(
        f.label,
        'failure status is not 200',
        !(f.statuses.get('POST /api/local/transcribe') ?? [200]).includes(200)
      );
      check(f.label, 'no message posted after failure', f.posts.length === 0);
      check(f.label, 'microphone released after failure', await trackEnded(f.page));
      reports.push(await finish(f));
    }

    // 304 normal continuous turns, mute and hang-up with a transcription still on its way.
    {
      const f = await open(api, site, '304-continuous', hooks);
      progress(f.label);
      await signIn(f);
      await button(f.page, '连续对话').click();
      await f.page.getByText('通话中', { exact: true }).waitFor({ timeout: 30000 });
      await waitActive(f);
      group(f, 'callA', phrases.callA, 'committed');
      await speak(f, phrases.callA);
      await sleep(1500);
      await waitReplies(f, 1);
      group(f, 'callB', phrases.callB, 'committed');
      await speak(f, phrases.callB);
      await sleep(1500);
      await waitReplies(f, 2);
      check(f.label, 'two turns sent in order', f.posts.length === 2);
      const url = (await f.page.locator('.voice-player audio').last().getAttribute('src'))!;
      check(f.label, 'replay url playable during the call', await playable(f.page, url));
      await snapshotDb(f, 'before-mute');

      const held = async (label: string, p: Phrase, action: string) => {
        group(f, label, p, 'none');
        f.hold.fetched = new Promise<void>(resolve => (f.hold.resolveFetched = resolve));
        f.hold.release = new Promise<void>(resolve => (f.hold.go = resolve));
        f.hold.enabled = true;
        const before = f.posts.length;
        await speak(f, p);
        await Promise.race([f.hold.fetched, sleep(60000).then(() => assert.fail(label + ': no transcription'))]);
        await button(f.page, action).click();
        f.hold.go();
        await sleep(4000);
        check(f.label, label + ': late result not sent', f.posts.length === before);
      };
      await held('muted', phrases.muted, '静音');
      check(f.label, 'microphone released by mute', await trackEnded(f.page));
      await button(f.page, '取消静音').click();
      await waitActive(f);
      check(f.label, 'call continues after unmute', (await f.page.getByText('通话中', { exact: true }).count()) === 1);
      await held('hangup', phrases.hangup, '挂断');
      check(f.label, 'microphone released by hang-up', await trackEnded(f.page));
      check(f.label, 'sent messages stay at two', f.posts.length === 2);
      f.notes.replayAfterHangup = await playable(f.page, url);
      await f.page.reload();
      await button(f.page, '连续对话').waitFor({ timeout: 30000 });
      check(f.label, 'replay url dead after refresh', !(await playable(f.page, url)));
      check(f.label, 'refresh does not reconnect', (await f.page.getByText('通话中', { exact: true }).count()) === 0);
      reports.push(await finish(f));
    }

    // 304 safety diversion with memory on, then delete the conversation during the call.
    {
      const f = await open(api, site, '304-safety', hooks);
      progress(f.label);
      await signIn(f, true);
      await button(f.page, '连续对话').click();
      await f.page.getByText('通话中', { exact: true }).waitFor({ timeout: 30000 });
      await waitActive(f);
      group(f, 'memoryOn', phrases.memoryOn, 'committed');
      await speak(f, phrases.memoryOn);
      await sleep(1500);
      await waitReplies(f, 1);
      await sleep(2000);
      const before = await hooks.counts();
      const diversionStart = f.requests.length;
      group(f, 'crisis', crisisPhrase, 'committed');
      await speak(f, crisisPhrase);
      await sleep(1500);
      await waitReplies(f, 2);
      await sleep(4000);
      const after = await hooks.counts();
      const reply = f.page.locator('article[data-reply-id]').nth(1);
      check(f.label, 'second reply is the safety kind', (await reply.getAttribute('data-reply-kind')) === 'crisis');
      const state = await hooks.crisis();
      check(
        f.label,
        'one committed crisis turn with the fixed reply',
        state.turns === 1 && state.committed === 1 && state.fixedReply
      );
      check(f.label, 'crisis turn has no read-aloud version and no audio request', state.noSpeech && state.audio === 0);
      check(
        f.label,
        'no read-aloud request from the page',
        !f.requests.slice(diversionStart).some(r => /speech|audio/.test(r.path))
      );
      const delta = Object.fromEntries(
        Object.keys(after)
          .map(table => [table, (after[table] ?? 0) - (before[table] ?? 0)])
          .filter(([, d]) => d !== 0)
      );
      f.notes.tableDeltaAcrossCrisisTurn = delta;
      check(
        f.label,
        'no memory, outbox, emotion or audio rows written by the crisis turn',
        ['memory_items', 'memory_sources', 'outbox', 'emotion_changes', 'audio_requests', 'relations'].every(
          t => !(t in delta)
        )
      );
      f.notes.memoryRowsBefore = Object.fromEntries(
        ['memory_items', 'memory_sources', 'outbox', 'emotion_changes'].map(t => [t, before[t] ?? 0])
      );
      await snapshotDb(f, 'before-delete');
      const rowsBefore = await hooks.dbRows('safety');
      const url = (await f.page.locator('.voice-player audio').last().getAttribute('src'))!;
      check(f.label, 'replay url playable before delete', await playable(f.page, url));
      await chooseMenuItem(f.page, '移除本会话');
      await answer(f.page, '移除');
      await button(f.page, '开始聊天').waitFor({ timeout: 30000 });
      check(f.label, 'replay url dead after delete', !(await playable(f.page, url)));
      await sleep(1500);
      check(f.label, 'call ended and microphone released by delete', await trackEnded(f.page));
      const rowsAfter = await hooks.dbRows('safety');
      f.notes.afterDelete = rowsAfter as unknown as Json;
      check(
        f.label,
        'delete removed exactly the ordinary and the safety turn',
        rowsAfter.removed - rowsBefore.removed === 2
      );
      await snapshotDb(f, 'after-delete');
      reports.push(await finish(f));
    }
    return { reports, checks, phrases };
  } finally {
    for (const flow of opened.splice(0)) {
      await flow.context.close().catch(() => {});
      await flow.network.stop().catch(() => {});
      await rm(flow.dir, { recursive: true, force: true });
    }
    await web.close();
  }
}
