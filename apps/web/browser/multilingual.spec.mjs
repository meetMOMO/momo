import { expect, test } from '@playwright/test';

// The date assertions follow the browser's fixed test timezone.
test.use({ timezoneId: 'Asia/Shanghai' });

const account = {
  user: 'synthetic-a',
  agent: {
    name: 'Ember',
    description: 'A thoughtful companion',
    style: 'Brief and warm',
    version: 1
  },
  conversations: []
};

const memory = {
  enabled: true,
  facts: [
    {
      fact_key: 'color',
      value: 'purple',
      source_no: 7,
      turn_id: 'turn-7',
      conversation_id: 'conversation-1',
      state: 'active',
      active: true,
      overdue: false,
      valid_from: '2026-12-17T00:00:00.000Z',
      valid_until: null
    }
  ]
};

const channels = {
  user: 'synthetic-a',
  available: { greeting: true, speech: true },
  greeting: false,
  speech: false,
  paused: true,
  inbox: [{ id: 'greeting-1', body: 'A synthetic greeting', read_at: null }]
};

function json(route, value, status = 200) {
  return route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(value)
  });
}

async function mockChatApi(page, options = {}) {
  const state = {
    channels: structuredClone(channels),
    failMemory: options.failMemory ?? false,
    failAgent: options.failAgent ?? false,
    failSpeech: options.failSpeech ?? false,
    failGreeting: options.failGreeting ?? false
  };

  await page.route('**/api/chat/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/chat', '') || '/';
    const method = request.method();

    if (method === 'GET' && path === '/conversations') return json(route, account);
    if (method === 'GET' && path === '/memory') {
      return state.failMemory ? json(route, { error: 'memory unavailable' }, 503) : json(route, memory);
    }
    if (method === 'GET' && path === '/channels') return json(route, state.channels);
    if (method === 'PUT' && path === '/agent') {
      return state.failAgent ? json(route, { error: 'invalid name' }, 400) : json(route, account.agent);
    }
    if (method === 'PUT' && path === '/speech') {
      if (state.failSpeech) return json(route, { error: 'speech unavailable' }, 503);
      state.channels.speech = JSON.parse(request.postData() ?? '{}').enabled === true;
      return route.fulfill({ status: 204 });
    }
    if (method === 'PUT' && path === '/greeting') {
      if (state.failGreeting) return json(route, { error: 'greeting unavailable' }, 503);
      state.channels.greeting = JSON.parse(request.postData() ?? '{}').enabled === true;
      return route.fulfill({ status: 204 });
    }
    if (method === 'POST' && path === '/greeting/resume') {
      state.channels.paused = false;
      return route.fulfill({ status: 204 });
    }
    if (method === 'POST' && /^\/greeting\/[^/]+\/read$/.test(path)) return route.fulfill({ status: 204 });

    return json(route, { error: `unmocked ${method} ${path}` }, 404);
  });

  return state;
}

function seedLanguage(page, language) {
  return page.addInitScript(value => {
    globalThis.localStorage.setItem('ember.ui.language', value);
  }, language);
}

function browserDate(iso, language) {
  return new Date(iso).toLocaleDateString(language === 'en' ? 'en-US' : 'zh-CN');
}

