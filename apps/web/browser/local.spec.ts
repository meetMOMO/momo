import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { toast } from './overlays.ts';

test.use({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 900 } });
const headers = { 'X-Momo': 'chat' };
const primary = (page: Page) => page.locator('.login-panel, .chat-center');
const memory = (page: Page) =>
  page.getByRole('complementary', { name: '记忆与设计' }).getByRole('region', { name: '记忆与数据' });

// The developer stack can also be configured with a remote provider. Read the local inventory
// directly to avoid polling remote models. Keep all message, approval and memory requests real.
async function localPage(page: Page) {
  const context = page.context();
  await context.route('**/api/local/conversations/*/turns', route => {
    const req = route.request();
    if (req.method() === 'POST' && req.postDataJSON().externalModel) return route.abort();
    return route.continue();
  });
  await context.route('**/api/local/model', async route => {
    const inventory = await page.request.get('http://127.0.0.1:11434/api/tags', { maxRedirects: 0 });
    const present = inventory.ok() && (await inventory.json()).models.some(item => item.name === 'qwen3:8b');
    const local = { provider: 'ollama', model: 'qwen3:8b', state: present ? 'ready' : 'missing', warmup: true };
    return route.fulfill({ json: { ...local, options: [local] } });
  });
  await page.goto('/local');
  await expect(primary(page).getByText('qwen3:8b · 本机运行', { exact: true })).toBeVisible();
}

async function register(page: Page, prefix: string) {
  const user = `${prefix}-${randomUUID().slice(0, 12)}`;
  const result = await page.request.post('/api/local/login', {
    headers,
    data: { user, password: randomUUID(), register: true, timezone: 'Asia/Shanghai' }
  });
  expect(result.status()).toBe(200);
  return user;
}

async function erase(page: Page, user: string, key: 'city' | 'all' = 'all') {
  const account = await page.request.get('/api/local/conversations');
  expect(account.status()).toBe(200);
  expect((await account.json()).user === `local:${user}`).toBe(true);
  const preview = await page.request.post('/api/local/deletions/preview', { headers, data: { key } });
  expect(preview.status()).toBe(200);
  const { revision } = await preview.json();
  const erased = await page.request.post('/api/local/deletions', { headers, data: { key, revision } });
  expect(erased.status()).toBe(201);
  if (key === 'all') expect((await page.request.get('/api/local/conversations')).status()).toBe(401);
}

async function enableMemory(page: Page) {
  const toggle = memory(page).getByRole('checkbox', { name: '允许长期记忆' });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(memory(page).getByText(/还没有已记录的事实/)).toBeVisible();
}

function conversation(page: Page) {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const box = page.getByLabel('消息', { exact: true });
  const ask = async (input: string) => {
    const replies = page.getByRole('log').locator('[data-reply-kind]');
    const turn = replies.nth(await replies.count());
    await box.fill(input);
    await button('发送').click();
    await expect(turn).toBeVisible({ timeout: 68000 });
    await expect(turn).toHaveAttribute('data-reply-kind', 'normal');
    await expect(turn.locator('.mine')).toHaveText(input);
    return (await turn.locator('.reply-row p').allInnerTexts()).join('\n');
  };
  const next = async () => {
    const url = page.url();
    await button('新建会话').click();
    await expect(page).not.toHaveURL(url);
    await expect(page.getByRole('log').getByText('今天想聊点什么？')).toBeVisible();
  };
  return { ask, next };
}

