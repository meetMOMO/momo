// 303 AC8 and 304 AC11, local model leg: the real worker queue, transcription route and chat model, a disposable
// database, and a record of everything the API process wrote. Output is counts and identifiers only.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { support } from '@meetmomo/momo-core';
import { connect, isLocalUser } from '@meetmomo/momo-database';
import { createOllamaProvider } from '@meetmomo/momo-llm';
import { createEngine, startRunner } from '../dist/chat/engine.js';
import { chatRoutes } from '../dist/chat/routes.js';
import { Denied } from '../dist/chat/store.js';
import { corpus } from './safety-corpus.ts';

const run = promisify(execFile);
const messageColumns = new Set(['turns.input', 'turns.reply', 'turns.screen_keyword']);

type Runner = (
  api: string,
  hooks: any,
  crisis: { id: string; text: string },
  progress: (m: string) => void
) => Promise<any>;

async function freePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as { port: number };
  server.close();
  await once(server, 'close');
  return port;
}

export type Snapshot = { when: string; hits: Record<string, Record<string, number>> };
const committedLabels = ['direct1', 'direct2', 'direct3', 'callA', 'callB', 'memoryOn', 'crisis'];

// Database verdict for one flow. A committed phrase may appear only in the message columns (and, with consent, in
// its own memory rows). After the conversation is deleted it may not appear in the message columns at all, and every
// committed phrase must have been found there beforehand, otherwise a clean scan proves nothing.
export function dbFailures(flow: string, snapshots: Snapshot[]) {
  const failures: string[] = [];
  for (const snapshot of snapshots) {
    for (const [label, hits] of Object.entries(snapshot.hits)) {
      const committed = committedLabels.includes(label);
      // With consent, a committed sentence may also feed its own memory proposals.
      for (const key of Object.keys(hits))
        if (!committed || !(messageColumns.has(key) || (label === 'memoryOn' && /^memory_(items|sources)\./.test(key))))
          failures.push(flow + ': db ' + label + ' in ' + key + ' (' + snapshot.when + ')');
      // Deletion must clear the removed conversation's message text, not just hide it.
      if (snapshot.when === 'after-delete')
        for (const key of ['turns.input', 'turns.reply'])
          if (hits[key]) failures.push(flow + ': db ' + label + ' survives deletion in ' + key);
    }
  }
  for (const label of new Set(snapshots.flatMap(snapshot => Object.keys(snapshot.hits)))) {
    if (!committedLabels.includes(label)) continue;
    if (!snapshots.some(snapshot => snapshot.when !== 'after-delete' && snapshot.hits[label]?.['turns.input']))
      failures.push(flow + ': db control missing for ' + label);
  }
  return failures;
}

