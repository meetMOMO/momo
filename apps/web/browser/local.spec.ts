import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

// These legacy scenarios assert the Chinese UI. Keep the browser locale explicit so they
// exercise the no-selection fallback without depending on the host's navigator.language.
test.use({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });

// An Ollama-only run must never send test prompts to the configured external service.
async function localPage(page?) {
  await page.route('**/api/local/conversations/*/turns', route => {
    const req = route.request();
    if (req.method() === 'POST' && req.postDataJSON().externalModel) return route.abort();
    return route.continue();
  });
  await page.goto('/local');
  const picker = page.getByLabel('聊天模型', { exact: true });
  const badge = page.getByText('qwen3:8b · 本机运行', { exact: true });
  await expect(picker.or(badge)).toBeVisible();
  if (await picker.isVisible()) {
    await picker.selectOption('ollama');
    await expect(picker.locator('option:checked')).toContainText('qwen3:8b');
  }
}

function conversation(page?) {
  const button = (name?) => page.getByRole('button', { name, exact: true });
  const box = page.getByLabel('消息', { exact: true });
  const ask = async (input?) => {
    await box.fill(input);
    await button('发送').click();
    const reply = page
      .locator('[data-reply-kind="normal"]')
      .filter({ has: page.getByText(input, { exact: true }) })
      .locator('p:not(.mine)');
    await expect(reply).toBeVisible({ timeout: 68000 });
    return reply.innerText();
  };
  const next = async () => {
    const url = page.url();
    await button('新建会话').click();
    await expect(page).not.toHaveURL(url);
    await expect(page.getByText('今天想聊点什么？')).toBeVisible();
  };
  return { ask, next };
}

// Opt in: this test uses the installed model through the real Vite -> API -> Ollama path.
test('本机 Qwen · 注册、跨刷新追问、离线草稿与测试账号隔离', async ({ page }) => {
  test.skip(process.env.MOMO_TEST_OLLAMA !== '1', '需要本地开发栈和 qwen3:8b');
  test.setTimeout(150000);
  const name = `test-${randomUUID().slice(0, 12)}`;
  const headers = { 'X-Momo': 'chat' };
  const pass = randomUUID();
  await localPage(page);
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
  test.skip(process.env.MOMO_TEST_OLLAMA !== '1', '需要本地开发栈和 qwen3:8b');
  test.setTimeout(240000);
  const button = (name?) => page.getByRole('button', { name, exact: true });
  const headers = { 'X-Momo': 'chat' };
  const res = await page.request.post('/api/local/login', {
    headers,
    data: { user: `agent-${randomUUID().slice(0, 10)}`, password: randomUUID(), register: true }
  });
  expect(res.status()).toBe(200);
  try {
    await localPage(page);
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
    await expect(dialog.getByLabel('智能体名称')).toHaveValue('Momo');
    await button('取消').click();
    await button('记忆与数据').click();
    const toggle = page.getByRole('checkbox', { name: '允许长期记忆' });
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect(page.getByText(/还没有已记录的事实/)).toBeVisible();
    await button('新建会话').click();
    const box = page.getByLabel('消息', { exact: true });
    await expect(box).toHaveAttribute('placeholder', '给 松果 发消息…');
    const { ask, next } = conversation(page);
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
    await expect(button('编辑智能体 Momo')).toBeVisible();
    await expect(box).toHaveValue('还没发出的草稿');
    await expect(other.getByRole('button', { name: '编辑智能体 Momo' })).toBeVisible();
    await other.close();
  } finally {
    const preview = await page.request.post('/api/local/deletions/preview', { headers, data: { key: 'all' } });
    const { revision } = await preview.json();
    const erased = await page.request.post('/api/local/deletions', { headers, data: { key: 'all', revision } });
    expect(erased.status()).toBe(201);
  }
});

