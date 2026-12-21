import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { requireStack } from './stack';

requireStack();

// MOMO-US-112 · first-run explanation of what Momo can remember, and the one reminder after skipping it.
// Runs against the developer-style local chat (/local), where every test registers its own fresh account. Messages
// are screened and answered by whatever model the stack points at. The disposable test stack points it at
// apps/web/browser/fake-model.mjs, so no real model is contacted. MOMO_WEB_PORT and MOMO_API_PORT choose the ports.
const headers = { 'X-Momo': 'chat' };
const text = {
  'zh-CN': {
    region: '记忆与数据',
    side: '记忆与设计',
    memory: '允许长期记忆',
    events: '对话后整理有日期的安排（试验）',
    reflection: '学习我确认过的交流习惯',
    people: '记住我提到的家人、朋友和同事（试验）',
    traits: '慢慢了解我的作息和生活习惯（试验）',
    start: '保存选择并开始聊天',
    skip: '跳过，直接聊天',
    title: '先看看 Momo 能记住什么',
    facets: ['记什么', '存在哪', '怎么关', '怎么删'],
    hint: '你刚才说的内容这次没有被记住',
    hintOpen: '打开「记忆与数据」',
    hintDismiss: '知道了',
    elsewhere: '这份选择已在另一个窗口完成',
    model: 'qwen3:8b · 本机运行',
    newChat: '新建会话',
    forbidden: /问候|朗读/
  },
  en: {
    region: 'Memory & data',
    side: 'Memory and design',
    memory: 'Allow long-term memory',
    events: 'Suggest dated plans after conversations (trial)',
    reflection: 'Learn conversation habits I confirm',
    people: 'Remember family, friends and colleagues I mention (trial)',
    traits: 'Get to know my routine and lifestyle over time (trial)',
    start: 'Save my choices and start chatting',
    skip: 'Skip and start chatting',
    title: 'See what Momo can remember first',
    facets: ['What is kept', 'Where', 'Turn off', 'Delete'],
    hint: 'What you just said was not remembered',
    hintOpen: 'Open Memory & data',
    hintDismiss: 'Got it',
    elsewhere: 'This was already decided in another window',
    model: 'qwen3:8b · local',
    newChat: 'New conversation',
    forbidden: /greeting|read.?aloud|speech/i
  }
} as const;
type Language = keyof typeof text;
const items = ['memory', 'events', 'reflection', 'people', 'traits'] as const;

async function register(page: Page) {
  const user = `onb-${randomUUID().slice(0, 12)}`;
  const result = await page.request.post('/api/local/login', {
    headers,
    data: { user, password: randomUUID(), register: true, timezone: 'Asia/Shanghai' }
  });
  expect(result.status()).toBe(200);
  return user;
}
async function open(page: Page, language: Language) {
  await page.goto('/local');
  await expect(page.locator('.chat-center').getByText(text[language].model, { exact: true })).toBeVisible();
}
// A reply committed between the preview and the confirmation changes the revision, so ask again when that happens.
async function erase(page: Page) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const preview = await page.request.post('/api/local/deletions/preview', { headers, data: { key: 'all' } });
    const { revision } = await preview.json();
    const erased = await page.request.post('/api/local/deletions', { headers, data: { key: 'all', revision } });
    if (erased.status() === 201) return;
    expect(erased.status()).toBe(409);
    await page.waitForTimeout(500);
  }
  throw new Error('account deletion did not settle');
}
const account = async (page: Page) => (await page.request.get('/api/local/conversations')).json();
const memoryStatus = async (page: Page) => (await page.request.get('/api/local/memory')).json();
const switches = async (page: Page) => {
  const m = await memoryStatus(page);
  const c = await (await page.request.get('/api/local/channels')).json().catch(() => undefined);
  return {
    memory: m.enabled,
    events: m.events,
    reflection: m.reflection,
    people: m.people,
    traits: m.traits,
    ...(c ? { greeting: c.greeting, speech: c.speech } : {})
  };
};
const off = { memory: false, events: false, reflection: false, people: false, traits: false };
const memoryPanel = (page: Page, language: Language) =>
  page.getByRole('complementary', { name: text[language].side }).getByRole('region', { name: text[language].region });
const explanation = (page: Page, language: Language) => page.getByRole('region', { name: text[language].title });

