import { expect, test, type Page } from '@playwright/test';
import { pendingReview } from '@meetmomo/momo-contract';
import { problems } from './overlays.ts';

// MOMO-US-113 in the browser, with a mocked chat API that behaves like the server for candidates: confirming or
// rejecting removes the item from the proposed list, a switch that goes off blocks that kind's undecided items, and
// turning memory off or deleting everything empties the list. Server-side removal is covered by the API integration
// suite (pending-notice.integration.ts); here the page has to follow what the server reports.
test.use({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1280, height: 800 } });

const base = {
  revision: 0,
  conversation_id: 'conversation-1',
  created_at: '2026-12-21T00:00:00.000Z',
  decided_at: null,
  expired: false
};
// Strings that must never show up in the chat area. They only belong in the memory panel.
const secrets = { event: '办摄影展', person: '林悦', trait: '夜班' };
const candidate = (
  id: string,
  kind: 'event' | 'habit' | 'person' | 'trait',
  source_no: number,
  proposal: object,
  extra = {}
) => ({
  ...base,
  id,
  kind,
  state: 'proposed',
  source_no,
  proposal,
  ...extra
});
const initial = () => [
  candidate('event-2', 'event', 12, { title: '第二场办摄影展', date: '2026-12-28' }),
  candidate('event-1', 'event', 4, { title: '办摄影展', date: '2026-12-26' }),
  candidate('habit-1', 'habit', 6, { category: 'fewer_questions', scope: 'everyday_sharing' }),
  candidate(
    'person-1',
    'person',
    8,
    { name: '林悦', relation: 'sibling', aliases: ['我姐'] },
    { subject_id: null, sources: [8] }
  ),
  candidate(
    'trait-1',
    'trait',
    10,
    { category: 'routine', value: '夜班', stability: 'stated_stable' },
    { subject_id: null, sources: [10] }
  ),
  {
    ...candidate('trait-0', 'trait', 2, { category: 'diet', value: '火锅', stability: 'recurring' }),
    state: 'confirmed',
    subject_id: null,
    sources: [2]
  }
];

async function mock(page: Page, options: { hold?: Promise<void>; conversation?: boolean } = {}) {
  const server = {
    enabled: true,
    switches: { reflection: true, events: true, people: true, traits: true },
    candidates: initial(),
    memoryGets: 0,
    requests: [] as string[],
    replies: [] as { client_message_id: string; reply_id: string; input: string; reply: string; kind: string }[],
    pending: [] as any[]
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
      return json({
        user: 'synthetic-a',
        conversations: options.conversation === false ? [] : [{ id: 'c1', created_at: '2026-12-21T00:00:00Z' }]
      });
    if (method === 'GET' && path === '/channels')
      return json({ user: 'synthetic-a', available: { input: false, greeting: false, speech: false } });
    if (method === 'GET' && path === '/memory') {
      server.memoryGets++;
      await options.hold;
      return json({
        enabled: server.enabled,
        version: 1,
        ...server.switches,
        timezone: 'Asia/Shanghai',
        facts: [],
        candidates: server.enabled ? server.candidates : [],
        about: { facts: [], events: [], habits: [], people: [], traits: [] }
      });
    }
    if (method === 'PUT' && path === '/memory') {
      server.enabled = request.postDataJSON().enabled;
      return route.fulfill({ status: 204 });
    }
    if (method === 'PUT' && path === '/memory/features') {
      const body = request.postDataJSON() as Record<string, boolean>;
      const kinds = { reflection: 'habit', events: 'event', people: 'person', traits: 'trait' } as const;
      for (const [name, on] of Object.entries(body)) {
        server.switches[name as keyof typeof kinds] = on;
        if (!on)
          server.candidates = server.candidates.filter(
            c => !(c.kind === kinds[name as keyof typeof kinds] && c.state === 'proposed')
          );
      }
      return route.fulfill({ status: 204 });
    }
    const decision = /^\/candidates\/([^/]+)\/(confirm|reject)$/.exec(path);
    if (method === 'POST' && decision) {
      const [, id, action] = decision;
      server.candidates =
        action === 'reject'
          ? server.candidates.filter(c => c.id !== id)
          : server.candidates.map(c => (c.id === id ? { ...c, state: 'confirmed', revision: c.revision + 1 } : c));
      return json({ id, state: action === 'confirm' ? 'confirmed' : 'rejected', proposal: null, revision: 1 });
    }
    if (method === 'POST' && path === '/deletions/preview')
      return json({
        key: 'all',
        items: [],
        revision: 'a'.repeat(64),
        cutoff: 20,
        turns: [],
        extras: [],
        fragments: [],
        facts: 0,
        files: 0
      });
    if (method === 'POST' && path === '/deletions') {
      server.candidates = [];
      return json({ id: 'receipt-1', proof: 'p'.repeat(32) }, 201);
    }
    if (method === 'GET' && path === '/conversations/c1/turns')
      return json({
        replies: server.replies,
        pending: server.pending,
        cursor: server.replies.length,
        revision: server.replies.length + server.pending.length,
        dataVersion: 1,
        more: false
      });
    if (method === 'POST' && path === '/conversations/c1/turns') {
      const body = request.postDataJSON() as { client_message_id: string; input: string };
      server.replies.push({
        client_message_id: body.client_message_id,
        reply_id: 'r1',
        input: body.input,
        reply: '普通回复不用等记忆提示',
        kind: 'normal'
      });
      return json({ id: body.client_message_id, state: 'committed' }, 202);
    }
    return route.fulfill({ status: 404, json: { error: `unmocked ${method} ${path}` } });
  });
  return server;
}

