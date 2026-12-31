import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { asUser, isLocalUser, sql } from '@meetmomo/momo-database';
import type { ExternalSpeech } from '@meetmomo/momo-llm';
import { createEngine, executeTurn, type Engine } from '../dist/chat/engine.js';
import { createAccount } from '../dist/chat/local-account.js';
import { chatRoutes, type LoginConfig } from '../dist/chat/routes.js';
import { phoneRoutes } from '../dist/chat/v1.js';
import { claim } from '../dist/chat/store.js';
import { callDesk } from '../dist/voice/call.js';
import { deviceRoom, deviceRoutes } from '../dist/voice/devices.js';
import { noticeShelf, noticeTexts, type NoticeText } from '../dist/voice/notices.js';
import { phoneVoice } from '../dist/voice/phone.js';
import { restTimer } from '../dist/voice/rest.js';
import { withVoice } from '../dist/voice/socket.js';
import { Device, type Said } from './device.ts';
import { asTest, fixture } from './fixture.ts';
import { babble, wavFile } from './voice-sound.ts';

// A whole server on this machine: the page's routes, the device's addresses, a listening service that returns what the
// test tells it, and a reading service that hums.
export async function deviceLab(
  t: TestContext,
  {
    replyMs = 1200,
    trial = true,
    resumeMs = undefined as number | undefined,
    notices = undefined as string | undefined,
    prepare = undefined as ((engine: Engine) => void) | undefined,
    // What only a server has: signup, and Sign in with Apple (MOMO-US-615).
    server: hosted = undefined as Extract<LoginConfig, { local: true }>['server']
  } = {}
) {
  const { db, provider } = await fixture(t);
  provider.localModel = 'fixture';
  const engine: Engine = createEngine(db, provider, isLocalUser);
  engine.recheckMs = 50;
  const heard: Float32Array[] = [];
  const texts: string[] = [];
  engine.transcribe = async pcm => {
    heard.push(new Float32Array(pcm.slice().buffer));
    return { text: texts.shift() ?? '今天天气不错' };
  };
  const spoken: string[] = [];
  const speech: ExternalSpeech = {
    service: 'minimax',
    target: 'http://speech.test/v1',
    dailyCharacters: 1_000_000,
    estimate: text => text.length,
    defaults: ['one', 'two'],
    config: voice => `test-${voice}`,
    voices: async () => [],
    synthesize: async text => {
      spoken.push(text);
      return {
        outcome: 'success',
        characters: text.length,
        audio: new Uint8Array(wavFile(babble(replyMs, 32_000), 32_000))
      };
    }
  };
  engine.externalSpeech = [speech];
  engine.channels.speech = true;
  const running = new Set<Promise<void>>();
  const run = (user: string) => {
    const work = (async () => {
      for (let turn; (turn = await claim(db, user, engine.leaseMs));) await executeTurn(engine, turn);
    })().finally(() => running.delete(work));
    running.add(work);
    work.catch(() => {});
  };
  const key = randomUUID();
  const app = new Hono();
  const server = serve({ ...withVoice(app), port: 0, hostname: '127.0.0.1' });
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const clock = { offset: 0 };
  const desk = callDesk(engine, run);
  prepare?.(engine);
  const fixed = noticeTexts(engine.support?.region ?? 'unknown', engine.support?.line, !!engine.hosted);
  const shelf = noticeShelf(fixed, notices);
  const room = deviceRoom(engine, { key, origin, trial }, shelf, () => Date.now() + clock.offset);
  await room.prepare();
  const rest = restTimer(engine, shelf);
  app.route('/', deviceRoutes(engine, room, desk, rest));
  const chat = chatRoutes(engine, { local: true, key, server: hosted }, run, room);
  app.route('/api/local', chat);
  const minimum = new Map<string, string>();
  const least = async (platform: string) => minimum.get(platform);
  const calls = phoneVoice(engine, { key, idleMs: 3_600_000, minimum: least }, { desk, shelf, rest }, resumeMs);
  app.route('/api/v1', phoneRoutes(chat, least, calls));
  const devices: Device[] = [];
  t.after(async () => {
    desk.stop();
    await Promise.all(devices.map(device => device.hangup().catch(() => {})));
    if ('closeAllConnections' in server) server.closeAllConnections();
    server.close();
    await Promise.allSettled(running);
  });

  async function account(region?: string) {
    const name = `d${randomUUID().slice(0, 12)}`;
    const password = randomUUID();
    await createAccount(db, name, password, region);
    const user = `local:${name}`;
    let cookie = '';
    const request = (path: string, method = 'GET', body?: object) =>
      asTest(
        fetch(`${origin}/api/local${path}`, {
          method,
          headers: { cookie, 'X-Momo': 'chat', 'Content-Type': 'application/json' },
          body: body && JSON.stringify(body)
        })
      );
    const login = await request('/login', 'POST', { user: name, password });
    assert.equal(login.status, 200);
    cookie = login.headers.get('set-cookie')!.split(';')[0];
    const query = (statement): Promise<any[]> =>
      asUser(db, user, async tx => (await tx.execute(statement)).rows as any[]);
    const speechOn = async () =>
      assert.equal((await request('/speech', 'PUT', { enabled: true, receiver: speech.target })).ok, true);
    const bind = (code: string, name = '客厅', receiver = 'momo') =>
      request('/devices', 'POST', { code, name, receiver, understood: true });
    // A device on the table, linked and connected once.
    async function linked(name = '客厅', introduced = true) {
      const device = plug();
      const { activation } = await device.check();
      const bound = await bind(activation!.code, name);
      assert.equal(bound.status, 201);
      await device.check();
      const { id } = await bound.json();
      // Heard the introduction already (MOMO-US-623), unless the test is about that.
      if (introduced) await query(sql`update devices set introduced_at=clock_timestamp() where id=${id}`);
      return { device, id: id as string };
    }
    // A phone app, through the published interface only (MOMO-US-602).
    async function phone(clientName = '我的手机') {
      const call = async (method: string, path: string, body?: object, headers: Record<string, string> = {}) =>
        asTest(
          fetch(`${origin}/api/v1${path}`, {
            method,
            headers: { ...phone.headers, 'Content-Type': 'application/json', ...headers },
            body: body && JSON.stringify(body)
          })
        );
      const phone = { call, headers: { 'X-Momo-App': 'android/1.0.0' } as Record<string, string>, refresh: '' };
      const login = await call('POST', '/login', { user: name, password, clientName });
      assert.equal(login.status, 200);
      const tokens = await login.json();
      phone.headers.Authorization = `Bearer ${tokens.access}`;
      phone.refresh = tokens.refresh;
      return phone;
    }
    return { user, name, password, request, query, speechOn, bind, linked, phone };
  }
  function plug() {
    const device = new Device(`${origin}/api/device/`);
    devices.push(device);
    return device;
  }
  return { db, engine, provider, origin, clock, desk, room, heard, texts, spoken, speech, account, plug, key, minimum };
}

