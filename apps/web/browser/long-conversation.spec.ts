import { expect, test, type Page } from '@playwright/test';
import type { History, Reply } from '@meetmomo/momo-contract';
import { started, startedAt } from './conversations.ts';
import { toast } from './overlays.ts';

// MOMO-US-001 AC9 with a mocked chat API that pages the way the server does (conversation.integration.ts covers that):
// the newest replies first, the ones before them when asked for.
test.use({ locale: 'zh-CN', viewport: { width: 1280, height: 800 } });

type Said = Reply & { cursor: number };
const said = (n: number): Said => ({
  ...{ reply_id: `r${n}`, client_message_id: `m${n}`, cursor: n, kind: 'normal' },
  ...{ input: `第 ${n} 句`, reply: `第 ${n} 句的回复，${'说得有长有短。'.repeat(n % 4)}` }
});
const upTo = (count: number) => Array.from({ length: count }, (_, i) => said(i + 1));
async function mock(page: Page, count: number) {
  const server = {
    histories: { long: upTo(count), short: upTo(1) } as Record<string, Said[]>,
    dataVersion: 1,
    reads: [] as string[],
    // Answers what asks for earlier messages, before the server does.
    earlier: undefined as ((history: () => History) => Promise<{ status?: number; json: object }>) | undefined
  };
  await page.addInitScript(() => {
    window.EventSource = class extends EventTarget {
      readyState = 1;
      constructor() {
        super();
        window.addEventListener('mock-change', () =>
          this.dispatchEvent(new MessageEvent('change', { data: '{"revision":1}' }))
        );
      }
      close() {
        this.readyState = 2;
      }
    } as any;
    // What a screen reader is told: every message put into the log, and whether the log was live at that moment.
    const told: [string, string | null][] = [];
    Object.assign(window, { told });
    new MutationObserver(changes => {
      for (const { addedNodes } of changes)
        for (const node of addedNodes) {
          if (!(node instanceof Element)) continue;
          for (const article of [node, ...node.querySelectorAll('*')].filter(item => item.matches('[data-reply-id]')))
            told.push([
              article.getAttribute('data-reply-id')!,
              article.closest('[role="log"]')!.getAttribute('aria-live')
            ]);
        }
    }).observe(document, { subtree: true, childList: true });
  });
  await page.route('**/api/chat/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/chat', '');
    const json = (value: object, status = 200) => route.fulfill({ status, json: value });
    if (path === '/conversations')
      return json({
        user: 'synthetic-a',
        conversations: Object.keys(server.histories).map((id, i, all) => ({
          id,
          created_at: startedAt(all.length - i)
        }))
      });
    if (path === '/channels')
      return json({ user: 'synthetic-a', available: { input: false, greeting: false, speech: false } });
    const [, id, turns] = /^\/conversations\/(\w+)(\/turns)?$/.exec(path) ?? [];
    const history = id && server.histories[id];
    if (!history) return json({ error: 'unavailable' }, 404);
    if (!turns) return json({ error: 'unavailable' }, 404);
    server.reads.push(`${id}${url.search}`);
    const before = Number(url.searchParams.get('before'));
    const read = (): History => {
      const found = (server.histories[id] ?? []).filter(({ cursor }) =>
        before ? cursor < before : cursor > Number(url.searchParams.get('after'))
      );
      const replies = before ? found.slice(-100) : found;
      return {
        ...{ replies, pending: [], revision: 1, dataVersion: server.dataVersion, more: false },
        cursor: replies.at(-1)?.cursor ?? Number(url.searchParams.get('after')),
        ...(found.length > replies.length ? { earlier: replies[0]!.cursor } : {})
      };
    };
    if (before && before < 2147483647 && server.earlier) {
      const { status, json: body } = await server.earlier(read);
      return json(body, status);
    }
    return json(read());
  });
  return server;
}
const log = (page: Page) => page.getByRole('log');
const earlier = (page: Page) => log(page).getByRole('button', { name: '显示更早的消息' });
const shown = (page: Page) =>
  log(page)
    .locator('article')
    .evaluateAll(articles => articles.map(article => Number(article.getAttribute('data-reply-id')!.slice(1))));
