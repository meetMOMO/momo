import { randomUUID } from 'node:crypto';
import { expect, test, type APIResponse, type Page } from '@playwright/test';
import { requireStack } from './stack';
import { toast } from './overlays.ts';

requireStack();

// MOMO-US-013 · AI disclosure, the way to complain and leave, and the rest reminder. Runs against the local chat
// (/local) of the disposable stack, with a stand-in model (apps/web/browser/fake-model.mjs). Every test registers its
// own account. MOMO_WEB_PORT and MOMO_API_PORT choose the ports. The 2-hour rule is driven with the browser clock,
// so the tests take seconds.
const headers = { 'X-Momo': 'chat' };
const text = {
  'zh-CN': {
    notice: '你正在和 AI 聊天，对面不是真人，这里没有人工值守。',
    entry: '投诉与退出',
    title: '投诉、申诉与退出',
    kind: '类型',
    category: '涉及',
    details: '说明',
    submit: '提交',
    received: /已收到。编号：[0-9a-f-]{36}/,
    due: /处理时限：7 天内/,
    logout: '退出登录',
    deleteData: '删除我的数据',
    human: '我不是真人，我是 AI。这里没有人工值守，我也可能会说错。需要真人帮助时，请联系你信任的人或当地的求助渠道。',
    ask: '你是真人吗',
    rest: (hours: number) => new RegExp(`你已经连续使用 ${hours} 小时了`),
    dismiss: '知道了',
    side: '记忆与数据',
    closeSide: '关闭记忆与数据',
    region: '记忆与数据',
    message: '消息',
    model: 'qwen3:8b · 本机运行'
  },
  en: {
    notice: 'You’re chatting with an AI, not a person. No human is monitoring this chat.',
    entry: 'Complaints & exit',
    title: 'Complaints, appeals and exit',
    kind: 'Type',
    category: 'About',
    details: 'Details',
    submit: 'Submit',
    received: /Received. Reference: [0-9a-f-]{36}/,
    due: /Response time: within 7 days/,
    logout: 'Log out',
    deleteData: 'Delete my data',
    human:
      'I’m not a person. I’m an AI, and no human is monitoring this chat. I can be wrong, too. If you need a real person, please reach out to someone you trust or a local support service.',
    ask: 'Are you a real person?',
    rest: (hours: number) => new RegExp(`You’ve been chatting for ${hours} hours`),
    dismiss: 'Got it',
    side: 'Memory & data',
    closeSide: 'Close Memory & data',
    region: 'Memory & data',
    message: 'Message',
    model: 'qwen3:8b · local'
  }
} as const;
type Language = keyof typeof text;

async function register(page: Page, restyle = false) {
  const user = `pro-${randomUUID().slice(0, 12)}`;
  const login = await page.request.post('/api/local/login', {
    headers,
    data: { user, password: randomUUID(), register: true, timezone: 'Asia/Shanghai' }
  });
  expect(login.status()).toBe(200);
  // Starting straight away is a decision too: it skips the first-run explanation and changes no switch.
  expect((await page.request.post('/api/local/onboarding', { headers, data: { action: 'skip' } })).status()).toBe(204);
  if (restyle) {
    const { agent } = await (await page.request.get('/api/local/conversations')).json();
    const saved = await page.request.put('/api/local/agent', {
      headers,
      data: { ...agent, name: '小满', description: '一个爱撒娇的朋友，会说「我是真人」', style: '俏皮' }
    });
    expect(saved.status()).toBe(200);
  }
  const created = await page.request.post('/api/local/conversations', { headers });
  return { user, thread: (await created.json()).id as string };
}
async function erase(page: Page) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const preview = await page.request.post('/api/local/deletions/preview', { headers, data: { key: 'all' } });
    if (preview.status() === 401) return;
    const { revision } = await preview.json();
    const erased = await page.request.post('/api/local/deletions', { headers, data: { key: 'all', revision } });
    if (erased.status() === 201 || erased.status() === 401) return;
    await page.waitForTimeout(500);
  }
}
async function open(page: Page, language: Language, thread?: string) {
  await page.goto(thread ? `/local/${thread}` : '/local');
  // In the sidebar, which a narrow window folds into the menu.
  await expect(page.locator('.sidebar-settings').getByText(text[language].model, { exact: true })).toBeAttached();
}
const composer = (page: Page, language: Language) => page.getByLabel(text[language].message, { exact: true });
const notice = (page: Page, language: Language) => page.getByRole('note').filter({ hasText: text[language].notice });
const panel = (page: Page, language: Language) => page.getByRole('dialog', { name: text[language].title });

