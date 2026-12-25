import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { requireStack } from './stack';

requireStack();

// MOMO-US-014 · expired login, password change, rate limit, duplicate registration and the forgotten password.
// Runs against the developer-style local chat (/local) with a real API and database: every test registers its own
// account. Messages are answered by apps/web/browser/fake-model.mjs, so no real model is contacted.
// MOMO_WEB_PORT and MOMO_API_PORT choose the ports.
const headers = { 'X-Momo': 'chat' };
const text = {
  'zh-CN': {
    model: 'qwen3:8b · 本机运行',
    message: '消息',
    send: '发送',
    skip: '跳过，直接聊天',
    existing: '已有账号，去登录',
    first: '首次使用，创建本机账号',
    login: '登录',
    create: '创建本机账号',
    expired: /登录已过期或已在别处结束/,
    recovering: '连接中断，正在恢复…',
    limited: '尝试次数过多，请稍后再试。',
    used: '这个本机账号已被使用，请登录或换一个名字。',
    failed: '无法登录，请检查账号、口令和网络连接。',
    forgot: '忘了口令？',
    forgotTitle: '忘了口令怎么办',
    forgotText: /恢复码也丢了，这个账号就登录不了了/,
    recover: '我有恢复码，设新口令',
    change: '修改口令',
    current: '当前口令',
    next: '新口令（至少 8 位）',
    again: '再输一次新口令',
    wrong: '当前口令不对。',
    mismatch: '两次输入的新口令不一致。',
    changed: '口令已修改，其他窗口的登录已失效。',
    logout: /^退出 /,
    complaints: '投诉与退出',
    complaintsTitle: '投诉、申诉与退出',
    reply: '我在听。'
  },
  en: {
    model: 'qwen3:8b · local',
    message: 'Message',
    send: 'Send',
    skip: 'Skip and start chatting',
    existing: 'I already have an account',
    first: 'First time here? Create an account',
    login: 'Log in',
    create: 'Create local account',
    expired: /Your login has expired or ended elsewhere/,
    recovering: 'Connection interrupted. Reconnecting…',
    limited: 'Too many attempts. Try again later.',
    used: 'That local account is already in use. Log in or choose another name.',
    failed: 'Could not log in. Check your account, password and connection.',
    forgot: 'Forgot your password?',
    forgotTitle: 'If you forgot your password',
    forgotText: /Without the code you cannot log in to this account again/,
    recover: 'I have a recovery code',
    change: 'Change password',
    current: 'Current password',
    next: 'New password (at least 8 characters)',
    again: 'New password again',
    wrong: 'The current password is wrong.',
    mismatch: 'The two new passwords do not match.',
    changed: 'Password changed. Logins in other windows have ended.',
    logout: /^Log out /,
    complaints: 'Complaints & exit',
    complaintsTitle: 'Complaints, appeals and exit',
    reply: '我在听。'
  }
} as const;
type Language = keyof typeof text;

const name = () => `acc-${randomUUID().slice(0, 12)}`;
async function register(page: Page | BrowserContext, user: string, password: string) {
  const request = 'request' in page ? page.request : page;
  const result = await request.post('/api/local/login', {
    headers,
    data: { user, password, register: true, timezone: 'Asia/Shanghai' }
  });
  expect(result.status()).toBe(200);
}
async function erase(page: Page) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const preview = await page.request.post('/api/local/deletions/preview', { headers, data: { key: 'all' } });
    if (preview.status() === 401) return;
    const { revision } = await preview.json();
    const erased = await page.request.post('/api/local/deletions', { headers, data: { key: 'all', revision } });
    if (erased.status() === 201) return;
    await page.waitForTimeout(500);
  }
}
const window = (browser: Browser, baseURL: string | undefined, language: Language) =>
  browser.newContext({
    baseURL,
    locale: language === 'en' ? 'en-US' : 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    viewport: { width: 1440, height: 900 }
  });
