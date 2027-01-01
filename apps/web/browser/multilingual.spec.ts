import { expect, test } from '@playwright/test';
import { toast } from './overlays.ts';

// The date assertions follow the browser's fixed test timezone.
test.use({ timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 900 } });

const account = {
  user: 'synthetic-a',
  agent: {
    name: 'Momo',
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

function json(route?, value?, status = 200) {
  return route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(value)
  });
}

async function mockChatApi(page?, options: any = {}) {
  const state = {
    channels: structuredClone(channels),
    failMemory: options.failMemory ?? false,
    failAgent: options.failAgent ?? false,
    failSpeech: options.failSpeech ?? false,
    failGreeting: options.failGreeting ?? false,
    features: [],
    decisions: [],
    loggedIn: !options.loggedOut,
    logins: [],
    sent: [],
    replies: [],
    memoryChanges: [],
    deletions: [],
    memory: structuredClone(memory)
  };

  await page.route('**/api/chat/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/chat', '') || '/';
    const method = request.method();

    if (method === 'POST' && path === '/login') {
      state.logins.push(JSON.parse(request.postData() ?? '{}'));
      state.loggedIn = true;
      return json(route, { user: 'synthetic-a' });
    }
    if (method === 'GET' && path === '/conversations') {
      if (!state.loggedIn) return json(route, { error: 'unavailable' }, 401);
      return json(
        route,
        options.conversation
          ? { ...account, conversations: [{ id: 'conversation-1', created_at: '2026-12-17T00:00:00.000Z' }] }
          : account
      );
    }
    if (method === 'GET' && path === '/conversations/conversation-1/events')
      return route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: `event: change\ndata: ${JSON.stringify({ revision: state.replies.length })}\n\n`
      });
    if (method === 'GET' && path === '/conversations/conversation-1/turns')
      return json(route, {
        revision: state.replies.length,
        cursor: state.replies.length,
        more: false,
        replies: state.replies,
        pending: [],
        dataVersion: 1
      });
    if (method === 'POST' && path === '/conversations/conversation-1/turns') {
      const body = JSON.parse(request.postData() ?? '{}');
      state.sent.push(body);
      state.replies.push({
        reply_id: `reply-${state.replies.length + 1}`,
        client_message_id: body.client_message_id,
        input: body.input,
        reply: 'Purple sounds calm. 紫色很安静。',
        kind: 'normal',
        cursor: state.replies.length + 1
      });
      return json(route, { id: 'turn-1', state: 'queued' }, 202);
    }
    if (method === 'GET' && path === '/memory') {
      if (state.failMemory) return json(route, { error: 'memory unavailable' }, 503);
      return json(route, options.candidates ? { ...state.memory, ...options.candidates(state) } : state.memory);
    }
    if (method === 'PUT' && path === '/memory') {
      const body = JSON.parse(request.postData() ?? '{}');
      state.memoryChanges.push(body);
      state.memory.enabled = body.enabled;
      return route.fulfill({ status: 204 });
    }
    if (method === 'POST' && path === '/deletions/preview') {
      const { key } = JSON.parse(request.postData() ?? '{}');
      return json(route, {
        key,
        revision: 'a'.repeat(64),
        turns: [7],
        extras: [],
        fragments: [{ source: 7, required: true, snippet: 'My favourite colour is purple.' }],
        facts: 1,
        files: 0
      });
    }
    if (method === 'POST' && path === '/deletions') {
      state.deletions.push(JSON.parse(request.postData() ?? '{}'));
      state.memory.facts = [];
      return json(
        route,
        { id: '00000000-0000-4000-8000-000000000001', proof: '00000000-0000-4000-8000-000000000002' },
        201
      );
    }
    if (method === 'POST' && /^\/deletions\/[^/]+\/status$/.test(path))
      return json(route, {
        disabled: true,
        complete: false,
        stages: [{ operation: 'online', state: 'queued', overdue: false }]
      });
    if (method === 'PUT' && path === '/memory/features') {
      state.features.push(JSON.parse(request.postData() ?? '{}'));
      return route.fulfill({ status: 204 });
    }
    if (method === 'POST' && /^\/candidates\/[^/]+\/[a-z]+$/.test(path)) {
      state.decisions.push({ path, body: JSON.parse(request.postData() ?? '{}') });
      return json(route, { ok: true });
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

function seedLanguage(page?, language?) {
  return page.addInitScript(value => {
    globalThis.localStorage.setItem('momo.ui.language', value);
  }, language);
}

test('界面语言选择写入 localStorage，并在刷新后恢复', async ({ page }) => {
  await page.addInitScript(() => {
    if (!globalThis.sessionStorage.getItem('multilingual-language-seeded')) {
      globalThis.localStorage.setItem('momo.ui.language', 'zh-CN');
      globalThis.sessionStorage.setItem('multilingual-language-seeded', '1');
    }
  });
  await mockChatApi(page);
  await page.goto('/chat');

  await expect(page.getByLabel('界面语言', { exact: true })).toHaveValue('zh-CN');
  await expect(page.getByRole('region', { name: '记忆与数据', exact: true })).toBeVisible();

  await page.getByLabel('界面语言', { exact: true }).selectOption('en');
  await expect(page.getByLabel('Interface language', { exact: true })).toHaveValue('en');
  await expect(page.getByRole('region', { name: 'Memory & data', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Momo may speak first', exact: true })).toBeVisible();
  await expect(page.evaluate(() => globalThis.localStorage.getItem('momo.ui.language'))).resolves.toBe('en');

  await page.reload();
  await expect(page.getByLabel('Interface language', { exact: true })).toHaveValue('en');
  await expect(page.getByRole('button', { name: 'Agent settings', exact: true })).toBeVisible();

  await page.getByLabel('Interface language', { exact: true }).selectOption('zh-CN');
  await expect(page.getByLabel('界面语言', { exact: true })).toHaveValue('zh-CN');
  await expect(page.evaluate(() => globalThis.localStorage.getItem('momo.ui.language'))).resolves.toBe('zh-CN');
});

test('记忆日期、问候和智能体设置中的朗读选项跟随界面语言切换', async ({ page }) => {
  await seedLanguage(page, 'en');
  await mockChatApi(page);
  await page.goto('/chat');

  const channelsPanel = page.getByRole('region', { name: 'Momo may speak first', exact: true });
  await expect(channelsPanel.getByRole('checkbox', { name: 'Momo may speak first' })).toBeVisible();
  await expect(channelsPanel.getByText('the day after a plan you confirmed', { exact: false })).toBeVisible();

  await expect(page.getByRole('heading', { name: /^Memory & data/ })).toBeVisible();
  await expect(page.getByText('Favorite color · purple', { exact: true })).toBeVisible();
  await expect(page.getByText(/Source message #7.*12\/17\/2026/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh memory', exact: true })).toBeVisible();

  await page.getByLabel('Interface language', { exact: true }).selectOption('zh-CN');
  await expect(page.getByRole('heading', { name: /^记忆与数据/ })).toBeVisible();
  await expect(page.getByText('喜欢的颜色 · purple', { exact: true })).toBeVisible();
  await expect(page.getByText(/来源消息 #7.*2026\/12\/17/)).toBeVisible();
  await expect(page.getByRole('button', { name: '刷新记忆', exact: true })).toBeVisible();

  await expect(page.getByRole('region', { name: 'Momo 可以先开口', exact: true })).toContainText('你确认过的安排过后');
  await page.getByRole('button', { name: '智能体设置', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: '智能体设置', exact: true })).toBeVisible();
  await expect(dialog.getByLabel('智能体名称', { exact: true })).toHaveValue('Momo');
  await expect(dialog.getByRole('checkbox', { name: '自动朗读新回复', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '关闭设置', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '关闭设置', exact: true }).click();

  await page.getByLabel('界面语言', { exact: true }).selectOption('en');
  await page.getByRole('button', { name: 'Agent settings', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Agent settings', exact: true })).toBeVisible();
  await expect(dialog.getByLabel('Agent name', { exact: true })).toHaveValue('Momo');
  await expect(dialog.getByRole('checkbox', { name: 'Read new replies aloud', exact: true })).toBeVisible();
});

test('记忆、角色和频道错误提示及可访问名称跟随语言切换', async ({ page }) => {
  await seedLanguage(page, 'en');
  await mockChatApi(page, { failMemory: true, failAgent: true, failSpeech: true, failGreeting: true });
  await page.goto('/chat');

  await expect(page.getByLabel('Interface language', { exact: true })).toHaveValue('en');
  const memoryPanel = page.getByRole('region', { name: 'Memory & data', exact: true });
  await expect(memoryPanel.getByRole('alert')).toHaveText(
    'Could not access memory. Return to chat and confirm that you are signed in.'
  );
  await expect(page.getByRole('button', { name: 'Refresh memory', exact: true })).toBeVisible();

  const channelsPanel = page.getByRole('region', { name: 'Momo may speak first', exact: true });
  const greeting = channelsPanel.getByRole('checkbox', { name: 'Momo may speak first' });
  await greeting.click();
  await expect(toast(page, 'The action did not complete. Try again.')).toBeVisible();
  await expect(greeting).not.toBeChecked();

  await page.getByRole('button', { name: 'Agent settings', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const speech = dialog.getByRole('checkbox', { name: 'Read new replies aloud', exact: true });
  await speech.click();
  await expect(toast(page, 'Could not update read-aloud settings. Try again.')).toBeVisible();
  await expect(speech).not.toBeChecked();
  await dialog.getByLabel('Agent name', { exact: true }).fill('Bad name');
  await dialog.getByRole('button', { name: 'Save settings', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText(
    'The name must start with a letter or number and may include spaces, dots, hyphens and underscores.'
  );
  await dialog.getByRole('button', { name: 'Close settings', exact: true }).click();

  await page.getByLabel('Interface language', { exact: true }).selectOption('zh-CN');
  const chineseMemory = page.getByRole('region', { name: '记忆与数据', exact: true });
  await expect(chineseMemory.getByRole('alert')).toHaveText('无法访问记忆，请返回聊天确认登录状态。');

  const chineseChannels = page.getByRole('region', { name: 'Momo 可以先开口', exact: true });
  const chineseGreeting = chineseChannels.getByRole('checkbox', { name: 'Momo 可以先开口' });
  await chineseGreeting.click();
  await expect(toast(page, '操作未完成，请重试。')).toBeVisible();
  await expect(chineseGreeting).not.toBeChecked();

  await page.getByRole('button', { name: '智能体设置', exact: true }).click();
  const chineseSpeech = dialog.getByRole('checkbox', { name: '自动朗读新回复', exact: true });
  await chineseSpeech.click();
  await expect(toast(page, '未能更新朗读设置，请重试。')).toBeVisible();
  await expect(chineseSpeech).not.toBeChecked();
  await dialog.getByLabel('智能体名称', { exact: true }).fill('坏名字');
  await dialog.getByRole('button', { name: '保存设置', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText('名称请以文字或数字开头，可包含空格、点、短横线和下划线。');
});

test('106/107 · 记忆页列出待确认变化，修改、确认、拒绝和撤回都带当前版本', async ({ page }) => {
  await seedLanguage(page, 'zh-CN');
  const state = await mockChatApi(page, {
    candidates: () => ({
      reflection: true,
      events: true,
      timezone: 'Asia/Shanghai',
      candidates: [
        {
          id: 'event-1',
          kind: 'event',
          state: 'proposed',
          proposal: { title: '办摄影展', date: '2026-12-26' },
          revision: 0,
          source_no: 9,
          conversation_id: 'conversation-1',
          expired: false
        },
        {
          id: 'habit-1',
          kind: 'habit',
          state: 'confirmed',
          proposal: { category: 'fewer_questions', scope: 'everyday_sharing' },
          revision: 1,
          source_no: 4,
          conversation_id: 'conversation-1',
          expired: false
        }
      ]
    })
  });
  await page.goto('/chat');
  await expect(page.getByRole('checkbox', { name: '对话后整理有日期的安排（试验）' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: '学习我确认过的交流习惯' })).toBeChecked();
  await expect(page.getByRole('heading', { name: '待确认的记忆变化' })).toBeVisible();
  await expect(page.getByText('安排 · 2026-12-26 · 办摄影展')).toBeVisible();
  await expect(page.getByText(/交流习惯 · 我分享日常小事时/)).toBeVisible();

  await page.getByRole('button', { name: '确认', exact: true }).click();
  await expect
    .poll(() => state.decisions.at(-1))
    .toEqual({ path: '/candidates/event-1/confirm', body: { revision: 0 } });
  await page.getByLabel('内容').fill('第一次摄影展');
  await page.getByRole('button', { name: '保存修改' }).click();
  await expect
    .poll(() => state.decisions.at(-1))
    .toEqual({ path: '/candidates/event-1/edit', body: { revision: 0, title: '第一次摄影展', date: '2026-12-26' } });
  await page.getByRole('button', { name: '拒绝' }).click();
  await expect
    .poll(() => state.decisions.at(-1))
    .toEqual({ path: '/candidates/event-1/reject', body: { revision: 0 } });
  await page.getByRole('button', { name: '撤回' }).click();
  await expect
    .poll(() => state.decisions.at(-1))
    .toEqual({ path: '/candidates/habit-1/withdraw', body: { revision: 1 } });
  // The mock keeps returning the same state, so only the request is checked.
  await page.getByRole('checkbox', { name: '学习我确认过的交流习惯' }).click();
  await expect.poll(() => state.features.at(-1)).toEqual({ reflection: false });
});

test('007.5 · 页面标明的语言跟着界面语言，读屏用对的声音念', async ({ page }) => {
  await seedLanguage(page, 'en');
  await mockChatApi(page, { conversation: true });
  await page.goto('/chat');
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.getByLabel('Interface language', { exact: true }).selectOption('zh-CN');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
});

test('007.5 · 切换界面语言后登录、聊天、查看记忆、删除和撤权的提示一起切换，原文、对话语言和授权不变', async ({
  page
}) => {
  await seedLanguage(page, 'en');
  const state = await mockChatApi(page, { loggedOut: true, conversation: true });
  await page.goto('/chat');
  await expect(page.getByRole('heading', { name: 'Chat with Momo' })).toBeVisible();
  await page.getByLabel('Interface language', { exact: true }).selectOption('zh-CN');
  await expect(page.getByRole('heading', { name: '与 Momo 聊聊' })).toBeVisible();
  await page.getByLabel('测试口令').fill('local-a');
  await page.getByRole('button', { name: '登录' }).click();
  await expect.poll(() => state.logins).toEqual([{ user: 'synthetic-a', password: 'local-a' }]);

  // Chat in English while the interface is Chinese. The request carries no language, region or consent.
  await page.getByLabel('消息', { exact: true }).fill('My favourite colour is purple.');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByText('Purple sounds calm. 紫色很安静。')).toBeVisible();
  expect(Object.keys(state.sent[0]).sort()).toEqual(['client_message_id', 'input']);
  await page.getByLabel('界面语言', { exact: true }).selectOption('en');
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeVisible();
  await expect(page.getByText('Purple sounds calm. 紫色很安静。')).toBeVisible();

  // Memory and deletion confirmation follow the interface language; stored values keep their original text.
  await expect(page.getByText('Favorite color · purple', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Forget Favorite color' }).click();
  await expect(page.getByRole('dialog', { name: 'Confirm deleting Favorite color?' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await page.getByLabel('Interface language', { exact: true }).selectOption('zh-CN');
  await page.getByRole('button', { name: '忘记喜欢的颜色' }).click();
  await expect(page.getByRole('dialog', { name: '确认删除喜欢的颜色？' })).toBeVisible();
  await expect(page.getByText(/将清除 1 条事实、1 轮相关对话/)).toBeVisible();
  await page.getByRole('button', { name: '确认删除' }).click();
  await expect.poll(() => state.deletions).toEqual([{ key: 'color', revision: 'a'.repeat(64), extras: [] }]);
  await expect(toast(page, '已停止使用相关数据')).toBeVisible();
  await page.getByLabel('界面语言', { exact: true }).selectOption('en');
  await expect(toast(page, 'Use of related data has stopped')).toBeVisible();

  // The desktop inspector stays visible after deletion. Revoke long-term memory in English.
  await expect(page.getByText('Favorite color · purple', { exact: true })).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Allow long-term memory' }).click();
  await expect.poll(() => state.memoryChanges).toEqual([{ enabled: false }]);
  await page.getByLabel('Interface language', { exact: true }).selectOption('zh-CN');
  await expect(page.getByRole('checkbox', { name: '允许长期记忆' })).not.toBeChecked();
  expect(state.sent).toHaveLength(1);
});