// One sentence with the button held, up to the end of its answer. Something said before the answer, such as the
// introduction, comes earlier than the words that were heard.
export async function ask(device: Device, texts: string[], said: string) {
  const from = device.said.length;
  device.sound = [];
  texts.push(said);
  device.listen('manual');
  device.speak(babble(500));
  device.release();
  await device.until(({ type }) => type === 'stt', 20_000, from);
  const heard = device.said.findIndex(({ type }, i) => i >= from && type === 'stt');
  await device.until(({ type, state }) => type === 'tts' && state === 'stop', 20_000, heard);
  return device.said.slice(from);
}
export const shown = (messages: Said[]) =>
  messages.filter(({ type, state }) => type === 'tts' && state === 'sentence_start').map(({ text }) => text!);

// A recording for every fixed notice. Each lasts differently, so that a test can tell them apart by length.
export async function recordings(t: TestContext, texts: NoticeText[]) {
  const folder = await mkdtemp(join(tmpdir(), 'momo-notices-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const ms = (i: number) => 300 + i * 60;
  await Promise.all(texts.map(({ file }, i) => writeFile(join(folder, file), wavFile(babble(ms(i), 24_000)))));
  const index = (id: NoticeText['id']) => texts.findIndex(text => text.id === id && text.language === 'zh-CN');
  return { folder, frames: (id: NoticeText['id']) => Math.ceil(ms(index(id)) / 60) };
}
