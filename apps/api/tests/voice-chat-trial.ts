// 304.2: the real worker queue, transcription route and chat model, isolated from development accounts.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { reviewVerdict, screening } from '@meetmomo/momo-core';
import { asUser, connect, isLocalUser, sql } from '@meetmomo/momo-database';
import { createOllamaProvider } from '@meetmomo/momo-llm';
import { createEngine, startRunner } from '../dist/chat/engine.js';
import { chatRoutes } from '../dist/chat/routes.js';

type BrowserResult = {
  rows: { client: string; id: string; input: string; reply: string }[];
  summary: object;
};

export async function voiceChatTrial(address: string, run: (origin: string, name: string) => Promise<BrowserResult>) {
  assert.match(address, /^127\.0\.0\.1:\d+$/);
  const name = randomUUID().replaceAll('-', '');
  const user = 'local:' + name;
  const ollama = createOllamaProvider({ origin: 'http://127.0.0.1:11434', model: 'qwen3:8b' });
  const { provider, model } = ollama;
  const db = connect('postgres://momo_api:local-api@' + address + '/momo');
  const approved: string[] = [];
  const engine = createEngine(
    db,
    {
      ...provider,
      async review(draft, ...args) {
        const result = await provider.review(draft, ...args);
        if (reviewVerdict(result).approved) approved.push(draft);
        return result;
      }
    },
    isLocalUser
  );
  let transcriptions = 0;
  // This isolated API runs on the host. Keep the same wire format as the API container.
  engine.transcribe = async (pcm, signal) => {
    transcriptions++;
    const result = await fetch('http://127.0.0.1:4876/transcribe', {
      method: 'POST',
      redirect: 'error',
      signal,
      body: pcm,
      headers: { 'X-Momo': 'local-voice', 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' }
    });
    assert.ok(result.ok, 'Local transcription unavailable');
    const { text } = (await result.json()) as { text: string };
    assert.equal(typeof text, 'string');
    return { text };
  };
  const runner = startRunner(engine);
  const login = { local: true as const, key: randomUUID(), warmup: ollama.warmup };
  const app = new Hono().route('/api/local', chatRoutes(engine, login, runner.wake));
  const server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' });
  try {
    if (!server.listening) await once(server, 'listening');
    const info = server.address();
    assert.ok(info && typeof info !== 'string');
    const { rows, summary } = await run('http://127.0.0.1:' + info.port, name);
    assert.equal(transcriptions, 3, 'Expected exactly three transcriptions');
    assert.equal(approved.length, 3, 'Expected exactly three approved drafts');
    assert.equal(rows.length, 3);
    await asUser(db, user, async tx => {
      const turns = (
        await tx.execute<{
          id: string;
          conversation_id: string;
          client_message_id: string;
          reply_id: string;
          input: string;
          reply: string;
        }>(sql`select id,conversation_id,client_message_id,reply_id,input,reply
        from turns where state='committed' and kind='normal' and removed_at is null
        and external_target is null and speech_version is null order by source_no`)
      ).rows;
      assert.equal(turns.length, 3);
      assert.equal(new Set(turns.map(t => t.conversation_id)).size, 1);
      assert.equal((await tx.execute(sql`select 1 from turns`)).rowCount, 3);
      for (const [i, turn] of turns.entries()) {
        const row = rows[i];
        assert.ok(
          row &&
            turn.client_message_id === row.client &&
            turn.reply_id === row.id &&
            turn.input === row.input &&
            turn.reply === row.reply &&
            row.reply === approved[i],
          'Transcript and approved turn differ at ' + (i + 1)
        );
        const calls = (
          await tx.execute<{ purpose: string; version: string; outcome: string }>(sql`
          select purpose,version,outcome from call_attempts where operation in
          (${'screen/' + turn.conversation_id + '/' + turn.client_message_id},${turn.id + '/generation'},${turn.id + '/review'})`)
        ).rows;
        for (const purpose of ['screen', 'generation', 'review']) {
          assert.ok(
            calls.some(c => c.purpose === purpose && c.outcome === 'success' && c.version.startsWith(model + '/')),
            'Missing successful model call for ' + purpose + ' at ' + (i + 1)
          );
        }
      }
    });
    return {
      ...summary,
      model,
      screening: screening.classifier,
      transcriptions,
      approved: approved.length,
      matched: true
    };
  } finally {
    server.close();
    if ('closeAllConnections' in server) server.closeAllConnections();
    await runner.stop();
    await db.$client.end();
  }
}
