import { expect, test } from '@playwright/test';

test.use({ locale: 'zh-CN', viewport: { width: 1000, height: 720 } });

const account = { user: 'local:demo', conversations: [{ id: 'first' }] };
const ollama = { provider: 'ollama', model: 'demo-local', state: 'ready' };
const openai = { provider: 'openai', model: 'demo-cloud', state: 'ready' };
const both = { ...openai, options: [ollama, openai] };
const history = { replies: [], pending: [], cursor: 0, dataVersion: 1, revision: 0, more: false };

async function mockApi(page?) {
  const state: any = { account, model: both, modelChecks: 0, turns: [], conflictModel: null };
  await page.route('**/api/**', route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/model')) {
      state.modelChecks++;
      return route.fulfill(state.model ? { json: state.model } : { status: 503 });
    }
    if (path.endsWith('/conversations')) {
      return route.fulfill(state.account ? { json: state.account } : { status: 401 });
    }
    if (path.endsWith('/events')) return route.fulfill({ status: 204 });
    if (path.endsWith('/channels')) {
      return route.fulfill({ json: { user: state.account.user, available: { greeting: false, speech: false } } });
    }
    if (path.endsWith('/turns')) {
      if (request.method() === 'GET') return route.fulfill({ json: history });
      state.turns.push(request.postDataJSON());
      if (state.conflictModel) {
        state.model = state.conflictModel;
        state.conflictModel = null;
        return route.fulfill({ status: 409 });
      }
      return route.fulfill({ status: 202, json: {} });
    }
    return route.fulfill({ status: 404 });
  });
  return state;
}

// Before the login it stands above the form, after it in the sidebar.
const mainPanel = (page?) => page.locator('.login-panel, .sidebar-settings');
const picker = (page?) => mainPanel(page).getByLabel('聊天模型', { exact: true });
const message = (page?) => page.getByLabel('消息', { exact: true });
const send = (page?) => page.getByRole('button', { name: '发送', exact: true });
const preference = (page?) => page.evaluate(() => globalThis.localStorage.getItem('momo.chat.provider'));

async function switchToEnglish(page) {
  await page.locator('.sidebar-settings').getByLabel('界面语言').selectOption('en');
}

test('本机预热仅在登录后、回到页面时触发，模型状态轮询不重复请求', async ({ page }) => {
  const state = await mockApi(page);
  const local = { ...ollama, warmup: true };
  state.model = { ...local, options: [local, openai] };
  state.account = null;
  let calls = 0;
  await page.route('**/api/local/model/warmup', route => {
    calls++;
    return route.fulfill({ status: 204 });
  });
  await page.route('**/api/local/login', route => {
    state.account = account;
    return route.fulfill({ json: {} });
  });
  await page.goto('/local/first');
  await expect(picker(page)).toHaveValue('ollama');
  await page.getByLabel('本机账号', { exact: true }).fill('demo');
  await page.getByLabel('本机口令', { exact: true }).fill('sample-password');
  expect(calls).toBe(0);
  await page.getByRole('button', { name: '创建本机账号', exact: true }).click();
  await expect.poll(() => calls).toBe(1);

  // A changed cloud label confirms that the next poll has rendered the same selected local model.
  state.model = { ...local, options: [local, { ...openai, model: 'updated-cloud' }] };
  const models = picker(page);
  await expect(models.locator('option')).toHaveText(['本机 · demo-local', 'OpenAI · updated-cloud'], {
    timeout: 10000
  });
  expect(calls).toBe(1);
  await page.evaluate(() => {
    for (const hidden of [true, false]) {
      Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    }
  });
  await expect.poll(() => calls).toBe(2);
  await models.selectOption('openai');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await message(page).fill('cloud');
  await send(page).click();
  await expect(message(page)).toHaveValue('');
  expect(calls).toBe(2);
});

