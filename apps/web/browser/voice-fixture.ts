import { expect, type Page } from '@playwright/test';
import { startedAt } from './conversations.ts';

export const draft = (page: Page) => page.getByLabel('消息', { exact: true });
export const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true });
export const active = (page: Page) => page.evaluate(() => (window as any).track?.readyState);
export const workerReady = (page: Page) => page.evaluate(() => typeof (window as any).worker?.onmessage === 'function');
export const signal = (page: Page, name: string) => page.evaluate(value => (window as any).notify(value), name);
export const released = async (page: Page) => expect.poll(() => active(page)).toBe('ended');

// A microphone that hears nothing, and a detector that says what the test tells it with `signal`. The server build uses it
// as well (server-e2e).
export const microphone = (page: Page) =>
  page.addInitScript(() => {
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
      // 'silence' and 'quiet' are enrolment-length clips without usable power (306 AC3).
      if (['enroll', 'speech', 'segment', 'duplicate', 'silence', 'quiet'].includes(name)) {
        const length = ['enroll', 'silence', 'quiet'].includes(name) ? 56000 : name === 'speech' ? 32000 : 8192;
        if (name !== 'duplicate') {
          emit({ type: 'event', name: 'speech_confirmed' });
          endMs += Math.max(2048, length / 16);
        }
        const level = name === 'silence' ? 0 : name === 'quiet' ? 0.002 : 0.25;
        emit({ type: 'segment', samples: new Float32Array(length).fill(level), startMs: endMs - length / 16, endMs });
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
  });

export async function start(page: Page, mode: '录音' | '连续对话' | '取消静音' = '连续对话') {
  await page.evaluate(() => {
    const scope = window as any;
    scope.previousWorker = scope.worker;
  });
  await button(page, mode).click();
  await expect.poll(() => active(page)).toBe('live');
  await expect
    .poll(() =>
      page.evaluate(() => {
        const scope = window as any;
        return scope.worker !== scope.previousWorker && typeof scope.worker?.onmessage === 'function';
      })
    )
    .toBe(true);
}

// `off`: every request fails at once. `silent`: nothing comes through, and nothing says so.
export async function network(page: Page) {
  const net = { state: 'on' as 'on' | 'off' | 'silent', missed: 0 };
  await page.route('**/api/local/**', route => {
    if (net.state === 'on') return route.fallback();
    if (route.request().url().endsWith('/channels')) net.missed++;
    return net.state === 'off' ? route.abort('internetdisconnected') : undefined;
  });
  return Object.assign(net, {
    async lose() {
      net.state = 'off';
      await page.evaluate(() => {
        window.dispatchEvent(new Event('offline'));
        (window as any).events?.onerror(new Event('error'));
      });
    },
    async find() {
      net.state = 'on';
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
    }
  });
}
// The clock of the page stands still until a test moves it. The microphone goes on by itself, so the page has to hear from
// it before the next step, or it takes the detector for dead.
export async function pass(page: Page, seconds: number) {
  for (let i = 0; i < seconds; i++) {
    await page.clock.runFor(1000);
    await page.evaluate(
      () =>
        new Promise<void>(resolve => {
          const { worker, track } = window as any;
          if (track?.readyState !== 'live') return resolve();
          worker.addEventListener('message', function heard({ data }: MessageEvent) {
            if (data.type !== 'frame') return;
            worker.removeEventListener('message', heard);
            resolve();
          });
        })
    );
  }
}
// For several steps with a pause of the page between them. What it asks for takes real time as well, which differs.
export async function passUntil(page: Page, done: () => unknown, seconds = 30) {
  for (let i = 0; i < seconds && !done(); i++) await pass(page, 1);
}

// A previous detector may have been stopped with its onmessage handler still installed.
export async function enrollSegment(page: Page, name = 'enroll') {
  await page.evaluate(() => {
    const scope = window as any;
    scope.previousWorker = scope.worker;
  });
  await button(page, '录入声音').click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const scope = window as any;
        return (
          scope.worker !== scope.previousWorker &&
          typeof scope.worker?.onmessage === 'function' &&
          scope.track?.readyState === 'live'
        );
      })
    )
    .toBe(true);
  await signal(page, name);
  await button(page, '结束这一段').click();
}

export async function completeEnrollment(page: Page) {
  for (let index = 0; index < 3; index++) {
    await enrollSegment(page);
    if (index < 2) await expect(page.getByText(`已完成 ${index + 1}/3 段`)).toBeVisible();
  }
  await expect(page.getByText('声纹已就绪。连续对话只会转写通过验证的声音。')).toBeVisible();
}

