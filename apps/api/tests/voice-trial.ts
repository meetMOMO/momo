// 305: fixed synthetic replies keep the two voice configurations comparable.
// This exercises normal screening, queueing, review, commit, consent and streaming, not a real chat model.
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { syntheticScreen } from '@meetmomo/momo-core';
import { connect, isLocalUser } from '@meetmomo/momo-database';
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

export async function trial<T>(
  address: string,
  model: '1.7b' | '0.6b',
  run: (url: string, rows: object[]) => Promise<T>,
  review = false
) {
  const db = connect('postgres://momo_api:local-api@' + address + '/momo');
  const engine = createEngine(
    db,
    {
      localModel: 'voice-fixture',
      modelStatus: async () => ({ provider: 'ollama', model: 'voice-fixture', state: 'ready' }),
      screen: async input => syntheticScreen(input),
      generate: async p => cases.find(([, input]) => p.input === input)?.[2] ?? '',
      review: async text => cases.some(([, , reply]) => reply === text),
      escalate: async () => {}
    },
    isLocalUser
  );
  engine.channels.speech = true;
  engine.localSpeech = model;
  const recordings: { input: string; reply: string; wav: Promise<ArrayBuffer | null> }[] = [];
  // The isolated API process runs on the host, unlike Compose.
  engine.synthesize = async (text, signal, tone) => {
    const response = await fetch('http://127.0.0.1:4876/synthesize', {
      method: 'POST',
      signal,
      redirect: 'error',
      headers: { 'X-Momo': 'local-voice', 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, tone, model })
    });
    if (review && response.ok) {
      const row = cases[recordings.length];
      if (!row || text !== row[2]) throw Error('Unexpected synthetic reply');
      // Duplicate the exact stream under review. Never regenerate a more favorable take.
      recordings.push({
        input: row[1],
        reply: row[2],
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
    const samples = await run(
      'http://127.0.0.1:' + info.port,
      cases.map(([language, input], i) => ({
        id: String(i + 1).padStart(2, '0'),
        language,
        input,
        tone: i < 10 ? 'warm' : i < 20 ? 'bright' : 'gentle'
      }))
    );
    return { samples, recordings };
  } finally {
    server.close();
    if ('closeAllConnections' in server) server.closeAllConnections();
    await runner.stop();
    await db.$client.end();
  }
}