test('旧服务或本机模型离线时不请求预热', async ({ page }) => {
  const state = await mockApi(page);
  let calls = 0;
  await page.route('**/api/local/model/warmup', route => {
    calls++;
    return route.fulfill({ status: 204 });
  });
  for (const local of [ollama, { ...ollama, warmup: true, state: 'offline' }]) {
    state.model = { ...local, options: [local] };
    await page.goto('/local/first');
    await expect(page.locator('.sidebar-settings .model-picker')).toHaveAttribute('data-state', local.state);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await message(page).fill('draft');
    expect(calls).toBe(0);
  }
});

test('切换到本机只发空的预热请求，预热等待或失败均不阻塞聊天', async ({ page }) => {
  const state = await mockApi(page);
  state.model = { ...openai, options: [{ ...ollama, warmup: true }, openai] };
  const pending = Promise.withResolvers<void>();
  const requests: { method: string; body: string | null }[] = [];
  await page.route('**/api/local/model/warmup', async route => {
    const request = route.request();
    requests.push({ method: request.method(), body: request.postData() });
    await pending.promise;
    return route.fulfill({ status: 503 });
  });
  const models = picker(page);
  await page.goto('/local/first');
  await expect(models).toHaveValue('openai');
  await message(page).fill('draft');
  expect(requests).toHaveLength(0);
  try {
    await models.selectOption('ollama');
    await expect.poll(() => requests).toEqual([{ method: 'POST', body: null }]);
    await send(page).click();
    await expect(message(page)).toHaveValue('');
  } finally {
    pending.resolve();
  }
  await message(page).fill('next');
  await send(page).click();
  await expect(message(page)).toHaveValue('');
  expect(state.turns).toEqual([
    { client_message_id: expect.any(String), input: 'draft' },
    { client_message_id: expect.any(String), input: 'next' }
  ]);
  expect(requests).toHaveLength(1);
});

async function expectOnlyOpenAI(page?) {
  await expect(mainPanel(page).getByText('OpenAI · demo-cloud', { exact: true })).toBeVisible({ timeout: 10000 });
  await expect(page.getByLabel('聊天模型', { exact: true })).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(/demo-local|Ollama|本机运行|缺少模型|首次加载模型/i);
}

test('登录和欢迎页跟随服务端默认值，仅记住手动选择的 provider', async ({ page }) => {
  const state = await mockApi(page);
  state.account = null;
  await page.goto('/local');
  await expect(page.getByLabel('本机账号', { exact: true })).toBeVisible();
  await expect(picker(page)).toHaveValue('openai');
  await expect(picker(page).locator('option')).toHaveText(['本机 · demo-local', 'OpenAI · demo-cloud']);
  expect(await preference(page)).toBeNull();
  state.account = { ...account, conversations: [] };
  state.model = { ...ollama, options: both.options };
  await page.reload();
  await expect(page.getByRole('button', { name: '开始聊天' })).toBeVisible();
  await expect(picker(page)).toHaveValue('ollama');
  await expect(page.locator('.welcome').getByLabel('聊天模型', { exact: true })).toHaveValue('ollama');
  expect(await preference(page)).toBeNull();
  await picker(page).selectOption('openai');
  expect(await preference(page)).toBe('openai');
  await switchToEnglish(page);
  state.model = { ...ollama, options: [ollama, { ...openai, model: 'new-cloud' }] };
  await page.reload();
  const english = mainPanel(page).getByLabel('Chat model', { exact: true });
  await expect(english).toHaveValue('openai');
  await expect(english.locator('option')).toHaveText(['Local · demo-local', 'OpenAI · new-cloud']);
});

