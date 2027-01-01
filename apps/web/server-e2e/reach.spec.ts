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

// A browser that does not know the property: neither the rule nor the question whether it is there says yes.
const fixedBoxes = (page: Page) =>
  page.route('**/*.css', async route => {
    const response = await route.fetch();
    const css = await response.text();
    expect(css).toContain('field-sizing');
    await route.fulfill({ response, body: css.replaceAll('field-sizing', 'x-not-known') });
  });
for (const grows of [true, false])
  test(`001.17 · ${grows ? '新的' : '旧一点的'}浏览器：写了四行就看得到四行，太长时框里能滚动，发出去以后变回一行`, async ({
    page,
    browserName
  }) => {
    // The others may not know the property yet. For them both are the second one.
    test.skip(grows && browserName !== 'chromium');
    if (!grows) await fixedBoxes(page);
    await page.setViewportSize({ width: 375, height: 667 });
    await chatting(page);
    await page.goto('/');
    const height = () => box(page).evaluate(field => field.clientHeight);
    const hidden = () => box(page).evaluate(field => field.scrollHeight - field.clientHeight);
    await expect.poll(height).toBe(24);
    // One line wraps into three, and one is empty so far.
    await box(page).fill(
      '今天和以前的同事吃了顿饭，聊了很多以前的事，回来的路上一直在想，当时要是没有离开会怎么样。\n'
    );
    expect(await height()).toBe(4 * 24);
    expect(await hidden()).toBeLessThanOrEqual(0);
    await box(page).fill('一行\n'.repeat(30));
    expect(await height()).toBeLessThan(6 * 24);
    expect(await hidden()).toBeGreaterThan(10 * 24);
    await page.getByRole('button', { name: '发送', exact: true }).click();
    await expect(page.getByText('我在听。')).toBeVisible();
    await expect.poll(height).toBe(24);
  });

// What a keyboard says while the letters of a Chinese word are not chosen yet.
const composing = (page: Page) =>
  box(page).evaluate(field =>
    field.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })
    )
  );
test('001.17 · 电脑上按回车还是发送，Shift 加回车换行；拼音还没选好时按回车不发送', async ({ page }) => {
  const state = await chatting(page);
  await page.goto('/');
  await box(page).fill('第一行');
  await expect(page.getByText('Enter 发送，Shift + Enter 换行')).toBeVisible();
  expect(await composing(page)).toBe(true);
  await box(page).press('Shift+Enter');
  await page.keyboard.type('第二行');
  await expect(box(page)).toHaveValue('第一行\n第二行');
  expect(state.turns).toHaveLength(0);
  await box(page).press('Enter');
  await expect.poll(() => state.turns.map(turn => turn.input)).toEqual(['第一行\n第二行']);
});

test.describe('001.17 · 手机', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 667 } });
  // Firefox cannot imitate a phone.
  test.skip(({ browserName }) => browserName === 'firefox');
  test('001.17 · 手机上按回车是换行，点发送才发出去；也不再念「Enter 发送」', async ({ page }) => {
    const state = await chatting(page);
    await page.goto('/');
    await box(page).tap();
    await page.keyboard.type('第一行');
    expect(await composing(page)).toBe(true);
    await page.keyboard.press('Enter');
    await page.keyboard.type('第二行');
    await expect(box(page)).toHaveValue('第一行\n第二行');
    await expect(box(page)).toHaveAccessibleDescription('');
    expect(state.turns).toHaveLength(0);
    await page.getByRole('button', { name: '发送', exact: true }).tap();
    await expect.poll(() => state.turns.map(turn => turn.input)).toEqual(['第一行\n第二行']);
    await expect(box(page)).toHaveValue('');
  });
});

// Long enough that the last button of the panel is far below what is in view.
const remembered = Array.from({ length: 12 }, (_, i) => ({
  turn_id: `turn-${i}`,
  conversation_id: conversation.id,
  fact_key: 'city',
  item: '',
  value: `住过的第 ${i + 1} 个城市`,
  state: 'active',
  active: true,
  source_no: i + 1,
  valid_from: '2026-12-20T02:00:00Z'
}));
async function longMemory(page: Page) {
  await page.route('**/api/local/memory', async route => {
    if (route.request().method() !== 'GET') return route.fallback();
    await route.fulfill({
      json: {
        enabled: true,
        version: 1,
        reflection: false,
        events: false,
        people: false,
        traits: false,
        timezone: 'Asia/Shanghai',
        facts: remembered,
        candidates: [],
        about: { facts: [], events: [], habits: [], people: [], traits: [] }
      }
    });
  });
}
const panel = (page: Page) => page.getByRole('complementary', { name: '记忆与数据' });
for (const [name, width, height] of [
  ['电脑', 1280, 720],
  ['手机', 375, 667]
] as const)
  test(`013.5 · ${name}上点「删除我的数据」，直接到「删除全部数据」，焦点在上面，但没有替人按下去`, async ({
    page
  }) => {
    await page.setViewportSize({ width, height });
    const state = await chatting(page);
    await longMemory(page);
    await page.goto('/');
    const erase = page.locator('.memory-inspector button', { hasText: '删除全部数据' });
    await expect(erase).toHaveCount(1);
    await expect(erase).not.toBeInViewport();
    const entry = page.getByRole('button', { name: '投诉与退出' });
    for (const how of ['mouse', 'keyboard']) {
      await entry.click();
      const leads = page.getByRole('dialog').getByRole('button', { name: '删除我的数据' });
      if (how === 'mouse') await leads.click();
      else await leads.press('Enter');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(erase).toBeInViewport({ ratio: 1 });
      await expect(erase).toBeFocused();
      // And it stays there, once the window that led here is gone for good.
      await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 400)));
      await expect(erase).toBeFocused();
      if (how === 'keyboard') break;
      await page.keyboard.press('Escape');
      await expect(panel(page)).toBeVisible({ visible: width > 1000 });
      await page.locator('.memory-inspector').evaluate(panel => panel.scrollTo(0, 0));
    }
    expect(state.requests.filter(request => request.includes('/deletions'))).toEqual([]);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toContainText('全部数据');
    // Escape closes what is on top first.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(panel(page)).toBeVisible();
  });

test('013.5 · 手机上从菜单打开「记忆与数据」，焦点进到里面；按 Esc 关上，焦点回到菜单按钮', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await chatting(page);
  await longMemory(page);
  await page.goto('/');
  const menu = page.getByRole('button', { name: '会话与设置' });
  await menu.focus();
  await page.keyboard.press('Enter');
  const open = page.getByRole('button', { name: '记忆与数据' });
  await open.focus();
  await page.keyboard.press('Enter');
  await expect(panel(page)).toBeFocused();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  // The next stop is inside it, not behind it.
  await page.keyboard.press('Tab');
  await expect(panel(page).getByRole('button', { name: '刷新记忆' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(menu).toBeFocused();
});