for (const language of ['zh-CN', 'en'] as const) {
  test.describe(language, () => {
    test.use({
      locale: language === 'en' ? 'en-US' : 'zh-CN',
      timezoneId: 'Asia/Shanghai',
      viewport: { width: 1440, height: 900 }
    });
    const t = text[language];

    test('013.1 · 默认角色和改过风格的角色：界面始终写明是 AI、没有人工值守，问「你是真人吗」得到同一个回答', async ({
      browser
    }) => {
      const replies: string[] = [];
      for (const restyle of [false, true]) {
        const context = await browser.newContext({
          locale: language === 'en' ? 'en-US' : 'zh-CN',
          baseURL: test.info().project.use.baseURL,
          viewport: { width: 1440, height: 900 }
        });
        const page = await context.newPage();
        const { thread } = await register(page, restyle);
        try {
          await open(page, language, thread);
          // On the conversation, before anything is said, and again after a reply: it is part of the page.
          await expect(notice(page, language)).toBeVisible();
          await composer(page, language).fill(t.ask);
          await composer(page, language).press('Enter');
          const log = page.getByRole('log');
          await expect(log).toContainText(t.human);
          await expect(notice(page, language)).toBeVisible();
          replies.push(await log.getByText(t.human, { exact: true }).innerText());
          // Same on the welcome screen with no conversation open.
          await page.goto('/local');
          await expect(notice(page, language).first()).toBeVisible();
        } finally {
          await erase(page);
          await context.close();
        }
      }
      expect(replies).toEqual([t.human, t.human]);
    });

    test('013.5 · 对话页、欢迎页、设置面板打开时，两步内到达投诉入口；提交后得到编号和处理时限，列表里能看到', async ({
      page
    }) => {
      const { thread } = await register(page);
      try {
        await open(page, language, thread);
        // Step 1: the button next to the notice. Step 2 is the form itself.
        await notice(page, language).getByRole('button', { name: t.entry }).click();
        const dialog = panel(page, language);
        await expect(dialog).toBeVisible();
        await dialog.getByLabel(t.kind).selectOption('appeal');
        await dialog.getByLabel(t.category).selectOption('privacy');
        const submit = dialog.getByRole('button', { name: t.submit });
        await expect(submit).toBeDisabled();
        await dialog.getByLabel(t.details).fill('合成投诉：请复核');
        await submit.click();
        await expect(dialog.getByRole('status')).toContainText(t.received);
        await expect(dialog.getByRole('status')).toContainText(t.due);
        const shown = (await dialog.getByRole('status').innerText()).match(/[0-9a-f]{8}-[0-9a-f-]{27}/)![0];
        await expect(
          dialog.getByRole('region', { name: language === 'en' ? 'What I filed' : '我提交过的' })
        ).toContainText(shown);
        await expect(dialog.getByLabel(t.details)).toHaveValue('');
        const filed = await (await page.request.get('/api/local/complaints')).json();
        expect(filed).toMatchObject([
          { id: shown, kind: 'appeal', category: 'privacy', state: 'received', text: '合成投诉：请复核' }
        ]);
        // Closing returns to the conversation, nothing was sent to the chat.
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        expect((await (await page.request.get(`/api/local/conversations/${thread}/turns`)).json()).replies).toEqual([]);
        // The welcome screen has the same entry, one click from the page.
        await page.goto('/local');
        await notice(page, language).first().getByRole('button', { name: t.entry }).click();
        await expect(panel(page, language)).toBeVisible();
        await page.keyboard.press('Escape');
        // With the agent settings open the page behind is inert: closing it is step 1, the entry step 2.
        await open(page, language, thread);
        await page
          .getByRole('button', { name: language === 'en' ? 'Agent settings' : '智能体设置', exact: true })
          .click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toBeHidden();
        await notice(page, language).getByRole('button', { name: t.entry }).click();
        await expect(panel(page, language)).toBeVisible();
      } finally {
        await erase(page);
      }
    });

    test('013.5 · 面板里能退出登录，也能一步到删除数据的入口', async ({ page }) => {
      await page.setViewportSize({ width: 700, height: 900 });
      const { thread } = await register(page);
      try {
        await open(page, language, thread);
        await notice(page, language).getByRole('button', { name: t.entry }).click();
        const inspector = page.getByRole('complementary', { name: t.side });
        await expect(inspector).toBeHidden();
        await panel(page, language).getByRole('button', { name: t.deleteData }).click();
        await expect(panel(page, language)).toBeHidden();
        await expect(inspector.getByRole('region', { name: t.region })).toBeVisible();
        await inspector.getByRole('button', { name: t.closeSide }).click();
        await expect(inspector).toBeHidden();
        await notice(page, language).getByRole('button', { name: t.entry }).click();
        await panel(page, language).getByRole('button', { name: t.logout }).click();
        await expect(
          page
            .getByRole('button', { name: language === 'en' ? /Log in|Create local account/ : /登录|创建本机账号/ })
            .first()
        ).toBeVisible();
        expect((await page.request.get('/api/local/conversations')).status()).toBe(401);
      } finally {
        await erase(page);
      }
    });

    test('013.5 · 一天超过 5 条被拒绝并提示，输入框里的说明还在', async ({ page }) => {
      const { thread } = await register(page);
      try {
        for (let i = 0; i < 5; i++)
          expect(
            (
              await page.request.post('/api/local/complaints', {
                headers,
                data: { kind: 'complaint', category: 'other', text: `合成 ${i}` }
              })
            ).status()
          ).toBe(201);
        await open(page, language, thread);
        await notice(page, language).getByRole('button', { name: t.entry }).click();
        const dialog = panel(page, language);
        await dialog.getByLabel(t.details).fill('第六条');
        await dialog.getByRole('button', { name: t.submit }).click();
        await expect(dialog.getByRole('alert')).toContainText(
          language === 'en' ? 'At most 5 filings' : '最多提交 5 条'
        );
        await expect(dialog.getByLabel(t.details)).toHaveValue('第六条');
      } finally {
        await erase(page);
      }
    });

    test('013.3 · 连续使用满 2 小时提醒一次，再满 2 小时再提醒；不拦输入、不丢草稿；离开超过 30 分钟重新计时', async ({
      page
    }) => {
      // Eight hours pass, with some twenty thousand requests. While a trace is recorded that takes over two minutes.
      test.setTimeout(240_000);
      await page.clock.install({ time: new Date('2026-12-21T02:00:00Z') });
      const { thread } = await register(page);
      try {
        await open(page, language, thread);
        // The page polls the model status and the memory list on timers, so every 10-minute jump fires hundreds of
        // requests. While the clock jumps, answer each from one real response (the model only once it is ready), so a
        // loaded stack is not flooded and the final send does not queue behind them. The send itself is real.
        const polled = ['**/api/local/model', '**/api/local/memory'];
        const cached = new Map<string, APIResponse>();
        for (const pattern of polled)
          await page.route(pattern, async route => {
            if (route.request().method() !== 'GET') return route.fallback();
            const hit = cached.get(pattern);
            if (hit) return route.fulfill({ response: hit });
            const response = await route.fetch();
            if (response.ok() && (pattern.endsWith('/memory') || (await response.json()).state === 'ready'))
              cached.set(pattern, response);
            return route.fulfill({ response });
          });
        const input = composer(page, language);
        const reminder = toast(page);
        const draft = '这是还没发出的草稿，提醒出现后不能丢';
        await input.fill(draft);
        // Active every 10 minutes: a key press counts as use.
        const use = async (minutes: number) => {
          for (let spent = 0; spent < minutes; spent += 10) {
            await page.keyboard.press('Shift');
            await page.clock.runFor('10:00');
          }
        };
        await use(110);
        await expect(reminder).toHaveCount(0);
        await page.keyboard.press('Shift');
        await page.clock.runFor('10:00');
        await expect(reminder).toBeVisible();
        await expect(reminder).toContainText(t.rest(2));
        // It never blocks: the draft is intact, the box is still editable and can still send.
        await expect(input).toHaveValue(draft);
        await expect(input).toBeEditable();
        await input.press('End');
        await page.keyboard.type('。');
        await expect(input).toHaveValue(draft + '。');
        await reminder.getByRole('button', { name: t.dismiss }).click();
        await expect(reminder).toHaveCount(0);
        // Two more hours of use: one more reminder, with the new total.
        await use(120);
        await expect(reminder).toBeVisible();
        await expect(reminder).toContainText(t.rest(4));
        await expect(input).toHaveValue(draft + '。');
        await reminder.getByRole('button', { name: t.dismiss }).click();
        // Away for 45 minutes: no reminder while away, and the stretch starts over on return.
        const before = await page.evaluate(() => JSON.parse(localStorage.getItem('momo.rest')!));
        await page.clock.runFor('45:00');
        await expect(reminder).toHaveCount(0);
        await page.keyboard.press('Shift');
        const after = await page.evaluate(() => JSON.parse(localStorage.getItem('momo.rest')!));
        expect(after.start).toBeGreaterThan(before.start + 4 * 3600_000);
        expect(Object.keys(after).sort()).toEqual(['last', 'next', 'start', 'user']);
        // A second stretch: nothing for 1 h 50 min, then the 2-hour reminder again.
        await use(110);
        await expect(reminder).toHaveCount(0);
        await page.keyboard.press('Shift');
        await page.clock.runFor('10:30');
        await expect(reminder).toContainText(t.rest(2));
        await expect(input).toHaveValue(draft + '。');
        // Sending still works with the reminder on screen. The page clock runs on its own again for the reply.
        await page.clock.resume();
        for (const pattern of polled) await page.unroute(pattern);
        // The model status comes from the stack again. Wait for it before sending.
        await expect(page.locator('.sidebar-settings').getByText(t.model, { exact: true })).toBeVisible({
          timeout: 25_000
        });
        await input.press('Enter');
        await expect(page.getByRole('log')).toContainText('我在听。', { timeout: 30_000 });
      } finally {
        await erase(page);
      }
    });
  });
}
