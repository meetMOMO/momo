import { expect, test, type Page } from '@playwright/test';
import { button as named, released, setup, start } from './voice-fixture.ts';

// MOMO-US-308 in the browser: the question waits for a quiet moment, takes neither focus nor draft, and every button does
// what it says. Whether and when there is a question is the server's decision (openings.integration.ts).
test.use({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1280, height: 800 } });

const question = '昨天是你说的「面试」，顺利吗？';
const opening = { id: 'f851742e-3168-42a7-a3f3-8895696b5fef', body: question, sent_at: '2027-01-02T01:00:00.000Z' };

async function mock(page: Page) {
  const server = {
    channels: { greeting: true, paused: false, plans: true as boolean | undefined, quieted: undefined as unknown },
    inbox: [] as object[],
    sent: [] as Record<string, any>[],
    requests: [] as string[],
    replies: [] as Record<string, unknown>[],
    pending: [] as Record<string, unknown>[],
    failing: false
  };
  await page.addInitScript(() => {
    window.EventSource = class extends EventTarget {
      readyState = 1;
      close() {
        this.readyState = 2;
      }
    } as any;
  });
  await page.route('**/api/chat/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/chat', '') || '/';
    const method = request.method();
    const json = (value: unknown, status = 200) => route.fulfill({ status, json: value as object });
    if (method !== 'GET') server.requests.push(`${method} ${path}`);
    if (path === '/conversations')
      return json({
        user: 'synthetic-a',
        onboarding: 'done',
        conversations: [{ id: 'c1', created_at: '2026-12-21T00:00:00Z' }]
      });
    if (path === '/channels')
      return json({
        user: 'synthetic-a',
        available: { input: false, greeting: true, speech: false },
        speech: false,
        timezone: 'Asia/Shanghai',
        ...server.channels,
        inbox: server.inbox
      });
    if (path === '/memory') return json({ enabled: true, version: 1, facts: [], candidates: [] });
    if (path.startsWith('/greeting')) {
      if (server.failing) return json({ error: 'unavailable' }, 503);
      if (path.endsWith('/dismiss')) server.inbox = [];
      if (path === '/greeting') {
        server.channels.greeting = request.postDataJSON().enabled;
        server.inbox = [];
      }
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/turns') && method === 'POST') {
      const body = request.postDataJSON();
      server.sent.push(body);
      const asked = body.opening === opening.id ? { asked: question } : {};
      if (body.opening) server.inbox = [];
      server.replies.push({
        reply_id: `r${server.sent.length}`,
        client_message_id: body.client_message_id,
        input: body.input,
        reply: '我在听。',
        kind: 'normal',
        cursor: server.sent.length,
        ...asked
      });
      return json({ id: 't1', state: 'queued' }, 202);
    }
    if (path.endsWith('/turns'))
      return json({
        revision: server.sent.length,
        cursor: server.sent.length,
        more: false,
        replies: server.replies,
        pending: server.pending,
        dataVersion: 0
      });
    return json({});
  });
  return server;
}
const card = (page: Page) => page.getByRole('region', { name: 'Momo 先问的', exact: true });
const box = (page: Page) => page.getByLabel('消息', { exact: true });
const button = (page: Page, name: string) => card(page).getByRole('button', { name, exact: true });

test('308.9 · 打字时不出现，停下来才出现，不抢焦点也不动草稿', async ({ page }) => {
  const server = await mock(page);
  await page.goto('/chat/c1');
  await box(page).click();
  await box(page).pressSequentially('我在写');
  server.inbox = [opening];
  // Longer than the page needs to hear of it, typing all the while.
  for (let n = 0; n < 8; n++) {
    await page.waitForTimeout(500);
    await box(page).pressSequentially('字');
  }
  await expect(card(page)).toHaveCount(0);
  await expect(card(page)).toBeVisible({ timeout: 9000 });
  await expect(card(page)).toContainText(question);
  await expect(box(page)).toBeFocused();
  await expect(box(page)).toHaveValue('我在写字字字字字字字字');
  // Typing on does not take it away again under the user's eyes.
  await box(page).pressSequentially('完');
  await expect(card(page)).toBeVisible();
});

test('308.9 · 等回复时不出现，回复到了才出现', async ({ page }) => {
  const server = await mock(page);
  server.pending = [{ client_message_id: 'p1', state: 'queued', input: '你好' }];
  server.inbox = [opening];
  await page.goto('/chat/c1');
  await expect(page.getByText('你好', { exact: true })).toBeVisible();
  await page.waitForTimeout(3000);
  await expect(card(page)).toHaveCount(0);
  server.pending = [];
  await page.reload();
  await expect(card(page)).toBeVisible();
});