const from = (first: number, last: number) => Array.from({ length: last - first + 1 }, (_, i) => first + i);
const changed = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('mock-change')));
const top = async (page: Page, n: number) => (await log(page).locator(`[data-reply-id="r${n}"]`).boundingBox())!.y;

test('001.9 · 长会话一次就读到最新的 100 条，往前翻时位置不动，翻到头为止，切走再回来也快', async ({ page }) => {
  const server = await mock(page, 250);
  await page.goto('/chat/long');
  await expect(log(page).getByText('第 250 句', { exact: true })).toBeInViewport();
  expect(await shown(page)).toEqual(from(151, 250));
  expect(server.reads).toEqual(['long?before=2147483647']);

  await earlier(page).focus();
  const place = await top(page, 151);
  await page.keyboard.press('Enter');
  await expect.poll(() => shown(page)).toEqual(from(51, 250));
  expect(Math.abs((await top(page, 151)) - place)).toBeLessThan(2);
  await expect(page.getByRole('button', { name: '回到底部' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '已显示更早的消息，共 100 条。' })).toHaveCount(1);
  await expect(earlier(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => shown(page)).toEqual(from(1, 250));
  await expect(earlier(page)).toHaveCount(0);
  await expect(log(page)).toBeFocused();
  expect(server.reads.filter(read => read.includes('before'))).toEqual([
    'long?before=2147483647',
    'long?before=151',
    'long?before=51'
  ]);

  // What comes now goes below, and is told as new.
  server.histories['long']!.push(said(251));
  await changed(page);
  await page.getByRole('button', { name: '查看新消息' }).click();
  await expect(log(page).getByText('第 251 句', { exact: true })).toBeInViewport();

  const list = page.getByRole('navigation', { name: '会话列表' });
  await list.getByRole('button', { name: started(1) }).click();
  await expect.poll(() => shown(page)).toEqual([1]);
  server.reads.length = 0;
  await list.getByRole('button', { name: started(2) }).click();
  await expect(log(page).getByText('第 251 句', { exact: true })).toBeInViewport();
  expect(await shown(page)).toEqual(from(152, 251));
  expect(server.reads).toEqual(['long?before=2147483647']);
});

test('114.4 · 往前翻出更早的一条不保存的事，告知移到那一条下面，仍只有一处', async ({ page }) => {
  const server = await mock(page, 150);
  for (const n of [40, 90, 120]) server.histories['long']![n - 1]!.unsaved = true;
  await page.goto('/chat/long');
  const notice = log(page).locator('article', { hasText: '这类信息不会被保存' });
  await expect(notice).toHaveCount(1);
  await expect(notice).toHaveAttribute('data-reply-id', 'r90');
  await earlier(page).click();
  await expect(notice).toHaveAttribute('data-reply-id', 'r40');
  await expect(notice).toHaveCount(1);
});

test('001.9 · 没读到更早的就说一声，能再试；读到一半时删过内容，删掉的不会留下', async ({ page }) => {
  const server = await mock(page, 250);
  server.earlier = async () => ({ status: 503, json: { error: 'unavailable' } });
  await page.goto('/chat/long');
  await earlier(page).click();
  await expect(toast(page, '没有读到更早的消息')).toBeVisible();
  expect(await shown(page)).toEqual(from(151, 250));

  const asked = Promise.withResolvers<void>();
  const late = Promise.withResolvers<void>();
  server.earlier = async read => {
    const old = read();
    asked.resolve();
    await late.promise;
    return { json: old };
  };
  await earlier(page).click();
  await asked.promise;
  await expect(log(page).getByRole('button', { name: '正在读取更早的消息…' })).toBeVisible();
  const gone = [100, 200];
  server.histories['long'] = upTo(250).filter(({ cursor }) => !gone.includes(cursor));
  server.dataVersion++;
  late.resolve();
  await expect.poll(() => shown(page)).toEqual(from(150, 250).filter(n => !gone.includes(n)));
  server.earlier = undefined;
  await earlier(page).click();
  await expect.poll(() => shown(page)).toEqual(from(49, 250).filter(n => !gone.includes(n)));
});

test('001.9 · 读屏只念新说的话，打开会话、往前翻和别处删了会话时不把旧消息念一遍', async ({ page }) => {
  const server = await mock(page, 150);
  const told = () => page.evaluate(() => (window as unknown as { told: [string, string][] }).told.splice(0));
  const silent = (first: number, last: number) => from(first, last).map(n => [`r${n}`, 'off']);
  await page.goto('/chat/long');
  await expect.poll(async () => (await shown(page)).length).toBe(100);
  expect(await told()).toEqual(silent(51, 150));
  await expect(log(page)).toHaveAttribute('aria-live', 'polite');
  await earlier(page).click();
  await expect.poll(async () => (await shown(page)).length).toBe(150);
  expect(await told()).toEqual(silent(1, 50));
  await expect(log(page)).toHaveAttribute('aria-live', 'polite');
  server.histories['long']!.push(said(151));
  await changed(page);
  await expect(log(page).getByText('第 151 句', { exact: true })).toHaveCount(1);
  expect(await told()).toEqual([['r151', 'polite']]);

  // Another window removes the other conversation, so this one is read again.
  await page.evaluate(() => {
    const bus = new BroadcastChannel('momo-account');
    bus.postMessage({ type: 'conversation', tab: 'other' });
    bus.close();
  });
  await expect.poll(async () => (await shown(page)).length).toBe(100);
  expect(await told()).toEqual(silent(52, 151));

  // In an empty conversation the first answer is new.
  server.histories['empty'] = [];
  await page.goto('/chat/empty');
  await expect(log(page)).toHaveAttribute('aria-live', 'polite');
  server.histories['empty'].push(said(1));
  await changed(page);
  await expect(log(page).getByText('第 1 句', { exact: true })).toBeVisible();
  expect(await told()).toEqual([['r1', 'polite']]);
});

test('001.9 · 往前翻的时候来了新回复，读屏照样念', async ({ page }) => {
  const server = await mock(page, 250);
  const told = () => page.evaluate(() => (window as unknown as { told: [string, string][] }).told.splice(0));
  const below = page.locator('.message-area > [role="status"]');
  const answer = async (n: number) => {
    server.histories['long']!.push(said(n));
    await changed(page);
    await expect(log(page).getByText(`第 ${n} 句`, { exact: true })).toHaveCount(1);
  };
  await page.goto('/chat/long');
  await expect(log(page)).toHaveAttribute('aria-live', 'polite');
  await told();

  // While the older ones are still on their way, the log goes on telling.
  const late = Promise.withResolvers<void>();
  server.earlier = async read => {
    const old = read();
    await late.promise;
    return { json: old };
  };
  await earlier(page).click();
  await expect(below).toHaveText('正在读取更早的消息…');
  await answer(251);
  expect(await told()).toEqual([['r251', 'polite']]);
  await expect(below).toHaveText('正在读取更早的消息…');

  // Just after they went in the log is quiet, so the line below tells it, and only what is new.
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1000);
  late.resolve();
  await expect.poll(async () => (await shown(page)).length).toBe(201);
  await expect(below).toHaveText('已显示更早的消息，共 100 条。');
  await answer(252);
  const news = await told();
  expect(news.slice(0, -1)).toEqual(from(51, 150).map(n => [`r${n}`, 'off']));
  expect(news.at(-1)).toEqual(['r252', 'off']);
  await expect(below).toHaveText('第 252 句 第 252 句的回复，');
  await page.clock.runFor(1000);
  await expect(log(page)).toHaveAttribute('aria-live', 'polite');
  await page.clock.runFor(5000);
  await expect(below).toBeEmpty();

  // Forgotten a moment later: it does not stay in that line either.
  server.earlier = undefined;
  await earlier(page).click();
  await expect.poll(async () => (await shown(page)).length).toBe(252);
  await answer(253);
  await expect(below).toContainText('第 253 句');
  server.histories['long']!.pop();
  server.dataVersion++;
  await changed(page);
  await expect(log(page).getByText('第 252 句', { exact: true })).toBeInViewport();
  await expect(below).toBeEmpty();
});