// Drops the login cookie as the next message leaves, so the send itself meets the expired login. Left alone, the
// open subscription finds out on its own within a second and the page asks for the login before the click.
async function expireOnSend(page: Page) {
  let expired = false;
  await page.route('**/api/local/conversations/*/turns', async route => {
    if (!expired && route.request().method() === 'POST') {
      expired = true;
      await page.context().clearCookies();
    }
    await route.continue();
  });
}
const box = (page: Page, language: Language) => page.getByLabel(text[language].message, { exact: true });
const sendButton = (page: Page, language: Language) =>
  page.getByRole('button', { name: text[language].send, exact: true });
async function openChat(page: Page, language: Language) {
  await page.goto('/local');
  await expect(page.locator('.chat-center').getByText(text[language].model, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: text[language].skip }).click();
  await page.waitForURL(/\/local\/.+/);
  await expect(box(page, language)).toBeVisible();
}
async function logIn(page: Page, language: Language, user: string, password: string) {
  await expect(page.locator('.login-panel')).toBeVisible();
  const toggle = page.getByRole('button', { name: text[language].existing });
  if (await toggle.isVisible()) await toggle.click();
  await page.locator('input[name="user"]').fill(user);
  await page.locator('input[name="password"]').fill(password);
  // The reply decides what happens next. Navigating away before it arrives would abort the request.
  await Promise.all([
    page.waitForResponse(response => response.url().endsWith('/api/local/login')),
    page.getByRole('button', { name: text[language].login, exact: true }).click()
  ]);
}