test('308.9 · 通话时不出现，挂断以后才出现', async ({ page }) => {
  await setup(page);
  let inbox: object[] = [];
  let asked = 0;
  await page.route('**/api/local/channels', route => {
    if (inbox.length) asked++;
    return route.fulfill({
      json: {
        user: 'local:demo',
        available: { input: true, greeting: true, speech: false },
        greeting: true,
        speech: false,
        paused: false,
        plans: true,
        timezone: 'Asia/Shanghai',
        inbox
      }
    });
  });
  await start(page);
  inbox = [opening];
  // The page has heard of it, twice.
  await expect.poll(() => asked, { timeout: 15000 }).toBeGreaterThan(1);
  await expect(card(page)).toHaveCount(0);
  await named(page, '挂断').click();
  await released(page);
  await expect(card(page)).toBeVisible();
});

test('308.8 · 点回复后下一条消息带上编号，会话里问句在回答前面，刷新后还在', async ({ page }) => {
  const server = await mock(page);
  server.inbox = [opening];
  await page.goto('/chat/c1');
  await box(page).fill('还行吧');
  await button(page, '回复').click();
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByText(`正在回答：${question}`)).toBeVisible();
  await expect(box(page)).toBeFocused();
  await expect(box(page)).toHaveValue('还行吧');
  await box(page).press('Enter');
  await expect(page.getByText(`正在回答：${question}`)).toHaveCount(0);
  await expect.poll(() => server.sent.map(({ input, opening }) => [input, opening])).toEqual([['还行吧', opening.id]]);
  await page.reload();
  const article = page.locator('article').first();
  await expect(article.locator('p').first()).toHaveText(question);
  await expect(article.locator('.mine')).toHaveText('还行吧');
  await expect(card(page)).toHaveCount(0);
  // Only the one message was the answer.
  await box(page).fill('中午吃什么');
  await box(page).press('Enter');
  await expect.poll(() => server.sent.at(-1)?.opening).toBeUndefined();
  expect(server.sent).toHaveLength(2);
});

test('308.8 · 不点回复直接说别的，消息不带编号；点了又不想回答可以收回', async ({ page }) => {
  const server = await mock(page);
  server.inbox = [opening];
  await page.goto('/chat/c1');
  await button(page, '回复').click();
  await page.getByRole('button', { name: '不回答了' }).click();
  await expect(card(page)).toBeVisible();
  await box(page).fill('中午吃什么');
  await box(page).press('Enter');
  await expect.poll(() => server.sent.length).toBe(1);
  expect(server.sent[0]).not.toHaveProperty('opening');
  await expect(card(page)).toBeVisible();
});

test('308.9 · 「别再问这件」只停这一件，「不要再主动问我」关掉开关，没送到就再出现', async ({ page }) => {
  const server = await mock(page);
  const allow = page.getByRole('checkbox', { name: 'Momo 可以先开口' });
  server.inbox = [opening];
  await page.goto('/chat/c1');
  server.failing = true;
  await button(page, '别再问这件').click();
  await expect(page.getByText('操作未完成，请重试。')).toBeVisible();
  await expect(card(page)).toBeVisible();
  server.failing = false;
  await button(page, '别再问这件').click();
  await expect(card(page)).toHaveCount(0);
  await expect(allow).toBeChecked();
  server.inbox = [{ ...opening, id: '0b0f3f2e-3168-42a7-a3f3-8895696b5fef' }];
  await expect(card(page)).toBeVisible();
  await button(page, '不要再主动问我').click();
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByText('好，以后不主动问了。', { exact: false })).toBeVisible();
  await expect(allow).not.toBeChecked();
  expect(server.requests).toEqual([
    `POST /greeting/${opening.id}/dismiss`,
    `POST /greeting/${opening.id}/dismiss`,
    'PUT /greeting'
  ]);
});

test('308.5 · 设置里写明自动关掉的原因，没有可问的时候说要先打开什么', async ({ page }) => {
  const server = await mock(page);
  const settings = page.getByRole('region', { name: 'Momo 可以先开口', exact: true });
  Object.assign(server.channels, { greeting: false, quieted: true });
  await page.goto('/chat/c1');
  await expect(settings).toContainText('连续两句你都没有回复，所以自动关掉了');
  Object.assign(server.channels, { greeting: true, quieted: undefined, plans: undefined });
  await expect(settings).toContainText('要先打开长期记忆和「安排」');
  Object.assign(server.channels, { plans: true, paused: true });
  await expect(settings).toContainText('你确认过的安排过后，第二天问一句怎么样了');
  await settings.getByRole('button', { name: '让它继续' }).click();
  await expect.poll(() => server.requests).toContain('POST /greeting/resume');
});

test('308.9 · 手机宽度下不横向滚动，三个按钮都点得到', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const server = await mock(page);
  server.inbox = [{ ...opening, body: '昨天你要「和房东谈续租然后去看新房子」，后来怎么样？' }];
  await page.goto('/chat/c1');
  for (const name of ['回复', '别再问这件', '不要再主动问我'])
    await expect(button(page, name)).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
