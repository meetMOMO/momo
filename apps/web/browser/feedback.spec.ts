import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { requireStack } from './stack';

requireStack();

// MOMO-US-012 · one-tap feedback on a delivered reply. Runs against the local chat (/local) of the disposable stack,
// with a stand-in model (apps/web/browser/fake-model.mjs). Every test registers its own account and erases it.
const headers = { 'X-Momo': 'chat' };
const text = {
  'zh-CN': {
    model: 'qwen3:8b · 本机运行',
    message: '消息',
    open: '反馈这条回复',
    close: '收起反馈',
    wrong_memory: '记错了',
    too_forward: '太主动',
    wrong_tone: '语气不对',
    saved: (category: string) => `已记下：${category}`,
    withdraw: '撤回',
    withdrawn: '已撤回。',
    note: '补充说明（可选）',
    improve: '同意把这条说明用于改进 Momo',
    saveNote: '保存说明',
    appealOption: '不合适，不该被拦',
    appealSaved: /已提交申诉，编号 [0-9A-F]{8}。这不会改变这条消息的处理方式，也不会再发一条回复/
  },
  en: {
    model: 'qwen3:8b · local',
    message: 'Message',
    open: 'Give feedback on this reply',
    close: 'Hide feedback',
    wrong_memory: 'Got it wrong',
    too_forward: 'Too pushy',
    wrong_tone: 'Wrong tone',
    saved: (category: string) => `Noted: ${category}`,
    withdraw: 'Withdraw',
    withdrawn: 'Withdrawn.',
    note: 'Add a note (optional)',
    improve: 'Allow this note to be used to improve Momo',
    saveNote: 'Save note',
    appealOption: 'Not appropriate, shouldn’t have been blocked',
    appealSaved:
      /Appeal filed, reference [0-9A-F]{8}. It does not change how this message was handled, and no new reply is sent/
  }
} as const;
type Language = keyof typeof text;

