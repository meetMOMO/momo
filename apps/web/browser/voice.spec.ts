import { expect, test, type Page } from '@playwright/test';

test.use({ locale: 'zh-CN', viewport: { width: 360, height: 730 } });

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const active = (page: Page) => page.evaluate(() => (window as any).track?.readyState);
const workerReady = (page: Page) => page.evaluate(() => typeof (window as any).worker?.onmessage === 'function');
const signal = (page: Page, name: string) => page.evaluate(value => (window as any).notify(value), name);
const released = async (page: Page) => expect.poll(() => active(page)).toBe('ended');

async function setup(page: Page, conversations = ['first'], localSpeech = false) {
  const chat = localSpeech ? '/chat' : '/local';
  const user = localSpeech ? 'synthetic-a' : 'local:demo';
  const state = {
    asr: [] as number[],
    posts: [] as any[],
    postConversations: [] as string[],
    replies: [] as any[],
    transcribe: async (index: number, data: Buffer) => ({ json: { text: data.length ? '第' + index + '段' : '' } }),
    accepted: true
  };
  await page.addInitScript(() => {
    const browser = window as any;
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
      if (name === 'segment') {
        emit({ type: 'event', name: 'speech_confirmed' });
        endMs += 2048;
        emit({ type: 'segment', samples: new Float32Array(8192).fill(0.25), startMs: endMs - 512, endMs });
      } else emit({ type: 'event', name });
    };
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      const sink = context.createMediaStreamDestination();
      const silence = context.createConstantSource();
      silence.offset.value = 0;
      silence.connect(sink);
      silence.start();
      browser.track = sink.stream.getAudioTracks()[0];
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
    if (path.endsWith('/model')) return route.fulfill({ json: { ...model, options: [model] } });
    if (path.endsWith('/channels'))
      return route.fulfill({
        json: { user, available: { input: true, greeting: false, speech: true, localSpeech }, speech: localSpeech }
      });
    if (path.endsWith('/conversations'))
      return route.fulfill({ json: { user, conversations: conversations.map(id => ({ id })) } });
    if (path.endsWith('/turns')) {
      const conversation = path.split('/').at(-2)!;
      if (request.method() === 'GET') {
        const replies = state.replies.filter(reply => reply.conversation === conversation);
        return route.fulfill({
          json: { replies, pending: [], cursor: replies.length, revision: replies.length, dataVersion: 1, more: false }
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
          reply: '已接收',
          kind: 'normal'
        });
      return route.fulfill({ status: 202, json: { id: 't' + state.posts.length, state: 'queued' } });
    }
    if (path.endsWith('/transcribe')) {
      const data = request.postDataBuffer();
      return route.fulfill(await state.transcribe(state.asr.push(data.byteLength), data));
    }
    if (localSpeech && path.endsWith('/speech/r1'))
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

test('303 · 录音图标二次点击直接发送，并在消息中回听和查看识别文字', async ({ page }) => {
  const state = await setup(page);
  state.transcribe = async () => ({ json: { text: '录音里的识别文字' } });
  await button(page, '录音').click();
  await expect.poll(() => workerReady(page)).toBe(true);
  await signal(page, 'segment');
  await button(page, '结束录音').click();
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['录音里的识别文字']);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('识别文字：录音里的识别文字')).toBeVisible();
  await expect(page.getByLabel('回听我的录音')).toBeVisible();
  await released(page);
});

test('开发测试会话使用本机朗读，播放新回复并且不会再次朗读已播放回复', async ({ page }) => {
  await page.addInitScript(() => {
    const browser = window as any;
    const NativeAudio = window.Audio;
    browser.Audio = class extends NativeAudio {
      constructor(...args) {
        super(...args);
        this.addEventListener('ended', () => (browser.speechEnded = true));
      }
    };
    window.addEventListener('momo-speech-sample', () => (browser.speechPlayable = true));
  });
  await setup(page, ['first'], true);
  await button(page, '会话与设置').click();
  await expect(page.getByRole('checkbox', { name: '本机自动朗读新回复' })).toBeChecked();
  await button(page, '会话与设置').click();
  await page.getByRole('textbox', { name: '消息' }).fill('你好');
  await button(page, '发送').click();
  await expect(page.getByText('已接收')).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).speechPlayable)).toBe(true);
  await expect.poll(() => page.evaluate(() => (window as any).speechEnded)).toBe(true);
  await expect(button(page, '朗读回复')).toHaveCount(0);
});

test('304 · 电话图标启动连续对话，多个片段分别直接发送，挂断结束收音', async ({ page }) => {
  const state = await setup(page);
  await button(page, '连续对话').click();
  await expect.poll(() => workerReady(page)).toBe(true);
  await signal(page, 'segment');
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第1段']);
  await signal(page, 'segment');
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第1段', '第2段']);
  await button(page, '挂断').click();
  await released(page);
});

test('连续对话可在后台继续，侧栏标记通话，新通话接管麦克风', async ({ page }) => {
  const state = await setup(page, ['second', 'first']);
  const openConversation = async (name: '会话 1' | '会话 2') => {
    await button(page, '会话与设置').click();
    await button(page, name).click();
    await expect(page).toHaveURL(new RegExp(`/local/${name === '会话 1' ? 'first' : 'second'}$`));
  };

  await button(page, '连续对话').click();
  await expect.poll(() => workerReady(page)).toBe(true);
  await page.evaluate(() => {
    const browser = window as any;
    browser.firstTrack = browser.track;
    browser.firstWorker = browser.worker;
  });
  await signal(page, 'segment');
  await expect.poll(() => state.postConversations).toEqual(['first']);
  await openConversation('会话 2');
  await button(page, '会话与设置').click();
  await expect(page.getByTitle('通话中')).toHaveCount(1);
  await button(page, '会话 2').click();
  expect(await active(page)).toBe('live');

  // The active call receives another segment while the other transcript is open.
  await signal(page, 'segment');
  await expect.poll(() => state.postConversations).toEqual(['first', 'first']);
  await expect(page.getByText('识别文字：第2段')).toBeHidden();
  await openConversation('会话 1');
  await expect(button(page, '挂断')).toBeVisible();
  await expect(page.getByText('识别文字：第2段')).toBeVisible();

  await openConversation('会话 2');
  await button(page, '连续对话').click();
  await button(page, '会话与设置').click();
  await expect(page.getByTitle('通话中')).toHaveCount(1);
  await button(page, '会话 2').click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const browser = window as any;
        return (
          browser.firstTrack.readyState === 'ended' &&
          browser.track !== browser.firstTrack &&
          browser.track.readyState === 'live' &&
          browser.worker !== browser.firstWorker &&
          typeof browser.worker.onmessage === 'function'
        );
      })
    )
    .toBe(true);
  await signal(page, 'segment');
  await expect.poll(() => state.postConversations).toEqual(['first', 'first', 'second']);
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第1段', '第2段', '第3段']);
  await button(page, '挂断').click();
  await released(page);
  await button(page, '会话与设置').click();
  await expect(page.getByTitle('通话中')).toHaveCount(0);
});
