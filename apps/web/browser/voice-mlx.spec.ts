import { expect, test } from '@playwright/test';
import { playClips, synthesize } from '../tests/voice-chat-trial.ts';
import { button, draft, released, setup, start } from './voice-fixture.ts';

function localTranscribe(body: ArrayBuffer) {
  return fetch('http://127.0.0.1:4876/transcribe', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
    headers: { 'X-Momo': 'local-voice', 'Content-Type': 'application/octet-stream' },
    body
  });
}

test('303 · 本机 MLX 试句经过 Auricle 和转写后逐条直接发送', async ({ page }) => {
  test.skip(process.env.MOMO_TEST_LOCAL_VOICE !== '1', '需本机 MLX 1.7B 转写和朗读服务');
  test.setTimeout(300000);
  const state = await setup(page);
  state.transcribe = async (_index, data) => {
    const bytes = new Uint8Array(data.length);
    bytes.set(data);
    const response = await localTranscribe(bytes.buffer);
    return { status: response.status, json: await response.json() };
  };

  const normalize = (text: string) => text.toLowerCase().replace(/[\s\p{P}]/gu, '');
  const samples = [
    ['我已经不住在苏州了', '现在住杭州。'],
    ['My name is Alex. I like photography.'],
    ['我和 Alex 周五去杭州。']
  ];
  await draft(page).fill('键盘草稿');
  for (const [index, parts] of samples.entries()) {
    const clips: string[] = [];
    for (const part of parts) clips.push(await synthesize(part));
    await start(page, '录音');
    await expect(button(page, '结束录音')).toBeEnabled();
    await playClips(page, clips, 2);
    expect(state.asr).toHaveLength(index);
    await button(page, '结束录音').click();
    await released(page);
    await expect(button(page, '录音')).toBeEnabled({ timeout: 35000 });
    expect(state.asr).toHaveLength(index + 1);
    expect(state.posts.length).toBe(index + 1);
    expect(normalize(state.posts[index].input) === normalize(parts.join(''))).toBe(true);
    await expect(button(page, '回听我的录音')).toHaveCount(index + 1);
    await expect(draft(page)).toHaveValue('键盘草稿');
  }
});

test('303 AC9 · 本机 ASR 对静音与短键盘声为空，Auricle 浏览器输入不发送误触发', async ({ page }) => {
  test.skip(process.env.MOMO_TEST_LOCAL_VOICE !== '1', '需本机 MLX 1.7B 转写服务');
  test.setTimeout(90000);
  const silence = new Float32Array(32000);
  const keyboard = new Float32Array(32000);
  for (let start = 1600; start < keyboard.length; start += 6400)
    for (let offset = 0; offset < 48; offset++) keyboard[start + offset] = 0.06 * Math.sin((offset / 48) * Math.PI * 8);
  for (const samples of [silence, keyboard]) {
    const response = await localTranscribe(samples.buffer);
    expect(response.ok).toBe(true);
    expect((await response.json()).text).toBe('');
  }

  const state = await setup(page);
  state.transcribe = async (index, data) => {
    const bytes = new Uint8Array(data.length);
    bytes.set(data);
    const response = await localTranscribe(bytes.buffer);
    return { status: response.status, json: await response.json() };
  };
  await start(page, '录音');
  await page.evaluate(async () => {
    const sink = (window as any).sink as MediaStreamAudioDestinationNode;
    const context = sink.context;
    const frames = Math.floor(context.sampleRate * 2);
    const buffer = context.createBuffer(1, frames, context.sampleRate);
    const samples = buffer.getChannelData(0);
    const spacing = Math.floor(context.sampleRate * 0.4);
    const width = Math.floor(context.sampleRate * 0.004);
    for (let start = Math.floor(context.sampleRate * 0.15); start < frames - width; start += spacing)
      for (let offset = 0; offset < width; offset++)
        samples[start + offset] = 0.06 * Math.sin((offset / width) * Math.PI * 8);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(sink);
    await new Promise<void>(resolve => {
      source.onended = () => resolve();
      source.start();
    });
  });
  await button(page, '结束录音').click();
  await released(page);
  await expect(page.getByText('没有听清，请重新录音')).toBeVisible();
  expect(state.asr).toEqual([]);
  expect(state.posts).toEqual([]);
  expect(state.flow).toEqual([]);
});