const notice = (page: Page) => page.getByRole('navigation', { name: '等你确认的记忆' });
const panel = (page: Page) => page.getByRole('complementary', { name: '记忆与数据' }).locator('section.memory-panel');
const heading = (page: Page) => panel(page).locator('#memory-candidates h3').first();

test('113.1 · 聊天页提示只写数量和类别，不含候选内容，不抢输入焦点，记忆请求再慢也不拖住回复', async ({ page }) => {
  const release = Promise.withResolvers<void>();
  const server = await mock(page, { hold: release.promise });
  await page.goto('/chat/c1');
  const message = page.getByRole('textbox', { name: '消息', exact: true });
  await message.fill('草稿不能被打断');
  await message.focus();
  // The memory request is still in flight: the conversation works without it.
  await message.press('Enter');
  await expect(page.getByRole('log').getByText('普通回复不用等记忆提示')).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  await message.fill('接着写下一条');
  await message.focus();
  release.resolve();
  await expect(notice(page)).toBeVisible();
  await expect(notice(page).getByText('有 5 项记忆等你确认')).toBeVisible();
  // Focus and the unsent draft are untouched, and nothing announces itself.
  await expect(message).toBeFocused();
  await expect(message).toHaveValue('接着写下一条');
  await expect(notice(page).locator('[aria-live], [role="alert"], [role="status"], [role="dialog"]')).toHaveCount(0);
  // Counts and categories only, never what a suggestion says.
  const chat = page.locator('.chat-center');
  for (const text of Object.values(secrets)) await expect(chat).not.toContainText(text);
  await expect(notice(page)).toHaveText(/经历 2 项.*交流习惯 1 项.*身边的人 1 项.*生活习惯 1 项/);
  expect(server.memoryGets).toBeGreaterThan(0);
});

test('113.2 · 点击提示直达对应候选，处理后提示消失，数量始终等于记忆页', async ({ page }) => {
  const server = await mock(page);
  await page.goto('/chat/c1');
  await expect(notice(page)).toBeVisible();
  // The page header and the notice agree.
  await expect(heading(page)).toContainText('· 5');
  await notice(page).getByRole('button', { name: '身边的人 1 项' }).click();
  const target = panel(page).locator('#pending-person-1');
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();
  await expect(target).toContainText('林悦');
  await target.getByRole('button', { name: '确认' }).click();
  await expect(notice(page).getByText('有 4 项记忆等你确认')).toBeVisible();
  await expect(notice(page).getByRole('button', { name: /身边的人/ })).toHaveCount(0);
  await expect(heading(page)).toContainText('· 4');
  // The newest event is where the event button leads, and rejecting it moves the notice to the next one.
  await notice(page).getByRole('button', { name: '经历 2 项' }).click();
  await expect(panel(page).locator('#pending-event-2')).toBeFocused();
  await panel(page).locator('#pending-event-2').getByRole('button', { name: '拒绝' }).click();
  await expect(notice(page).getByRole('button', { name: '经历 1 项' })).toBeVisible();
  await notice(page).getByRole('button', { name: '经历 1 项' }).click();
  await expect(panel(page).locator('#pending-event-1')).toBeFocused();
  expect(server.requests.filter(r => r.startsWith('POST /candidates'))).toEqual([
    'POST /candidates/person-1/confirm',
    'POST /candidates/event-2/reject'
  ]);
  const shown = await panel(page).locator('#memory-candidates [data-candidate-state="proposed"]').count();
  expect(shown).toBe(pendingReview(server.candidates).total);
});