for (const language of ['zh-CN', 'en'] as const) {
  test.describe(language, () => {
    test.use({
      locale: language === 'en' ? 'en-US' : 'zh-CN',
      timezoneId: 'Asia/Shanghai',
      viewport: { width: 1440, height: 900 }
    });
    const t = text[language];

    test('112.1,5 · 新账号进入聊天前先看到说明：逐项写明记什么、存在哪、怎么关、怎么删，没有预选，可以跳过', async ({
      page
    }) => {
      await register(page);
      try {
        await open(page, language);
        const section = explanation(page, language);
        await expect(section).toBeVisible();
        await expect(page.getByRole('log')).toHaveCount(0);
        // Five items, none ticked, and the four trial items wait for long-term memory.
        const boxes = section.getByRole('checkbox');
        await expect(boxes).toHaveCount(5);
        for (const item of items) await expect(section.getByRole('checkbox', { name: t[item] })).not.toBeChecked();
        for (const item of items.slice(1))
          await expect(section.getByRole('checkbox', { name: t[item] })).toBeDisabled();
        // Every item carries all four facts, each with text.
        for (const item of items) {
          const card = section.locator(`[data-item="${item}"]`);
          await expect(card.locator('dt')).toHaveText(t.facets);
          for (const description of await card.locator('dd').allInnerTexts())
            expect(description.trim().length).toBeGreaterThan(8);
        }
        // Greetings and read-aloud are not offered here.
        expect(await section.innerText()).not.toMatch(t.forbidden);
        // Reading the explanation changes nothing, and it can be skipped.
        expect(await switches(page)).toMatchObject(off);
        expect((await account(page)).onboarding).toBe('pending');
        await expect(section.getByRole('button', { name: t.skip })).toBeEnabled();
        await expect(section.getByRole('button', { name: t.start })).toBeEnabled();
      } finally {
        await erase(page);
      }
    });

    test('112.2,5 · 只开长期记忆后开始聊天：记忆页显示的状态与选择一致，其余开关保持关闭', async ({ page }) => {
      await register(page);
      try {
        await open(page, language);
        const section = explanation(page, language);
        await section.getByRole('checkbox', { name: t.memory }).check();
        for (const item of items.slice(1)) await expect(section.getByRole('checkbox', { name: t[item] })).toBeEnabled();
        // Nothing was applied by ticking.
        expect((await memoryStatus(page)).enabled).toBe(false);
        await section.getByRole('button', { name: t.start }).click();
        await page.waitForURL(/\/local\/.+/);
        await expect(explanation(page, language)).toHaveCount(0);
        // The memory page reports exactly the selection.
        const panel = memoryPanel(page, language);
        await expect(panel.getByRole('checkbox', { name: t.memory })).toBeChecked();
        for (const item of items.slice(1)) {
          await expect(panel.getByRole('checkbox', { name: t[item] })).not.toBeChecked();
          await expect(panel.getByRole('checkbox', { name: t[item] })).toBeEnabled();
        }
        expect(await switches(page)).toMatchObject({ ...off, memory: true });
        expect((await account(page)).onboarding).toBe('done');
        // Greetings and read-aloud were never touched.
        expect(await switches(page)).not.toMatchObject({ greeting: true });
        // A reload does not bring the explanation back.
        await page.reload();
        await expect(page.getByLabel(language === 'en' ? 'Message' : '消息', { exact: true })).toBeVisible();
        await expect(explanation(page, language)).toHaveCount(0);
      } finally {
        await erase(page);
      }
    });

    test('112.2 · 选了长期记忆和两个试验项：只有这三项生效', async ({ page }) => {
      await register(page);
      try {
        await open(page, language);
        const section = explanation(page, language);
        await section.getByRole('checkbox', { name: t.memory }).check();
        await section.getByRole('checkbox', { name: t.events }).check();
        await section.getByRole('checkbox', { name: t.people }).check();
        await section.getByRole('button', { name: t.start }).click();
        await page.waitForURL(/\/local\/.+/);
        const panel = memoryPanel(page, language);
        for (const [item, on] of [
          ['memory', true],
          ['events', true],
          ['reflection', false],
          ['people', true],
          ['traits', false]
        ] as const) {
          if (on) await expect(panel.getByRole('checkbox', { name: t[item] })).toBeChecked();
          else await expect(panel.getByRole('checkbox', { name: t[item] })).not.toBeChecked();
        }
        expect(await switches(page)).toMatchObject({ ...off, memory: true, events: true, people: true });
        // Unticking long-term memory first clears the trial items, so nothing stays ticked unseen.
      } finally {
        await erase(page);
      }
    });

    test('112.1,3 · 跳过后直接聊天：不开启任何开关；说出可记住的事只提示一次，不替用户开启', async ({ page }) => {
      await register(page);
      try {
        await open(page, language);
        await explanation(page, language).getByRole('button', { name: t.skip }).click();
        await page.waitForURL(/\/local\/.+/);
        await expect(explanation(page, language)).toHaveCount(0);
        expect(await switches(page)).toMatchObject(off);
        expect((await account(page)).onboarding).toBe('skipped');
        const message = page.getByLabel(language === 'en' ? 'Message' : '消息', { exact: true });
        const send = page.getByRole('button', { name: language === 'en' ? 'Send' : '发送', exact: true });
        // Something Momo could not keep anyway: no reminder, and the reminder is not used up.
        await message.fill(language === 'en' ? 'Nice weather today' : '今天天气不错');
        await send.click();
        await expect(page.locator('article')).toHaveCount(1);
        await expect(page.getByText(t.hint)).toHaveCount(0);
        expect((await account(page)).onboarding).toBe('skipped');
        // A city: the reminder appears once, nothing is switched on, and the chat stays usable.
        await message.fill('我住在苏州，最近在找房');
        await send.click();
        const hint = page.getByRole('status').filter({ hasText: t.hint });
        await expect(hint).toBeVisible();
        await expect(page.locator('article')).toHaveCount(2);
        // The reply arrives as usual.
        await expect(page.locator('article[data-reply-kind="normal"]')).toHaveCount(2);
        expect(await switches(page)).toMatchObject(off);
        await expect(memoryPanel(page, language).getByRole('checkbox', { name: t.memory })).not.toBeChecked();
        expect((await account(page)).onboarding).toBe('done');
        // Dismissed, and more things worth remembering do not bring it back, in this page or after a reload.
        await hint.getByRole('button', { name: t.hintDismiss }).click();
        await expect(hint).toHaveCount(0);
        await message.fill('我喜欢紫色');
        await send.click();
        await expect(page.locator('article')).toHaveCount(3);
        await expect(page.getByText(t.hint)).toHaveCount(0);
        await page.reload();
        await message.fill('我叫小雨');
        await send.click();
        await expect(page.locator('article')).toHaveCount(4);
        await expect(page.getByText(t.hint)).toHaveCount(0);
        expect(await switches(page)).toMatchObject(off);
      } finally {
        await erase(page);
      }
    });

    test('112.3 · 提示里的按钮只打开「记忆与数据」，不替用户开启', async ({ page }) => {
      await register(page);
      try {
        await open(page, language);
        await explanation(page, language).getByRole('button', { name: t.skip }).click();
        await page.waitForURL(/\/local\/.+/);
        await page.getByLabel(language === 'en' ? 'Message' : '消息', { exact: true }).fill('我住在苏州，最近在找房');
        await page.getByRole('button', { name: language === 'en' ? 'Send' : '发送', exact: true }).click();
        const hint = page.getByRole('status').filter({ hasText: t.hint });
        await expect(hint).toBeVisible();
        await hint.getByRole('button', { name: t.hintOpen }).click();
        await expect(hint).toHaveCount(0);
        await expect(memoryPanel(page, language)).toBeVisible();
        await expect(memoryPanel(page, language).getByRole('checkbox', { name: t.memory })).not.toBeChecked();
        expect(await switches(page)).toMatchObject(off);
        // The user turns it on here. Later remembered-worthy messages bring no reminder.
        await memoryPanel(page, language).getByRole('checkbox', { name: t.memory }).click();
        await expect.poll(async () => (await memoryStatus(page)).enabled).toBe(true);
      } finally {
        await erase(page);
      }
    });

    test('112.1 · 直接新建会话等于跳过说明，不开启任何开关', async ({ page }) => {
      await register(page);
      try {
        await open(page, language);
        await expect(explanation(page, language)).toBeVisible();
        await page.getByRole('button', { name: t.newChat }).click();
        await page.waitForURL(/\/local\/.+/);
        expect((await account(page)).onboarding).toBe('skipped');
        expect(await switches(page)).toMatchObject(off);
      } finally {
        await erase(page);
      }
    });

    test('112.4 · 在「记忆与数据」逐项关闭立即生效，重新开启其中一项只改这一项', async ({ page }) => {
      await register(page);
      try {
        await open(page, language);
        const section = explanation(page, language);
        for (const item of ['memory', 'events', 'reflection', 'people'] as const)
          await section.getByRole('checkbox', { name: t[item] }).check();
        await section.getByRole('button', { name: t.start }).click();
        await page.waitForURL(/\/local\/.+/);
        const panel = memoryPanel(page, language);
        await expect(panel.getByRole('checkbox', { name: t.people })).toBeChecked();
        // Revoke one item. The stored switch is already off when the checkbox shows it.
        await panel.getByRole('checkbox', { name: t.events }).click();
        await expect(panel.getByRole('checkbox', { name: t.events })).not.toBeChecked();
        expect(await switches(page)).toMatchObject({ ...off, memory: true, reflection: true, people: true });
        // Turn it back on: only that one changes.
        await panel.getByRole('checkbox', { name: t.events }).click();
        await expect(panel.getByRole('checkbox', { name: t.events })).toBeChecked();
        expect(await switches(page)).toMatchObject({
          ...off,
          memory: true,
          events: true,
          reflection: true,
          people: true
        });
        // Long-term memory revoked: every item stops, and the trial items cannot be ticked.
        await panel.getByRole('checkbox', { name: t.memory }).click();
        await expect(panel.getByRole('checkbox', { name: t.memory })).not.toBeChecked();
        for (const item of items.slice(1)) await expect(panel.getByRole('checkbox', { name: t[item] })).toBeDisabled();
        expect((await memoryStatus(page)).enabled).toBe(false);
        // Re-enabled: the explanation does not return, and nothing is chosen for the user.
        await panel.getByRole('checkbox', { name: t.memory }).click();
        await expect(panel.getByRole('checkbox', { name: t.memory })).toBeChecked();
        expect((await account(page)).onboarding).toBe('done');
      } finally {
        await erase(page);
      }
    });
  });
}

