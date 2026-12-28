import { expect, test } from '@playwright/test';

// The phrase guide opens from the composer, reports current memory switches, fills without sending,
// remains open while the side inspector is refreshed and follows the interface language.
test.use({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });

const conversations = (count: number) =>
  ['first', 'second', 'third', 'fourth'].slice(0, count).map(id => ({ id, created_at: '2026-12-18T00:00:00.000Z' }));
const ready = { provider: 'ollama', model: 'demo-local', state: 'ready' };
const history = { replies: [], pending: [], cursor: 0, dataVersion: 1, revision: 0, more: false };
const memory = {
  enabled: true,
  version: 1,
  reflection: true,
  events: false,
  people: false,
  traits: false,
  timezone: 'Asia/Shanghai',
  facts: [],
  candidates: [],
  about: { facts: [], events: [], habits: [], people: [], traits: [] }
};

async function mockApi(page?, count = 1) {
  const state = { turns: [] as any[], memoryReads: 0 };
  const account = { user: 'local:demo', conversations: conversations(count) };
  await page.route('**/api/**', route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/model')) return route.fulfill({ json: { ...ready, options: [ready] } });
    if (path.endsWith('/conversations')) return route.fulfill({ json: account });
    if (path.endsWith('/events')) return route.fulfill({ status: 204 });
    if (path.endsWith('/memory')) {
      state.memoryReads++;
      return route.fulfill({ json: memory });
    }
    if (path.endsWith('/turns')) {
      if (request.method() === 'GET') return route.fulfill({ json: history });
      state.turns.push(request.postDataJSON());
      return route.fulfill({ status: 202, json: {} });
    }
    return route.fulfill({ status: 404 });
  });
  return state;
}

const message = (page?) => page.getByLabel('消息', { exact: true });

test('说法指南列出可识别的说法和开关状态，点例句只填入输入框', async ({ page }) => {
  const state = await mockApi(page);
  await page.goto('/local/first');
  const toggle = page.getByRole('button', { name: '说法指南', exact: true });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  const guide = page.getByRole('region', { name: '说法指南' });
  await expect(guide).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');

  // The first section is open; each section shows its switches as the server reports them.
  const facts = guide.locator('[data-section="facts"]');
  await expect(facts).toHaveAttribute('open', '');
  await expect(facts.locator('summary [data-need="memory"]')).toHaveAttribute('data-state', 'met');
  const events = guide.locator('[data-section="events"]');
  await expect(events.locator('summary [data-need="events"]')).toHaveAttribute('data-state', 'unmet');
  await expect(events.locator('summary [data-need="timezone"]')).toHaveAttribute('data-state', 'met');
  await events.locator('summary').click();
  await expect(events.getByText('到「记忆与数据」勾选「对话后整理有日期的安排（试验）」。')).toBeVisible();
  // The extraction model cannot be read from the page, so the section says how to set it up.
  const people = guide.locator('[data-section="people"]');
  await people.locator('summary').click();
  await expect(people.locator('summary [data-need="extractModel"]')).toHaveAttribute('data-state', 'config');
  await expect(people.locator('[data-need="extractModel"]').last()).toContainText('MOMO_EXTRACT_MODEL');

  // An example only fills the message box. Sending stays a separate step.
  await facts.getByRole('button', { name: '我叫小雨', exact: true }).click();
  await expect(message(page)).toHaveValue('我叫小雨');
  await expect(message(page)).toBeFocused();
  expect(state.turns).toHaveLength(0);
  await facts.getByRole('list', { name: '不会触发' }).first().getByRole('button', { name: '我叫什么名字？' }).click();
  await expect(message(page)).toHaveValue('我叫什么名字？');
  await message(page).press('Enter');
  await expect.poll(() => state.turns.map(t => t.input)).toEqual(['我叫什么名字？']);
  await expect(guide).toBeVisible();

  // Memory settings now live in a side inspector alongside the conversation.
  // Refreshing them must keep the phrase guide open and read current switch state again.
  const inspector = page.getByRole('complementary', { name: '记忆与数据' });
  await expect(inspector.getByRole('heading', { name: '记忆与数据' })).toBeVisible();
  // The way to the guide is beside the message box only.
  await expect(inspector.getByRole('button')).toHaveText(['', '创建导出', '删除全部数据']);
  const reads = state.memoryReads;
  await inspector.getByRole('button', { name: '刷新记忆' }).click();
  await expect.poll(() => state.memoryReads).toBeGreaterThan(reads);
  await expect(guide).toBeVisible();
  await guide.getByRole('button', { name: '关闭说法指南' }).click();
  await expect(guide).toHaveCount(0);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');

  await page.getByLabel('界面语言').selectOption('en');
  await page.getByRole('button', { name: 'Phrase guide', exact: true }).click();
  const english = page.getByRole('region', { name: 'Phrase guide' });
  await expect(english.getByText('Remembered details')).toBeVisible();
  await expect(english.getByRole('list', { name: 'Not recognized' }).first()).toBeVisible();
});

test('窄屏上入口始终可见，说法指南浮层避开输入框，填入后仍可见', async ({ page }) => {
  // Several conversations push the sidebar's buttons out of a narrow window. The entry sits by the message box.
  await page.setViewportSize({ width: 700, height: 800 });
  await mockApi(page, 4);
  await page.goto('/local/first');
  const toggle = page.getByRole('button', { name: '说法指南', exact: true });
  await expect(toggle).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 360, height: 720 });
  await expect(toggle).toBeInViewport({ ratio: 1 });
  await toggle.click();
  const guide = page.getByRole('region', { name: '说法指南' });
  await guide.getByRole('button', { name: '我住在苏州', exact: true }).click();
  await expect(message(page)).toHaveValue('我住在苏州');
  await expect(message(page)).toBeInViewport();
  const box = (await message(page).boundingBox())!;
  const panel = (await guide.boundingBox())!;
  const center = (await page.locator('.chat-center').boundingBox())!;
  expect(panel.x).toBeGreaterThanOrEqual(center.x);
  expect(panel.x + panel.width).toBeLessThanOrEqual(center.x + center.width);
  expect(panel.y + panel.height).toBeLessThanOrEqual(box.y);
  await expect(message(page)).toBeVisible();
  // No horizontal scrolling of the page.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