// Opt in: this test uses the installed model through the real Vite -> API -> Ollama path.
test('本机 Qwen · 注册、跨刷新追问、离线草稿与测试账号隔离', async ({ page }) => {
  test.skip(process.env.MOMO_TEST_OLLAMA !== '1', '需要本地开发栈和 qwen3:8b');
  test.setTimeout(150000);
  const name = `test-${randomUUID().slice(0, 12)}`;
  const pass = randomUUID();
  await localPage(page);
  await page.getByLabel('本机账号', { exact: true }).fill(name);
  await page.getByLabel('本机口令').fill(pass);
  await page.getByRole('button', { name: '创建本机账号', exact: true }).click();
  try {
    await expect(page.getByRole('button', { name: '开始聊天' })).toBeVisible();
    await page.getByRole('button', { name: '开始聊天' }).click();
    await page.waitForURL(/\/local\/.+/);
    const message = page.getByLabel('消息', { exact: true });
    const submit = page.getByRole('button', { name: '发送', exact: true });
    // Count replies, not paragraphs: the model may answer in several.
    const replies = page.locator('[data-reply-kind="normal"]');
    const word = `榛果${Math.floor(Math.random() * 900 + 100)}`;
    await message.fill(`我给今天的手工风筝起了个代号叫「${word}」。请为它写一句短短的祝福。`);
    await submit.click();
    await expect(replies).toHaveCount(1, { timeout: 65000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await message.fill('我的风筝代号是什么？只回答完整的代号，保留阿拉伯数字。');
    await submit.click();
    await expect(replies.nth(1)).toContainText(word, { timeout: 65000 });
    expect((await page.request.get('/api/chat/conversations')).status()).toBe(401);
    await page.route('**/api/local/model', route => route.fulfill({ json: { model: 'qwen3:8b', state: 'offline' } }));
    await message.fill('离线时保留这条草稿');
    await expect(primary(page).getByText(/模型离线/)).toBeVisible({ timeout: 10000 });
    await expect(submit).toBeDisabled();
    await expect(message).toHaveValue('离线时保留这条草稿');
    await page.unroute('**/api/local/model');
    await expect(submit).toBeEnabled({ timeout: 10000 });
  } finally {
    await erase(page, name);
  }
});

test('本机 Qwen · 编辑智能体后跨会话体现风格，并保持另一账号隔离', async ({ page, context, browser, baseURL }) => {
  test.skip(process.env.MOMO_TEST_OLLAMA !== '1', '需要本地开发栈和 qwen3:8b');
  test.setTimeout(360000);
  const button = (name?) => page.getByRole('button', { name, exact: true });
  const controlContext = await browser.newContext({
    baseURL,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    viewport: { width: 1440, height: 900 }
  });
  const control = await controlContext.newPage();
  let controlUser: string | undefined;
  try {
    controlUser = await register(control, 'agent-control');
    await localPage(control);
    await control.getByRole('button', { name: '开始聊天' }).click();
    await control.waitForURL(/\/local\/.+/);
    const user = await register(page, 'agent');
    try {
      await localPage(page);
      await button('智能体设置').click();
      const dialog = page.getByRole('dialog', { name: '智能体设置' });
      await dialog.getByLabel('智能体名称').fill('松果');
      await dialog.getByLabel('角色介绍').fill('擅长陪人阅读的旅行搭档');
      await dialog.getByLabel('说话风格').fill('回复必须只用一句中文，并以“松果在听：”开头。');
      await button('保存设置').click();
      await expect(page.getByText('你好，我是 松果')).toBeVisible();
      await page.reload({ waitUntil: 'domcontentloaded' });
      await button('智能体设置').click();
      await expect(dialog.getByLabel('角色介绍')).toHaveValue('擅长陪人阅读的旅行搭档');
      await expect(dialog.getByLabel('说话风格')).toHaveValue('回复必须只用一句中文，并以“松果在听：”开头。');
      await button('恢复默认').click();
      await expect(dialog.getByLabel('智能体名称')).toHaveValue('Momo');
      await button('取消').click();
      await enableMemory(page);
      await button('新建会话').click();
      const box = page.getByLabel('消息', { exact: true });
      await expect(box).toHaveAttribute('placeholder', '给 松果 发消息…');
      const { ask, next } = conversation(page);
      const styledReply = await ask('请用一句话介绍你自己。');
      expect(styledReply).toMatch(/^松果在听：/u);
      const controlReply = await conversation(control).ask('请用一句话介绍你自己。');
      expect(controlReply).not.toContain('松果在听：');
      const controlProfile = await (await control.request.get('/api/local/conversations')).json();
      expect(controlProfile.agent).toMatchObject({ name: 'Momo' });
      expect(controlProfile.agent.style).not.toContain('松果在听：');
      await next();
      await ask('我的名字是柚宁。');
      await next();
      expect(await ask('我叫什么')).toContain('柚宁');
      expect(await ask('你叫什么名字？')).toContain('松果');
      expect(await ask('我叫什么名字')).toContain('柚宁');
      await ask('以后叫我 Jimmy');
      await next();
      expect(await ask('我叫什么')).toContain('Jimmy');
      await memory(page).getByRole('button', { name: '刷新记忆' }).click();
      await expect(page.getByText('称呼 · Jimmy')).toBeVisible();
      await expect(button('忘记称呼')).toHaveCount(2);
      await button('忘记称呼').first().click();
      await button('确认删除').click();
      await expect(toast(page, '已停止使用相关数据')).toBeVisible();
      await next();
      const unknown = await ask('我叫什么');
      expect(unknown).not.toMatch(/柚宁|Jimmy|松果/);
      expect(unknown).toMatch(/不知道|不确定|没有/);
      const other = await context.newPage();
      await other.goto(page.url());
      await expect(primary(other).getByRole('button', { name: '编辑智能体 松果' })).toBeVisible();
      await box.fill('还没发出的草稿');
      await primary(page).getByRole('button', { name: '编辑智能体 松果' }).click();
      await button('恢复默认').click();
      await button('保存设置').click();
      await expect(primary(page).getByRole('button', { name: '编辑智能体 Momo' })).toBeVisible();
      await expect(box).toHaveValue('还没发出的草稿');
      await expect(primary(other).getByRole('button', { name: '编辑智能体 Momo' })).toBeVisible();
      await other.close();
    } finally {
      await erase(page, user);
    }
  } finally {
    if (controlUser) await erase(control, controlUser);
    await controlContext.close();
  }
});

test('本机 Qwen · Q01–11 多次搬家、间接兴趣和遗忘', async ({ page }) => {
  test.skip(process.env.MOMO_TEST_OLLAMA !== '1', '需要本地开发栈和 qwen3:8b');
  test.setTimeout(360000);
  const user = await register(page, 'recall');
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
    await erase(page, user, 'city');
    expect(await fresh('我以前住在哪个城市？')).not.toMatch(/苏州|杭州|宁波/);
  } finally {
    await erase(page, user);
  }
});

test('本机 Qwen · 颜色与摄影分别记忆、更正及单独忘记', async ({ page }) => {
  test.skip(process.env.MOMO_TEST_OLLAMA !== '1', '需要本地开发栈和 qwen3:8b');
  test.setTimeout(240000);
  const button = (name?) => page.getByRole('button', { name, exact: true });
  const user = await register(page, 'color');
  try {
    await localPage(page);
    await enableMemory(page);
    const { ask, next } = conversation(page);
    const fresh = async (input?) => {
      await next();
      return ask(input);
    };
    await fresh('我最喜欢的颜色是紫色。');
    await ask('我喜欢摄影。');
    await memory(page).getByRole('button', { name: '刷新记忆' }).click();
    await expect(page.getByText('喜欢的颜色 · 紫色')).toBeVisible();
    await expect(page.getByText('个人偏好 · 摄影')).toBeVisible();
    const first = await fresh('你还记得我喜欢什么颜色吗？');
    expect(first).toContain('紫色');
    expect(first).not.toContain('摄影');
    await ask('我现在更喜欢蓝色了。');
    expect(await fresh('我最喜欢的颜色是什么？')).toContain('蓝色');
    expect(await fresh('我以前喜欢什么颜色？')).toContain('紫色');
    await memory(page).getByRole('button', { name: '刷新记忆' }).click();
    await button('忘记喜欢的颜色').first().click();
    await button('确认删除').click();
    await expect(toast(page, '已停止使用相关数据')).toBeVisible();
    const unknown = await fresh('我喜欢什么颜色？');
    expect(unknown).toMatch(/不确定|不知道|没有/);
    expect(unknown).not.toMatch(/蓝色|紫色|摄影/);
    expect(await fresh('我的爱好是什么？')).toContain('摄影');
  } finally {
    await erase(page, user);
  }
});

test('本机 Qwen · 010 首答定色，区分角色、用户和朋友，不记临时配色和引语', async ({ page }) => {
  test.skip(process.env.MOMO_TEST_OLLAMA !== '1', '需要本地开发栈和 qwen3:8b');
  test.setTimeout(360000);
  const user = await register(page, 'companion');
  try {
    await localPage(page);
    await enableMemory(page);
    const { ask, next } = conversation(page);
    const profile = async () => {
      const response = await page.request.get('/api/local/conversations');
      expect(response.status()).toBe(200);
      return (await response.json()).agent;
    };
    const examples = async () => {
      await ask('临时给这张海报选红色吧。');
      await ask('请引用这句话：「我最喜欢绿色」。');
      await ask('我猜你最喜欢粉色。');
      const data = await page.request.get('/api/local/memory');
      expect(data.status()).toBe(200);
      expect((await data.json()).facts.filter(fact => fact.fact_key === 'color')).toHaveLength(0);
    };
    await next();
    await examples();
    expect((await profile()).rememberedFavoriteColor).toBeUndefined();
    const question = '你最喜欢的颜色是什么颜色啊？';
    const first = await ask(question);
    const original = await profile();
    const role = original.rememberedFavoriteColor;
    expect(typeof role).toBe('string');
    expect(first).toContain(role);
    expect(original.rememberedFavoriteColorSource).toBe(4);
    expect(await ask(question)).toContain(role);
    expect(await profile()).toEqual(original);
    await page.getByRole('button', { name: '智能体设置', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '智能体设置' });
    await expect(dialog.getByText(`对话记忆：${role}`, { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: '关闭设置' }).click();
    await examples();
    expect(await profile()).toEqual(original);
    await next();
    // Pick controls only after the real first answer. Never replace an inconclusive first choice.
    const [mine, friend] = ['紫色', '绿色', '橙色', '红色'].filter(color => !role.includes(color));
    await ask(`我喜欢${mine}，我朋友喜欢${friend}。`);
    const about = memory(page).getByRole('region', { name: '关于我' });
    await expect(about.getByText(`喜欢的颜色：${mine}`, { exact: true })).toBeVisible({ timeout: 10000 });
    await expect(about).not.toContainText(role);
    await expect(about).not.toContainText(friend);
    const userAnswer = await ask('我喜欢什么颜色？');
    expect(userAnswer).toContain(mine);
    expect(userAnswer).not.toContain(role);
    expect(userAnswer).not.toContain(friend);
    expect(await ask('你呢？')).toContain(role);
    const comparison = await ask('我们喜欢的颜色一样吗？');
    expect(comparison).toContain('不一样');
    expect(comparison).toContain(`你喜欢${mine}`);
    expect(comparison).toContain(`我喜欢${role}`);
    expect(await profile()).toEqual(original);
    const answer = await page.request.get('/api/local/memory');
    expect(answer.status()).toBe(200);
    const colors = (await answer.json()).facts.filter(fact => fact.fact_key === 'color');
    expect(colors).toHaveLength(1);
    expect(colors[0]).toMatchObject({ source_no: 9, state: 'confirmed', value: mine });
  } finally {
    await erase(page, user);
  }
});
