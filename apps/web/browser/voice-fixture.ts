import { expect, type Page } from '@playwright/test';

export const draft = (page: Page) => page.getByLabel('消息', { exact: true });
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
export const active = (page: Page) => page.evaluate(() => (window as any).track?.readyState);
export const workerReady = (page: Page) => page.evaluate(() => typeof (window as any).worker?.onmessage === 'function');
export const signal = (page: Page, name: string) => page.evaluate(value => (window as any).notify(value), name);
export const released = async (page: Page) => expect.poll(() => active(page)).toBe('ended');

export async function start(page: Page, mode: '录音' | '连续对话' | '取消静音' = '连续对话') {
  await button(page, mode).click();
  await expect.poll(() => active(page)).toBe('live');
  await expect.poll(() => workerReady(page)).toBe(true);
}

export async function setup(
  page: Page,
  conversations = ['first'],
  speechMode: boolean | 'trial' = false,
  options: { input?: boolean; openai?: boolean; dataVersion?: number; channelsReady?: Promise<void> } = {}
) {
  const localSpeech = !!speechMode;
  const chat = speechMode === true ? '/chat' : '/local';
  const user = chat === '/chat' ? 'synthetic-a' : 'local:demo';
  let speech = speechMode === true;
  const state = {
    input: options.input ?? true,
    dataVersion: options.dataVersion ?? 1,
    asr: [] as number[],
    posts: [] as any[],
    postConversations: [] as string[],
    replies: [] as any[],
    reply: '已接收',
    transcribe: async (index: number, data: Buffer) => ({ json: { text: data.length ? '第' + index + '段' : '' } }),
    accepted: true,
    acknowledgement: undefined as Promise<void> | undefined
  };
  await page.addInitScript(() => {
    const browser = window as any;
    browser.count = 0;
    // Keep the detector and its worklets. Inject deterministic events at the worker boundary.
    const WorkerClass = window.Worker;
    browser.Worker = class extends WorkerClass {
      constructor(url, options) {
        super(url, options);
        if (String(url).startsWith('blob:')) browser.worker = this;
      }
    };
    let endMs = 0;
    browser.notify = (name: string) => {
      const emit = data => browser.worker.onmessage({ data });
      if (name === 'segment' || name === 'duplicate') {
        if (name === 'segment') {
          emit({ type: 'event', name: 'speech_confirmed' });
          endMs += 2048;
        }
        emit({ type: 'segment', samples: new Float32Array(8192).fill(0.25), startMs: endMs - 512, endMs });
      } else emit({ type: 'event', name });
    };
    navigator.mediaDevices.getUserMedia = async () => {
      browser.count++;
      if (browser.denied) throw new DOMException('', 'NotAllowedError');
      if (browser.deferMic)
        await new Promise(resolve => {
          browser.grant = resolve;
        });
      const context = new AudioContext();
      const sink = context.createMediaStreamDestination();
      const silence = context.createConstantSource();
      silence.offset.value = 0;
      silence.connect(sink);
      silence.start();
      browser.track = sink.stream.getAudioTracks()[0];
      browser.sink = sink;
      return sink.stream;
    };
    browser.EventSource = class extends EventTarget {
      readyState = 1;
      constructor() {
        super();
        browser.events = this;
        queueMicrotask(() => this.dispatchEvent(new MessageEvent('change', { data: '{"revision":100}' })));
      }
      close() {}
    };
  });
  await page.route(`**/api${chat}/**`, async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const model = { provider: 'ollama', model: 'qwen3:8b', state: 'ready' };
    if (path.endsWith('/model')) {
      const openai = { provider: 'openai', model: 'cloud-model', state: 'ready' };
      return route.fulfill({ json: { ...model, options: options.openai ? [model, openai] : [model] } });
    }
    if (path.endsWith('/channels')) {
      await options.channelsReady;
      return route.fulfill({
        json: {
          user,
          available: { input: state.input, greeting: false, speech: true, localSpeech },
          speech
        }
      });
    }
    if (speechMode === 'trial' && path.endsWith('/memory'))
      return route.fulfill({ json: { enabled: false, facts: [] } });
    if (path.endsWith('/memory'))
      return route.fulfill({
        json: {
          enabled: true,
          people: true,
          facts: [],
          candidates: [],
          about: { facts: [], events: [], habits: [], people: [], traits: [] }
        }
      });
    if (speechMode === 'trial' && path.endsWith('/speech') && request.method() === 'PUT') {
      speech = request.postDataJSON().enabled;
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/conversations')) {
      const agent = localSpeech ? { name: 'Momo', description: '', style: '', version: 0 } : undefined;
      return route.fulfill({ json: { user, agent, conversations: conversations.map(id => ({ id })) } });
    }
    if (path.endsWith('/turns')) {
      const conversation = path.split('/').at(-2)!;
      if (request.method() === 'GET') {
        const replies = state.replies.filter(reply => reply.conversation === conversation);
        return route.fulfill({
          json: {
            replies,
            pending: [],
            cursor: replies.length,
            revision: replies.length,
            dataVersion: state.dataVersion,
            more: false
          }
        });
      }
      const body = request.postDataJSON();
      state.posts.push(body);
      state.postConversations.push(conversation);
      if (state.accepted)
        state.replies.push({
          ...body,
          conversation,
          reply_id: 'r' + state.posts.length,
          reply: state.reply,
          kind: 'normal'
        });
      await state.acknowledgement;
      return route.fulfill({ status: 202, json: { id: 't' + state.posts.length, state: 'queued' } });
    }
    if (path.endsWith('/transcribe')) {
      expect(request.headers()['content-type']).toBe('application/octet-stream');
      expect(request.headers()['x-momo']).toBe('chat');
      const data = request.postDataBuffer();
      return route.fulfill(await state.transcribe(state.asr.push(data.byteLength), data));
    }
    if (speech && (speechMode === 'trial' ? path.includes('/speech/') : path.endsWith('/speech/r1')))
      return route.fulfill({ json: { id: 'a1', committedAt: Date.now(), tone: 'warm', config: 'local-tts' } });
    if (localSpeech && path.endsWith('/audio/a1')) {
      if (request.method() === 'DELETE') return route.fulfill({ status: 204 });
      const wav = Buffer.alloc(44 + 24000 * 2);
      wav.write('RIFF', 0);
      wav.writeUInt32LE(wav.length - 8, 4);
      wav.write('WAVEfmt ', 8);
      wav.writeUInt32LE(16, 16);
      wav.writeUInt16LE(1, 20);
      wav.writeUInt16LE(1, 22);
      wav.writeUInt32LE(24000, 24);
      wav.writeUInt32LE(48000, 28);
      wav.writeUInt16LE(2, 32);
      wav.writeUInt16LE(16, 34);
      wav.write('data', 36);
      wav.writeUInt32LE(wav.length - 44, 40);
      for (let i = 44; i < wav.length; i += 2) wav.writeInt16LE(Math.round(1000 * Math.sin(i / 12)), i);
      return route.fulfill({ contentType: 'audio/wav', body: wav });
    }
    return route.fulfill({ status: 404 });
  });
  await page.goto(`${chat}/first`);
  return state;
}
