import { expect, test } from '@playwright/test';
import type { History, PendingTurn } from '@meetmomo/momo-contract';
import { started, startedAt } from './conversations.ts';
import { answer } from './overlays.ts';

test.use({ locale: 'zh-CN', viewport: { width: 1100, height: 800 } });

test('切换及新建会话时保留后台发送', async ({ page }) => {
  const history = (): History => ({ replies: [], pending: [], cursor: 0, revision: 0, dataVersion: 1, more: false });
  const histories = { first: history(), second: history() };
  const conversations = [{ id: 'first', created_at: startedAt(1) }];
  const accepted = Promise.withResolvers<void>();
  const posts: string[] = [];
  const failed: string[] = [];
  page.on('requestfailed', request => {
    if (request.method() === 'POST' && request.url().endsWith('/turns')) failed.push(request.url());
  });

  await page.addInitScript(() => {
    window.EventSource = class extends EventTarget {
      readyState = 1;
      private readonly notify: (event: Event) => void;
      constructor(url: string) {
        super();
        this.notify = event => {
          if (url.endsWith(`/${(event as CustomEvent).detail}/events`))
            this.dispatchEvent(new MessageEvent('change', { data: '{"revision":100}' }));
        };
        window.addEventListener('mock-turns', this.notify);
        queueMicrotask(() => this.dispatchEvent(new MessageEvent('change', { data: '{"revision":100}' })));
      }
      close() {
        this.readyState = 2;
        window.removeEventListener('mock-turns', this.notify);
      }
    } as any;
  });
  await page.route('**/api/chat/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith('/conversations')) {
      if (request.method() === 'GET') return route.fulfill({ json: { user: 'synthetic-a', conversations } });
      conversations.unshift({ id: 'second', created_at: startedAt(2) });
      return route.fulfill({ status: 201, json: { id: 'second' } });
    }
    if (url.pathname.endsWith('/channels'))
      return route.fulfill({
        json: { user: 'synthetic-a', available: { input: false, greeting: false, speech: false } }
      });
    if (url.pathname.endsWith('/conversations/second') && request.method() === 'DELETE') {
      conversations.shift();
      return route.fulfill({ status: 204 });
    }
    if (url.pathname.endsWith('/turns')) {
      const id = url.pathname.split('/').at(-2) as keyof typeof histories;
      const state = histories[id];
      if (request.method() === 'GET')
        return route.fulfill({
          json: { ...state, replies: state.replies.slice(Number(url.searchParams.get('after'))) }
        });
      posts.push(id);
      const body = request.postDataJSON() as PendingTurn;
      if (id === 'first') await accepted.promise;
      state.pending.push({ ...body, state: 'processing' });
      state.revision++;
      return route.fulfill({ status: 202, json: { id: body.client_message_id, state: 'processing' } });
    }
    return route.fulfill({ status: 404 });
  });

  const notify = (id: keyof typeof histories) =>
    page.evaluate(id => window.dispatchEvent(new CustomEvent('mock-turns', { detail: id })), id);
  async function complete(id: keyof typeof histories) {
    const state = histories[id];
    const turn = state.pending.pop()!;
    state.replies.push({
      client_message_id: turn.client_message_id,
      reply_id: `${id}-reply`,
      input: turn.input,
      reply: `${id} 的回复`,
      kind: 'normal'
    });
    state.revision++;
    state.cursor++;
    await notify(id);
  }

  const message = page.getByRole('textbox', { name: '消息', exact: true });
  await page.goto('/chat/first');
  await message.fill('第一条消息');
  await message.press('Enter');
  await expect.poll(() => posts).toEqual(['first']);
  try {
    await page.getByRole('button', { name: '新建会话', exact: true }).click();
    await expect(page).toHaveURL(/\/chat\/second$/);
    await expect(message).toHaveValue('');
  } finally {
    accepted.resolve();
  }

  await expect.poll(() => histories.first.pending.length).toBe(1);
  await notify('first');
  await page
    .getByRole('navigation', { name: '会话列表' })
    .getByRole('button', { name: started(1) })
    .click();
  await expect(page).toHaveURL(/\/chat\/first$/);
  await expect(page.getByRole('log').getByText('第一条消息', { exact: true })).toBeVisible();
  await expect(message).toHaveValue('');
  expect(failed).toEqual([]);

  await page
    .getByRole('navigation', { name: '会话列表' })
    .getByRole('button', { name: started(2) })
    .click();
  await expect(page).toHaveURL(/\/chat\/second$/);
  await expect(page.getByRole('log').getByText('今天想聊点什么？')).toBeVisible();
  await message.fill('第二条消息');
  await message.press('Enter');
  await expect.poll(() => posts).toEqual(['first', 'second']);
  await expect(page.getByRole('log').getByText('第二条消息', { exact: true })).toBeVisible();

  await complete('second');
  await expect(page.getByRole('log').getByText('second 的回复')).toBeVisible();
  await page.getByRole('button', { name: '移除本会话', exact: true }).click();
  await answer(page, '移除');
  await expect(
    page.getByRole('navigation', { name: '会话列表' }).getByRole('button', { name: started(2) })
  ).toHaveCount(0);
  await complete('first');
  await expect(page.getByRole('log').getByText('first 的回复')).toBeVisible();
  expect(failed).toEqual([]);
  expect(posts).toEqual(['first', 'second']);
});

