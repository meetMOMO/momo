// Opt-in 304.2 replay. Only the physical microphone is substituted. Everything after the
// Web Audio stream, including the detector, HTTP requests and reply notifications, runs normally.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { createServer } from 'vite';
import { failure, problems } from '../browser/overlays.ts';

const phrases = [
  '我已经不住在苏州了',
  '现在住杭州',
  '我和 Alex 周五去看展。',
  'Please reply in English. Where do I live now?'
] as const;
const normalize = (s: string) => s.toLowerCase().replace(/[\s\p{P}]/gu, '');
export async function synthesize(text: string) {
  const response = await fetch('http://127.0.0.1:4876/synthesize', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(90000),
    headers: { 'X-Momo': 'local-voice', 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, tone: 'warm', model: '1.7b' })
  });
  assert.ok(response.ok, 'Start local MLX with --input --speech 1.7b');
  const wav = Buffer.from(await response.arrayBuffer());
  assert.ok(wav.length > 44, 'Missing synthetic audio');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.writeUInt32LE(wav.length - 44, 40);
  return wav.toString('base64');
}

// Play only synthetic clips through the virtual microphone. Trim padding before timing pauses.
export function playClips(page: Page, clips: string[], pauseSeconds: number) {
  return page.evaluate(
    async ({ sounds, pauseSeconds }) => {
      const sink = (window as any).sink as MediaStreamAudioDestinationNode;
      const context = sink.context;
      const buffers = await Promise.all(
        sounds.map(clip => context.decodeAudioData(Uint8Array.from(atob(clip), c => c.charCodeAt(0)).buffer))
      );
      let at = context.currentTime + 0.1;
      await Promise.all(
        buffers.map(
          buffer =>
            new Promise<void>(resolve => {
              const data = buffer.getChannelData(0);
              const first = data.findIndex(value => Math.abs(value) > 0.003);
              const last = data.findLastIndex(value => Math.abs(value) > 0.003);
              if (first < 0) throw Error('Synthetic clip is silent');
              const duration = (last - first + 1) / buffer.sampleRate;
              const source = context.createBufferSource();
              source.buffer = buffer;
              source.connect(sink);
              source.onended = () => resolve();
              source.start(at, first / buffer.sampleRate, duration);
              at += duration + pauseSeconds;
            })
        )
      );
      return Date.now();
    },
    { sounds: clips, pauseSeconds }
  );
}