test('113.4 · 日子已经过了还没确认的安排不算在数量里，页面写明，只能拒绝', async ({ page }) => {
  const server = await mock(page);
  server.candidates.push(
    candidate('event-0', 'event', 1, { title: '参加读书会', date: '2026-12-20' }, { expired: true })
  );
  await page.goto('/chat/c1');
  await expect(notice(page)).toHaveAttribute('data-total', '5');
  await notice(page).getByRole('button', { name: '经历 2 项' }).click();
  const missed = panel(page).locator('#memory-candidates [data-candidate-state="missed"]');
  await expect(missed).toContainText('2026-12-20 · 参加读书会');
  await expect(missed).toContainText('日子已经过了，没有确认过');
  await expect(missed.getByRole('button')).toHaveText(['拒绝']);
  await missed.getByRole('button', { name: '拒绝' }).click();
  await expect(missed).toHaveCount(0);
  await expect(notice(page)).toHaveAttribute('data-total', '5');
});

test('113.3 · 四类候选数量分开，处理一类不影响其他类，全部处理完后不再提示', async ({ page }) => {
  const server = await mock(page);
  await page.goto('/chat/c1');
  const counts = async () => ({
    event: await notice(page).locator('[data-kind="event"]').count(),
    habit: await notice(page).locator('[data-kind="habit"]').count(),
    person: await notice(page).locator('[data-kind="person"]').count(),
    trait: await notice(page).locator('[data-kind="trait"]').count()
  });
  await expect(notice(page)).toHaveAttribute('data-total', '5');
  expect(await counts()).toEqual({ event: 1, habit: 1, person: 1, trait: 1 });
  const steps = [
    ['habit', '交流习惯 1 项', 'habit-1', '拒绝', '4'],
    ['trait', '生活习惯 1 项', 'trait-1', '确认', '3'],
    ['event', '经历 2 项', 'event-2', '确认', '2'],
    ['event', '经历 1 项', 'event-1', '拒绝', '1'],
    ['person', '身边的人 1 项', 'person-1', '确认', '0']
  ] as const;
  for (const [, label, id, action, total] of steps) {
    await notice(page).getByRole('button', { name: label }).click();
    const item = panel(page).locator(`#pending-${id}`);
    await expect(item).toBeFocused();
    await item.getByRole('button', { name: action }).click();
    if (total === '0') await expect(notice(page)).toHaveCount(0);
    else {
      await expect(notice(page)).toHaveAttribute('data-total', total);
      // Other categories keep what they had.
      const left = pendingReview(server.candidates).kinds;
      for (const other of ['event', 'habit', 'person', 'trait'] as const)
        await expect(notice(page).locator(`[data-kind="${other}"]`)).toHaveCount(left[other].count > 0 ? 1 : 0);
    }
  }
  await expect(panel(page).getByText('暂时没有待确认的变化。')).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
});