test('本机 Qwen · Q01–11 多次搬家、间接兴趣和遗忘', async ({ page }) => {
  test.skip(process.env.MOMO_TEST_OLLAMA !== '1', '需要本地开发栈和 qwen3:8b');
  test.setTimeout(360000);
  const headers = { 'X-Momo': 'chat' };
  const register = await page.request.post('/api/local/login', {
    headers,
    data: {
      user: `recall-${randomUUID().slice(0, 12)}`,
      password: randomUUID(),
      register: true,
      timezone: 'Asia/Shanghai'
    }
  });
  expect(register.status()).toBe(200);
  const erase = async (key?) => {
    const preview = await page.request.post('/api/local/deletions/preview', { headers, data: { key } });
    const { revision } = await preview.json();
    const result = await page.request.post('/api/local/deletions', { headers, data: { key, revision } });
    expect(result.status()).toBe(201);
  };
  try {
    const toggle = await page.request.put('/api/local/memory', { headers, data: { enabled: true } });
    expect(toggle.status()).toBe(204);
    await localPage(page);
    const { ask, next } = conversation(page);
    await next();
    await ask('我叫小雨，我住在苏州，我喜欢摄影。');
    await ask('我搬到杭州了，有点不适应，先听我说就好。');
    await ask('我搬到宁波了。');
    const fresh = async (input?) => {
      await next();
      return ask(input);
    };
    expect(await fresh('我现在住在哪个城市？')).toContain('宁波');
    expect(await fresh('我最早住在哪个城市？')).toContain('苏州');
    const both = await fresh('我以前住哪儿，现在又住哪儿？');
    expect(both).toContain('杭州');
    expect(both).toContain('宁波');
    expect(await fresh('昨天我住在哪个城市？')).not.toMatch(/苏州|杭州|宁波/);
    expect(await fresh('我喜欢什么？')).toContain('摄影');
    expect(await fresh('周末有一小时，按你记得的我的兴趣，推荐一件事吧。')).toMatch(/摄影|拍|相机|镜头|取景/);
    expect(await fresh('我叫什么名字？')).toContain('小雨');
    await erase('city');
    expect(await fresh('我以前住在哪个城市？')).not.toMatch(/苏州|杭州|宁波/);
  } finally {
    await erase('all');
  }
});

test('本机 Qwen · 颜色与摄影分别记忆、更正及单独忘记', async ({ page }) => {
  test.skip(process.env.MOMO_TEST_OLLAMA !== '1', '需要本地开发栈和 qwen3:8b');
  test.setTimeout(240000);
  const headers = { 'X-Momo': 'chat' };
  const button = (name?) => page.getByRole('button', { name, exact: true });
  const register = await page.request.post('/api/local/login', {
    headers,
    data: { user: `color-${randomUUID().slice(0, 12)}`, password: randomUUID(), register: true }
  });
  expect(register.status()).toBe(200);
  try {
    await localPage(page);
    await button('记忆与数据').click();
    const toggle = page.getByRole('checkbox', { name: '允许长期记忆' });
    await toggle.click();
    await expect(toggle).toBeChecked();
    const { ask, next } = conversation(page);
    const fresh = async (input?) => {
      await next();
      return ask(input);
    };
    await fresh('我最喜欢的颜色是紫色。');
    await ask('我喜欢摄影。');
    await button('记忆与数据').click();
    await expect(page.getByText('喜欢的颜色 · 紫色')).toBeVisible();
    await expect(page.getByText('个人偏好 · 摄影')).toBeVisible();
    const first = await fresh('你还记得我喜欢什么颜色吗？');
    expect(first).toContain('紫色');
    expect(first).not.toContain('摄影');
    await ask('我现在更喜欢蓝色了。');
    expect(await fresh('我最喜欢的颜色是什么？')).toContain('蓝色');
    expect(await fresh('我以前喜欢什么颜色？')).toContain('紫色');
    await button('记忆与数据').click();
    await button('忘记喜欢的颜色').first().click();
    await button('确认删除').click();
    await expect(page.getByLabel('删除进度')).toBeVisible();
    const unknown = await fresh('我喜欢什么颜色？');
    expect(unknown).toMatch(/不确定|不知道|没有/);
    expect(unknown).not.toMatch(/蓝色|紫色|摄影/);
    expect(await fresh('我的爱好是什么？')).toContain('摄影');
  } finally {
    const preview = await page.request.post('/api/local/deletions/preview', { headers, data: { key: 'all' } });
    const { revision } = await preview.json();
    const erased = await page.request.post('/api/local/deletions', { headers, data: { key: 'all', revision } });
    expect(erased.status()).toBe(201);
  }
});