export async function setup(
  page: Page,
  conversations = ['first'],
  speechMode: boolean | 'trial' = false,
  options: {
    input?: boolean;
    openai?: boolean;
    dataVersion?: number;
    channelsReady?: Promise<void>;
    speakerModel?: 'campplus' | 'eres2netv2';
    user?: string;
    // Share the speech consent between pages of one context so a toggle in one tab reaches the other (305 AC6).
    consent?: { enabled: boolean };
  } = {}
) {
  const localSpeech = !!speechMode;
  const chat = speechMode === true ? '/chat' : '/local';
  const user = options.user ?? (chat === '/chat' ? 'synthetic-a' : 'local:demo');
  const made = new Map(conversations.map((id, i) => [id, startedAt(conversations.length - i)]));
  const consent = options.consent ?? { enabled: speechMode === true };
  const state = {
    input: options.input ?? true,
    dataVersion: options.dataVersion ?? 1,
    asr: [] as number[],
    posts: [] as any[],
    postConversations: [] as string[],
    replies: [] as any[],
    reply: '已接收',
    // The server takes what was said for a goodbye (MOMO-US-015).
    leaving: false,
    transcribe: async (index: number, data: Buffer) => ({ json: { text: data.length ? '第' + index + '段' : '' } }),
    accepted: true,
    acknowledgement: undefined as Promise<void> | undefined,
    speakerModel: options.speakerModel,
    speakerEmbeddings: 0,
    speakerMatch: true,
    speakerVectorIndex: undefined as number | undefined,
    speakerVector: undefined as number[] | undefined,
    people: [] as any[],
    manualPeople: [] as Array<{ id: string; name: string; relation: string }>,
    featureChanges: [] as Array<{ people?: boolean }>,
    memory: true,
    peopleAllowed: true,
    flow: [] as string[]
  };
  await microphone(page);
  await page.addInitScript(() => {
    const browser = window as any;
    // Safari before 17.4 does not have it, and nothing here may need it.
    Reflect.deleteProperty(AbortSignal, 'any');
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
          available: {
            input: state.input,
            greeting: false,
            speech: true,
            localSpeech,
            ...(state.speakerModel ? { speaker: state.speakerModel } : {})
          },
          speech: consent.enabled
        }
      });
    }
    if (speechMode === 'trial' && path.endsWith('/memory'))
      return route.fulfill({ json: { enabled: false, facts: [] } });
    if (path.endsWith('/memory'))
      return route.fulfill({
        json: {
          enabled: state.memory,
          people: state.peopleAllowed,
          facts: [],
          candidates: state.people,
          about: { facts: [], events: [], habits: [], people: state.people, traits: [] }
        }
      });
    if (path.endsWith('/memory/features') && request.method() === 'PUT') {
      const features = request.postDataJSON() as { people?: boolean };
      state.featureChanges.push(features);
      if (features.people !== undefined) state.peopleAllowed = features.people;
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/people') && request.method() === 'POST') {
      const { name, relation } = request.postDataJSON() as { name: string; relation: string };
      const id = `manual-person-${state.manualPeople.length + 1}`;
      state.manualPeople.push({ id, name, relation });
      state.people.push({
        id,
        kind: 'person',
        state: 'confirmed',
        revision: 1,
        sources: [],
        source_no: 0,
        subject_id: null,
        proposal: { name, relation, aliases: [] }
      });
      return route.fulfill({ status: 201, json: { id, name, label: name, revision: 1 } });
    }
    const personEdit = path.match(/\/people\/([^/]+)$/);
    if (personEdit && request.method() === 'POST') {
      const source = state.people.find(candidate => candidate.id === personEdit[1]);
      const edit = request.postDataJSON() as { action: string; into?: string };
      const target = state.people.find(candidate => candidate.id === edit.into);
      if (edit.action !== 'merge' || !source || !target || source === target) return route.fulfill({ status: 409 });
      target.revision++;
      state.people = state.people.filter(candidate => candidate !== source);
      return route.fulfill({
        json: { id: target.id, state: 'confirmed', proposal: target.proposal, revision: target.revision }
      });
    }
    const candidateAction = path.match(/\/candidates\/([^/]+)\/(end|withdraw)$/);
    if (candidateAction && request.method() === 'POST') {
      const [, id, action] = candidateAction;
      const item = state.people.find(candidate => candidate.id === id);
      if (!item || (action !== 'end' && action !== 'withdraw')) return route.fulfill({ status: 404 });
      item.state = 'ended';
      item.revision++;
      return route.fulfill({ json: { id, state: item.state, revision: item.revision } });
    }
    if ((speechMode === 'trial' || options.consent) && path.endsWith('/speech') && request.method() === 'PUT') {
      consent.enabled = request.postDataJSON().enabled;
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/conversations')) {
      const agent = localSpeech ? { name: 'Momo', description: '', style: '', version: 0 } : undefined;
      return route.fulfill({
        json: { user, agent, conversations: conversations.map(id => ({ id, created_at: made.get(id) })) }
      });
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
          kind: 'normal',
          ...(state.leaving ? { leaving: true } : {})
        });
      await state.acknowledgement;
      return route.fulfill({ status: 202, json: { id: 't' + state.posts.length, state: 'queued' } });
    }
    if (path.endsWith('/speaker-embedding')) {
      expect(request.headers()['content-type']).toBe('application/octet-stream');
      expect(request.headers()['x-momo']).toBe('chat');
      state.flow.push('speaker');
      state.speakerEmbeddings++;
      const embedding = state.speakerVector ? [...state.speakerVector] : new Array(192).fill(0);
      if (!state.speakerVector) {
        const index = state.speakerVectorIndex ?? (state.speakerMatch ? 0 : 1);
        embedding[index] = 1;
      }
      return route.fulfill({ json: { model: state.speakerModel, embedding } });
    }
    if (path.endsWith('/transcribe')) {
      state.flow.push('transcribe');
      expect(request.headers()['content-type']).toBe('application/octet-stream');
      expect(request.headers()['x-momo']).toBe('chat');
      const data = request.postDataBuffer();
      return route.fulfill(await state.transcribe(state.asr.push(data.byteLength), data));
    }
    if (consent.enabled && (speechMode === 'trial' ? path.includes('/speech/') : path.endsWith('/speech/r1')))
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