test('001.10 · 网络慢时新建会话直接进到新会话，不会再冒出「开始聊天」多建一个', async ({ page }) => {
  const conversations = [{ id: 'first', created_at: startedAt(1) }];
  const listed = Promise.withResolvers<void>();
  let made = 0;
  await page.route('**/api/chat/**', async route => {
    const { pathname } = new URL(route.request().url());
    if (pathname.endsWith('/conversations')) {
      if (route.request().method() === 'POST') {
        conversations.unshift({ id: `new${++made}`, created_at: startedAt(2) });
        return route.fulfill({ status: 201, json: { id: `new${made}` } });
      }
      // The list is slow to come once there is a new conversation.
      if (made) await listed.promise;
      return route.fulfill({ json: { user: 'synthetic-a', conversations } });
    }
    if (pathname.endsWith('/turns'))
      return route.fulfill({ json: { replies: [], pending: [], cursor: 0, revision: 0, dataVersion: 1, more: false } });
    return route.fulfill({ status: 404 });
  });
  await page.goto('/chat/first');
  const message = page.getByRole('textbox', { name: '消息', exact: true });
  await expect(message).toBeVisible();
  await page.getByRole('button', { name: '新建会话', exact: true }).click();
  await expect(page).toHaveURL('/chat/new1');
  await expect(message).toBeVisible();
  await expect(page.getByRole('button', { name: '开始聊天' })).toHaveCount(0);
  const list = page.getByRole('navigation', { name: '会话列表' }).getByRole('button');
  await expect(list).toHaveCount(2);
  await message.fill('你好');
  listed.resolve();
  await expect(list).toHaveCount(2);
  await expect(message).toHaveValue('你好');
  expect(made).toBe(1);
});

for (const [locale, list, names, remove, question, confirm] of [
  [
    'zh-CN',
    '会话列表',
    ['12/31 09:05', '12/30 21:40', '12/2 08:00', '2025/12/31 09:05'],
    '移除本会话',
    '删掉 12/30 21:40 开始的会话、里面的消息，还有从里面记下的事？删掉以后找不回来。',
    '移除'
  ],
  [
    'en',
    'Conversations',
    ['Dec 31, 09:05 AM', 'Dec 30, 09:40 PM', 'Dec 2, 08:00 AM', 'Dec 31, 2025, 09:05 AM'],
    'Remove conversation',
    'Delete the conversation started on Dec 30, 09:40 PM, its messages and anything remembered from them? This cannot be undone.',
    'Remove'
  ]
] as const)
  for (const width of [1100, 320])
    test(`001.13 · 会话列表写开始的日期和时间，删掉一个，别的叫法不变（${locale}，${width} px）`, async ({
      browser
    }) => {
      const context = await browser.newContext({
        locale,
        timezoneId: 'Asia/Shanghai',
        viewport: { width, height: 700 }
      });
      const page = await context.newPage();
      // The last one is from the same minute a year before.
      await page.clock.setFixedTime(new Date('2026-12-31T04:00:00Z'));
      const device = { client: 'device', name: '客厅书架上的那台小智' };
      const conversations = [
        { id: 'fourth', created_at: '2026-12-31T01:05:00Z', ...device },
        { id: 'third', created_at: '2026-12-30T13:40:00Z', client: 'web', name: null },
        { id: 'second', created_at: '2026-12-02T00:00:00Z', client: 'web', name: null },
        { id: 'first', created_at: '2025-12-31T01:05:00Z', ...device }
      ];
      await page.route('**/api/chat/**', async route => {
        const { pathname } = new URL(route.request().url());
        if (route.request().method() === 'DELETE') {
          conversations.splice(
            conversations.findIndex(({ id }) => pathname.endsWith(id)),
            1
          );
          return route.fulfill({ status: 204 });
        }
        if (pathname.endsWith('/conversations')) return route.fulfill({ json: { user: 'synthetic-a', conversations } });
        if (pathname.endsWith('/channels'))
          return route.fulfill({
            json: { user: 'synthetic-a', available: { input: false, greeting: false, speech: false } }
          });
        if (pathname.endsWith('/turns'))
          return route.fulfill({
            json: { replies: [], pending: [], cursor: 0, revision: 0, dataVersion: 1, more: false } satisfies History
          });
        return route.fulfill({ status: 404 });
      });
      await page.goto('/chat/third');
      const menu = page.getByRole('button', { name: locale === 'en' ? 'Chat menu' : '会话与设置', exact: true });
      const open = async () => {
        if (width === 320) await menu.click();
      };
      const entries = page.getByRole('navigation', { name: list }).getByRole('button');
      await open();
      await expect(entries).toHaveText([new RegExp(`^${names[0]}`), names[1], names[2], new RegExp(`^${names[3]}`)]);
      // All of each time can be read, next to the long name of a device too.
      for (const entry of await entries.all())
        expect(
          await entry.evaluate(button => {
            const words = document.createRange();
            words.selectNode([...button.childNodes].find(node => node.nodeType === Node.TEXT_NODE)!);
            return words.getBoundingClientRect().right <= button.getBoundingClientRect().right;
          })
        ).toBe(true);
      // And so can the beginning of that name, however long the time is.
      for (const origin of await entries.locator('.conversation-origin').all())
        expect((await origin.boundingBox())!.width).toBeGreaterThan(50);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(
        0
      );

      await page.getByRole('button', { name: remove, exact: true }).click();
      await expect(page.getByRole('alertdialog')).toContainText(question);
      await answer(page, confirm);
      await open();
      await expect(entries).toHaveText([new RegExp(`^${names[0]}`), names[2], new RegExp(`^${names[3]}`)]);
      await context.close();
    });
