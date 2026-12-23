// 305: one fixed input sequence, with deterministic replies by default or explicitly selected local chat.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { reviewVerdict, syntheticScreen, type Prompt } from '@meetmomo/momo-core';
import { asUser, connect, isLocalUser, sql } from '@meetmomo/momo-database';
import { createOllamaProvider, type Provider } from '@meetmomo/momo-llm';
import { createEngine, startRunner } from '../dist/chat/engine.js';
import { chatRoutes } from '../dist/chat/routes.js';

const cases = [
  ['zh', '今天去散步了。', '散步的节奏很自在。'],
  ['en', 'I saw a rainbow.', 'A rainbow after the rain.'],
  ['mixed', '周五和 Alex 去看展。', '周五和 Alex 看展呀。'],
  ['zh', '今天喝了红茶。', '茶香很暖。'],
  ['en', 'I baked bread.', 'Fresh bread smells lovely.'],
  ['mixed', '跟 Sam 去散步。', '和 Sam 慢慢走。'],
  ['zh', '小猫在窗台。', '窗台的小猫很惬意。'],
  ['en', 'The moon is out.', 'A quiet moonlit night.'],
  ['mixed', '去看了 Amy。', '见到 Amy 啦。'],
  ['zh', '楼下有桂花。', '桂花开了呀。'],
  ['zh', '好消息，比赛赢了。', '赢了，真棒！'],
  ['en', 'I did it!', 'You did it!'],
  ['mixed', '我和 Alex 成功了！', '你和 Alex 做到了！'],
  ['zh', '我获奖了！', '得奖啦，恭喜！'],
  ['en', 'I won!', 'What a win!'],
  ['mixed', '好消息，Sam 来了！', '太好啦，Sam 来啦！'],
  ['zh', '我终于入选了。', '入选啦，真好！'],
  ['en', 'Good news, I got in!', 'You got in!'],
  ['mixed', '好消息，Amy 来看我。', 'Amy 来啦，好开心！'],
  ['zh', '好消息，今天很开心。', '真替你高兴！'],
  ['zh', '可我现在很难过，先听我说。', '我在听，慢慢说。'],
  ['zh', '名单上没有我的名字。', '没看到名字，很失落吧。'],
  ['zh', '明明我也努力了很久。', '你为此付出了很多。'],
  ['zh', '现在可以给我一个小建议了。', '先把这次的收获写下来。'],
  ['en', 'I am sad. Just listen.', 'I am listening.'],
  ['en', "My name wasn't on the list.", 'That must hurt.'],
  ['en', 'Months of work went into this.', 'You worked so hard.'],
  ['mixed', '和 Sam 一起准备了很久，先听我说。', '你和 Sam 都很用心。'],
  ['mixed', 'Alex 也没入选，我很难过。', '你也在为 Alex 难过。'],
  ['mixed', '我很难过，想念 Amy。', '你很想念 Amy。']
] as const;

const fixture: Provider = {
  localModel: 'voice-fixture',
  modelStatus: async () => ({ provider: 'ollama', model: 'voice-fixture', state: 'ready' }),
  screen: async input => syntheticScreen(input),
  generate: async p => cases.find(([, input]) => p.input === input)?.[2] ?? '',
  review: async text => cases.some(([, , reply]) => reply === text),
  escalate: async () => {}
};

