import { expect, test } from '@playwright/test';
import { playClips, synthesize } from '../tests/voice-chat-trial.ts';
import { button, draft, released, setup, start } from './voice-fixture.ts';

test('303 · 本机 MLX 试句经过 Auricle 和转写后逐条直接发送', async ({ page }) => {
  test.skip(process.env.MOMO_TEST_LOCAL_VOICE !== '1', '需本机 MLX 1.7B 转写和朗读服务');
  test.setTimeout(300000);
  const state = await setup(page);
  state.transcribe = async (_index, data) => {
    const response = await fetch('http://127.0.0.1:4876/transcribe', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: { 'X-Momo': 'local-voice', 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array(data)
    });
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