test('聊天中切换模型保留草稿，下一次发送使用选中模型', async ({ page }) => {
  const state = await mockApi(page);
  state.model = { ...ollama, options: both.options };
  await page.goto('/local/first');
  await expect(picker(page)).toHaveValue('ollama');
  await message(page).fill('first draft');
  await picker(page).selectOption('openai');
  await expect(message(page)).toHaveValue('first draft');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await message(page).press('Enter');
  await expect(message(page)).toHaveValue('');
  await message(page).fill('second draft');
  await picker(page).selectOption('ollama');
  await expect(message(page)).toHaveValue('second draft');
  await send(page).click();
  await expect(message(page)).toHaveValue('');
  expect(state.turns).toEqual([
    { client_message_id: expect.any(String), input: 'first draft', externalModel: openai.model },
    { client_message_id: expect.any(String), input: 'second draft' }
  ]);
  // On a phone the choice is in the menu.
  await page.setViewportSize({ width: 360, height: 720 });
  await expect(picker(page)).toBeHidden();
  await page.getByRole('button', { name: '会话与设置' }).click();
  await picker(page).selectOption('openai');
  expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth)).toBe(
    true
  );
});

test('轮询时本机选项消失，只显示 OpenAI，草稿等用户手动发送', async ({ page }) => {
  const state = await mockApi(page);
  await page.goto('/local/first');
  await picker(page).selectOption('ollama');
  await message(page).fill('keep this draft');
  state.model = { ...openai, options: [openai] };
  await expectOnlyOpenAI(page);
  await expect(message(page)).toHaveValue('keep this draft');
  await expect(send(page)).toBeEnabled();
  expect(state.turns).toHaveLength(0);
  expect(await preference(page)).toBe('ollama');
  await send(page).click();
  await expect(message(page)).toHaveValue('');
  expect(state.turns).toEqual([
    { client_message_id: expect.any(String), input: 'keep this draft', externalModel: openai.model }
  ]);
  state.model = both;
  await page.reload();
  await expect(picker(page)).toHaveValue('ollama');
});

test('旧数据仍含缺失或离线的本机模型时，登录、欢迎、聊天均只显示 OpenAI', async ({ page }) => {
  const state = await mockApi(page);
  await page.goto('/local/first');
  await picker(page).selectOption('ollama');
  for (const [current, status] of [
    [null, 'missing'],
    [{ ...account, conversations: [] }, 'offline'],
    [account, 'missing']
  ]) {
    state.account = current;
    const local = { ...ollama, state: status };
    state.model = { ...local, options: [local, openai] };
    await page.goto(current === account ? '/local/first' : '/local');
    await expectOnlyOpenAI(page);
    expect(await preference(page)).toBe('ollama');
  }
  await message(page).fill('manual');
  expect(state.turns).toHaveLength(0);
  await message(page).press('Enter');
  await expect(message(page)).toHaveValue('');
  expect(state.turns[0].externalModel).toBe(openai.model);
});

test('409 重新检查模型并保留输入，手动重发使用新编号和最新模型', async ({ page }) => {
  const state = await mockApi(page);
  state.conflictModel = { ...openai, options: [openai] };
  await page.goto('/local/first');
  await picker(page).selectOption('ollama');
  await message(page).fill('draft');
  await message(page).press('Enter');
  await expect(page.locator('.chat-center').getByRole('alert')).toContainText('核对当前模型');
  await expectOnlyOpenAI(page);
  await expect(message(page)).toHaveValue('draft');
  expect(state.modelChecks).toBeGreaterThan(1);
  expect(state.turns).toHaveLength(1);
  expect(state.turns[0]).not.toHaveProperty('externalModel');
  await send(page).click();
  await expect(message(page)).toHaveValue('');
  expect(state.turns[1]).toEqual({
    client_message_id: expect.any(String),
    input: 'draft',
    externalModel: openai.model
  });
  expect(state.turns[1].client_message_id).not.toBe(state.turns[0].client_message_id);
});

