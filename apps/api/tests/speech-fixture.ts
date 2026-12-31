import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';
import { asUser, budgetDay, isLocalUser, sql } from '@meetmomo/momo-database';
import { bailianSpeech, billedCharacters, minimaxSpeech, type ExternalSpeech } from '@meetmomo/momo-llm';
import { createEngine, executeTurn } from '../dist/chat/engine.js';
import { chatRoutes } from '../dist/chat/routes.js';
import { claim } from '../dist/chat/store.js';
import { asTest, fixture } from './fixture.ts';

// Outside voices through the real routes and database (MOMO-US-406, 411). Each service is an HTTP server on this
// machine.
export const wav = Buffer.concat([Buffer.from('RIFF\x64\0\0\0WAVEfmt '), Buffer.alloc(200_000, 7)]);
export const json = (res: ServerResponse, body: unknown, status = 200) =>
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));

type Call = { path: string; authorization?: string; body: any };
type State = { answer?: (res: ServerResponse) => void; list?: (res: ServerResponse) => void; billed: number };
async function service(t: TestContext, answer: (res: ServerResponse, call: Call, state: State, url: string) => void) {
  const calls: Call[] = [];
  const state: State = { billed: 0 };
  const server = createServer(async (req, res) => {
    if (req.method === 'GET') return res.writeHead(200, { 'Content-Type': 'audio/x-wav' }).end(wav);
    const call = { path: req.url, authorization: req.headers.authorization, body: JSON.parse(await text(req)) };
    if (call.path.endsWith('/get_voice')) {
      if (state.list) return state.list(res);
      return json(res, { system_voice: minimaxVoices, base_resp: { status_code: 0 } });
    }
    calls.push(call);
    if (state.answer) return state.answer(res);
    answer(res, call, state, origin());
  }).listen(0, '127.0.0.1');
  const origin = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { origin: origin(), calls, state };
}
const minimaxVoices = ['one', 'two', 'three'].map(id => ({ voice_id: id, voice_name: `音色 ${id}`, description: [] }));
export async function minimax(t: TestContext) {
  const { origin, ...rest } = await service(t, (res, { body }, { billed }) =>
    json(res, {
      data: { audio: wav.toString('hex'), status: 2 },
      extra_info: { usage_characters: billed || billedCharacters(body.text) },
      base_resp: { status_code: 0 }
    })
  );
  return { url: `${origin}/v1`, ...rest };
}
// The recording waits on the same machine, as it does behind a proxy.
export async function bailian(t: TestContext) {
  const { origin, ...rest } = await service(t, (res, { body }, { billed }, origin) =>
    json(res, {
      output: { audio: { url: `${origin}/recording.wav` }, finish_reason: 'stop' },
      usage: { characters: billed || billedCharacters(body.input.text) }
    })
  );
  return { url: `${origin}/api/v1`, ...rest };
}
export const speechKey = 'speech-key-406';
export const minimaxAt = (baseUrl: string, dailyCharacters = 1_000_000) =>
  minimaxSpeech({ baseUrl, apiKey: speechKey, model: 'speech-test', voices: ['one', 'two'], dailyCharacters });
export const bailianAt = (baseUrl: string, dailyCharacters = 1_000_000) =>
  bailianSpeech({ baseUrl, apiKey: speechKey, dailyCharacters });

export async function speechLab(t: TestContext, ...services: ExternalSpeech[]) {
  const { db, provider } = await fixture(t);
  provider.localModel = 'fixture';
  const engine = createEngine(db, provider, isLocalUser);
  engine.recheckMs = 50;
  const connect = (...[first, ...others]: ExternalSpeech[]) => {
    engine.externalSpeech = first && [first, ...others];
    engine.channels.speech = true;
  };
  connect(...services);
  const key = randomUUID();
  const routes = () => chatRoutes(engine, { local: true, key }, () => {});
  let app = routes();
  // What the program keeps in memory is gone afterwards, and logins stay.
  const restart = () => void (app = routes());
  async function account() {
    let cookie = '';
    const request = (path: string, method = 'GET', body?: object, signal?: AbortSignal, headers?: object) =>
      asTest(
        app.request(path, {
          method,
          signal,
          headers: { cookie, 'X-Momo': 'chat', 'Content-Type': 'application/json', ...headers },
          body: body instanceof Float32Array ? body : body && JSON.stringify(body)
        })
      );
    const login = await request('/login', 'POST', {
      user: randomUUID().slice(0, 10),
      password: randomUUID(),
      register: true
    });
    assert.equal(login.status, 200);
    cookie = login.headers.get('set-cookie').split(';')[0];
    const user: string = (await login.json()).user;
    const id = (await (await request('/conversations', 'POST')).json()).id;
    const turns = `/conversations/${id}/turns`;
    const query = (statement): Promise<any[]> =>
      asUser(db, user, async tx => (await tx.execute(statement)).rows as any[]);
    async function send(input: string) {
      assert.equal((await request(turns, 'POST', { input, client_message_id: randomUUID() })).status, 202);
      const turn = await claim(db, user, engine.leaseMs);
      if (turn) await executeTurn(engine, turn);
      return (await (await request(turns)).json()).replies.at(-1);
    }
    const toggle = (enabled: boolean, receiver?: string) => request('/speech', 'PUT', { enabled, receiver });
    const channels = async () => (await request('/channels')).json();
    const issue = (reply: string) => request(`/speech/${reply}`, 'POST');
    const read = async (reply: string) => {
      const ticket = await issue(reply);
      if (!ticket.ok) return ticket;
      return request(`/audio/${(await ticket.json()).id}`);
    };
    // To the end, as a player would. An unread stream stays open until it times out.
    const hear = async (reply: string) => {
      const response = await read(reply);
      await response.arrayBuffer();
      return response.status;
    };
    const ledger = () =>
      query(sql`select version,outcome,characters from call_attempts where purpose='speech' order by reserved_at`);
    return { user, id, request, query, send, toggle, channels, issue, read, hear, ledger };
  }
  const usage = async (scope = 'characters/speech') =>
    Number(
      (
        await db.execute(
          sql`select units from daily_usage where scope=${scope} and day=${budgetDay(engine.clock(), engine.budget.timezone)}`
        )
      ).rows[0]?.units ?? 0
    );
  return { db, engine, provider, connect, restart, account, usage };
}
