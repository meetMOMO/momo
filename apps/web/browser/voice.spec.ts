import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer, type ServerResponse } from 'node:http';
import { expect, test, type Page } from '@playwright/test';

test.use({ locale: 'zh-CN', viewport: { width: 360, height: 730 } });

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const draft = (page: Page) => page.getByLabel('消息', { exact: true });
const active = (page: Page) => page.evaluate(() => (window as any).track?.readyState);
const signal = (page: Page, name: string) => page.evaluate(name => (window as any).notify(name), name);
const released = async (page: Page) => expect.poll(() => active(page)).toBe('ended');

async function setup(page: Page, channels = { speech: false }) {
  const state = {
    asr: [] as number[],
    sentAt: [] as number[],
    posts: [] as any[],
    replies: [] as any[],
    audio: [] as string[],
    audioDeletes: 0,
    dataVersion: 1,
    reload: undefined as Promise<void> | undefined,
    transcribe: async (index: number, data: Buffer) => ({ json: { text: data.length ? '第' + index + '段' : '' } }),
    lost: false,
    signedOut: false,
    threads: [{ id: 'first' }, { id: 'second' }],
    accepted: true
  };
  await page.addInitScript(() => {
    const browser = window as any;
    browser.count = 0;
    const WorkerClass = window.Worker;
    // Keep the real Auricle detector, model and worklets. Inject deterministic events at its worker boundary.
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
      static CLOSED = 2;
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
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const ollama = { provider: 'ollama', model: 'qwen3:8b', state: 'ready' };
    const openai = { provider: 'openai', model: 'cloud-model', state: 'ready' };
    const user = 'local:demo';
    if (path.endsWith('/model')) return route.fulfill({ json: { ...ollama, options: [ollama, openai] } });
    if (path.endsWith('/channels'))
      return route.fulfill({
        json: { user, available: { input: true, greeting: false, speech: true }, speech: channels.speech }
      });
    if (path.endsWith('/speech')) {
      channels.speech = req.postDataJSON().enabled;
      return route.fulfill({ status: 204 });
    }
    if (path.includes('/speech/')) {
      state.audio.push(path);
      return route.fulfill({ json: { id: 'sample', committedAt: Date.now() - 1, tone: 'warm', config: 'candidate' } });
    }
    if (path.endsWith('/audio/sample') && req.method() === 'DELETE') {
      state.audioDeletes++;
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/logout')) {
      state.signedOut = true;
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/conversations/first') && req.method() === 'DELETE') {
      state.threads.shift();
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/conversations'))
      return route.fulfill(state.signedOut ? { status: 401 } : { json: { user, conversations: state.threads } });
    if (path.endsWith('/turns')) {
      if (req.method() === 'GET') {
        if (new URL(req.url()).searchParams.get('after') === '0') await state.reload;
        return route.fulfill({
          json: {
            replies: state.replies,
            pending: [],
            cursor: state.replies.length,
            revision: state.replies.length,
            dataVersion: state.dataVersion,
            more: false
          }
        });
      }
      const body = req.postDataJSON();
      state.sentAt.push(Date.now());
      state.posts.push(body);
      if (state.accepted)
        state.replies.push({ ...body, reply_id: 'r' + state.posts.length, reply: '已接收', kind: 'normal' });
      if (state.lost) return route.abort();
      return route.fulfill({ status: 202, json: {} });
    }
    if (path.endsWith('/transcribe')) {
      expect(req.headers()['content-type']).toBe('application/octet-stream');
      expect(req.headers()['x-momo']).toBe('chat');
      const data = req.postDataBuffer();
      return route.fulfill(await state.transcribe(state.asr.push(data.byteLength), data));
    }
    return route.fulfill({ status: 404 });
  });
  await page.goto('/local/first');
  await button(page, '语音输入').click();
  return state;
}

async function call(page: Page) {
  await page.getByLabel('语音模式').selectOption('automatic');
  await button(page, '接通').click();
  await expect(page.getByText('收音中', { exact: true })).toBeVisible({ timeout: 15000 });
}

// Both destinations are simulated. The only permitted upload is the exact virtual microphone
// segment sent to the same-origin ASR route. No test data leaves this browser and its fixture.
for (const provider of ['ollama', 'openai'])
  test(`303/304 · ${provider} 转写成功、失败和取消时，未发送内容不落盘或外传`, async ({ page }) => {
    const marker = 'UNSENTVOICE8257';
    const pcm = Buffer.from(new Float32Array(8192).fill(0.25).buffer);
    const leaks: string[] = [];
    const containsVoice = (value: string | Buffer) =>
      value.includes(marker) ||
      value.includes(pcm.toString('base64').slice(0, 64)) ||
      (Buffer.isBuffer(value) && value.includes(pcm.subarray(0, 64)));
    page.on('console', message => {
      if (containsVoice(message.text()) || /Float32Array|ArrayBuffer/.test(message.text())) leaks.push('console');
    });
    page.on('pageerror', error => {
      if (containsVoice(error.message)) leaks.push('exception');
    });
    page.on('websocket', socket =>
      socket.on('framesent', ({ payload }) => {
        if (containsVoice(payload)) leaks.push('websocket');
      })
    );
    const state = await setup(page);
    if (provider === 'openai') {
      await page.getByLabel('聊天模型', { exact: true }).selectOption(provider);
      await button(page, '语音输入').click();
    }
    const origin = new URL(page.url()).origin;
    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      const allowed =
        url.origin === origin &&
        !containsVoice(decodeURIComponent(url.href)) &&
        !containsVoice(JSON.stringify(req.headers())) &&
        ((req.method() === 'GET' && !req.postDataBuffer()) ||
          (req.method() === 'POST' &&
            url.pathname === '/api/local/transcribe' &&
            !url.search &&
            req.postDataBuffer()?.equals(pcm)));
      if (allowed) return route.fallback();
      leaks.push('unexpected request');
      return route.abort();
    });
    const snapshot = () =>
      page.evaluate(async () => ({
        local: { ...localStorage },
        session: { ...sessionStorage },
        databases: await indexedDB.databases(),
        caches: await caches.keys(),
        cookie: document.cookie
      }));
    const before = await snapshot();
    await page.evaluate(() => {
      // Also catch write-then-delete attempts between the storage snapshots.
      const browser = window as any;
      browser.writes = 0;
      for (const [target, key] of [
        [Storage.prototype, 'setItem'],
        [IDBFactory.prototype, 'open'],
        [IDBObjectStore.prototype, 'put'],
        [IDBObjectStore.prototype, 'add'],
        [Cache.prototype, 'put'],
        [navigator, 'sendBeacon']
      ] as const) {
        const original = target[key];
        (target as any)[key] = function (...args: unknown[]) {
          browser.writes++;
          return Reflect.apply(original, this, args);
        };
      }
    });
    await draft(page).fill(marker + 'draft');
    state.transcribe = async () => ({ json: { text: marker + 'text' } });
    async function record() {
      await button(page, '点按录音').click();
      await expect(page.getByText('收音中')).toBeVisible({ timeout: 15000 });
      await signal(page, 'segment');
    }
    await record();
    await button(page, '完成').click();
    await released(page);
    const expected = marker + 'draft ' + marker + 'text';
    await expect(draft(page)).toHaveValue(expected);
    await record();
    await button(page, '取消').click();
    await released(page);
    expect(state.asr).toHaveLength(1);
    state.transcribe = async () => ({ status: 503, json: { text: marker + 'error' } });
    await record();
    await button(page, '完成').click();
    await released(page);
    await expect(page.getByRole('alert')).toContainText('本机转写失败');
    const delayed = [];
    state.transcribe = () => new Promise(resolve => delayed.push(resolve));
    await record();
    await button(page, '完成').click();
    await expect.poll(() => delayed.length).toBe(1);
    await button(page, '取消').click();
    delayed[0]({ json: { text: marker + 'cancelled' } });
    await call(page);
    await signal(page, 'segment');
    await expect.poll(() => delayed.length).toBe(2);
    await button(page, '静音').click();
    await released(page);
    delayed[1]({ json: { text: marker + 'muted' } });
    await button(page, '挂断').click();
    await expect(draft(page)).toHaveValue(expected);
    expect(await snapshot()).toEqual(before);
    expect(await page.evaluate(() => (window as any).writes)).toBe(0);
    await page.reload();
    await expect(button(page, '语音输入')).toBeVisible();
    await expect(draft(page)).toHaveValue('');
    expect(state.asr).toHaveLength(4);
    expect(state.posts).toHaveLength(0);
    expect(leaks).toEqual([]);
  });