test('OpenAI 未配置时仅显示双语状态，恢复后保留草稿等待发送', async ({ page }) => {
  const state = await mockApi(page);
  state.model = { provider: 'openai', state: 'unconfigured', model: null, options: [] };
  await page.goto('/local/first');
  const status = page.locator('.sidebar-settings .model-picker');
  await expect(status).toHaveText('OpenAI · 未配置');
  await expect(page.getByLabel('聊天模型', { exact: true })).toHaveCount(0);
  await message(page).fill('draft');
  await expect(send(page)).toBeDisabled();
  await message(page).press('Enter');
  await switchToEnglish(page);
  await expect(status).toHaveText('OpenAI · Not configured');
  await expect(page.getByLabel('Chat model')).toHaveCount(0);
  const submit = page.getByRole('button', { name: 'Send', exact: true });
  await expect(submit).toBeDisabled();
  state.model = { ...openai, options: [openai] };
  await expect(status).toHaveText('OpenAI · demo-cloud', { timeout: 10000 });
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue('draft');
  await expect(submit).toBeEnabled();
  expect(state.turns).toHaveLength(0);
});

test('兼容无 options 的 OpenAI 状态，查询失败时不误报本机模型', async ({ page }) => {
  const state = await mockApi(page);
  state.model = { ...openai, state: 'offline' };
  await page.goto('/local/first');
  await expectOnlyOpenAI(page);
  await message(page).fill('draft');
  await expect(send(page)).toBeDisabled();
  state.model = null;
  await page.reload();
  await expect(mainPanel(page).getByText(/无法确认模型状态/)).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/本机运行|Ollama/i);
});

// MOMO-US-408 · the reply model the operator configured is the server's default receiver, so a message names no model.
test('外部回复模型显示为「外部」，发送不带 externalModel，仍请求预热', async ({ page }) => {
  const state = await mockApi(page);
  const external = { provider: 'external', model: 'qwen-plus-character', state: 'ready', warmup: true };
  state.model = { ...external, options: [external] };
  let warmups = 0;
  await page.route('**/api/local/model/warmup', route => {
    warmups++;
    return route.fulfill({ status: 204 });
  });
  await page.goto('/local/first');
  // A stored choice for a provider that is not offered falls back to the server default.
  await page.evaluate(() => globalThis.localStorage.setItem('momo.chat.provider', 'openai'));
  await page.reload();
  await expect(mainPanel(page).getByText('外部 · qwen-plus-character', { exact: true })).toBeVisible();
  await expect.poll(() => warmups).toBeGreaterThan(0);
  await message(page).fill('sample');
  await message(page).press('Enter');
  await expect(message(page)).toHaveValue('');
  expect(state.turns).toEqual([{ client_message_id: expect.any(String), input: 'sample' }]);
  expect(await preference(page)).toBe('openai');
  // Beside another receiver it can be picked, and still names no model.
  state.model = { ...external, options: [external, openai] };
  await expect(picker(page).locator('option')).toHaveText(['外部 · qwen-plus-character', 'OpenAI · demo-cloud'], {
    timeout: 10000
  });
  await picker(page).selectOption('external');
  await message(page).fill('again');
  await message(page).press('Enter');
  await expect(message(page)).toHaveValue('');
  expect(state.turns[1]).toEqual({ client_message_id: expect.any(String), input: 'again' });
  expect(await preference(page)).toBe('external');
});

for (const mode of ['legacy', 'ollama', 'chat']) {
  test(`${mode} 无模型下拉框，保持原消息格式`, async ({ page }) => {
    const state = await mockApi(page);
    state.model = mode === 'legacy' ? { model: ollama.model, state: 'ready' } : { ...ollama, options: [ollama] };
    await page.goto(mode === 'chat' ? '/chat/first' : '/local/first');
    if (mode !== 'chat') await expect(mainPanel(page).getByText('demo-local · 本机运行')).toBeVisible();
    await message(page).fill('sample');
    await expect(page.getByLabel('聊天模型', { exact: true })).toHaveCount(0);
    await message(page).press('Enter');
    await expect(message(page)).toHaveValue('');
    expect(state.turns).toEqual([{ client_message_id: expect.any(String), input: 'sample' }]);
    if (mode === 'chat') expect(state.modelChecks).toBe(0);
  });
}
