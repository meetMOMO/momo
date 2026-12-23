import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { forbidden } from './forbidden';
import { mockServer } from './mock';

// MOMO-US-401 AC4, AC5 and MOMO-US-408 AC7 against the built server page.
const dist = new URL('../dist-server/', import.meta.url);

// Everything a person can read or have read to them: text, the title and the labels on controls.
async function clean(page: Page, step: string) {
  const shown = await page.evaluate(() => {
    for (const details of document.querySelectorAll('details')) details.open = true;
    const labels = [...document.querySelectorAll('*')].flatMap(element =>
      ['aria-label', 'title', 'placeholder', 'alt'].flatMap(name => element.getAttribute(name) ?? [])
    );
    return [document.title, document.body.innerText, ...labels].join('\n');
  });
  expect(
    shown
      .match(forbidden)
      ?.input?.split('\n')
      .filter(line => forbidden.test(line)),
    step
  ).toBeUndefined();
}
// Every voice control there could be. Text input does not depend on any of them.
async function noVoice(page: Page) {
  await expect(page.getByRole('button', { name: /^(录音|连续对话|Record|Continuous conversation)$/ })).toHaveCount(0);
  await expect(page.getByText(/只听我的声音|Only listen to my voice/)).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /朗读|aloud/ })).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: /朗读音色|Reading voice/ })).toHaveCount(0);
  await expect(page.locator('.voice-buttons, .voice-input, .voice-notice, .speaker-panel')).toHaveCount(0);
}

test('AC4 · dist-server holds the chat page and its icon, and none of the developer pages', () => {
  const files = readdirSync(dist, { recursive: true, encoding: 'utf8' });
  expect(files).toContain('momo.svg');
  expect(files.filter(file => /review|probe|_headers|labels/.test(file))).toEqual([]);
  expect(existsSync(new URL('review', dist))).toBe(false);
  const code = files
    .filter(file => /\.(js|html)$/.test(file))
    .map(file => readFileSync(new URL(file, dist), 'utf8'))
    .join('\n');
  // The dashboard, the labelling redirect, the developer header and the test accounts are not shipped.
  for (const text of ['Cloudflare Pages', '/review/', '开发环境', 'probe.json', 'synthetic-a'])
    expect(code, text).not.toContain(text);
  expect(code).toContain('<title>Momo</title>');
});

test('AC4 · the home page is the chat and every other address is not found, without calling the API', async ({
  page
}) => {
  const state = await mockServer(page);
  await page.goto('/');
  await expect(page.locator('.login-panel')).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  for (const path of ['/c', '/c/00000000-0000-4000-8000-000000000001']) {
    await page.goto(path);
    await expect(page.locator('.login-panel')).toBeVisible();
  }
  const before = state.requests.length;
  const closed = [
    '/chat',
    '/chat/abc',
    '/local',
    '/local/abc',
    '/local/review',
    '/review/labels.html',
    '/review/labels.js',
    '/review/cards/v05-a.json',
    '/cloudflare',
    '/cloudflare/verify',
    '/probe.json',
    '/_headers'
  ];
  for (const path of closed) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: '找不到这个页面' }), path).toBeVisible();
  }
  expect(state.requests.length).toBe(before);
  await clean(page, 'not found');
  await page.getByRole('link', { name: '回到首页' }).click();
  await expect(page.locator('.login-panel')).toBeVisible();
});