test('113.4 · 忽略提示，刷新或隔天重新打开仍在原处，不弹出、不自动展开、不倒计时催促', async ({ page }) => {
  const dialogs: string[] = [];
  page.on('dialog', dialog => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  await mock(page);
  await page.clock.install({ time: new Date('2026-12-21T09:00:00+08:00') });
  await page.goto('/chat/c1');
  await expect(notice(page)).toBeVisible();
  const before = await notice(page).textContent();
  // A day later and a fresh page: the same quiet line, nothing new on top of it.
  await page.clock.fastForward('24:00:00');
  await expect(notice(page)).toHaveText(before);
  await page.reload();
  await expect(notice(page)).toBeVisible();
  await expect(notice(page)).toHaveText(before);
  await expect(page.locator('.pending-notice')).toHaveCount(1);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(problems(page)).toHaveCount(0);
  // Nothing was opened or focused on the user's behalf, and the unconfirmed items are still undecided.
  await expect(page.locator('#pending-event-1')).not.toBeFocused();
  expect(dialogs).toEqual([]);
  expect(
    await page.evaluate(() => document.querySelector('.pending-notice')?.getAttribute('aria-live') ?? null)
  ).toBeNull();
});

test('113.5 · 关闭对应开关、关闭记忆或删除全部数据后，提示随候选一起消失，刷新后也不再显示', async ({ page }) => {
  const server = await mock(page);
  await page.goto('/chat/c1');
  await expect(notice(page)).toHaveAttribute('data-total', '5');
  // One category off: only its items and its count go.
  await panel(page).getByLabel('对话后整理有日期的安排（试验）').click();
  await expect(notice(page)).toHaveAttribute('data-total', '3');
  await expect(notice(page).locator('[data-kind="event"]')).toHaveCount(0);
  await expect(notice(page).locator('[data-kind="person"]')).toHaveCount(1);
  await panel(page).getByLabel('记住我提到的家人、朋友和同事（试验）').click();
  await panel(page).getByLabel('慢慢了解我的作息和生活习惯（试验）').click();
  await expect(notice(page)).toHaveAttribute('data-total', '1');
  await panel(page).getByLabel('学习我确认过的交流习惯').click();
  await expect(notice(page)).toHaveCount(0);
  await page.reload();
  await expect(panel(page).getByLabel('允许长期记忆')).toBeChecked();
  await expect(notice(page)).toHaveCount(0);
  // Memory off and back on with fresh candidates: off hides the notice at once.
  server.candidates = initial();
  Object.assign(server.switches, { reflection: true, events: true, people: true, traits: true });
  await page.reload();
  await expect(notice(page)).toHaveAttribute('data-total', '5');
  await panel(page).getByLabel('允许长期记忆').click();
  await expect(notice(page)).toHaveCount(0);
  await page.reload();
  await expect(notice(page)).toHaveCount(0);
  // Delete everything.
  server.enabled = true;
  server.candidates = initial();
  await page.reload();
  await expect(notice(page)).toHaveAttribute('data-total', '5');
  await panel(page).getByRole('button', { name: '删除全部数据' }).click();
  await panel(page).getByRole('button', { name: '确认删除' }).click();
  await expect(notice(page)).toHaveCount(0);
  expect(server.requests).toContain('POST /deletions');
});

test('113.2 · 窄屏点击提示会打开记忆面板并直达候选', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await mock(page);
  await page.goto('/chat/c1');
  await expect(notice(page)).toBeVisible();
  // One quiet line that may wrap, never a share of the conversation's height.
  expect((await notice(page).boundingBox())!.height).toBeLessThan(100);
  const inspector = page.getByRole('complementary', { name: '记忆与数据' });
  await expect(inspector).not.toBeVisible();
  await notice(page).getByRole('button', { name: '生活习惯 1 项' }).click();
  await expect(inspector).toBeVisible();
  const target = inspector.locator('#pending-trait-1');
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();
});

test('113.2 · 提示只占一行，不挤占对话区', async ({ page }) => {
  await mock(page);
  await page.goto('/chat/c1');
  await expect(notice(page)).toBeVisible();
  expect((await notice(page).boundingBox())!.height).toBeLessThan(60);
});

test('113.1 · 手机上面板关着时一分钟最多读两次列表，提示照样出现，打开面板马上读一次', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.clock.install({ time: new Date('2026-12-21T09:00:00+08:00') });
  const server = await mock(page);
  server.candidates = [];
  await page.goto('/chat/c1');
  // The closed panel has no role to find it by.
  await expect(page.locator('section.memory-panel').getByText('暂时没有待确认的变化。')).toBeAttached();
  // From here on only the test moves the time, however slow the machine is.
  await page.clock.pauseAt(new Date('2026-12-21T09:30:00+08:00'));
  await expect.poll(() => server.memoryGets).toBeGreaterThan(1);
  const start = server.memoryGets;
  await page.clock.runFor(60_000);
  expect(server.memoryGets - start).toBeLessThanOrEqual(2);
  // Something to confirm turned up since.
  server.candidates = initial();
  await page.clock.runFor(40_000);
  await expect(notice(page).getByText('有 5 项记忆等你确认')).toBeVisible();
  const closed = server.memoryGets;
  expect(closed - start).toBeLessThanOrEqual(3);

  await notice(page).getByRole('button', { name: '生活习惯 1 项' }).click();
  await expect.poll(() => server.memoryGets).toBe(closed + 1);
  // Open, it follows what happens as before.
  await page.clock.runFor(9_000);
  await expect.poll(() => server.memoryGets).toBe(closed + 4);
});

test('113.1 · 标签页在后台时也少读，回到前台马上读一次', async ({ page }) => {
  await page.clock.install();
  const server = await mock(page);
  await page.goto('/chat/c1');
  await expect(notice(page)).toBeVisible();
  const look = (hidden: boolean) =>
    page.evaluate(hidden => {
      Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await look(true);
  const away = server.memoryGets;
  await page.clock.runFor(30_000);
  expect(server.memoryGets - away).toBeLessThanOrEqual(1);
  server.candidates = server.candidates.filter(c => c.kind !== 'event');
  await look(false);
  await expect(notice(page).getByText('有 3 项记忆等你确认')).toBeVisible();
});
