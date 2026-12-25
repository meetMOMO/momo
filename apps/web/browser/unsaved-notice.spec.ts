import { expect, test, type Page } from '@playwright/test';
import { unsavedSensitive } from '@meetmomo/momo-core';
import { alert, toast } from './overlays.ts';

// MOMO-US-114 in the browser, with a mocked chat API. The mock flags a message the way the server does (the same
// `unsavedSensitive` rule from core, only while memory is on). The API integration suite (unsaved.integration.ts)
// covers the server side; here the page has to say it once, quietly, and never take over the conversation.
test.use({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1280, height: 800 } });

const allergy = '我对花生过敏';
const insomnia = '最近一直失眠，睡不好';
const salary = '我每个月工资不高';
const chat = '今天天气不错呀';
const copy = '这类信息不会被保存。以后需要时，请再告诉我一次。';

async function mock(page: Page, options: { memory?: boolean } = {}) {
  const server = {
    memory: options.memory ?? true,
    replies: [] as {
      client_message_id: string;
      reply_id: string;
      input: string;
      reply: string;
      kind: string;
      unsaved?: true;
    }[],
    requests: [] as string[]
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
    if (method === 'GET' && path === '/conversations')
      return json({ user: 'synthetic-a', conversations: [{ id: 'c1', created_at: '2026-12-21T00:00:00Z' }] });
    if (method === 'GET' && path === '/channels')
      return json({ user: 'synthetic-a', available: { input: false, greeting: false, speech: false } });
    if (method === 'GET' && path === '/memory')
      return json({
        enabled: server.memory,
        version: 1,
        reflection: true,
        events: true,
        people: true,
        traits: true,
        timezone: 'Asia/Shanghai',
        facts: [],
        candidates: [],
        about: { facts: [], events: [], habits: [], people: [], traits: [] }
      });
    if (method === 'GET' && path === '/conversations/c1/turns')
      return json({
        replies: server.replies,
        pending: [],
        cursor: server.replies.length,
        revision: server.replies.length,
        dataVersion: 1,
        more: false
      });
    if (method === 'POST' && path === '/conversations/c1/turns') {
      const body = request.postDataJSON() as { client_message_id: string; input: string };
      server.replies.push({
        client_message_id: body.client_message_id,
        reply_id: `r${server.replies.length + 1}`,
        input: body.input,
        reply: '我在听。',
        kind: 'normal',
        ...(server.memory && unsavedSensitive(body.input) ? { unsaved: true as const } : {})
      });
      return json({ id: body.client_message_id, state: 'committed' }, 202);
    }
    return route.fulfill({ status: 404, json: { error: `unmocked ${method} ${path}` } });
  });
  return server;
}

const message = (page: Page) => page.getByRole('textbox', { name: '消息', exact: true });
const notices = (page: Page) => page.locator('[data-unsaved-notice]');
async function say(page: Page, text: string) {
  await message(page).fill(text);
  await message(page).press('Enter');
  await expect(page.getByRole('log').locator('.mine', { hasText: text })).toBeVisible();
  await expect(page.getByRole('log').locator('article')).toHaveCount(
    await page.getByRole('log').locator('.mine').count()
  );
}

test('114.1 · 说出不保存的事：当轮照常回复，消息下方出现一行告知，输入焦点和草稿不受影响', async ({ page }) => {
  await mock(page);
  await page.goto('/chat/c1');
  await expect(message(page)).toBeVisible();
  await say(page, chat);
  await expect(notices(page)).toHaveCount(0);
  await message(page).fill(allergy);
  await message(page).press('Enter');
  const article = page.getByRole('log').locator('article', { hasText: allergy });
  await expect(article.getByText('我在听。')).toBeVisible();
  await expect(notices(page)).toHaveCount(1);
  await expect(article.locator('[data-unsaved-notice]')).toHaveText(copy);
  // The notice sits under the user's message and before the reply, and the reply text itself is untouched.
  await expect(article.locator('.mine + [data-unsaved-notice] + .reply-row')).toHaveCount(1);
  await expect(article.locator('.reply-row p')).toHaveText('我在听。');
  // A quiet line: no button, no dialog, nothing announced as a status or alert, focus stays in the composer.
  await expect(notices(page).locator('button, a, input')).toHaveCount(0);
  await expect(page.locator('[role="dialog"], [role="alertdialog"]')).toHaveCount(0);
  await expect(alert(page)).toHaveCount(0);
  await expect(toast(page)).toHaveCount(0);
  await expect(notices(page).locator('[role]')).toHaveCount(0);
  await expect(message(page)).toBeFocused();
  await message(page).fill('还没发出的草稿');
  await expect(message(page)).toHaveValue('还没发出的草稿');
});

test('114.4 · 同一会话再说两件不保存的事，不逐条重复告知；刷新后仍只有第一条下面有，不含敏感词', async ({ page }) => {
  const server = await mock(page);
  await page.goto('/chat/c1');
  await expect(message(page)).toBeVisible();
  await say(page, allergy);
  await say(page, insomnia);
  await say(page, salary);
  await expect(page.getByRole('log').locator('article')).toHaveCount(3);
  await expect(notices(page)).toHaveCount(1);
  await expect(page.getByRole('log').locator('article').first().locator('[data-unsaved-notice]')).toHaveCount(1);
  // The server flagged all three. The page chooses the first one only.
  expect(server.replies.map(r => r.unsaved)).toEqual([true, true, true]);
  // The notice never repeats what the user said, and the user's words appear only in their own bubbles.
  for (const word of ['花生', '过敏', '失眠', '工资']) await expect(notices(page).first()).not.toContainText(word);
  await page.reload();
  await expect(page.getByRole('log').locator('article')).toHaveCount(3);
  await expect(notices(page)).toHaveCount(1);
  await expect(page.getByRole('log').locator('article').first().locator('[data-unsaved-notice]')).toHaveText(copy);
  // An ordinary message afterwards adds nothing.
  await say(page, chat);
  await expect(notices(page)).toHaveCount(1);
});

test('114.1 · 记忆关闭时服务端不标记，页面没有告知', async ({ page }) => {
  await mock(page, { memory: false });
  await page.goto('/chat/c1');
  await expect(message(page)).toBeVisible();
  await say(page, allergy);
  await expect(notices(page)).toHaveCount(0);
});

test('114 · 英文界面显示英文告知，窄屏下告知在视口内且页面不横向滚动', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('momo.ui.language', 'en'));
  await page.setViewportSize({ width: 375, height: 700 });
  await mock(page);
  await page.goto('/chat/c1');
  const box = page.getByRole('textbox', { name: 'Message', exact: true });
  await box.fill("I'm allergic to peanuts.");
  await box.press('Enter');
  await expect(notices(page)).toHaveText(
    'This kind of information is not saved. If it matters later, please tell me again.'
  );
  await expect(notices(page)).toHaveAttribute('lang', 'en');
  await expect(notices(page)).toBeInViewport();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