test('303/304 · 静音帧与慢转写不会误停，检测器卡死时关麦并作废迟到转写', async ({ page }) => {
  test.setTimeout(45000);
  const state = await setup(page);
  await draft(page).fill('保留文字');
  let late;
  state.transcribe = () =>
    new Promise(resolve => {
      late = resolve;
    });
  await call(page);
  await signal(page, 'segment');
  await expect.poll(() => state.asr.length).toBe(1);
  // The virtual microphone supplies only silent frames. Wait past the five-second frame deadline.
  await page.waitForTimeout(5500);
  expect(await active(page)).toBe('live');
  await expect(page.getByText(/本机转写中/)).toBeVisible();
  await page.evaluate(() => (window as any).worker.terminate());
  await expect(page.getByRole('alert')).toContainText('人声检测器不可用', { timeout: 10000 });
  await released(page);
  late({ json: { text: '迟到文字' } });
  await expect(button(page, '接通')).toBeVisible();
  await expect(draft(page)).toHaveValue('保留文字');
  expect(state.posts).toHaveLength(0);
});

test('304 · 上次接通的 409 迟到时提示失败，保留新模型的录音和发送权限', async ({ page }) => {
  const state = await setup(page);
  await page.getByLabel('聊天模型', { exact: true }).selectOption('openai');
  await button(page, '语音输入').click();
  await call(page);
  let rejectPrevious: () => void;
  const waiting = new Promise<void>(resolve => {
    rejectPrevious = resolve;
  });
  let previous = 0;
  await page.route('**/conversations/first/turns', async route => {
    const request = route.request();
    if (request.method() !== 'POST' || request.postDataJSON().externalModel !== 'cloud-model') return route.fallback();
    previous++;
    await waiting;
    return route.fulfill({ status: 409, json: { error: 'conflict' } });
  });
  await signal(page, 'segment');
  await expect.poll(() => previous).toBe(1);
  await button(page, '挂断').click();
  await released(page);
  await page.getByLabel('聊天模型', { exact: true }).selectOption('ollama');
  await button(page, '语音输入').click();
  await call(page);
  rejectPrevious();
  await expect(page.getByRole('alert')).toContainText('先前的语音消息未能发送');
  expect(await active(page)).toBe('live');
  await signal(page, 'segment');
  await expect.poll(() => state.posts).toEqual([{ client_message_id: expect.any(String), input: '第2段' }]);
  await button(page, '挂断').click();
  await released(page);
  expect(previous).toBe(1);
});

