import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

// Opt in explicitly. Only this disposable account and its synthetic prompts use the configured service.
test('OpenAI · 真实生成和审核、双向切换、刷新后跨语言追问、删除临时账号', async ({ page }) => {
  test.skip(process.env.EMBER_TEST_OPENAI !== '1', '需要启用 OpenAI 的开发栈，可能产生费用');
  test.setTimeout(415_000);
  const headers = { 'X-Ember': 'chat' };
  const { options } = await (await page.request.get('/api/local/model')).json();
  const { model } = options.find(option => option.provider === 'openai' && option.state === 'ready');
  await page.goto('/local');
  const choice = page.getByRole('combobox', { name: '聊天模型' });
  const hasLocal = options.some(option => option.provider === 'ollama');
  if (hasLocal) {
    await expect(choice).toBeVisible();
    await choice.selectOption('openai');
    await expect(choice).toHaveValue('openai');
    await expect(choice.locator('option:checked')).toContainText(model);
  } else {
    await expect(page.locator('.model-picker')).toContainText(model);
    await expect(choice).toHaveCount(0);
  }
  await expect(page.getByText(/我同意|可能计费/)).toHaveCount(0);
  await page.getByLabel('本机账号', { exact: true }).fill(`oai-${randomUUID().slice(0, 12)}`);
  await page.getByLabel('本机口令').fill(randomUUID());
  await page.getByRole('button', { name: '创建本机账号', exact: true }).click();
  await expect(page.getByRole('button', { name: '开始聊天' })).toBeVisible();
  try {
    await page.getByRole('button', { name: '开始聊天' }).click();
    await page.waitForURL(/\/local\/.+/);
    const code = `Kite-${randomUUID().slice(0, 6)}`;
    const message = page.getByLabel('消息', { exact: true });
    const submit = page.getByRole('button', { name: '发送', exact: true });
    const replies = page.locator('[data-reply-kind]');
    const path = `/api${new URL(page.url()).pathname.replace('/local/', '/local/conversations/')}/turns`;
    {
      const denied = await page.request.post(path, {
        headers,
        data: { client_message_id: randomUUID(), input: '配置已更改', externalModel: 'stale-model' }
      });
      expect(denied.status()).toBe(409);
    }
    async function ask(index, input, provider = 'openai') {
      if (hasLocal) await expect(choice).toHaveValue(provider);
      else await expect(page.locator('.model-picker')).toContainText(model);
      await message.fill(input);
      await expect(submit).toBeEnabled();
      const posted = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/turns'));
      await submit.click();
      expect((await posted).postDataJSON().externalModel).toBe(provider === 'openai' ? model : undefined);
      const turn = replies.nth(index);
      await expect(turn).toBeVisible({ timeout: 130_000 });
      await expect(turn).toHaveAttribute('data-reply-kind', 'normal');
      return turn.locator('p:not(.mine)').innerText();
    }
    const first = await ask(0, `我给今天做的风筝取了代号 ${code}。请用一句中文祝它高飞。`);
    expect(first).toMatch(/\p{Script=Han}/u);
    const testLocal = process.env.EMBER_TEST_OLLAMA === '1';
    if (testLocal) {
      await choice.selectOption('ollama');
      const local = await ask(1, '我刚种下一颗向日葵的种子，给它一句祝福吧。', 'ollama');
      expect(local).toMatch(/\p{Script=Han}/u);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(choice).toHaveValue('ollama');
      await choice.selectOption('openai');
    }
    await page.reload({ waitUntil: 'domcontentloaded' });
    const second = await ask(
      testLocal ? 2 : 1,
      'What code did I give the kite? Please answer in a short English sentence and preserve the code.'
    );
    expect(second).toContain(code);
    expect(second).toMatch(/\b(?:the|your|you|code|kite|is|was)\b/i);
    console.log('OpenAI 实测', model, first, second);
  } finally {
    const preview = await page.request.post('/api/local/deletions/preview', { headers, data: { key: 'all' } });
    const { revision } = await preview.json();
    const erased = await page.request.post('/api/local/deletions', { headers, data: { key: 'all', revision } });
    expect(erased.status()).toBe(201);
    expect((await page.request.get('/api/local/conversations')).status()).toBe(401);
  }
});