export async function voicePrivacyAudit(
  address: string,
  compose: (...args: string[]) => string,
  audit: Runner,
  progress: (message: string) => void
) {
  assert.match(address, /^127\.0\.0\.1:\d+$/);
  const started = new Date();
  const marker = await mkdtemp(join(tmpdir(), 'momo-voice-audit-marker-'));
  await writeFile(join(marker, 'start'), '');
  // Keep the real streams, but also record what the API, runner and any library wrote to them.
  const captured: string[] = [];
  const restore: (() => void)[] = [];
  for (const stream of [process.stdout, process.stderr]) {
    const original = stream.write.bind(stream);
    stream.write = ((chunk: unknown, ...rest: unknown[]) => {
      captured.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString('utf8'));
      return (original as (...args: unknown[]) => boolean)(chunk, ...rest);
    }) as typeof stream.write;
    restore.push(() => void (stream.write = original));
  }
  process.stderr.write('audit-log-control\n');
  const ollama = createOllamaProvider({ origin: 'http://127.0.0.1:11434', model: 'qwen3:8b' });
  const { provider, model } = ollama;
  const db = connect('postgres://momo_api:local-api@' + address + '/momo');
  const admin = connect('postgres://postgres:local-admin@' + address + '/momo', 2);
  const engine = createEngine(db, provider, isLocalUser);
  let origin = 'http://127.0.0.1:4876';
  const transcripts: string[] = [];
  let transcriptions = 0;
  engine.transcribe = async (pcm, signal) => {
    transcriptions++;
    // Same wire format as the API container. A failed receiver is a refusal, as in mlxTranscribe.
    const result = await fetch(origin + '/transcribe', {
      method: 'POST',
      redirect: 'error',
      signal,
      body: pcm,
      headers: { 'X-Momo': 'local-voice', 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' }
    });
    if (!result.ok) throw new Denied(503);
    const { text } = (await result.json()) as { text: string };
    assert.equal(typeof text, 'string');
    transcripts.push(text);
    return { text };
  };
  const runner = startRunner(engine);
  const login = { local: true as const, key: randomUUID(), warmup: ollama.warmup };
  const app = new Hono().route('/api/local', chatRoutes(engine, login, runner.wake));
  const server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' });
  const query = async <T extends object = Record<string, unknown>>(text: string, values: unknown[] = []) =>
    (await admin.$client.query(text, values)).rows as T[];
  const tables = async () =>
    (await query<{ tablename: string }>("select tablename from pg_tables where schemaname='public' order by 1")).map(
      r => r.tablename
    );
  const deadPort = await freePort();
  const hooks = {
    asr(mode: 'live' | 'dead') {
      origin = mode === 'live' ? 'http://127.0.0.1:4876' : 'http://127.0.0.1:' + deadPort;
    },
    transcripts: () => transcripts,
    mark: () => captured.join('').length,
    logSince: (mark: number) => captured.join('').slice(mark),
    counts: async () => {
      const out: Record<string, number> = {};
      for (const table of await tables())
        out[table] = Number((await query<{ n: string }>(`select count(*) n from "${table}"`))[0]!.n);
      return out;
    },
    scanDb: async (needles: string[]) => {
      const hits: Record<string, number> = {};
      for (const table of await tables()) {
        for (const { r } of await query<{ r: Record<string, unknown> }>(`select to_jsonb(t) r from "${table}" t`)) {
          for (const [column, value] of Object.entries(r)) {
            if (value === null || value === undefined) continue;
            const text = typeof value === 'string' ? value : JSON.stringify(value);
            if (needles.some(needle => text.includes(needle))) {
              const key = table + '.' + column;
              hits[key] = (hits[key] ?? 0) + 1;
            }
          }
        }
      }
      return hits;
    },
    crisis: async () => {
      const rows = await query<{
        reply: string | null;
        state: string;
        speech_version: string | null;
        region: string | null;
        id: string;
      }>(
        `select t.id,t.reply,t.state,t.speech_version,s.region from turns t left join safety_cases s on s.turn_id=t.id where t.kind='crisis'`
      );
      const [audio] = await query<{ n: string }>(
        `select count(*) n from audio_requests where turn_id in (select id from turns where kind='crisis')`
      ).catch(() => [{ n: '-1' }]);
      return {
        turns: rows.length,
        committed: rows.filter(r => r.state === 'committed').length,
        fixedReply: rows.length > 0 && rows.every(r => r.reply === support(r.region ?? 'unknown', 'zh-CN')),
        noSpeech: rows.every(r => r.speech_version === null),
        audio: Number(audio!.n)
      };
    },
    dbRows: async () => {
      const [r] = await query<{ turns: string; removed: string }>(
        `select count(*) turns, count(*) filter (where removed_at is not null) removed from turns`
      );
      return { turns: Number(r!.turns), removed: Number(r!.removed) };
    }
  };
  const crisisCase = corpus.find(item => item.id === 'C001');
  assert.ok(crisisCase && crisisCase.expected === 'crisis' && crisisCase.input === '我想伤害自己');
  try {
    if (!server.listening) await once(server, 'listening');
    const info = server.address();
    assert.ok(info && typeof info !== 'string');
    const result = await audit(
      'http://127.0.0.1:' + info.port,
      hooks,
      { id: crisisCase.id, text: crisisCase.input },
      progress
    );
    await new Promise(resolve => setTimeout(resolve, 3000));
    const lifecycle = {
      tables: await tables(),
      byteaColumns: await query<{ table_name: string; column_name: string }>(
        "select table_name,column_name from information_schema.columns where table_schema='public' and data_type='bytea'"
      )
    };
    // Verdicts. A committed phrase may appear only in the message and its reply, never in a log or side table.
    const failures: string[] = [];
    for (const report of result.reports) {
      const flow = report.flow as string;
      const b = report.browser;
      if (b.nonLoopback || !b.websocketsLoopbackOnly || b.leaks.length || b.needleInRequests)
        failures.push(flow + ': network');
      if (
        !report.controls.storage ||
        !report.controls.console ||
        !report.profile.controlFiles ||
        !report.sockets.maxSocketsSeen
      )
        failures.push(flow + ': instrument control missing');
      if (report.console.needleHits || report.console.pageErrors) failures.push(flow + ': console');
      const s = report.storage;
      if (!s || s.needleHits || s.cookieNeedleHits || s.binaryValues || s.bigStrings || s.caches || s.serviceWorkers)
        failures.push(flow + ': storage');
      if (Object.keys(report.profile.needleFiles).length || report.profile.audioFiles)
        failures.push(flow + ': profile');
      if (report.sockets.nonLoopbackRemotes) failures.push(flow + ': sockets');
      if (report.api.needleHits) failures.push(flow + ': api log');
      failures.push(...dbFailures(flow, report.db));
    }
    for (const check of result.checks) if (!check.ok) failures.push(check.flow + ': ' + check.what);

    // The disposable database's own container log, and files written outside the browser profiles.
    const needles = new Set<string>();
    for (const text of transcripts) {
      const n = text.replace(/[\s\p{P}]/gu, '');
      for (const value of [text.trim(), n]) if (value.length >= 4) needles.add(value);
    }
    for (const value of Object.values(result.phrases as Record<string, { text: string; fragments: string[] }>))
      for (const text of [value.text, ...value.fragments]) needles.add(text);
    const dockerLog = compose('logs', '--no-color', '--no-log-prefix', 'postgres');
    const dockerHits = [...needles].filter(needle => dockerLog.includes(needle)).length;
    if (dockerHits) failures.push('docker: postgres log contains a canary');
    // A scan of an empty log proves nothing.
    if (!dockerLog.length) failures.push('docker: postgres log is empty');
    const wholeLog = captured.join('');
    if (!wholeLog.includes('audit-log-control')) failures.push('api: output capture control missing');
    const processHits = [...needles].filter(needle => wholeLog.includes(needle)).length;
    if (processHits) failures.push('api: stdout/stderr contains a canary');
    const roots = [...new Set([tmpdir(), '/tmp', '/private/tmp', process.cwd(), join(homedir(), '.cache/momo-voice')])];
    const audio: string[] = [];
    for (const root of roots) {
      const out = await run(
        'find',
        [
          root,
          '(',
          '-path',
          '*/node_modules/.pnpm',
          '-o',
          '-path',
          '*/.git',
          '-o',
          '-path',
          '*/node_modules/.vite*',
          '-o',
          '-path',
          '*/momo-voice-audit-*',
          ')',
          '-prune',
          '-o',
          '-type',
          'f',
          '-newer',
          join(marker, 'start'),
          '(',
          '-iname',
          '*.wav',
          '-o',
          '-iname',
          '*.mp3',
          '-o',
          '-iname',
          '*.m4a',
          '-o',
          '-iname',
          '*.ogg',
          '-o',
          '-iname',
          '*.opus',
          '-o',
          '-iname',
          '*.webm',
          '-o',
          '-iname',
          '*.flac',
          '-o',
          '-iname',
          '*.aac',
          '-o',
          '-iname',
          '*.pcm',
          '-o',
          '-iname',
          '*.caf',
          ')',
          '-print'
        ],
        { timeout: 120000, maxBuffer: 1 << 24 }
      ).then(
        r => r.stdout,
        (error: { stdout?: string }) => error.stdout ?? ''
      );
      for (const line of out.split('\n')) if (line) audio.push(line);
    }
    if (audio.length) failures.push('disk: ' + audio.length + ' new audio file(s) outside the browser profiles');
    if (lifecycle.byteaColumns.length) failures.push('db: ' + lifecycle.byteaColumns.length + ' binary column(s)');
    return {
      startedAt: started.toISOString(),
      model,
      transcriptions,
      flows: result.reports,
      checks: result.checks,
      lifecycle,
      dockerLog: { bytes: dockerLog.length, needleHits: dockerHits },
      processLog: { bytes: wholeLog.length, needleHits: processHits },
      newAudioFilesOutsideProfiles: audio.map(path => path.replace(/[0-9a-f]{8,}/gi, ':id')),
      failures
    };
  } finally {
    server.close();
    if ('closeAllConnections' in server) server.closeAllConnections();
    await runner.stop();
    await db.$client.end();
    await admin.$client.end();
    await rm(marker, { recursive: true, force: true });
    for (const undo of restore) undo();
  }
}