test('303/304 · 键盘实录不触发转写，空白结果不发送且保留原草稿', async ({ page }) => {
  test.setTimeout(60000);
  const state = await setup(page);
  const clip = await readFile(new URL('./fixtures/keyboard.ogg', import.meta.url), 'base64');
  await draft(page).fill('已有草稿');
  const start = async () => {
    await button(page, '点按录音').click();
    await expect(page.getByText('收音中')).toBeVisible({ timeout: 15000 });
  };
  const finishEmpty = async () => {
    await button(page, '完成').click();
    await released(page);
    await expect(page.getByText(/没听清/)).toBeVisible();
    await expect(draft(page)).toHaveValue('已有草稿');
    expect(state.posts).toHaveLength(0);
  };
  const keyboard = async () => {
    const result = await page.evaluate(async encoded => {
      const { sink, worker } = window as any;
      const context: AudioContext = sink.context;
      const buffer = await context.decodeAudioData(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)).buffer);
      const source = context.createBufferSource();
      source.buffer = buffer;
      const volume = context.createGain();
      volume.gain.value = 0.25;
      source.connect(volume).connect(sink);
      const samples = buffer.getChannelData(0);
      const power = samples.reduce((sum, x) => sum + x * x, 0) / samples.length;
      let frames = 0;
      let confirmed = 0;
      worker.addEventListener('message', ({ data }) => {
        if (data.type === 'frame') frames++;
        if (data.type === 'event' && data.name === 'speech_confirmed') confirmed++;
      });
      await new Promise<void>(resolve => {
        source.onended = () => resolve();
        source.start();
      });
      // Wait for more than the 864 ms end-of-speech window before inspecting the detector.
      await new Promise(resolve => setTimeout(resolve, 1500));
      return { frames, confirmed, seconds: buffer.duration, dbfs: 10 * Math.log10(power * volume.gain.value ** 2) };
    }, clip);
    expect(result.seconds).toBeCloseTo(3.8, 1);
    expect(result.dbfs).toBeGreaterThan(-45);
    expect(result.frames).toBeGreaterThan(140);
    expect(result.confirmed).toBe(0);
    expect(await active(page)).toBe('live');
  };
  await start();
  await page.waitForTimeout(1500);
  await finishEmpty();
  await start();
  await keyboard();
  await finishEmpty();
  expect(state.asr).toHaveLength(0);
  state.transcribe = async () => ({ json: { text: '   ' } });
  await start();
  await signal(page, 'segment');
  await finishEmpty();
  expect(state.asr).toHaveLength(1);
  await call(page);
  await keyboard();
  await signal(page, 'speech_candidate');
  await signal(page, 'misfire');
  await expect(page.getByText('收音中', { exact: true })).toBeVisible();
  expect(state.asr).toHaveLength(1);
  await signal(page, 'segment');
  await expect(page.getByText(/没听清/)).toBeVisible();
  expect(state.asr).toHaveLength(2);
  expect(state.posts).toHaveLength(0);
  await expect(draft(page)).toHaveValue('已有草稿');
  expect(await active(page)).toBe('live');
  state.transcribe = async () => ({ json: { text: '继续说话' } });
  await signal(page, 'segment');
  await expect.poll(() => state.posts.map(p => p.input)).toEqual(['继续说话']);
  await button(page, '挂断').click();
  await released(page);
});

test('303 · 真实检测器过滤静音、误触发，松开即关麦，停顿只追加一次', async ({ page }) => {
  const state = await setup(page);
  await expect(page.getByLabel('语音模式')).toHaveValue('manual');
  expect(await page.evaluate(() => (window as any).count)).toBe(0);
  await draft(page).fill('草稿');
  await button(page, '点按录音').click();
  await expect(page.getByText('收音中')).toBeVisible({ timeout: 15000 });
  await signal(page, 'speech_candidate');
  await signal(page, 'misfire');
  await button(page, '完成').click();
  await released(page);
  await expect(page.getByText(/没听清/)).toBeVisible();
  expect(state.asr).toHaveLength(0);
  const hold = button(page, '按住说话');
  await hold.hover();
  await page.mouse.down();
  await expect(page.getByText('收音中')).toBeVisible({ timeout: 15000 });
  await signal(page, 'segment');
  await signal(page, 'duplicate');
  await signal(page, 'segment');
  let release;
  state.transcribe = () =>
    new Promise(resolve => {
      release = resolve;
    });
  await page.mouse.up();
  await released(page);
  await expect.poll(() => state.asr.length).toBe(1);
  expect(state.asr[0]).toBe(2 * 8192 * 4);
  await draft(page).fill('继续打字');
  release({ json: { text: '我住在苏州' } });
  await expect(draft(page)).toHaveValue('继续打字 我住在苏州');
  expect(state.posts).toEqual([]);
  await draft(page).fill('我住在杭州');
  await button(page, '发送').click();
  await expect.poll(() => state.posts).toEqual([{ client_message_id: expect.any(String), input: '我住在杭州' }]);
  expect(state.audio).toEqual([]);
  state.transcribe = async () => ({ json: { text: '不发送' } });
  await button(page, '语音输入').click();
  await button(page, '点按录音').click();
  await expect(page.getByText('收音中')).toBeVisible({ timeout: 15000 });
  await signal(page, 'segment');
  await button(page, '完成').click();
  await expect(draft(page)).toHaveValue('不发送');
  await draft(page).fill('');
  await released(page);
  expect(state.posts.length).toBe(1);
});