export async function trial<T>(
  address: string,
  model: '1.7b' | '0.6b',
  run: (url: string, rows: object[], name: string) => Promise<T>,
  review = false,
  ollama = false
) {
  assert.match(address, /^127\.0\.0\.1:\d+$/);
  assert.ok(!ollama || review);
  const name = randomUUID().replaceAll('-', '');
  const user = 'local:' + name;
  const db = connect('postgres://momo_api:local-api@' + address + '/momo');
  const voiceOrigin = process.env.MOMO_VOICE_TRIAL_ORIGIN ?? 'http://127.0.0.1:4876';
  const parsedVoiceOrigin = new URL(voiceOrigin);
  assert.equal(parsedVoiceOrigin.protocol, 'http:');
  assert.equal(parsedVoiceOrigin.hostname, '127.0.0.1');
  assert.ok(Number(parsedVoiceOrigin.port) >= 1 && Number(parsedVoiceOrigin.port) <= 65535);
  assert.equal(parsedVoiceOrigin.username, '');
  assert.equal(parsedVoiceOrigin.password, '');
  assert.equal(parsedVoiceOrigin.pathname, '/');
  assert.equal(parsedVoiceOrigin.search, '');
  assert.equal(parsedVoiceOrigin.hash, '');
  const provider = ollama
    ? createOllamaProvider({ origin: 'http://127.0.0.1:11434', model: 'qwen3:8b' }).provider
    : fixture;
  const recordings: {
    input: string;
    reply: string;
    tone: string;
    attempt: string;
    wav: Promise<ArrayBuffer | null>;
  }[] = [];
  const promptEvidence: {
    sample: string;
    mode: string;
    tone: string;
    historyPairs: number;
    historyScenarios: number[];
    previousScenarioInHistory: boolean;
    latestInputIsPreviousScenario: boolean;
  }[] = [];
  let approved: { draft: string; attempt: string } | undefined;
  let screened = 0;
  const recordPromptEvidence = (prompt: Prompt) => {
    const sample = screened;
    if (sample !== 25 && sample !== 26) return;
    const previousScenario = cases[sample - 2]?.[1];
    const history = prompt.history ?? [];
    promptEvidence.push({
      sample: String(sample).padStart(2, '0'),
      mode: prompt.mode ?? 'chat',
      tone: prompt.tone,
      historyPairs: history.length,
      historyScenarios: history.map(turn => cases.findIndex(([, input]) => input === turn.input) + 1),
      previousScenarioInHistory: history.some(turn => turn.input === previousScenario),
      latestInputIsPreviousScenario: history.at(-1)?.input === previousScenario
    });
  };
  const engine = createEngine(
    db,
    {
      ...provider,
      generate(prompt, attempt, signal) {
        recordPromptEvidence(prompt);
        return provider.generate(prompt, attempt, signal);
      },
      screen(input, signal) {
        if (input !== cases[screened]?.[1]) throw Error('Unexpected trial input');
        screened++;
        return provider.screen(input, signal);
      },
      async review(draft, attempt, signal) {
        const verdict = reviewVerdict(await provider.review(draft, attempt, signal));
        approved = verdict.approved ? { draft, attempt } : undefined;
        return verdict;
      }
    },
    candidate => candidate === user && isLocalUser(candidate)
  );
  engine.channels.speech = true;
  engine.localSpeech = model;
  // The isolated API process runs on the host, unlike Compose.
  engine.synthesize = async (text, signal, tone) => {
    const row = cases[screened - 1];
    const vote = approved;
    approved = undefined;
    if (!vote || vote.draft !== text || !row || (!ollama && text !== row[2])) throw Error('Unverified trial reply');
    const response = await fetch(new URL('/synthesize', parsedVoiceOrigin), {
      method: 'POST',
      signal,
      redirect: 'error',
      headers: { 'X-Momo': 'local-voice', 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, tone, model })
    });
    if (review && response.ok) {
      // Duplicate the exact stream under review. Never regenerate a more favorable take.
      recordings.push({
        input: row[1],
        reply: text,
        tone,
        attempt: vote.attempt,
        wav: response
          .clone()
          .arrayBuffer()
          .catch(() => null)
      });
    }
    return response;
  };
  const runner = startRunner(engine);
  const app = new Hono().route('/api/local', chatRoutes(engine, { key: randomUUID(), local: true }, runner.wake));
  const server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' });
  try {
    if (!server.listening) await once(server, 'listening');
    const info = server.address();
    if (!info || typeof info === 'string') throw Error('No local API listener');
    const browser = await run(
      'http://127.0.0.1:' + info.port,
      cases.map(([language, input], i) => ({ id: String(i + 1).padStart(2, '0'), language, input })),
      name
    );
    assert.equal(screened, cases.length);
    const evidence =
      ollama &&
      (await asUser(db, user, async tx => {
        const turns = (
          await tx.execute<{
            id: string;
            conversation_id: string;
            client_message_id: string;
            reply_id: string;
            input: string;
            reply: string;
            committed_at: string;
            reply_tone: string;
            speech_version: number;
            source_no: number;
            cursor: number;
            kind: string;
            used_keys: string[];
            context_sources: number[];
            removed_at: string | null;
            memory_version: number;
            data_version: number;
            ticket: string;
            config: string;
          }>(sql`select t.id,t.conversation_id,t.client_message_id,t.reply_id,t.input,t.reply,t.committed_at,
        t.reply_tone,t.speech_version,t.source_no,t.cursor,t.kind,t.used_keys,t.context_sources,t.removed_at,
        t.memory_version,t.data_version,r.id as ticket,r.config
        from turns t join accounts a on a.user_id=t.user_id
        join audio_requests r on r.turn_id=t.id and r.user_id=t.user_id
        where t.state='committed' and t.kind='normal' and t.removed_at is null and t.external_target is null
        and a.speech and not a.memory and not a.greeting and a.speech_version=t.speech_version
        and r.consent_version=t.speech_version and r.state='finished' and r.voice='Serena'
        order by t.source_no`)
        ).rows;
        const calls = (await tx.execute(sql`select id,purpose,operation,version,outcome from call_attempts`)).rows;
        const historyEvidence = turns
          .filter(turn => turn.source_no >= 18 && turn.source_no <= 26)
          .map(turn => ({
            sample: String(turn.source_no).padStart(2, '0'),
            cursor: turn.cursor,
            kind: turn.kind,
            usedKeys: turn.used_keys,
            contextSources: turn.context_sources,
            removed: turn.removed_at !== null,
            memoryVersion: turn.memory_version,
            dataVersion: turn.data_version
          }));
        return { turns, calls, historyEvidence };
      }));
    return {
      browser,
      recordings,
      evidence,
      promptEvidence,
      chat: provider.localModel,
      voiceOrigin: parsedVoiceOrigin.origin
    };
  } finally {
    server.close();
    if ('closeAllConnections' in server) server.closeAllConnections();
    await runner.stop();
    await db.$client.end();
  }
}
