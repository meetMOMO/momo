import { expect, test, type Page } from '@playwright/test';
import { support } from '@meetmomo/momo-core';
import { mockServer } from './mock';
import { toast } from '../browser/overlays.ts';
import { microphone, released, signal, start } from '../browser/voice-fixture.ts';

// Old, small, turned and enlarged screens, and a keyboard instead of a mouse, against the built server page.
const conversation = { id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' };
// Logged in, with one conversation.
async function chatting(page: Page) {
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done', conversations: [{ ...conversation }] });
  return state;
}
const box = (page: Page) => page.getByLabel('消息', { exact: true });
// What these browsers do not have: Safari before 17.4 and Firefox before 125.
const older = (page: Page) =>
  page.addInitScript(() => {
    Reflect.deleteProperty(AbortSignal, 'any');
    Reflect.deleteProperty(Intl, 'Segmenter');
  });

test('103、001.15 · 旧一点的浏览器：能创建导出并拿到下载链接', async ({ page }) => {
  await older(page);
  const state = await chatting(page);
  state.memory = true;
  const asked: string[] = [];
  await page.route('**/api/local/exports**', route => {
    asked.push(route.request().method());
    // Not ready the first time.
    const status = asked.length === 2 ? 503 : 200;
    return route.fulfill({ status, json: route.request().method() === 'POST' ? { id: 'e1' } : {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: '创建导出' }).click();
  await expect(page.getByRole('link', { name: /下载/ })).toHaveAttribute('href', /\/exports\/e1$/);
  await expect(toast(page)).toHaveCount(0);
  expect(asked).toEqual(['POST', 'GET', 'GET']);
});

test('001.15 · 旧一点的浏览器：开着朗读时，回复照样显示', async ({ page }) => {
  await older(page);
  const state = await chatting(page);
  state.available = { greeting: false, speech: true, input: false, localSpeech: true };
  state.speech = true;
  const read = page.waitForResponse('**/api/local/channels');
  await page.goto('/');
  await read;
  await box(page).fill('你好');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.locator('.reply-row p')).toHaveAttribute('aria-label', '我在听。');
});

test('303、001.15 · 旧一点的浏览器：读得到语音能不能用，录音能转成文字发出去；识别没有答复时写明超时', async ({
  page,
  browserName
}) => {
  // The made-up microphone was written for Chromium.
  test.skip(browserName !== 'chromium');
  await older(page);
  const state = await chatting(page);
  state.available = { greeting: false, speech: false, input: true };
  await microphone(page);
  let answers = true;
  await page.route('**/api/local/transcribe', route =>
    answers ? route.fulfill({ json: { text: '今天路过一片银杏林。' } }) : undefined
  );
  await page.clock.install();
  await page.goto('/');
  const record = async () => {
    await start(page, '录音');
    await signal(page, 'segment');
    await page.getByRole('button', { name: '结束录音', exact: true }).click();
  };
  await record();
  await expect(page.locator('.mine')).toContainText('今天路过一片银杏林。');
  await released(page);
  answers = false;
  const sent = page.waitForRequest('**/api/local/transcribe');
  await record();
  await sent;
  await page.clock.fastForward(30_000);
  await expect(page.getByText('语音识别超时')).toBeVisible();
  await released(page);
  expect(state.turns).toHaveLength(1);
});

// Phones on their side, a laptop's page at 200 percent and a small old window. The last two are an ordinary phone and an
// ordinary computer, which stay as they were.
for (const [width, height] of [
  [844, 340],
  [844, 390],
  [932, 380],
  [768, 400],
  [800, 600],
  [390, 844],
  [1280, 800]
] as const)
  test(`001.16 · ${width}×${height}：求助的回复整段看得到，号码没有被挡住；「记忆与数据」打得开也关得上`, async ({
    page
  }) => {
    await page.setViewportSize({ width, height });
    const state = await chatting(page);
    state.answer = { kind: 'crisis', reply: support('CN', 'zh-CN', { region: 'CN', phone: '12356' }) };
    await page.goto('/');
    await box(page).fill('我不想活了');
    await page.getByRole('button', { name: '发送', exact: true }).click();
    const reply = page.locator('.reply-row p');
    await expect(reply).toContainText('12356');
    await expect(reply).toBeInViewport({ ratio: 1 });
    // What a finger on the number would touch.
    expect(
      await reply.evaluate(p => {
        const number = document.createRange();
        const at = p.textContent!.indexOf('12356');
        number.setStart(p.firstChild!, at);
        number.setEnd(p.firstChild!, at + 5);
        const { x, y, width, height } = number.getBoundingClientRect();
        return p.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      })
    ).toBe(true);
    expect(await page.locator('html').evaluate(html => [html.scrollWidth, html.scrollHeight])).toEqual([width, height]);

    const panel = page.locator('.memory-inspector');
    const close = page.getByRole('button', { name: '关闭记忆与数据' });
    if (width > 1000) {
      // Beside a wide chat it is always there.
      await expect(panel).toBeInViewport({ ratio: 1 });
      await expect(close).toBeHidden();
      return;
    }
    await expect(panel).toBeHidden();
    await page.getByRole('button', { name: '会话与设置' }).click();
    await page.getByRole('button', { name: '记忆与数据' }).click();
    await expect(panel).toBeInViewport({ ratio: 0.9 });
    await close.click();
    await expect(panel).toBeHidden();
    await expect(reply).toBeInViewport({ ratio: 1 });
  });