test('303 · 启动授权取消、拒绝、转写迟到及超长合并均保留草稿', async ({ page }) => {
  const state = await setup(page);
  const record = button(page, '点按录音');
  await draft(page).fill('初稿');
  await page.evaluate(() => {
    (window as any).deferMic = true;
  });
  await record.click();
  await expect.poll(() => page.evaluate(() => (window as any).count)).toBe(1);
  await button(page, '取消').click();
  await page.evaluate(() => {
    (window as any).grant();
  });
  await released(page);
  await page.evaluate(() => {
    (window as any).denied = true;
  });
  await record.click();
  await expect(page.getByText(/请检查设备和权限/)).toBeVisible();
  await page.evaluate(() => {
    (window as any).denied = (window as any).deferMic = false;
  });
  await record.click();
  await expect(page.getByText('收音中')).toBeVisible({ timeout: 15000 });
  await signal(page, 'segment');
  await button(page, '取消').click();
  await released(page);
  expect(state.asr.length).toBe(0);
  let resolve;
  state.transcribe = () =>
    new Promise(r => {
      resolve = r;
    });
  await record.click();
  await expect(page.getByText('收音中')).toBeVisible({ timeout: 15000 });
  await signal(page, 'segment');
  await button(page, '完成').click();
  await expect.poll(() => state.asr.length).toBe(1);
  await button(page, '取消').click();
  resolve({ json: { text: '迟到结果' } });
  await expect(draft(page)).toHaveValue('初稿');
  await draft(page).fill('a'.repeat(1999));
  state.transcribe = async () => ({ json: { text: '过长' } });
  await record.click();
  await expect(page.getByText('收音中')).toBeVisible({ timeout: 15000 });
  await signal(page, 'segment');
  await button(page, '完成').click();
  await expect(page.getByText(/超过 2000/)).toBeVisible();
  await expect(draft(page)).toHaveValue('a'.repeat(1999));
  await released(page);
  expect(state.posts).toEqual([]);
});

test('304 · 乱序转写仍逐轮提交，重复和空白片段不发送，草稿不变', async ({ page }) => {
  const state = await setup(page);
  await draft(page).fill('未发送');
  await page.getByLabel('语音模式').selectOption('automatic');
  await expect(page.getByText(/持续使用麦克风.*旁人.*qwen3:8b/)).toBeVisible();
  expect(await page.evaluate(() => (window as any).count)).toBe(0);
  await call(page);
  state.accepted = false;
  const waiting = [];
  state.transcribe = index =>
    new Promise(resolve => {
      waiting[index] = resolve;
    });
  await signal(page, 'segment');
  await signal(page, 'duplicate');
  await signal(page, 'segment');
  await signal(page, 'segment');
  await expect.poll(() => state.asr.length).toBe(3);
  waiting[3]({ json: { text: '第三段' } });
  waiting[2]({ json: { text: '第二段' } });
  expect(state.posts).toEqual([]);
  waiting[1]({ json: { text: '第一段' } });
  await expect.poll(() => state.posts.map(p => p.input)).toEqual(['第一段', '第二段', '第三段']);
  expect(new Set(state.posts.map(p => p.client_message_id)).size).toBe(3);
  await expect(page.getByText('已接收')).toHaveCount(0);
  state.replies = state.posts.map((post, i) => ({ ...post, reply_id: 'reply' + i, reply: '已接收', kind: 'normal' }));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('已接收')).toHaveCount(3);
  await signal(page, 'segment');
  await expect.poll(() => state.asr.length).toBe(4);
  waiting[4]({ json: { text: '  ' } });
  await expect(page.getByText(/没听清/)).toBeVisible();
  await expect(draft(page)).toHaveValue('未发送');
  expect(state.posts).toHaveLength(3);
  expect(await active(page)).toBe('live');
  await button(page, '挂断').click();
  await released(page);
});

test('304 · 静音清队列，解除后只发新内容，切换模型或模式、撤销权限都会挂断', async ({ page }) => {
  const state = await setup(page);
  await draft(page).fill('未发送');
  await call(page);
  let unblock;
  state.transcribe = index =>
    index === 1
      ? new Promise(resolve => {
          unblock = resolve;
        })
      : Promise.resolve({ json: { text: '第' + index + '段' } });
  await signal(page, 'segment');
  await signal(page, 'segment');
  await expect.poll(() => state.asr.length).toBe(2);
  await button(page, '静音').click();
  await released(page);
  unblock({ json: { text: '旧内容' } });
  await button(page, '取消静音').click();
  await expect(page.getByText('收音中')).toBeVisible({ timeout: 15000 });
  await signal(page, 'segment');
  await expect.poll(() => state.posts.map(p => p.input)).toEqual(['第3段']);
  await page.getByLabel('聊天模型', { exact: true }).selectOption('openai');
  await released(page);
  await button(page, '语音输入').click();
  await page.getByLabel('语音模式').selectOption('automatic');
  await expect(page.getByText(/转写文字会发给外部模型 OpenAI.*cloud-model/)).toBeVisible();
  await call(page);
  await signal(page, 'segment');
  await expect.poll(() => state.posts[1]?.externalModel).toBe('cloud-model');
  await page.getByLabel('语音模式').selectOption('manual');
  await released(page);
  await call(page);
  await page.evaluate(() => (window as any).track.dispatchEvent(new Event('ended')));
  await expect(page.getByText(/请检查设备和权限/)).toBeVisible();
  await released(page);
  await expect(draft(page)).toHaveValue('未发送');
  expect(state.posts).toHaveLength(2);
});

