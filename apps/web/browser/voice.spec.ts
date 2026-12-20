import { expect, test, type Page } from '@playwright/test';

test.use({ locale: 'zh-CN', viewport: { width: 360, height: 730 } });

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const active = (page: Page) => page.evaluate(() => (window as any).track?.readyState);
const signal = (page: Page, name: string) => page.evaluate(value => (window as any).notify(value), name);
const released = async (page: Page) => expect.poll(() => active(page)).toBe('ended');

async function setup(page: Page) {
  const state = {
    asr: [] as number[],
    posts: [] as any[],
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
  await page.route('**/api/local/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const model = { provider: 'ollama', model: 'qwen3:8b', state: 'ready' };
    if (path.endsWith('/model')) return route.fulfill({ json: { ...model, options: [model] } });
    if (path.endsWith('/channels'))
      return route.fulfill({
        json: { user: 'local:demo', available: { input: true, greeting: false, speech: true }, speech: false }
      });
    if (path.endsWith('/conversations'))
      return route.fulfill({ json: { user: 'local:demo', conversations: [{ id: 'first' }] } });
    if (path.endsWith('/turns') && request.method() === 'GET')
      return route.fulfill({
        json: {
          replies: state.replies,
          pending: [],
          cursor: state.replies.length,
          revision: state.replies.length,
          dataVersion: 1,
          more: false
        }
      });
    if (path.endsWith('/turns')) {
      const body = request.postDataJSON();
      state.posts.push(body);
      if (state.accepted)
        state.replies.push({ ...body, reply_id: 'r' + state.posts.length, reply: '已接收', kind: 'normal' });
      return route.fulfill({ status: 202, json: {} });
    }
    if (path.endsWith('/transcribe')) {
      const data = request.postDataBuffer();
      return route.fulfill(await state.transcribe(state.asr.push(data.byteLength), data));
    }
    return route.fulfill({ status: 404 });
  });
  await page.goto('/local/first');
  return state;
}

test('303 · 录音图标二次点击直接发送，并在消息中回听和查看识别文字', async ({ page }) => {
  const state = await setup(page);
  state.transcribe = async () => ({ json: { text: '录音里的识别文字' } });
  await button(page, '录音').click();
  await expect.poll(() => page.evaluate(() => Boolean((window as any).worker))).toBe(true);
  await signal(page, 'segment');
  await button(page, '结束录音').click();
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['录音里的识别文字']);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('识别文字：录音里的识别文字')).toBeVisible();
  await expect(page.getByLabel('回听我的录音')).toBeVisible();
  await released(page);
});

test('304 · 电话图标启动连续对话，多个片段分别直接发送，挂断结束收音', async ({ page }) => {
  const state = await setup(page);
  await button(page, '连续对话').click();
  await expect.poll(() => page.evaluate(() => Boolean((window as any).worker))).toBe(true);
  await signal(page, 'segment');
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第1段']);
  await signal(page, 'segment');
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第1段', '第2段']);
  await button(page, '挂断').click();
  await released(page);
});