for (const language of ['zh-CN', 'en'] as const) {
  const zh = language === 'zh-CN';
  const text = (chinese: string, english: string) => (zh ? chinese : english);

  test.describe(language, () => {
    test.use({ locale: zh ? 'zh-CN' : 'en-US' });

    test('AC4 AC5 · from login to deletion, the wording fits a server and there is no voice control', async ({
      page
    }) => {
      const state = await mockServer(page);
      await page.goto('/');
      const form = page.locator('.login-panel');
      await expect(form).toContainText(text('Momo 的服务器', 'Momo’s server'));
      await expect(form).toContainText(text('外部模型服务', 'external model service'));
      // Only login: no registration form, no toggle, no test account and no model picker.
      await expect(form.getByRole('button')).toHaveText([
        text('登录', 'Log in'),
        text('忘了口令？', 'Forgot your password?')
      ]);
      await expect(form.getByRole('link')).toHaveCount(0);
      await expect(form.locator('.model-picker')).toHaveCount(0);
      await form.getByRole('button', { name: text('忘了口令？', 'Forgot your password?') }).click();
      await expect(form).toContainText(text('开账号的人', 'who opened your account'));
      await clean(page, 'login');
      await form.getByLabel(text('账号', 'Account'), { exact: true }).fill('xiaoyu');
      await form.getByLabel(text('口令', 'Password'), { exact: true }).fill('sample-password');
      await form.getByRole('button', { name: text('登录', 'Log in'), exact: true }).click();

      // First-run explanation.
      await expect(page.locator('.onboarding')).toContainText(text('Momo 服务器的数据库', 'database on Momo’s server'));
      expect(state.logins).toMatchObject([{ user: 'xiaoyu', register: false }]);
      await noVoice(page);
      await clean(page, 'onboarding');

      // An empty conversation.
      await page.getByRole('button', { name: text('跳过，直接聊天', 'Skip and start chatting') }).click();
      await page.waitForURL(/\/c\/.+/);
      const box = page.getByLabel(text('消息', 'Message'), { exact: true });
      const send = page.getByRole('button', { name: text('发送', 'Send'), exact: true });
      await expect(page.getByRole('log')).toContainText(text('今天想聊点什么', 'What would you like to talk about'));
      await expect(page.locator('.model-picker, .sidebar-annotation')).toHaveCount(0);
      await noVoice(page);
      await clean(page, 'empty conversation');

      // Typing and sending, with no model status to wait for.
      await box.fill('今天路过一片银杏林。');
      await expect(send).toBeEnabled();
      await send.click();
      await expect(page.locator('[data-reply-kind="normal"]')).toContainText('我在听。');
      await expect(box).toHaveValue('');
      expect(Object.keys(state.turns[0]!).sort()).toEqual(['client_message_id', 'input']);
      await clean(page, 'reply');

      // Agent settings.
      await page.getByRole('button', { name: text('智能体设置', 'Agent settings'), exact: true }).click();
      const agent = page.getByRole('dialog', { name: text('智能体设置', 'Agent settings') });
      await expect(agent).toBeVisible();
      await noVoice(page);
      await clean(page, 'agent settings');
      await agent.getByRole('button', { name: text('关闭设置', 'Close settings') }).click();

      // Memory panel, with a recorded fact and a deletion preview.
      state.memory = true;
      const memory = page.getByRole('region', { name: text('记忆与数据', 'Memory & data'), exact: true });
      await memory.getByRole('button', { name: text('刷新记忆', 'Refresh memory') }).click();
      await expect(memory).toContainText('杭州');
      await clean(page, 'memory');

      // Complaints.
      await page.getByRole('button', { name: text('投诉与退出', 'Complaints & exit') }).click();
      const complaints = page.getByRole('dialog', { name: text('投诉、申诉与退出', 'Complaints, appeals and exit') });
      await expect(complaints).toContainText(text('现在还没有人专门处理', 'Nobody is on duty'));
      await clean(page, 'complaints');
      await complaints
        .getByRole('button', { name: text('关闭', 'Close'), exact: true })
        .last()
        .click();

      // Password.
      await page.getByRole('button', { name: text('修改口令', 'Change password'), exact: true }).click();
      const password = page.getByRole('dialog', { name: text('修改口令', 'Change password') });
      await expect(password).toBeVisible();
      await clean(page, 'password');
      await password
        .getByRole('button', { name: text('取消', 'Cancel') })
        .last()
        .click();

      // Phrase guide, every section opened.
      await page.getByRole('button', { name: text('说法指南', 'Phrase guide'), exact: true }).click();
      const guide = page.getByRole('region', { name: text('说法指南', 'Phrase guide') });
      await expect(guide).toContainText(text('身边的人', 'People'));
      await clean(page, 'phrase guide');
      for (const need of ['personal', 'intentModel'])
        await expect(guide.locator(`[data-need="${need}"]`)).toHaveCount(0);
      await guide.getByRole('button', { name: text('关闭说法指南', 'Close phrase guide') }).click();

      // Deleting everything says what an outside service keeps.
      state.retained = ['aliyun'];
      await memory.getByRole('button', { name: text('删除全部数据', 'Delete all data') }).click();
      await clean(page, 'deletion preview');
      await memory.getByRole('button', { name: text('确认删除', 'Confirm deletion') }).click();
      const progress = page.getByRole('region', { name: text('删除进度', 'Deletion progress') });
      await expect(progress).toContainText(text('Momo 里存的数据已删除', 'The data Momo stored has been deleted'));
      await expect(progress).toContainText(text('阿里云百炼', 'Alibaba Cloud Model Studio'));
      await expect(progress).toContainText(text('对方仍保留', 'Still kept there'));
      await expect(progress).not.toContainText(text('删除已完成', 'Deletion complete'));
      await clean(page, 'deletion progress');

      expect(state.requests.filter(request => /\/model|\/api\/(chat|probe)/.test(request))).toEqual([]);
      expect(state.unexpected).toEqual([]);
    });
  });
}