for (const accepted of [true, false])
  test(`304 · 断线后按原编号核对历史，接收 ${accepted} 时都不重发`, async ({ page }) => {
    const state = await setup(page);
    state.accepted = accepted;
    state.lost = true;
    await call(page);
    await signal(page, 'segment');
    await released(page);
    await expect(page.getByText(/连接中断/)).toBeVisible();
    await expect(page.getByText('已接收')).toHaveCount(accepted ? 1 : 0);
    await expect(page.getByText(/语音提交结果待确认/)).toHaveCount(accepted ? 0 : 1);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(button(page, '接通')).toBeVisible();
    expect(state.posts).toHaveLength(1);
  });

test('304 · ASR 超时或文字超限挂断，仍能打字', async ({ page }) => {
  const state = await setup(page);
  await draft(page).fill('保留');
  await call(page);
  state.transcribe = async () => ({ json: { text: 'a'.repeat(2001) } });
  await signal(page, 'segment');
  await expect(page.getByText(/超过 2000/)).toBeVisible();
  await released(page);
  state.transcribe = async () => ({ status: 504, json: { text: '' } });
  await call(page);
  await signal(page, 'segment');
  await expect(page.getByText(/转写超时/)).toBeVisible();
  await released(page);
  expect(state.posts).toEqual([]);
  await expect(draft(page)).toHaveValue('保留');
  await button(page, '发送').click();
  await expect.poll(() => state.posts.map(p => p.input)).toEqual(['保留']);
});

async function fakePlayback(page: Page, replyId = 'r1') {
  await page.evaluate(id => {
    const browser = window as any;
    browser.samples = [];
    browser.pauses = 0;
    window.addEventListener('momo-speech-sample', (event: CustomEvent) => browser.samples.push(event.detail));
    browser.Audio = class {
      pause() {
        browser.pauses++;
      }
      load() {}
      removeAttribute() {}
      play() {
        browser.currentAudio = this;
        browser.displayed = !!document.querySelector('article[data-reply-id="' + id + '"]');
        this['oncanplay']();
        return Promise.resolve();
      }
    };
  }, replyId);
}

test('305 · 授权仅朗读新回复，先显示文字并记录可播时刻，无需麦克风', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 820 });
  const state = await setup(page);
  await fakePlayback(page, 'r2');
  await draft(page).fill('早于授权');
  await button(page, '发送').click();
  await expect(page.getByText('已接收')).toHaveCount(1);
  await page.getByLabel('本机自动朗读新回复').click();
  await expect(page.getByLabel('本机自动朗读新回复')).toBeChecked();
  await draft(page).fill('授权后');
  await button(page, '发送').click();
  await expect.poll(() => state.audio).toEqual(['/api/local/speech/r2']);
  await expect.poll(() => page.evaluate(() => (window as any).samples.length)).toBe(1);
  expect(await page.evaluate(() => (window as any).displayed)).toBe(true);
  expect(await page.evaluate(() => (window as any).count)).toBe(0);
  await page.getByLabel('本机自动朗读新回复').click();
  await expect(page.getByLabel('本机自动朗读新回复')).not.toBeChecked();
});

for (const failure of ['503', 'canplay 后断流'])
  test(`305 · ${failure} 显示失败，保留回复和编辑中的草稿，不重试`, async ({ page }) => {
    const state = await setup(page, { speech: true });
    if (failure === '503') {
      await page.route('**/api/local/audio/sample', route =>
        route.request().method() === 'GET'
          ? route.fulfill({ status: 503, json: { error: 'unavailable' } })
          : route.fallback()
      );
    } else await fakePlayback(page);
    await draft(page).fill('申请朗读');
    await button(page, '发送').click();
    await draft(page).fill('继续打字');
    if (failure !== '503') {
      await expect.poll(() => page.evaluate(() => (window as any).samples.length)).toBe(1);
      await page.evaluate(() => (window as any).currentAudio.onerror());
    }
    await expect(page.getByRole('alert')).toContainText('语音暂不可用');
    await expect(button(page, '停止朗读')).toHaveCount(0);
    await expect(page.getByText('已接收')).toHaveCount(1);
    await expect(draft(page)).toHaveValue('继续打字');
    await expect.poll(() => state.audioDeletes).toBe(1);
    expect(state.audio).toEqual(['/api/local/speech/r1']);
    await button(page, '发送').click();
    await expect.poll(() => state.posts.map(p => p.input)).toEqual(['申请朗读', '继续打字']);
  });

