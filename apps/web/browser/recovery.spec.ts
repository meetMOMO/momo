import { expect, test } from '@playwright/test';

// These scenarios assert the Chinese UI. Keep locale and dates deterministic.
test.use({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });

test('001.7 · concurrent windows retry a committed request without duplicating text or regenerating', async ({
  page,
  context
}) => {
  const sample = `今天很开心 ${crypto.randomUUID()}`;
  await page.goto('/chat');
  await page.getByLabel('测试口令').fill('local-a');
  await page.getByRole('button', { name: '登录' }).click();
  await page.getByRole('button', { name: '新建会话' }).click();
  await page.waitForURL(/\/chat\/.+/);
  const second = await context.newPage();
  await second.goto(page.url());
  await expect(second.getByLabel('消息', { exact: true })).toBeVisible();
  const capture = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/turns'));
  await page.getByLabel('消息', { exact: true }).fill(sample);
  await page.getByRole('button', { name: '发送' }).click();
  const sent = await capture;
  for (const tab of [page, second]) await expect(tab.locator('[data-reply-id]')).toHaveCount(1);
  const reply = await page.locator('[data-reply-id]').getAttribute('data-reply-id');
  await Promise.all([page, second].map(tab => tab.reload({ waitUntil: 'domcontentloaded' })));
  await Promise.all(
    [page, second].map(async tab => {
      const res = await tab.request.post(sent.url(), { headers: { 'X-Momo': 'chat' }, data: sent.postDataJSON() });
      expect(res.status()).toBe(202);
      expect((await res.json()).state).toBe('committed');
      await expect(tab.locator('[data-reply-id]')).toHaveCount(1);
      await expect(tab.locator('[data-reply-id]')).toHaveAttribute('data-reply-id', reply);
      await expect(tab.getByText(sample, { exact: true })).toHaveCount(1);
      const stored = await tab.evaluate(() => JSON.stringify([globalThis.localStorage, globalThis.sessionStorage]));
      expect(stored).not.toContain(sample);
    })
  );
  const mismatch = await page.request.post(sent.url(), {
    headers: { 'X-Momo': 'chat' },
    data: { ...sent.postDataJSON(), input: 'different' }
  });
  expect(mismatch.status()).toBe(409);
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '移除本会话' }).click();
  for (const tab of [page, second]) await expect(tab.getByText(sample, { exact: true })).toHaveCount(0);
});

test('001,204 · replace a silent notification stream without repeating a send or losing the cursor', async ({
  page
}) => {
  await page.addInitScript(() => {
    const Native = globalThis.EventSource;
    globalThis.testStreams = [];
    globalThis.EventSource = class extends Native {
      constructor(...args: ConstructorParameters<typeof EventSource>) {
        super(...args);
        globalThis.testStreams.push(this);
        let received = 0;
        // Keep the first HTTP connection open but suppress subsequent revision notifications.
        if (globalThis.testStreams.length === 1)
          this.addEventListener('change', event => {
            if (received++ > 0) event.stopImmediatePropagation();
          });
      }
    };
  });
  let sends = 0;
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/turns')) sends++;
  });
  const headers = { 'X-Momo': 'chat' };
  const login = await page.request.post('/api/chat/login', {
    headers,
    data: { user: 'synthetic-a', password: 'local-a' }
  });
  expect(login.status()).toBe(200);
  const { id } = await (await page.request.post('/api/chat/conversations', { headers })).json();
  await page.goto(`/chat/${id}`);
  const states = () =>
    page.evaluate(
      id =>
        globalThis.testStreams.filter(stream => stream.url.endsWith(`/${id}/events`)).map(stream => stream.readyState),
      id
    );
  await expect.poll(states).toEqual([1]);
  const message = page.getByLabel('消息', { exact: true });
  await message.fill('今天心情不错');
  await message.press('Enter');
  const replies = page.locator('[data-reply-id]');
  await expect(replies).toHaveCount(1);
  const first = await replies.first().getAttribute('data-reply-id');
  await expect.poll(states, { timeout: 6000 }).toEqual([2, 1]);
  await message.fill('周末想去公园散步');
  await message.press('Enter');
  await expect(replies).toHaveCount(2);
  await expect(replies.first()).toHaveAttribute('data-reply-id', first);
  expect(sends).toBe(2);
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '移除本会话' }).click();
  await expect.poll(states).toEqual([2, 2]);
});
