import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

// Opt in: this test uses the installed model through the real Vite -> API -> Ollama path.
test('本机 Qwen · 注册、跨刷新追问、离线草稿与测试账号隔离', async ({ page }) => {
  test.skip(process.env.EMBER_TEST_OLLAMA !== '1', '需要本地开发栈和 qwen3:8b');
  test.setTimeout(150000);
  const name = `test-${randomUUID().slice(0, 12)}`;
  const headers = { 'X-Ember': 'chat' };
  const pass = randomUUID();
  await page.goto('/local');
  await expect(page.getByText('qwen3:8b · 本机运行')).toBeVisible();
  await page.getByLabel('本机账号', { exact: true }).fill(name);
  await page.getByLabel('本机口令').fill(pass);
  await page.getByRole('button', { name: '创建本机账号', exact: true }).click();
  await expect(page.getByRole('button', { name: '开始聊天' })).toBeVisible();
  try {
    await page.getByRole('button', { name: '开始聊天' }).click();
    await page.waitForURL(/\/local\/.+/);
    const message = page.getByLabel('消息', { exact: true });
    const submit = page.getByRole('button', { name: '发送' });
    const replies = page.locator('[data-reply-kind="normal"] p:not(.mine)');
    const word = `榛果${Math.floor(Math.random() * 900 + 100)}`;
    await message.fill(`我给今天的手工风筝起了个代号叫「${word}」。请为它写一句短短的祝福。`);
    await submit.click();
    await expect(replies).toHaveCount(1, { timeout: 65000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await message.fill('我的风筝代号是什么？只回答完整的代号，保留阿拉伯数字。');
    await submit.click();
    await expect(replies.nth(1)).toContainText(word, { timeout: 65000 });
    console.log('本机实测', await replies.allTextContents());
    expect((await page.request.get('/api/chat/conversations')).status()).toBe(401);
    await page.route('**/api/local/model', route => route.fulfill({ json: { model: 'qwen3:8b', state: 'offline' } }));
    await message.fill('离线时保留这条草稿');
    await expect(page.getByText(/模型离线/)).toBeVisible({ timeout: 10000 });
    await expect(submit).toBeDisabled();
    await expect(message).toHaveValue('离线时保留这条草稿');
    await page.unroute('**/api/local/model');
    await expect(submit).toBeEnabled({ timeout: 10000 });
  } finally {
    const preview = await page.request.post('/api/local/deletions/preview', { headers, data: { key: 'all' } });
    const { revision } = await preview.json();
    const erased = await page.request.post('/api/local/deletions', { headers, data: { key: 'all', revision } });
    expect(erased.status()).toBe(201);
  }
});

test('本机 Qwen · 编辑智能体、跨会话区分姓名、改名和忘记', async ({ page, context }) => {
  test.skip(process.env.EMBER_TEST_OLLAMA !== '1', '需要本地开发栈和 qwen3:8b');
  test.setTimeout(240000);
  const button = name => page.getByRole('button', { name, exact: true });
  const headers = { 'X-Ember': 'chat' };
  const res = await page.request.post('/api/local/login', {
    headers,
    data: { user: `agent-${randomUUID().slice(0, 10)}`, password: randomUUID(), register: true }
  });
  expect(res.status()).toBe(200);
  try {
    await page.goto('/local');
    await button('智能体设置').click();
    const dialog = page.getByRole('dialog', { name: '智能体设置' });
    await dialog.getByLabel('智能体名称').fill('松果');
    await dialog.getByLabel('角色介绍').fill('擅长陪人阅读的旅行搭档');
    await dialog.getByLabel('说话风格').fill('简洁，用中文回答');
    await button('保存设置').click();
    await expect(page.getByText('你好，我是 松果')).toBeVisible();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await button('智能体设置').click();
    await expect(dialog.getByLabel('角色介绍')).toHaveValue('擅长陪人阅读的旅行搭档');
    await expect(dialog.getByLabel('说话风格')).toHaveValue('简洁，用中文回答');
    await button('恢复默认').click();
    await expect(dialog.getByLabel('智能体名称')).toHaveValue('Ember');
    await button('取消').click();
    await button('记忆与数据').click();
    const toggle = page.getByRole('checkbox', { name: '允许长期记忆' });
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect(page.getByText(/还没有已记录的事实/)).toBeVisible();
    await button('新建会话').click();
    const box = page.getByLabel('消息', { exact: true });
    await expect(box).toHaveAttribute('placeholder', '给 松果 发消息…');
    const ask = async input => {
      await box.fill(input);
      await button('发送').click();
      const reply = page
        .locator('[data-reply-kind="normal"]')
        .filter({ has: page.getByText(input, { exact: true }) })
        .locator('p:not(.mine)');
      await expect(reply).toBeVisible({ timeout: 68000 });
      const result = await reply.innerText();
      console.log('本机实测', input, result);
      return result;
    };
    const next = async () => {
      const url = page.url();
      await button('新建会话').click();
      await expect(page).not.toHaveURL(url);
      await expect(page.getByText('今天想聊点什么？')).toBeVisible();
    };
    await ask('我的名字是柚宁。');
    await next();
    expect(await ask('我叫什么')).toContain('柚宁');
    expect(await ask('你叫什么名字？')).toContain('松果');
    expect(await ask('我叫什么名字')).toContain('柚宁');
    await ask('以后叫我 Jimmy');
    await next();
    expect(await ask('我叫什么')).toContain('Jimmy');
    await button('记忆与数据').click();
    await expect(page.getByText('称呼 · Jimmy')).toBeVisible();
    await expect(button('忘记称呼')).toHaveCount(2);
    await button('忘记称呼').first().click();
    await button('确认删除').click();
    await expect(page.getByLabel('删除进度')).toBeVisible();
    await next();
    const unknown = await ask('我叫什么');
    expect(unknown).not.toMatch(/柚宁|Jimmy|松果/);
    expect(unknown).toMatch(/不知道|不确定|没有/);
    const other = await context.newPage();
    await other.goto(page.url());
    await expect(other.getByRole('button', { name: '编辑智能体 松果' })).toBeVisible();
    await box.fill('还没发出的草稿');
    await button('编辑智能体 松果').click();
    await button('恢复默认').click();
    await button('保存设置').click();
    await expect(button('编辑智能体 Ember')).toBeVisible();
    await expect(box).toHaveValue('还没发出的草稿');
    await expect(other.getByRole('button', { name: '编辑智能体 Ember' })).toBeVisible();
    await other.close();
  } finally {
    const preview = await page.request.post('/api/local/deletions/preview', { headers, data: { key: 'all' } });
    const { revision } = await preview.json();
    const erased = await page.request.post('/api/local/deletions', { headers, data: { key: 'all', revision } });
    expect(erased.status()).toBe(201);
  }
});