test('112 · 两个窗口同时看到说明：先完成的生效，另一个窗口不覆盖也不假称已保存', async ({ page, context }) => {
  const t = text['zh-CN'];
  await register(page);
  try {
    await open(page, 'zh-CN');
    const other = await context.newPage();
    await other.goto('/local');
    await expect(explanation(other, 'zh-CN')).toBeVisible();
    // The first window chooses with long-term memory on.
    await explanation(page, 'zh-CN').getByRole('checkbox', { name: t.memory }).check();
    await explanation(page, 'zh-CN').getByRole('button', { name: t.start }).click();
    await page.waitForURL(/\/local\/.+/);
    // The second window sees the decision at once, or on its own attempt shows that it was decided elsewhere.
    await expect(explanation(other, 'zh-CN')).toHaveCount(0, { timeout: 15000 });
    expect(await switches(page)).toMatchObject({ ...off, memory: true });
  } finally {
    await erase(page);
  }
});

test('112 · 另一个窗口已完成选择而本窗口没收到通知：本窗口的选择不覆盖它，并说明状态在记忆页', async ({ page }) => {
  const t = text['zh-CN'];
  await register(page);
  try {
    await open(page, 'zh-CN');
    await explanation(page, 'zh-CN').getByRole('checkbox', { name: t.memory }).check();
    await explanation(page, 'zh-CN').getByRole('checkbox', { name: t.events }).check();
    // Decided elsewhere without a broadcast, for example from a window that was closed right after.
    const elsewhere = await page.request.post('/api/local/onboarding', {
      headers,
      data: { action: 'choose', memory: false, reflection: false, events: false, people: false, traits: false }
    });
    expect(elsewhere.status()).toBe(204);
    await explanation(page, 'zh-CN').getByRole('button', { name: t.start }).click();
    await expect(page.getByRole('status').filter({ hasText: t.elsewhere })).toBeVisible();
    await expect(explanation(page, 'zh-CN')).toHaveCount(0);
    // What is in force is what was decided first. The selection of this window was not applied.
    expect(await switches(page)).toMatchObject(off);
  } finally {
    await erase(page);
  }
});
