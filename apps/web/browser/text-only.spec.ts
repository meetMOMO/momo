import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

// The text batch runs with MOMO_LOCAL_INPUT=off and MOMO_LOCAL_SPEECH=off. The route-mocked specs cover the states of the
// page; this one asks the real build. It needs the disposable stack (`pnpm test:browser:stack text-only`), with either
// the stand-in model or, for the build about to be frozen, the installed one (MOMO_TEST_OLLAMA=1).
test.skip(
  process.env.MOMO_TEST_STACK !== '1' && process.env.MOMO_TEST_OLLAMA !== '1',
  '需要一次性栈，运行 pnpm test:browser:stack text-only'
);
test.use({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 900 } });
const headers = { 'X-Momo': 'chat' };

test('303/304 · 文本批次的构建关闭收音与朗读：两个入口禁用，不申请麦克风，不请求转写，打字照常', async ({ page }) => {
  const channels = await page.request.get('/api/local/channels');
  // Signed out, the route answers 401. The build under test must still have it.
  expect(channels.status()).toBe(401);
  await page.addInitScript(() => {
    const browser = window as any;
    browser.microphone = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      browser.microphone++;
      throw new DOMException('', 'NotAllowedError');
    };
  });
  const voice: string[] = [];
  page.on('request', request => {
    const { pathname } = new URL(request.url());
    if (/\/(?:transcribe|speaker-embedding|speech|audio)(?:\/|$)/.test(pathname)) voice.push(pathname);
  });
  const user = `text-${randomUUID().slice(0, 12)}`;
  const signedIn = await page.request.post('/api/local/login', {
    headers,
    data: { user, password: randomUUID(), register: true, timezone: 'Asia/Shanghai' }
  });
  expect(signedIn.status()).toBe(200);
  const { available } = await (await page.request.get('/api/local/channels')).json();
  expect(available).toMatchObject({ input: false, speech: false, greeting: false });

  const { id } = await (await page.request.post('/api/local/conversations', { headers })).json();
  await page.goto(`/local/${id}`);
  const box = page.getByLabel('消息', { exact: true });
  await expect(box).toBeVisible();
  for (const name of ['录音', '连续对话']) {
    const entry = page.getByRole('button', { name, exact: true });
    await expect(entry).toBeDisabled();
    // A scripted click must not get past the disabled state either.
    await entry.evaluate((el: HTMLButtonElement) => el.click());
  }
  await box.fill('今天路过一片银杏林。');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.locator('[data-reply-kind="normal"]')).toHaveCount(1, { timeout: 65000 });
  for (const name of ['录音', '连续对话']) await expect(page.getByRole('button', { name, exact: true })).toBeDisabled();
  expect(await page.evaluate(() => (window as any).microphone)).toBe(0);
  expect(voice).toEqual([]);
  // The server refuses as well, whatever a page sends.
  const refused = await page.request.post('/api/local/transcribe', {
    headers: { ...headers, 'Content-Type': 'application/octet-stream' },
    data: Buffer.alloc(3200)
  });
  expect(refused.status()).toBe(404);
});
