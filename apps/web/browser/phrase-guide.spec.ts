import { expect, test } from '@playwright/test';

// The phrase guide with a mocked chat API: it opens from the sidebar, shows which switches are on, fills the
// message box without sending, survives a visit to the memory page and follows the interface language.
test.use({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });

const account = { user: 'local:demo', conversations: [{ id: 'first', created_at: '2026-12-18T00:00:00.000Z' }] };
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

async function mockApi(page?) {
  const state = { turns: [] as any[], memoryReads: 0 };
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
  await page.getByRole('button', { name: '不确定怎么说才会被识别？看看说法指南' }).click();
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

  // The memory page replaces the conversation; the sidebar button brings both back.
  await page.getByRole('button', { name: '记忆与数据', exact: true }).click();
  await expect(guide).toHaveCount(0);
  const reads = state.memoryReads;
  await toggle.click();
  await expect(guide).toBeVisible();
  await expect.poll(() => state.memoryReads).toBeGreaterThan(reads);
  await guide.getByRole('button', { name: '关闭说法指南' }).click();
  await expect(guide).toHaveCount(0);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');

  await page.getByLabel('界面语言').selectOption('en');
  await page.getByRole('button', { name: 'Phrase guide', exact: true }).click();
  const english = page.getByRole('region', { name: 'Phrase guide' });
  await expect(english.getByText('Remembered details')).toBeVisible();
  await expect(english.getByRole('list', { name: 'Not recognized' }).first()).toBeVisible();
});

test('窄屏上说法指南排在对话下方，填入后输入框仍可见', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await mockApi(page);
  await page.goto('/local/first');
  await page.getByRole('button', { name: '说法指南', exact: true }).click();
  const guide = page.getByRole('region', { name: '说法指南' });
  await guide.getByRole('button', { name: '我住在苏州', exact: true }).click();
  await expect(message(page)).toHaveValue('我住在苏州');
  await expect(message(page)).toBeInViewport();
  const box = (await message(page).boundingBox())!;
  const panel = (await guide.boundingBox())!;
  expect(panel.y).toBeGreaterThan(box.y);
  // No horizontal scrolling of the page.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