export async function replayVoiceChat(api: string, name: string) {
  assert.match(api, /^http:\/\/127\.0\.0\.1:\d+$/);
  const clips: string[] = [];
  for (const phrase of phrases) clips.push(await synthesize(phrase));
  const web = await createServer({
    root: resolve(import.meta.dirname, '..'),
    cacheDir: 'node_modules/.vite-voice-chat',
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, strictPort: false, watch: null, hmr: false, proxy: { '/api': api } }
  });
  let browser;
  try {
    await web.listen();
    const url = web.resolvedUrls?.local[0];
    assert.ok(url, 'Trial server unavailable');
    const origin = new URL(url).origin;
    browser = await chromium.launch();
    const page = await browser.newPage({ locale: 'zh-CN' });
    const posts: { client_message_id: string; input: string; externalModel?: string }[] = [];
    const sent: number[] = [];
    const segments: number[] = [];
    let outside = 0,
      speech = 0;
    await page.route('**/*', route => {
      const req = route.request();
      const target = new URL(req.url());
      if (target.origin !== origin) {
        outside++;
        return route.abort();
      }
      if (req.method() === 'POST') {
        if (target.pathname === '/api/local/transcribe') segments.push(Date.now());
        if (target.pathname.startsWith('/api/local/speech/')) speech++;
        if (target.pathname.endsWith('/turns')) {
          posts.push(req.postDataJSON());
          sent.push(Date.now());
        }
      }
      return route.continue();
    });
    await page.addInitScript(() => {
      // Replies may arrive while the next utterance is still playing. Sample after a paint
      // of the complete text rather than when the driver gets around to reading the transcript.
      const visibleAt: number[] = [];
      (window as any).visibleAt = visibleAt;
      new MutationObserver(() => {
        const replies = document.querySelectorAll<HTMLElement>('article[data-reply-id] .reply-row p');
        replies.forEach((reply, i) => {
          if (visibleAt[i] !== undefined || !reply.textContent || reply.textContent !== reply.ariaLabel) return;
          visibleAt[i] = 0;
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              if (reply.offsetHeight && reply.textContent === reply.ariaLabel) visibleAt[i] = Date.now();
              else delete visibleAt[i];
            })
          );
        });
      }).observe(document, { subtree: true, childList: true, characterData: true });
      navigator.mediaDevices.getUserMedia = async () => {
        const context = new AudioContext();
        const sink = context.createMediaStreamDestination();
        (window as any).sink = sink;
        const silence = context.createConstantSource();
        silence.offset.value = 0;
        silence.connect(sink);
        silence.start();
        return sink.stream;
      };
    });
    const login = await page.request.post(url + 'api/local/login', {
      headers: { 'X-Momo': 'chat' },
      data: { user: name, password: randomUUID(), register: true }
    });
    assert.ok(login.ok(), 'Trial account unavailable');
    const button = (label: string) => page.getByRole('button', { name: label, exact: true });
    await page.goto(url + 'local');
    await button('开始聊天').click();
    await button('连续对话').click();
    const calling = page.getByText('通话中', { exact: true });
    await calling.waitFor({ timeout: 30000 });
    await page.waitForFunction(() => (window as any).sink?.stream.active);
    const play = (indexes: number[]) =>
      playClips(
        page,
        indexes.map(i => clips[i]!),
        0.4
      );
    const replies = page.locator('article[data-reply-id]');
    async function waitForReplies(count: number) {
      await page.waitForFunction(
        ([n, wrong]) => (window as any).visibleAt[n - 1] > 0 || !!document.querySelector(wrong),
        [count, failure] as const,
        { timeout: 180000 }
      );
      assert.equal(await problems(page).count(), 0, 'Voice session interrupted');
    }
    const ended = [await play([0, 1])];
    await page.waitForTimeout(1500);
    assert.equal(await replies.count(), 0, 'First reply arrived before overlapping the next turn');
    ended.push(await play([2]));
    await page.waitForTimeout(1500);
    await waitForReplies(1);
    ended.push(await play([3]));
    await page.waitForTimeout(1500);
    await waitForReplies(3);
    await calling.waitFor({ timeout: 35000 });
    assert.ok(await page.evaluate(() => (window as any).sink.stream.active), 'Microphone stopped early');
    await button('挂断').click();
    assert.ok(await page.evaluate(() => !(window as any).sink.stream.active), 'Microphone still active');
    assert.equal(outside, 0);
    assert.equal(speech, 0);
    // If generated audio splits mid-sentence, report only timing relative to the three stops.
    const offsets = segments.map(time => ended.map(stop => time - stop));
    assert.equal(segments.length, 3, 'Unexpected ASR segments, offsets in ms ' + JSON.stringify(offsets));
    assert.equal(posts.length, 3);
    assert.equal(new Set(posts.map(p => p.client_message_id)).size, 3);
    assert.equal(await replies.count(), 3);
    assert.equal(await problems(page).count(), 0);
    const visibleAt = await page.evaluate(() => (window as any).visibleAt as number[]);
    assert.equal(visibleAt.length, 3);
    const expected = [phrases[0] + phrases[1], phrases[2], phrases[3]];
    const rows = [];
    for (const [i, post] of posts.entries()) {
      assert.ok(
        !post.externalModel && normalize(post.input) === normalize(expected[i]!),
        'Unexpected transcript at turn ' + (i + 1)
      );
      assert.ok(ended[i]! <= sent[i]! && sent[i]! <= visibleAt[i]!, 'Invalid timing at turn ' + (i + 1));
      const item = replies.nth(i);
      assert.equal(await item.getAttribute('data-reply-kind'), 'normal', 'Unexpected fallback at turn ' + (i + 1));
      const id = await item.getAttribute('data-reply-id');
      const transcript = await item.locator('.voice-transcript').textContent();
      const reply = await item.locator('.reply-row p').textContent();
      assert.ok(
        id && reply && reply.trim() && transcript === '识别文字：' + post.input,
        'Missing or reordered message at turn ' + (i + 1)
      );
      rows.push({ client: post.client_message_id, id, input: post.input, reply });
    }
    const third = rows[2]!.reply;
    assert.ok((third.match(/[a-z]+/gi)?.length ?? 0) >= 3, 'Expected English in reply three');
    return {
      rows,
      summary: {
        browser: browser.version(),
        posts: posts.length,
        visible: rows.length,
        latencyMs: ended.map((t, i) => sent[i]! - t),
        sentToVisibleMs: sent.map((t, i) => visibleAt[i]! - t),
        endToVisibleMs: ended.map((t, i) => visibleAt[i]! - t),
        mentionsHangzhou: /hang\s*zhou|杭州/i.test(third),
        continued: true,
        released: true,
        outside,
        speech
      }
    };
  } finally {
    await browser?.close();
    await web.close();
  }
}
