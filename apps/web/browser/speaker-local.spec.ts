// Opt-in 306. The microphone and chat API are virtual, but the detector, speaker model,
// client verification and ASR are real. Only the test's own receiver gets audio.
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { text } from 'node:stream/consumers';
import { expect, test, type Page } from '@playwright/test';
import { playClips } from '../tests/voice-chat-trial.ts';
import { button, draft, released, setup, start } from './voice-fixture.ts';

test.use({ locale: 'zh-CN', viewport: { width: 360, height: 730 }, trace: 'off', video: 'off', screenshot: 'off' });

async function record(page: Page, clip: string) {
  await page.evaluate(() => {
    const scope = window as any;
    scope.previousWorker = scope.worker;
  });
  await button(page, '录入声音').click();
  await page.waitForFunction(() => {
    const scope = window as any;
    return (
      scope.track?.readyState === 'live' &&
      scope.worker !== scope.previousWorker &&
      typeof scope.worker?.onmessage === 'function'
    );
  });
  await playClips(page, [clip], 0);
  await button(page, '结束这一段').click();
  await released(page);
}

test('306 · 本机声纹与 MLX 经虚拟麦克风验证，旁人插话在转写前被拦截', async ({ page }) => {
  const model = process.env.MOMO_TEST_SPEAKER_WEB;
  test.skip(!model, '需本机 sherpa-onnx、Qwen3-ASR 和合成音色');
  if (model !== 'campplus' && model !== 'eres2netv2') throw Error('Unknown test speaker model');
  test.setTimeout(240_000);
  const receiver = spawn(
    process.env.MOMO_VOICE_PYTHON ?? resolve(homedir(), '.venvs/momo-voice/bin/python'),
    ['-B', resolve(import.meta.dirname, '../../../deploy/voice/speaker_web.py'), model],
    { stdio: ['pipe', 'ignore', 'inherit', 'pipe'] }
  );
  const exited = new Promise<void>(resolve => receiver.once('close', () => resolve()));
  try {
    const control = receiver.stdio[3];
    if (!control || !('readable' in control)) throw Error('Missing receiver pipe');
    const payload = await Promise.race([
      text(control),
      new Promise<never>((_, reject) => receiver.once('error', reject))
    ]);
    if (!payload) throw Error('Cannot load the trial voice models');
    const { port, clips } = JSON.parse(payload) as { port: number; clips: string[] };
    expect(Number.isInteger(port) && port > 0 && port < 65536 && port !== 4876).toBe(true);
    expect(clips.length).toBe(8);
    const state = await setup(page, ['first'], false, { speakerModel: model });
    const embeddings: number[] = [],
      transcriptions: number[] = [],
      sent: number[] = [];
    const handlerMs: number[] = [],
      stopToSendMs: number[] = [],
      beforeAsrMs: number[] = [];
    let nonUnit = false;
    let baseline = false;
    let verifying: Buffer | undefined;
    const decisions: string[] = [];
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().endsWith('/turns')) sent.push(Date.now());
    });
    await page.route('**/api/local/speaker-embedding', async route => {
      const request = route.request();
      expect(request.headers()['x-momo']).toBe('chat');
      expect(request.headers()['content-type']).toBe('application/octet-stream');
      const samples = request.postDataBuffer();
      if (!samples) throw Error('Missing speaker PCM');
      verifying = samples;
      state.flow.push('speaker');
      embeddings.push(Date.now());
      const start = performance.now();
      const response = await fetch(`http://127.0.0.1:${port}/speaker-embedding`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
        headers: { 'X-Momo': 'local-voice', 'X-Momo-Speaker-Model': model, 'Content-Type': 'application/octet-stream' },
        body: new Uint8Array(samples)
      });
      const result = (await response.json()) as { model: string; embedding: number[] };
      handlerMs.push(Math.round(performance.now() - start));
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toContain('no-store');
      expect(result.model === model && result.embedding.length === 192 && result.embedding.every(Number.isFinite)).toBe(
        true
      );
      nonUnit ||= Math.abs(Math.hypot(...result.embedding) - 1) > 0.01;
      await route.fulfill({ json: result, headers: { 'Cache-Control': 'no-store' } });
      result.embedding.fill(0);
    });
    state.transcribe = async (_index, samples) => {
      transcriptions.push(Date.now());
      if (!baseline) expect(!!verifying && samples.equals(verifying)).toBe(true);
      const response = await fetch(`http://127.0.0.1:${port}/transcribe`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
        headers: { 'X-Momo': 'local-voice', 'Content-Type': 'application/octet-stream' },
        body: new Uint8Array(samples)
      });
      expect(response.status).toBe(200);
      return { json: (await response.json()) as { text: string } };
    };
    await draft(page).fill('未发送的草稿');
    await button(page, '会话与设置').click();
    await page.getByRole('checkbox', { name: '只听我的声音' }).check();
    for (let i = 0; i < 3; i++) {
      await record(page, clips[i]!);
      await expect.poll(() => handlerMs.length).toBe(i + 1);
      const status = i < 2 ? `已完成 ${i + 1}/3 段` : '声纹已就绪。连续对话只会转写通过验证的声音。';
      await expect(page.getByText(status)).toBeVisible();
      verifying?.fill(0);
      verifying = undefined;
    }
    expect(state.flow).toEqual(['speaker', 'speaker', 'speaker']);
    expect(state.posts.length).toBe(0);
    await start(page);
    await expect(page.getByText('通话中')).toBeVisible();
    const uncertain = page.getByText('无法确定是哪位说话者，这段声音已丢弃，请单独重说');
    const probes = [/不住.*苏州.*杭州/, null, /alex.*电影/i, /library/i, /park/i];
    for (const [index, expected] of probes.entries()) {
      const previous = state.posts.length;
      const before = state.flow.length;
      const ended = await playClips(page, [clips[index + 3]!], 0);
      await expect.poll(() => handlerMs.length, { timeout: 10000 }).toBe(index + 4);
      if (!expected) {
        await expect(page.getByText('这段声音未通过本机声纹验证，已丢弃，请重说')).toBeVisible();
        decisions.push('other');
      } else {
        // The first English probe was ambiguous in a development run. Count it as a miss when
        // that happens. The next utterance must pass on its own, without sending the old clip.
        if (index === 3)
          await expect.poll(async () => state.asr.length > previous || (await uncertain.isVisible())).toBe(true);
        if (index === 3 && (await uncertain.isVisible())) {
          decisions.push('uncertain');
        } else {
          await expect.poll(() => state.posts.length, { timeout: 35000 }).toBe(previous + 1);
          expect(state.asr.length).toBe(previous + 1);
          expect(expected.test(state.posts[previous].input)).toBe(true);
          expect(state.flow.slice(before)).toEqual(['speaker', 'transcribe']);
          decisions.push('self');
          stopToSendMs.push(sent[previous]! - ended);
          beforeAsrMs.push(transcriptions[previous]! - embeddings[index + 3]!);
        }
      }
      if (decisions[index] !== 'self') {
        expect(state.flow.slice(before)).toEqual(['speaker']);
        expect(state.posts.length).toBe(previous);
        expect(state.asr.length).toBe(previous);
      }
      verifying?.fill(0);
      verifying = undefined;
    }
    expect(nonUnit).toBe(true);
    await button(page, '挂断').click();
    await released(page);
    await expect(draft(page)).toHaveValue('未发送的草稿');
    const asrCount = state.asr.length;
    const posts = state.posts.length;
    // A new call must start with verification off. Replay only the same self probes.
    // Keep the ambiguous utterance in the unverified run as a separate, unpaired observation.
    const baselineStopToSendMs: number[] = [];
    const beforeBaseline = state.flow.length;
    baseline = true;
    await start(page);
    for (const index of [0, 2, 3, 4]) {
      const previous = state.posts.length;
      const ended = await playClips(page, [clips[index + 3]!], 0);
      await expect.poll(() => state.posts.length, { timeout: 35000 }).toBe(previous + 1);
      baselineStopToSendMs.push(sent[previous]! - ended);
    }
    await button(page, '挂断').click();
    await released(page);
    await expect(draft(page)).toHaveValue('未发送的草稿');
    expect(state.flow.slice(beforeBaseline)).toEqual(Array(4).fill('transcribe'));
    console.log(
      JSON.stringify({
        model,
        decisions,
        handlerMs,
        beforeAsrMs,
        stopToSendMs,
        baselineStopToSendMs,
        asrCount,
        posts
      })
    );
  } finally {
    receiver.stdin.end();
    const timer = setTimeout(() => receiver.kill(), 3000);
    await exited;
    clearTimeout(timer);
  }
});