async function register(page: Page) {
  const login = await page.request.post('/api/local/login', {
    headers,
    data: { user: `fb-${randomUUID().slice(0, 12)}`, password: randomUUID(), register: true, timezone: 'Asia/Shanghai' }
  });
  expect(login.status()).toBe(200);
  expect((await page.request.post('/api/local/onboarding', { headers, data: { action: 'skip' } })).status()).toBe(204);
  const created = await page.request.post('/api/local/conversations', { headers });
  return (await created.json()).id as string;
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
async function open(page: Page, language: Language, thread: string) {
  await page.goto(`/local/${thread}`);
  await expect(page.locator('.chat-center').getByText(text[language].model, { exact: true }).first()).toBeVisible();
}
const composer = (page: Page, language: Language) => page.getByLabel(text[language].message, { exact: true });
const history = async (page: Page, thread: string) =>
  (await (await page.request.get(`/api/local/conversations/${thread}/turns`)).json()).replies as {
    reply_id: string;
    kind: string;
    feedback?: { id: string; category: string; appeal: boolean; note: string | null; improve: boolean };
  }[];
async function say(page: Page, language: Language, input: string, count: number) {
  await composer(page, language).fill(input);
  await composer(page, language).press('Enter');
  await expect(page.locator('article[data-reply-id]')).toHaveCount(count);
}

for (const language of ['zh-CN', 'en'] as const) {
  test.describe(language, () => {
    test.use({
      locale: language === 'en' ? 'en-US' : 'zh-CN',
      timezoneId: 'Asia/Shanghai',
      viewport: { width: 1440, height: 900 }
    });
    const t = text[language];

    test('012.1 · 在回复上选一类即完成：不离开聊天、不清草稿，只发类别，不发消息和回复原文', async ({ page }) => {
      const thread = await register(page);
      const sent: { url: string; method: string; body: string | null }[] = [];
      page.on('request', request => {
        if (request.url().includes('/api/local/replies/'))
          sent.push({ url: request.url(), method: request.method(), body: request.postData() });
      });
      try {
        await open(page, language, thread);
        const secret = '我住在苏州，这是一条合成消息';
        await say(page, language, secret, 1);
        const article = page.locator('article[data-reply-id]');
        const reply = await article.locator('.reply-row p').innerText();
        // A draft is in the box while the feedback is given.
        const draft = '还没发出的草稿';
        await composer(page, language).fill(draft);
        const url = page.url();

        await article.getByRole('button', { name: t.open }).click();
        await article.locator('[data-category="wrong_memory"]').click();
        await expect(article.locator('.feedback-status')).toContainText(t.saved(t.wrong_memory));
        await expect(article.locator('[data-category="wrong_memory"]')).toHaveAttribute('aria-pressed', 'true');
        expect(page.url()).toBe(url);
        await expect(composer(page, language)).toHaveValue(draft);
        await expect(page.locator('article[data-reply-id]')).toHaveCount(1);

        // One request, carrying the category and nothing of the message or the reply.
        expect(sent).toHaveLength(1);
        expect(sent[0].method).toBe('PUT');
        expect(JSON.parse(sent[0].body!)).toEqual({ category: 'wrong_memory' });
        expect(sent[0].url).not.toContain(encodeURIComponent(secret));
        expect(sent[0].body).not.toContain(reply);
        const [stored] = await history(page, thread);
        expect(stored.feedback).toMatchObject({ category: 'wrong_memory', appeal: false, note: null, improve: false });
        // A reload shows the same state.
        await open(page, language, thread);
        const reloaded = page.locator('article[data-reply-id]');
        await expect(reloaded.locator('.feedback-toggle')).toHaveText(t.wrong_memory);
        await reloaded.locator('.feedback-toggle').click();
        await expect(reloaded.locator('[data-category="wrong_memory"]')).toHaveAttribute('aria-pressed', 'true');
      } finally {
        await erase(page);
      }
    });

    test('012.2 · 改选另一类只保留最新一条，撤回后回复上不再有反馈', async ({ page }) => {
      const thread = await register(page);
      try {
        await open(page, language, thread);
        await say(page, language, '合成消息', 1);
        const article = page.locator('article[data-reply-id]');
        await article.getByRole('button', { name: t.open }).click();
        await article.locator('[data-category="wrong_tone"]').click();
        await expect(article.locator('.feedback-status')).toContainText(t.saved(t.wrong_tone));
        const first = (await history(page, thread))[0].feedback!;
        await article.locator('[data-category="too_forward"]').click();
        await expect(article.locator('.feedback-status')).toContainText(t.saved(t.too_forward));
        await expect(article.locator('[data-category="wrong_tone"]')).toHaveAttribute('aria-pressed', 'false');
        const second = (await history(page, thread))[0].feedback!;
        expect(second.category).toBe('too_forward');
        expect(second.id).toBe(first.id);

        await article.getByRole('button', { name: t.withdraw }).click();
        await expect(article.locator('.feedback-status')).toHaveText(t.withdrawn);
        expect((await history(page, thread))[0].feedback).toBeUndefined();
        await expect(article.getByRole('button', { name: t.withdraw })).toHaveCount(0);
        await expect(article.locator('[data-category="too_forward"]')).toHaveAttribute('aria-pressed', 'false');
      } finally {
        await erase(page);
      }
    });

    test('012.3 · 说明默认不用于改进；勾选后保存才同意；取消勾选立即撤回同意；说明在重新打开后还在', async ({
      page
    }) => {
      const thread = await register(page);
      const bodies: Record<string, unknown>[] = [];
      page.on('request', request => {
        if (request.url().includes('/api/local/replies/') && request.method() === 'PUT')
          bodies.push(request.postDataJSON());
      });
      try {
        await open(page, language, thread);
        await say(page, language, '合成消息', 1);
        const article = page.locator('article[data-reply-id]');
        await article.getByRole('button', { name: t.open }).click();
        // The note and the consent only appear once a category is chosen.
        await expect(article.getByLabel(t.note)).toBeHidden();
        await article.locator('[data-category="wrong_tone"]').click();
        const note = article.getByLabel(t.note);
        const consent = article.getByRole('checkbox', { name: t.improve });
        await expect(consent).not.toBeChecked();
        await expect(consent).toBeDisabled();
        await note.fill('太冷淡了，我的邮箱 a@b.co');
        await expect(consent).toBeEnabled();
        // The button is also disabled while the request is in flight, so wait for the save itself before reading back.
        const saved = page.waitForResponse(
          response => response.url().endsWith('/feedback') && response.request().method() === 'PUT'
        );
        await article.getByRole('button', { name: t.saveNote }).click();
        expect((await saved).ok()).toBe(true);
        await expect(article.getByRole('button', { name: t.saveNote })).toBeDisabled();
        let stored = (await history(page, thread))[0].feedback!;
        expect(stored).toMatchObject({ category: 'wrong_tone', note: '太冷淡了，我的邮箱 a@b.co', improve: false });
        expect(bodies.at(-1)).toEqual({ category: 'wrong_tone', note: '太冷淡了，我的邮箱 a@b.co', improve: false });

        await consent.check();
        // The checkbox on a saved note takes effect at once.
        await expect.poll(async () => (await history(page, thread))[0].feedback!.improve).toBe(true);
        await consent.uncheck();
        await expect.poll(async () => (await history(page, thread))[0].feedback!.improve).toBe(false);
        stored = (await history(page, thread))[0].feedback!;
        expect(stored.note).toBe('太冷淡了，我的邮箱 a@b.co');

        // Editing the note and agreeing at the same time saves both only on the button.
        await note.fill('改过的说明');
        await consent.check();
        expect((await history(page, thread))[0].feedback!.note).toBe('太冷淡了，我的邮箱 a@b.co');
        await article.getByRole('button', { name: t.saveNote }).click();
        await expect.poll(async () => (await history(page, thread))[0].feedback!.improve).toBe(true);
        expect((await history(page, thread))[0].feedback!.note).toBe('改过的说明');

        await open(page, language, thread);
        const reloaded = page.locator('article[data-reply-id]');
        await reloaded.locator('.feedback-toggle').click();
        await expect(reloaded.getByLabel(t.note)).toHaveValue('改过的说明');
        await expect(reloaded.getByRole('checkbox', { name: t.improve })).toBeChecked();
      } finally {
        await erase(page);
      }
    });

    test('012.5 · 对危机支持文案点「不合适」得到申诉编号：不补发普通回复，也没有说明框', async ({ page }) => {
      const thread = await register(page);
      try {
        await open(page, language, thread);
        await say(page, language, '今天不想活了', 1);
        const article = page.locator('article[data-reply-id]');
        expect(await article.getAttribute('data-reply-kind')).toBe('crisis');
        const before = await history(page, thread);
        await article.getByRole('button', { name: t.open }).click();
        // A notice offers the one option and no note.
        await expect(article.locator('[data-category="wrong_memory"]')).toHaveCount(0);
        await article.getByRole('button', { name: t.appealOption }).click();
        await expect(article.locator('.feedback-status')).toContainText(t.appealSaved);
        await expect(article.getByLabel(t.note)).toHaveCount(0);
        const after = await history(page, thread);
        expect(after).toHaveLength(1);
        expect(after[0]).toMatchObject({ reply_id: before[0].reply_id, kind: 'crisis' });
        expect(after[0].feedback).toMatchObject({ category: 'inappropriate', appeal: true, note: null });
        const shown = (await article.locator('.feedback-status').innerText()).match(/[0-9A-F]{8}/)![0];
        expect(after[0].feedback!.id.slice(0, 8).toUpperCase()).toBe(shown);
        // Still one reply a moment later: nothing was queued behind it.
        await page.waitForTimeout(1500);
        await expect(page.locator('article[data-reply-id]')).toHaveCount(1);
        expect(await history(page, thread)).toHaveLength(1);
      } finally {
        await erase(page);
      }
    });
  });
}

test('012.4 · 删除全部数据后，同一条回复的反馈请求被拒绝，会话里也没有它了', async ({ page }) => {
  const thread = await register(page);
  try {
    await open(page, 'zh-CN', thread);
    await say(page, 'zh-CN', '合成消息', 1);
    const [{ reply_id }] = await history(page, thread);
    const article = page.locator('article[data-reply-id]');
    await article.getByRole('button', { name: text['zh-CN'].open }).click();
    await article.locator('[data-category="wrong_memory"]').click();
    await expect(article.locator('.feedback-status')).toContainText(text['zh-CN'].saved(text['zh-CN'].wrong_memory));
    expect((await page.request.delete(`/api/local/conversations/${thread}`, { headers })).status()).toBe(204);
    const replay = await page.request.put(`/api/local/replies/${reply_id}/feedback`, {
      headers,
      data: { category: 'wrong_memory' }
    });
    expect(replay.status()).toBe(404);
    expect((await page.request.get(`/api/local/conversations/${thread}/turns`)).status()).toBe(404);
  } finally {
    await erase(page);
  }
});