test('AC5 · voice controls follow what the server reports, without a reload; voiceprint never appears', async ({
  page
}) => {
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done' });
  state.conversations.push({ id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' });
  await page.goto('/');
  const box = page.getByLabel('消息', { exact: true });
  await box.fill('打字照常');
  await expect(page.getByRole('button', { name: '发送', exact: true })).toBeEnabled();
  await noVoice(page);
  await page.getByRole('button', { name: '智能体设置', exact: true }).click();
  const agent = page.getByRole('dialog', { name: '智能体设置' });
  await expect(agent).toBeVisible();
  await noVoice(page);

  state.available = { greeting: false, speech: true, input: true, speaker: 'campplus' };
  await expect(agent.getByRole('checkbox', { name: '自动朗读新回复' })).toBeVisible();
  await expect(agent.getByRole('combobox', { name: '朗读音色' })).toBeVisible();
  await clean(page, 'agent settings with voice');
  await agent.getByRole('button', { name: '关闭设置' }).click();
  for (const name of ['录音', '连续对话']) await expect(page.getByRole('button', { name, exact: true })).toBeEnabled();
  // The transcript goes to the outside model service, and the page says so.
  await expect(page.locator('.voice-notice')).toHaveText(
    '录音只在 Momo 服务器上转写。转写文字自动发给外部模型服务，可能收录旁人的话。'
  );
  // Recordings that leave Momo's servers are announced before anyone speaks (D-23).
  state.available = { ...state.available, inputReceiver: 'aliyun' };
  await expect(page.locator('.voice-notice')).toHaveText(
    '录音会发给阿里云百炼转成文字，Momo 不保存录音。转写文字自动发给外部模型服务，可能收录旁人的话。'
  );
  await expect(page.getByText('只听我的声音')).toHaveCount(0);
  await expect(page.locator('.speaker-panel, .channel-panel')).toHaveCount(0);
  await clean(page, 'voice');

  state.available = { greeting: false, speech: false, input: false };
  await expect(page.getByRole('button', { name: '录音', exact: true })).toHaveCount(0);
  await noVoice(page);
  await expect(box).toHaveValue('打字照常');
  expect(state.unexpected).toEqual([]);
});

test('AC5 · a refused send keeps the text and does not ask the user to check a model', async ({ page }) => {
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done' });
  state.conversations.push({ id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' });
  await page.route('**/api/local/conversations/*/turns', route =>
    route.request().method() === 'POST' ? route.fulfill({ status: 409, json: {} }) : route.fallback()
  );
  await page.goto('/');
  const box = page.getByLabel('消息', { exact: true });
  await box.fill('今天路过一片银杏林。');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('消息没发出去，请再发一次。');
  await expect(box).toHaveValue('今天路过一片银杏林。');
});

test('AC4 · the screens fit a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const state = await mockServer(page);
  await page.goto('/nowhere');
  await expect(page.getByRole('link', { name: '回到首页' })).toBeVisible();
  Object.assign(state, { signedIn: true, onboarding: 'done' });
  state.conversations.push({ id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' });
  await page.goto('/');
  // Without the labelling link the menu button stays at the right edge.
  const toggle = await page.getByRole('button', { name: '会话与设置' }).boundingBox();
  expect(toggle!.x + toggle!.width).toBeGreaterThan(300);
  expect(await page.locator('html').evaluate(element => element.scrollWidth)).toBe(360);

  // Everything the wide layout keeps in the sidebar is in the menu, closed until it is asked for.
  const start = page.getByRole('button', { name: '新建会话' });
  const language = page.getByLabel('界面语言');
  await expect(start).toBeHidden();
  await expect(language).toBeHidden();
  await page.getByRole('button', { name: '会话与设置' }).click();
  await expect(start).toContainText('新建会话');
  for (const control of [start, language, page.getByRole('button', { name: /^退出 / })]) {
    await control.scrollIntoViewIfNeeded();
    await expect(control).toBeInViewport();
  }
  expect(await page.locator('html').evaluate(element => element.scrollWidth)).toBe(360);
  await language.selectOption('en');
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeVisible();
  await page.getByRole('button', { name: 'New conversation' }).click();
  await expect(page).toHaveURL(/\/c\/.+/);
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeHidden();
  expect(state.conversations).toHaveLength(2);
});

test('AC5 · a send that may have been lost says what to do, without message numbers', async ({ page }) => {
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done' });
  state.conversations.push({ id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' });
  await page.route('**/api/local/conversations/*/turns', route =>
    route.request().method() === 'POST' ? route.abort('connectionreset') : route.fallback()
  );
  await page.goto('/');
  const box = page.getByLabel('消息', { exact: true });
  await box.fill('今天路过一片银杏林。');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('不确定刚才那条发出去没有。可以再点一次发送，不会发成两条。');
  await expect(box).toHaveValue('今天路过一片银杏林。');
});

test('MOMO-US-406 · before reading aloud is turned on, the page says what goes to which address', async ({ page }) => {
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done' });
  state.conversations.push({ id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' });
  state.available = { greeting: false, speech: true, input: false, speechReceiver: 'https://api.minimax.cn/v1' };
  await page.goto('/');
  await page.getByRole('button', { name: '智能体设置', exact: true }).click();
  const agent = page.getByRole('dialog', { name: '智能体设置' });
  const toggle = agent.getByRole('checkbox', { name: '自动朗读新回复' });
  await expect(toggle).not.toBeChecked();
  await expect(agent).toContainText('新回复的文字会发给 MiniMax（api.minimax.cn）合成声音，里面可能提到你说过的事');
  await expect(agent.getByRole('combobox', { name: '朗读音色' }).locator('option')).toHaveText(['声音一', '声音二']);
  await clean(page, 'outside voice');
  await toggle.click();
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  // Agreeing repeats the address that was shown. Turning it off needs none.
  expect(state.speechRequests).toEqual([{ enabled: true, receiver: 'https://api.minimax.cn/v1' }, { enabled: false }]);
  expect(state.unexpected).toEqual([]);
});