test('305 · 原生 Audio 停止后清空音源，迟到的 WAV 尾段不会恢复播放', async ({ page }) => {
  const state = await setup(page, { speech: true });
  // Keep the detached native element observable and muted. Chromium handles decoding and playback.
  const probe = await page.evaluateHandle(() => {
    const playback = { audio: null as HTMLAudioElement, playing: 0 };
    window.Audio = new Proxy(window.Audio, {
      construct(Audio, args) {
        const audio = new Audio(...args);
        audio.muted = true;
        audio.addEventListener('playing', () => playback.playing++);
        playback.audio = audio;
        return audio;
      }
    });
    return playback;
  });
  // Four seconds of silence in the receiver's streaming mono PCM32 format, then a delayed fifth second.
  const rate = 24_000;
  const wav = Buffer.alloc(44 + rate * 4 * 4);
  wav.write('RIFF');
  wav.writeUInt32LE(0xffffffff, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 4, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(32, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(0xffffffff, 40);
  let requests = 0;
  let stream: ServerResponse;
  const server = createServer((_, response) => {
    requests++;
    stream = response;
    response.writeHead(200, { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' });
    response.write(wav);
  });
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('Missing audio fixture');
    const url = 'http://127.0.0.1:' + address.port + '/api/local/audio/sample';
    await page.route('**/api/local/audio/sample', route =>
      route.request().method() === 'GET' ? route.continue({ url }) : route.fallback()
    );
    await draft(page).fill('试试朗读');
    await button(page, '发送').click();
    await expect.poll(() => probe.evaluate(({ audio }) => audio?.currentTime ?? 0)).toBeGreaterThan(0.1);
    expect(await probe.evaluate(({ audio }) => audio instanceof HTMLAudioElement && !audio.paused)).toBe(true);
    expect(stream.destroyed).toBe(false);
    await button(page, '停止朗读').click();
    await expect.poll(() => state.audioDeletes).toBe(1);
    const playback = () =>
      probe.evaluate(({ audio, playing }) => ({
        paused: audio.paused,
        src: audio.src,
        hasSource: audio.hasAttribute('src'),
        empty: audio.networkState === audio.NETWORK_EMPTY && audio.readyState === audio.HAVE_NOTHING,
        buffered: audio.buffered.length,
        time: audio.currentTime,
        playing
      }));
    const stopped = { paused: true, src: '', hasSource: false, empty: true, buffered: 0, time: 0, playing: 1 };
    await expect.poll(playback).toEqual(stopped);
    // The browser must abort the open response before the producer finishes the last block.
    await expect.poll(() => stream.destroyed).toBe(true);
    stream.end(Buffer.alloc(rate * 4));
    // Observe for longer than the interval that advanced the native media clock before the click.
    await page.waitForTimeout(350);
    expect(await playback()).toEqual(stopped);
    expect(requests).toBe(1);
    expect(state.audio).toHaveLength(1);
    expect(await page.evaluate(() => (window as any).count)).toBe(0);
    await expect(button(page, '停止朗读')).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByText('已接收')).toBeVisible();
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

test('305 · 其他标签页关闭朗读会停止播放，保留当前草稿和独立的麦克风会话', async ({ page, context }) => {
  const channels = { speech: true };
  const state = await setup(page, channels);
  await fakePlayback(page);
  await draft(page).fill('继续朗读');
  await button(page, '发送').click();
  await expect.poll(() => page.evaluate(() => (window as any).samples.length)).toBe(1);
  await draft(page).fill('跨窗口保留');
  await button(page, '语音输入').click();
  await call(page);
  const other = await context.newPage();
  await other.setViewportSize({ width: 1100, height: 820 });
  await setup(other, channels);
  await other.getByLabel('本机自动朗读新回复').click();
  await expect(other.getByLabel('本机自动朗读新回复')).not.toBeChecked();
  await expect.poll(() => state.audioDeletes).toBe(1);
  await expect(button(page, '停止朗读')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).pauses)).toBe(1);
  await expect(draft(page)).toHaveValue('跨窗口保留');
  await expect(button(page, '挂断')).toBeVisible();
  expect(await active(page)).toBe('live');
  await button(page, '挂断').click();
  await released(page);
});

test('305 · 数据版本失效时立即停止已缓冲音频，不等待历史重载', async ({ page }) => {
  const state = await setup(page, { speech: true });
  await fakePlayback(page);
  await draft(page).fill('待删除');
  await button(page, '发送').click();
  await expect.poll(() => page.evaluate(() => (window as any).samples.length)).toBe(1);
  let release: () => void;
  state.reload = new Promise(resolve => {
    release = resolve;
  });
  state.replies = [];
  state.dataVersion++;
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect.poll(() => state.audioDeletes).toBe(1);
    expect(await page.evaluate(() => (window as any).pauses)).toBe(1);
    await expect(page.getByText('已接收')).toHaveCount(0);
  } finally {
    release();
  }
  await expect(button(page, '语音输入')).toBeVisible();
  expect(state.audio).toHaveLength(1);
});

// Opt-in hardware check. Only synthetic sound enters the browser. Speech detection,
// microphone release and ASR are real, while the chat endpoint stays a test double.
test('303/304 · 本机 MLX 合成试句，真实 Auricle 与 MLX 转写复验', async ({ page, browser }) => {
  test.skip(process.env.MOMO_TEST_LOCAL_VOICE !== '1', '需要在本机开启 MLX 1.7B 转写和朗读');
  test.setTimeout(300000);
  const endpoint = 'http://127.0.0.1:4876';
  const state = await setup(page);
  const phrases = [
    '我已经不住在苏州了',
    '现在住杭州',
    'My name is Alex. I like photography.',
    '我和 Alex 周五去杭州。',
    '我和 Alex 周五去看展。',
    'Please reply in English. Where do I live now?'
  ];
  const clips = [];
  for (const text of phrases) {
    const response = await fetch(endpoint + '/synthesize', {
      method: 'POST',
      redirect: 'error',
      headers: { 'X-Momo': 'local-voice', 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, tone: 'warm', model: '1.7b' })
    });
    expect(response.ok).toBe(true);
    const wav = Buffer.from(await response.arrayBuffer());
    // Finalize the stream lengths in memory for decodeAudioData.
    wav.writeUInt32LE(wav.length - 8, 4);
    wav.writeUInt32LE(wav.length - 44, 40);
    clips.push(wav.toString('base64'));
  }
  state.transcribe = async (_index, data) => {
    const response = await fetch(endpoint + '/transcribe', {
      method: 'POST',
      redirect: 'error',
      headers: { 'X-Momo': 'local-voice', 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array(data)
    });
    return { status: response.status, json: await response.json() };
  };
  const normalize = (value: string) => value.toLowerCase().replace(/[\s\p{P}]/gu, '');
  const joined = phrases[0] + phrases[1];
  async function play(parts: number[], gap = 0, gain = 1, overlap = false) {
    return page.evaluate(
      async ({ sounds, gap, gain, overlap }) => {
        const sink = (window as any).sink;
        const context = sink.context;
        const audio = await Promise.all(
          sounds.map(async source => {
            const bytes = Uint8Array.from(atob(source), c => c.charCodeAt(0));
            const buffer = await context.decodeAudioData(bytes.buffer);
            const samples = buffer.getChannelData(0);
            // Remove TTS padding so the two pause conditions can be compared.
            const first = samples.findIndex(x => Math.abs(x) > 0.003);
            const last = samples.findLastIndex(x => Math.abs(x) > 0.003);
            return { buffer, start: first / buffer.sampleRate, duration: (last - first + 1) / buffer.sampleRate };
          })
        );
        let at = context.currentTime + 0.1;
        await Promise.all(
          audio.map(
            ({ buffer, start, duration }, i) =>
              new Promise<void>(resolve => {
                const source = context.createBufferSource();
                source.buffer = buffer;
                const volume = context.createGain();
                volume.gain.value = overlap && i === 1 ? 0.001 : gain;
                source.connect(volume).connect(sink);
                source.onended = () => resolve();
                source.start(at, start, duration);
                if (!overlap) at += duration + gap;
              })
          )
        );
        return Date.now();
      },
      { sounds: parts.map(i => clips[i]), gap, gain, overlap }
    );
  }
  const manual = [];
  for (const [i, expected] of [joined, phrases[2], phrases[3]].entries()) {
    await draft(page).fill('');
    await button(page, '点按录音').click();
    await expect(page.getByText('收音中')).toBeVisible({ timeout: 15000 });
    await play(i === 0 ? [0, 1] : [i + 1], 2);
    await button(page, '完成').click();
    await released(page);
    await expect(button(page, '点按录音')).toBeVisible({ timeout: 35000 });
    manual.push(normalize(await draft(page).inputValue()) === normalize(expected));
  }
  expect(state.posts.length).toBe(0);
  await call(page);
  const before = state.asr.length;
  await play([2], 0, 0.001);
  await page.waitForTimeout(1500);
  const distantIgnored = state.asr.length === before;
  const ended = [];
  for (const parts of [[0, 1], [4], [5], [4, 2]]) {
    ended.push(await play(parts, 0.4, 1, parts[1] === 2));
    await page.waitForTimeout(1500);
  }
  await expect(page.getByText(/本机转写中/)).toHaveCount(0, { timeout: 35000 });
  await button(page, '挂断').click();
  await released(page);
  const continuous = [joined, phrases[4], phrases[5], phrases[4]].map(
    (expected, i) => normalize(state.posts[i]?.input ?? '') === normalize(expected)
  );
  const latencyMs = ended.map((time, i) => (state.sentAt[i] ? state.sentAt[i] - time : null));
  const summary = {
    browser: browser.version(),
    manual,
    continuous,
    distantIgnored,
    asr: state.asr.length,
    sent: state.posts.length,
    latencyMs
  };
  console.log('303/304 · MLX', JSON.stringify(summary));
  expect(summary).toMatchObject({
    manual: [true, true, true],
    continuous: [true, true, true, true],
    distantIgnored: true,
    asr: 7,
    sent: 4
  });
});

test('303/304 · 关闭、换会话和跨窗口登录都会停止收音，不带走旧转写', async ({ page }) => {
  const state = await setup(page);
  await draft(page).fill('原会话');
  await button(page, '点按录音').click();
  await expect(page.getByText('收音中')).toBeVisible({ timeout: 15000 });
  await button(page, '关闭语音输入').click();
  await released(page);
  await button(page, '语音输入').click();
  await call(page);
  let resolve;
  state.transcribe = () =>
    new Promise(done => {
      resolve = done;
    });
  await signal(page, 'segment');
  await expect.poll(() => state.asr.length).toBe(1);
  await button(page, '会话与设置').click();
  await button(page, '会话 1').click();
  await released(page);
  resolve({ json: { text: '旧内容' } });
  await expect(draft(page)).toHaveValue('');
  await expect(button(page, '接通')).toHaveCount(0);
  await button(page, '语音输入').click();
  await call(page);
  await page.evaluate(() => {
    const bus = new BroadcastChannel('momo-local-account');
    bus.postMessage({ tab: 'another', type: 'account' });
    bus.close();
  });
  await released(page);
  await expect(button(page, '语音输入')).toBeVisible();
  expect(state.posts).toEqual([]);
  await expect(draft(page)).toHaveValue('');
});

test('303 · 浏览器不支持和检测器加载失败时不申请权限，仍可打字', async ({ page }) => {
  const state = await setup(page);
  await draft(page).fill('仍可发送');
  await page.evaluate(() => {
    const browser = window as any;
    browser.supported = browser.AudioWorkletNode;
    browser.AudioWorkletNode = undefined;
  });
  await button(page, '点按录音').click();
  await expect(page.getByText(/不支持本机录音/)).toBeVisible();
  await page.evaluate(() => {
    const browser = window as any;
    browser.AudioWorkletNode = browser.supported;
    browser.Worker = class {
      constructor() {
        throw new DOMException('', 'NotSupportedError');
      }
    };
  });
  await button(page, '点按录音').click();
  await expect(page.getByText(/人声检测器不可用/)).toBeVisible();
  await page.getByLabel('语音模式').selectOption('automatic');
  await button(page, '接通').click();
  await expect(page.getByText(/人声检测器不可用/)).toBeVisible();
  expect(await page.evaluate(() => (window as any).count)).toBe(0);
  expect(state.asr).toHaveLength(0);
  await button(page, '发送').click();
  await expect.poll(() => state.posts.map(p => p.input)).toEqual(['仍可发送']);
});

test('303/304 · 转写为空、模型离线或请求超时不清空草稿或发送', async ({ page }) => {
  const state = await setup(page);
  await draft(page).fill('仍有文字');
  for (const [status, notice] of [
    [200, /没听清/],
    [503, /转写失败/],
    [504, /转写超时/]
  ] as const) {
    state.transcribe = async () => ({ status, json: { text: ' ' } });
    await button(page, '点按录音').click();
    await expect(page.getByText('收音中')).toBeVisible({ timeout: 15000 });
    await signal(page, 'segment');
    await button(page, '完成').click();
    await expect(page.getByText(notice)).toBeVisible();
    await released(page);
    await expect(draft(page)).toHaveValue('仍有文字');
  }
  state.transcribe = async () => ({ status: 503, json: { text: '' } });
  await call(page);
  await signal(page, 'segment');
  await expect(page.getByText(/转写失败/)).toBeVisible();
  await released(page);
  await expect(draft(page)).toHaveValue('仍有文字');
  expect(state.posts.length).toBe(0);
  expect(state.asr.length).toBe(4);
});

test('304 · 挂断作废授权、排队和转写，静音时断线也要重新接通', async ({ page }) => {
  const state = await setup(page);
  await page.evaluate(() => {
    (window as any).deferMic = true;
  });
  await page.getByLabel('语音模式').selectOption('automatic');
  await button(page, '接通').click();
  await expect.poll(() => page.evaluate(() => (window as any).count)).toBe(1);
  await button(page, '挂断').click();
  await page.evaluate(() => {
    (window as any).deferMic = false;
    (window as any).grant();
  });
  await released(page);
  await call(page);
  let unblock;
  state.transcribe = index =>
    index === 1
      ? new Promise(resolve => {
          unblock = resolve;
        })
      : Promise.resolve({ json: { text: '积压内容' } });
  await signal(page, 'segment');
  await signal(page, 'segment');
  await expect.poll(() => state.asr.length).toBe(2);
  await button(page, '挂断').click();
  await released(page);
  unblock({ json: { text: '迟到内容' } });
  await call(page);
  await button(page, '静音').click();
  await released(page);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await expect(button(page, '接通')).toBeVisible();
  expect(state.posts).toHaveLength(0);
});

test('303/304 · 删除会话与退出登录立即关麦，切换模式不启动新录音', async ({ page }) => {
  await page.setViewportSize({ width: 1050, height: 760 });
  const state = await setup(page);
  await button(page, '点按录音').click();
  await expect(page.getByText('收音中')).toBeVisible({ timeout: 15000 });
  await signal(page, 'segment');
  await page.getByLabel('语音模式').selectOption('automatic');
  await released(page);
  expect(await page.evaluate(() => (window as any).count)).toBe(1);
  await call(page);
  await page.reload();
  await expect(button(page, '语音输入')).toBeVisible();
  await expect(button(page, '挂断')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).count)).toBe(0);
  await button(page, '语音输入').click();
  await call(page);
  page.once('dialog', prompt => prompt.accept());
  await button(page, '移除本会话').click();
  await released(page);
  await expect(button(page, '语音输入')).toBeVisible();
  await button(page, '语音输入').click();
  await call(page);
  await page.getByRole('button', { name: /退出.*demo/ }).click();
  await released(page);
  await expect(page.getByLabel('本机账号', { exact: true })).toBeVisible();
  expect(state.posts).toHaveLength(0);
  expect(state.asr).toHaveLength(0);
});