test('界面语言选择写入 localStorage，并在刷新后恢复', async ({ page }) => {
  await page.addInitScript(() => {
    if (!globalThis.sessionStorage.getItem('multilingual-language-seeded')) {
      globalThis.localStorage.setItem('ember.ui.language', 'zh-CN');
      globalThis.sessionStorage.setItem('multilingual-language-seeded', '1');
    }
  });
  await mockChatApi(page);
  await page.goto('/chat');

  await expect(page.getByLabel('界面语言', { exact: true })).toHaveValue('zh-CN');
  await expect(page.getByRole('button', { name: '记忆与数据', exact: true })).toBeVisible();

  await page.getByLabel('界面语言', { exact: true }).selectOption('en');
  await expect(page.getByLabel('Interface language', { exact: true })).toHaveValue('en');
  await expect(page.getByRole('button', { name: 'Memory & data', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Greetings and speech', exact: true })).toBeVisible();
  await expect(page.evaluate(() => globalThis.localStorage.getItem('ember.ui.language'))).resolves.toBe('en');

  await page.reload();
  await expect(page.getByLabel('Interface language', { exact: true })).toHaveValue('en');
  await expect(page.getByRole('button', { name: 'Agent settings', exact: true })).toBeVisible();

  await page.getByLabel('Interface language', { exact: true }).selectOption('zh-CN');
  await expect(page.getByLabel('界面语言', { exact: true })).toHaveValue('zh-CN');
  await expect(page.evaluate(() => globalThis.localStorage.getItem('ember.ui.language'))).resolves.toBe('zh-CN');
});

test('记忆日期、角色设置、问候和语音面板跟随界面语言切换', async ({ page }) => {
  await seedLanguage(page, 'en');
  await mockChatApi(page);
  await page.goto('/chat');

  const channelsPanel = page.getByRole('region', { name: 'Greetings and speech', exact: true });
  await expect(
    channelsPanel.getByRole('checkbox', { name: 'Read new replies aloud · synthetic speech' })
  ).toBeVisible();
  await expect(channelsPanel.getByRole('checkbox', { name: 'Allow in-app greetings' })).toBeVisible();
  await expect(channelsPanel.getByText('Greetings · 1 unread')).toBeVisible();

  await page.getByRole('button', { name: 'Memory & data', exact: true }).click();
  await expect(page.getByRole('heading', { name: /^Memory & data/ })).toBeVisible();
  await expect(page.getByText('Favorite color · purple', { exact: true })).toBeVisible();
  await expect(page.getByText(/Source message #7.*12\/17\/2026/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh memory', exact: true })).toBeVisible();

  await page.getByLabel('Interface language', { exact: true }).selectOption('zh-CN');
  await expect(page.getByRole('heading', { name: /^记忆与数据/ })).toBeVisible();
  await expect(page.getByText('喜欢的颜色 · purple', { exact: true })).toBeVisible();
  await expect(
    page.getByText(new RegExp(`来源消息 #7.*${browserDate(memory.facts[0].valid_from, 'zh-CN')}`))
  ).toBeVisible();
  await expect(page.getByRole('button', { name: '刷新记忆', exact: true })).toBeVisible();

  await page.getByRole('button', { name: '返回对话', exact: true }).click();
  await page.getByRole('button', { name: '智能体设置', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: '智能体设置', exact: true })).toBeVisible();
  await expect(dialog.getByLabel('智能体名称', { exact: true })).toHaveValue('Ember');
  await expect(dialog.getByRole('button', { name: '关闭设置', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '关闭设置', exact: true }).click();

  await page.getByLabel('界面语言', { exact: true }).selectOption('en');
  await page.getByRole('button', { name: 'Agent settings', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Agent settings', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog').getByLabel('Agent name', { exact: true })).toHaveValue('Ember');
});

test('记忆、角色和频道错误提示及可访问名称跟随语言切换', async ({ page }) => {
  await seedLanguage(page, 'en');
  await mockChatApi(page, { failMemory: true, failAgent: true, failSpeech: true, failGreeting: true });
  await page.goto('/chat');

  await expect(page.getByRole('region', { name: 'Greetings and speech', exact: true })).toBeVisible();
  await expect(page.getByLabel('Interface language', { exact: true })).toHaveValue('en');
  await page.getByRole('button', { name: 'Memory & data', exact: true }).click();
  await expect(page.locator('.memory-panel').getByRole('alert')).toHaveText(
    'Could not access memory. Return to chat and confirm that you are signed in.'
  );
  await expect(page.getByRole('button', { name: 'Refresh memory', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Back to chat', exact: true }).click();
  const channelsPanel = page.getByRole('region', { name: 'Greetings and speech', exact: true });
  await channelsPanel.getByRole('checkbox', { name: 'Read new replies aloud · synthetic speech' }).click();
  await expect(channelsPanel.getByRole('alert')).toHaveText('The action did not complete. Try again.');

  await page.getByRole('button', { name: 'Agent settings', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Agent name', { exact: true }).fill('Bad name');
  await dialog.getByRole('button', { name: 'Save settings', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText(
    'The name must start with a letter or number and may include spaces, dots, hyphens and underscores.'
  );
  await dialog.getByRole('button', { name: 'Close settings', exact: true }).click();

  await page.getByLabel('Interface language', { exact: true }).selectOption('zh-CN');
  await expect(page.getByRole('button', { name: '记忆与数据', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '记忆与数据', exact: true }).click();
  await expect(page.locator('.memory-panel').getByRole('alert')).toHaveText('无法访问记忆，请返回聊天确认登录状态。');
  await page.getByRole('button', { name: '返回对话', exact: true }).click();

  const chineseChannels = page.getByRole('region', { name: '问候与语音', exact: true });
  await chineseChannels.getByRole('checkbox', { name: '自动朗读新回复 · 合成语音' }).click();
  await expect(chineseChannels.getByRole('alert')).toHaveText('操作未完成，请重试。');

  await page.getByRole('button', { name: '智能体设置', exact: true }).click();
  const chineseDialog = page.getByRole('dialog');
  await chineseDialog.getByLabel('智能体名称', { exact: true }).fill('坏名字');
  await chineseDialog.getByRole('button', { name: '保存设置', exact: true }).click();
  await expect(chineseDialog.getByRole('alert')).toHaveText('名称请以文字或数字开头，可包含空格、点、短横线和下划线。');
});