for (const language of ['zh-CN', 'en'] as const) {
  test.describe(language, () => {
    test.use({
      locale: language === 'en' ? 'en-US' : 'zh-CN',
      timezoneId: 'Asia/Shanghai',
      viewport: { width: 1440, height: 900 }
    });
    const t = text[language];

    test('014.1 · 登录过期后点发送：提示重新登录，草稿保留，登录后回到原会话，同一条消息只发出一次', async ({
      page
    }) => {
      const user = name();
      const password = randomUUID();
      await register(page, user, password);
      const attempts: { status: number; client: string }[] = [];
      page.on('response', async response => {
        const request = response.request();
        if (request.method() === 'POST' && /\/api\/local\/conversations\/[^/]+\/turns$/.test(request.url()))
          attempts.push({ status: response.status(), client: request.postDataJSON().client_message_id });
      });
      try {
        await openChat(page, language);
        const conversation = page.url();
        const draft = `今天有点累 ${randomUUID().slice(0, 6)}`;
        await box(page, language).fill(draft);
        // The browser drops the cookie when its hour ends, just before the message leaves.
        await expireOnSend(page);
        await sendButton(page, language).click();
        await expect(page.locator('.login-panel')).toBeVisible();
        await expect(page.getByRole('status').filter({ hasText: t.expired })).toBeVisible();
        expect(page.url()).toBe(conversation);
        expect(attempts.map(item => item.status)).toEqual([401]);
        await logIn(page, language, user, password);
        // Back in the same conversation, with the text still in the box and nothing sent yet.
        await expect(box(page, language)).toHaveValue(draft);
        expect(page.url()).toBe(conversation);
        await expect(page.getByRole('log').getByText(draft)).toHaveCount(0);
        await sendButton(page, language).click();
        await expect(page.getByRole('log').getByText(draft)).toHaveCount(1);
        await expect(page.getByRole('log').getByText(t.reply)).toBeVisible();
        await expect(box(page, language)).toHaveValue('');
        // The server holds one turn, and the retry used the number the first attempt carried.
        expect(attempts.map(item => item.status)).toEqual([401, 202]);
        expect(attempts[0].client).toBe(attempts[1].client);
        const history = await (
          await page.request.get(`/api/local/conversations/${conversation.split('/').pop()}/turns?after=0`)
        ).json();
        expect(
          [...history.pending, ...history.replies].filter(turn => turn.client_message_id === attempts[0].client)
        ).toHaveLength(1);
        // Logging out on purpose keeps nothing: the next person at this screen sees no draft.
        await box(page, language).fill('不该留下的草稿');
        await page.getByRole('button', { name: t.logout }).click();
        await expect(page.locator('.login-panel')).toBeVisible();
        await expect(page.getByRole('status').filter({ hasText: t.expired })).toHaveCount(0);
        await logIn(page, language, user, password);
        await expect(page.getByRole('button', { name: t.logout })).toBeVisible();
        await page.locator('.chat-sidebar nav button').first().click();
        await expect(box(page, language)).toHaveValue('');
        await expect(page.getByText('不该留下的草稿')).toHaveCount(0);
      } finally {
        await erase(page);
      }
    });

    test('014.1 · 服务器忙或正在重启时点发送：页面不重来，草稿还在，恢复后同一条消息只发出一次', async ({ page }) => {
      await register(page, name(), randomUUID());
      const attempts: { status: number; client: string }[] = [];
      page.on('response', response => {
        const request = response.request();
        if (request.method() === 'POST' && /\/api\/local\/conversations\/[^/]+\/turns$/.test(request.url()))
          attempts.push({ status: response.status(), client: request.postDataJSON().client_message_id });
      });
      try {
        await openChat(page, language);
        const draft = `今天有点累 ${randomUUID().slice(0, 6)}`;
        await box(page, language).fill(draft);
        const down = /\/api\/local\/conversations(\/|$)/;
        await page.route(down, route => route.fulfill({ status: 503, json: { error: 'unavailable' } }));
        // Another window changed something about the account, so this one reads it again.
        const read = page.waitForResponse(
          response => response.url().endsWith('/api/local/conversations') && response.status() === 503
        );
        await page.evaluate(name => new BroadcastChannel(name).postMessage({ type: 'agent' }), 'momo-local-account');
        await read;
        await sendButton(page, language).click();
        await expect.poll(() => attempts.map(item => item.status)).toEqual([503]);
        await expect(page.getByText(t.recovering)).toBeVisible();
        await expect(page.locator('.login-panel')).toHaveCount(0);
        await expect(box(page, language)).toHaveValue(draft);
        await page.unroute(down);
        await expect(page.getByText(t.recovering)).toHaveCount(0, { timeout: 15000 });
        await expect(box(page, language)).toHaveValue(draft);
        await sendButton(page, language).click();
        await expect(page.getByRole('log').getByText(draft)).toHaveCount(1);
        await expect(page.getByRole('log').getByText(t.reply)).toBeVisible();
        await expect(box(page, language)).toHaveValue('');
        expect(attempts.map(item => item.status)).toEqual([503, 202]);
        expect(attempts[0].client).toBe(attempts[1].client);
      } finally {
        await erase(page);
      }
    });

    test('014.1 · 登录过期后换成别的账号登录，看不到上一个账号留在输入框里的内容', async ({
      page,
      context,
      browser,
      baseURL
    }) => {
      const first = name();
      const second = name();
      const password = randomUUID();
      // The second account is created in its own window, so this window keeps the first one's login.
      const other = await window(browser, baseURL, language);
      await register(other, second, password);
      await register(page, first, password);
      try {
        await openChat(page, language);
        const secret = `只属于第一个账号 ${randomUUID().slice(0, 6)}`;
        await box(page, language).fill(secret);
        await expireOnSend(page);
        await sendButton(page, language).click();
        await expect(page.locator('.login-panel')).toBeVisible();
        await logIn(page, language, second, password);
        await expect(page.getByRole('button', { name: t.logout })).toBeVisible();
        await expect(page.getByText(secret)).toHaveCount(0);
        if (await box(page, language).count()) await expect(box(page, language)).not.toHaveValue(secret);
        await erase(page);
      } finally {
        await context.clearCookies();
        const back = await page.request.post('/api/local/login', { headers, data: { user: first, password } });
        if (back.status() === 200) await erase(page);
        await other.close();
      }
    });

    test('014.1 · 登录过期时投诉面板开着：重新登录后面板是关着的，不会带着空白内容重新打开', async ({ page }) => {
      const user = name();
      const password = randomUUID();
      await register(page, user, password);
      try {
        await openChat(page, language);
        await page.getByRole('button', { name: t.complaints }).first().click();
        await expect(page.getByRole('dialog', { name: t.complaintsTitle })).toBeVisible();
        // The cookie goes while the panel is open. The page finds out on its own and asks for the login.
        await page.context().clearCookies();
        await expect(page.locator('.login-panel')).toBeVisible();
        await logIn(page, language, user, password);
        await expect(page.getByRole('button', { name: t.logout })).toBeVisible();
        await expect(page.getByRole('dialog', { name: t.complaintsTitle })).toHaveCount(0);
      } finally {
        await erase(page);
      }
    });

    test('014.2 · 一个窗口修改口令：另一个窗口立即失效并提示重新登录、草稿保留，旧口令不能再用，修改的窗口保持登录', async ({
      page,
      browser,
      baseURL
    }) => {
      const user = name();
      const oldPassword = randomUUID();
      const newPassword = randomUUID();
      await register(page, user, oldPassword);
      const other = await window(browser, baseURL, language);
      const second = await other.newPage();
      try {
        await openChat(page, language);
        const conversation = page.url();
        // The second window is a different login of the same account, watching the same conversation.
        await second.goto('/local');
        await logIn(second, language, user, oldPassword);
        await second.goto(conversation);
        const draft = `另一个窗口的草稿 ${randomUUID().slice(0, 6)}`;
        await box(second, language).fill(draft);

        // A wrong current password is refused and the window stays logged in.
        await page.getByRole('button', { name: t.change }).click();
        const dialog = page.getByRole('dialog', { name: t.change });
        await dialog.getByLabel(t.current).fill(randomUUID());
        await dialog.getByLabel(t.next, { exact: true }).fill(newPassword);
        await dialog.getByLabel(t.again).fill(newPassword);
        await dialog.getByRole('button', { name: t.change, exact: true }).click();
        await expect(dialog.getByRole('alert')).toHaveText(t.wrong);
        await expect(box(second, language)).toHaveValue(draft);
        // Two entries that differ are caught before anything is sent.
        await dialog.getByLabel(t.current).fill(oldPassword);
        await dialog.getByLabel(t.again).fill(randomUUID());
        await dialog.getByRole('button', { name: t.change, exact: true }).click();
        await expect(dialog.getByRole('alert')).toHaveText(t.mismatch);
        await dialog.getByLabel(t.again).fill(newPassword);
        await dialog.getByRole('button', { name: t.change, exact: true }).click();
        await expect(dialog.getByRole('status')).toHaveText(t.changed);

        // The other window loses its login without being touched: the open subscription ends and it asks again.
        await expect(second.locator('.login-panel')).toBeVisible({ timeout: 15_000 });
        await expect(second.getByRole('status').filter({ hasText: t.expired })).toBeVisible();
        expect(second.url()).toBe(conversation);
        // The old password no longer logs in, the new one does, and the draft is still there.
        await logIn(second, language, user, oldPassword);
        await expect(second.getByRole('alert')).toHaveText(t.failed);
        await logIn(second, language, user, newPassword);
        await expect(box(second, language)).toHaveValue(draft);
        expect(second.url()).toBe(conversation);
        // The window that changed it is still logged in.
        await dialog
          .getByRole('button', { name: /取消|Cancel/ })
          .last()
          .click();
        expect((await page.request.get('/api/local/conversations')).status()).toBe(200);
      } finally {
        await erase(page);
        await other.close();
      }
    });

    test('014.2 · 登出的窗口读不到内容；同一账号的另一个登录不受影响', async ({ page, browser, baseURL }) => {
      const user = name();
      const password = randomUUID();
      await register(page, user, password);
      const other = await window(browser, baseURL, language);
      const second = await other.newPage();
      try {
        await openChat(page, language);
        const conversation = page.url();
        await second.goto('/local');
        await logIn(second, language, user, password);
        await second.goto(conversation);
        await expect(box(second, language)).toBeVisible();
        await page.getByRole('button', { name: t.logout }).click();
        await expect(page.locator('.login-panel')).toBeVisible();
        expect((await page.request.get('/api/local/conversations')).status()).toBe(401);
        const id = conversation.split('/local/')[1];
        expect((await page.request.get(`/api/local/conversations/${id}/turns?after=0`)).status()).toBe(401);
        await expect(page.getByRole('log')).toHaveCount(0);
        await page.goto(conversation);
        await expect(page.locator('.login-panel')).toBeVisible();
        await expect(page.getByRole('log')).toHaveCount(0);
        // The other login is a separate session and keeps working.
        expect((await second.request.get('/api/local/conversations')).status()).toBe(200);
        await expect(box(second, language)).toBeVisible();
      } finally {
        await erase(second);
        await other.close();
      }
    });

    test('014.4 · 连续输错口令后限速并提示稍后再试，已有账号与不存在的账号提示相同，其他账号不受影响', async ({
      page
    }) => {
      const user = name();
      const ghost = name();
      const neighbour = name();
      const password = randomUUID();
      await register(page, user, password);
      await register(page, neighbour, password);
      await page.context().clearCookies();
      for (const typed of [user, ghost])
        for (let i = 0; i < 10; i++) {
          const wrong = await page.request.post('/api/local/login', {
            headers,
            data: { user: typed, password: randomUUID() }
          });
          expect(wrong.status()).toBe(401);
        }
      await page.goto('/local');
      const message: string[] = [];
      // The right password is refused while the account is limited. So is a name that never existed.
      for (const [typed, pass] of [
        [user, password],
        [ghost, randomUUID()]
      ]) {
        await logIn(page, language, typed, pass);
        await expect(page.getByRole('alert')).toHaveText(t.limited);
        message.push(await page.getByRole('alert').innerText());
      }
      expect(message[0]).toBe(message[1]);
      expect((await page.request.get('/api/local/conversations')).status()).toBe(401);
      await logIn(page, language, neighbour, password);
      await expect(page.getByRole('button', { name: t.logout })).toBeVisible();
      await erase(page);
    });

    test('014.5 · 账号名已被占用时再注册：提示已被使用，不登录，原账号的口令和内容不变', async ({ page }) => {
      const user = name();
      const password = randomUUID();
      await register(page, user, password);
      const { id } = await (await page.request.post('/api/local/conversations', { headers, data: {} })).json();
      await page.context().clearCookies();
      await page.goto('/local');
      await page.locator('input[name="user"]').fill(user);
      await page.locator('input[name="password"]').fill(randomUUID());
      await page.getByRole('button', { name: t.create, exact: true }).click();
      await expect(page.getByRole('alert')).toHaveText(t.used);
      expect((await page.request.get('/api/local/conversations')).status()).toBe(401);
      await logIn(page, language, user, password);
      await expect(page.getByRole('button', { name: t.logout })).toBeVisible();
      const account = await (await page.request.get('/api/local/conversations')).json();
      expect(account.conversations.map((item: { id: string }) => item.id)).toEqual([id]);
      await erase(page);
    });

    test('014.3 · 忘了口令：说明用恢复码，恢复码也丢了会怎样，看说明时不发出任何请求', async ({ page }) => {
      await page.goto('/local');
      await page.getByRole('button', { name: t.existing }).click();
      const requests: string[] = [];
      page.on('request', request => {
        if (request.method() !== 'GET') requests.push(`${request.method()} ${new URL(request.url()).pathname}`);
      });
      await page.getByRole('button', { name: t.forgot }).click();
      const notice = page.getByRole('region', { name: t.forgotTitle });
      await expect(notice).toBeVisible();
      await expect(notice).toContainText(t.forgotText);
      expect((await notice.locator('p').allInnerTexts()).length).toBe(3);
      // Nothing to submit besides the ordinary login form. The only way on is the recovery code (MOMO-US-509).
      await expect(notice.getByRole('link')).toHaveCount(0);
      await expect(notice.locator('input')).toHaveCount(0);
      await expect(notice.getByRole('button', { name: t.recover })).toBeVisible();
      expect(requests).toEqual([]);
      expect((await page.request.get('/api/local/conversations')).status()).toBe(401);
    });
  });
}
