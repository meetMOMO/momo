import { expect, test, type Page, type Route } from '@playwright/test';
import { support } from '@meetmomo/momo-core';
import { mockServer } from './mock';
import { toast } from '../browser/overlays.ts';
import { active, microphone, network, pass, passUntil, released, signal, start } from '../browser/voice-fixture.ts';

// Old, small, turned and enlarged screens, and a keyboard instead of a mouse, against the built server page.
const conversation = { id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' };
// Logged in, with one conversation.
async function chatting(page: Page) {
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done', conversations: [{ ...conversation }] });
  return state;
}
const box = (page: Page) => page.getByLabel('消息', { exact: true });
// What these browsers do not have: Safari before 17.4 and Firefox before 125, and before 120 for the last one.
const older = (page: Page) =>
  page.addInitScript(() => {
    Reflect.deleteProperty(AbortSignal, 'any');
    Reflect.deleteProperty(Intl, 'Segmenter');
    Reflect.deleteProperty(Navigator.prototype, 'userActivation');
  });

test('103、001.15 · 旧一点的浏览器：能创建导出并拿到下载链接', async ({ page }) => {
  await older(page);
  const state = await chatting(page);
  state.memory = true;
  const asked: string[] = [];
  await page.route('**/api/local/exports**', route => {
    asked.push(route.request().method());
    // Not ready the first time.
    const status = asked.length === 2 ? 503 : 200;
    return route.fulfill({ status, json: route.request().method() === 'POST' ? { id: 'e1' } : {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: '创建导出' }).click();
  await expect(page.getByRole('link', { name: /下载/ })).toHaveAttribute('href', /\/exports\/e1$/);
  await expect(toast(page)).toHaveCount(0);
  expect(asked).toEqual(['POST', 'GET', 'GET']);
});

test('001.15 · 旧一点的浏览器：开着朗读时，回复照样显示', async ({ page }) => {
  await older(page);
  const state = await chatting(page);
  state.available = { greeting: false, speech: true, input: false, localSpeech: true };
  state.speech = true;
  const read = page.waitForResponse('**/api/local/channels');
  await page.goto('/');
  await read;
  await box(page).fill('你好');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.locator('.reply-row p')).toHaveAttribute('aria-label', '我在听。');
});

test('303、001.15 · 旧一点的浏览器：读得到语音能不能用，录音能转成文字发出去；识别没有答复时写明超时', async ({
  page,
  browserName
}) => {
  // The made-up microphone was written for Chromium.
  test.skip(browserName !== 'chromium');
  await older(page);
  const state = await chatting(page);
  state.available = { greeting: false, speech: false, input: true };
  await microphone(page);
  let answers = true;
  await page.route('**/api/local/transcribe', route =>
    answers ? route.fulfill({ json: { text: '今天路过一片银杏林。' } }) : undefined
  );
  await page.clock.install();
  await page.goto('/');
  const record = async () => {
    await start(page, '录音');
    await signal(page, 'segment');
    await page.getByRole('button', { name: '结束录音', exact: true }).click();
  };
  await record();
  await expect(page.locator('.mine')).toContainText('今天路过一片银杏林。');
  await released(page);
  answers = false;
  const sent = page.waitForRequest('**/api/local/transcribe');
  await record();
  await sent;
  await page.clock.fastForward(30_000);
  await expect(page.getByText('语音识别超时')).toBeVisible();
  await released(page);
  expect(state.turns).toHaveLength(1);
});

// The server build without a voice control has no place for it, and a recording must not go with its controls.
test.describe('303、304 · 录音时连不上服务器', () => {
  // The made-up microphone was written for Chromium.
  test.skip(({ browserName }) => browserName !== 'chromium');
  const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
  async function recording(page: Page) {
    const state = await chatting(page);
    state.available = { greeting: false, speech: false, input: true };
    await microphone(page);
    await page.route('**/api/local/transcribe', route => route.fulfill({ json: { text: '今天路过一片银杏林。' } }));
    await page.goto('/');
    return state;
  }

  // A phone starts a conversation, and the page hears of it.
  async function elsewhere(page: Page, state: Awaited<ReturnType<typeof mockServer>>) {
    state.conversations.unshift({ id: '00000000-0000-4000-8000-000000000002', created_at: '2026-12-23T02:00:00Z' });
    await page.evaluate(() => {
      const bus = new BroadcastChannel('momo-local-account');
      bus.postMessage({ tab: 'another', type: 'agent' });
      bus.close();
    });
    const list = page.getByRole('navigation', { name: '会话列表' }).getByRole('button');
    await expect(list).toHaveCount(2);
    return list;
  }

  test('304.12、001.15 · 等识别的时候正好有一次问不到语音能不能用，超时照样写明', async ({ page }) => {
    await page.clock.install();
    await recording(page);
    await page.route('**/api/local/transcribe', () => undefined);
    const sent = page.waitForRequest('**/api/local/transcribe');
    await start(page, '录音');
    await signal(page, 'segment');
    await button(page, '结束录音').click();
    await sent;
    const asked = Promise.withResolvers<void>();
    await page.route('**/api/local/channels', () => asked.resolve(), { times: 1 });
    await asked.promise;
    await page.clock.fastForward(30_000);
    await expect(page.getByText('语音识别超时')).toBeVisible();
    await released(page);
  });

  test('303.10 · 断网半分钟照样录，控件都在，结束后等网，网一回来只发一次', async ({ page }) => {
    await page.clock.install();
    const state = await recording(page);
    const net = await network(page);
    await expect(button(page, '录音')).toBeVisible();
    await page.clock.pauseAt(Date.now() + 10_000);
    await start(page, '录音');
    await signal(page, 'segment');
    await net.lose();
    await pass(page, 30);
    expect(await active(page)).toBe('live');
    await button(page, '结束录音').click();
    await expect(page.getByText('连接中断，恢复后发送')).toBeVisible();
    await released(page);
    await net.find();
    await expect(page.locator('.mine')).toContainText('今天路过一片银杏林。');
    expect(state.turns).toHaveLength(1);
  });

  test('303.11 · 录音时服务器关了语音输入：控件收起来，写明为什么', async ({ page }) => {
    const state = await recording(page);
    await start(page, '录音');
    state.available = { greeting: false, speech: false, input: false };
    await released(page);
    await expect(toast(page, '语音输入现在用不了，已停止收音。没发出去的已丢弃。')).toBeVisible();
    await expect(button(page, '录音')).toHaveCount(0);
    await expect(button(page, '取消录音')).toHaveCount(0);
  });

  test('303.11 · 手机上新开了一个会话，网页不离开正在录音的这个', async ({ page }) => {
    const state = await recording(page);
    await start(page, '录音');
    await signal(page, 'segment');
    const list = await elsewhere(page, state);
    expect(await active(page)).toBe('live');
    const sent = page.waitForRequest('**/turns');
    await button(page, '结束录音').click();
    expect((await sent).url()).toContain(conversation.id);
    // Nor afterwards, when the answer is there: whoever spoke wants to read it.
    await expect(page.locator('.reply-row p')).toHaveAttribute('aria-label', '我在听。');
    await expect(button(page, '录音')).toBeVisible();
    await page.waitForResponse('**/api/local/channels');
    await expect(list.nth(1)).toHaveAttribute('aria-current', 'true');
    // Until they open another one.
    await list.nth(0).click();
    await expect(list.nth(0)).toHaveAttribute('aria-current', 'true');
  });

  test('303.11 · 打字发出去以后手机上新开了一个会话：网页也留在原来的，自己新开才离开', async ({ page }) => {
    const state = await recording(page);
    await box(page).fill('你好');
    await button(page, '发送').click();
    await expect(page.locator('.reply-row p')).toHaveAttribute('aria-label', '我在听。');
    const list = await elsewhere(page, state);
    await expect(list.nth(1)).toHaveAttribute('aria-current', 'true');
    // It is there, but the page never hears of it.
    await page.route('**/api/local/conversations', route => {
      if (route.request().method() === 'GET') return route.fallback();
      state.conversations.unshift({ id: '00000000-0000-4000-8000-000000000003', created_at: '2026-12-24T02:00:00Z' });
      return route.abort('connectionreset');
    });
    await button(page, '新建会话').click();
    await expect(list).toHaveCount(3);
    await expect(list.nth(0)).toHaveAttribute('aria-current', 'true');
  });

  test('303.10 · 消息的答复丢了，服务器还在检查那一次：沿用原来的编号再等等，对话里只有一条', async ({ page }) => {
    await page.clock.install();
    const state = await recording(page);
    const numbers: string[] = [];
    await page.route('**/api/local/conversations/*/turns', route => {
      numbers.push(route.request().postDataJSON().client_message_id);
      if (numbers.length === 1) return route.abort('connectionreset');
      return numbers.length === 2 ? route.fulfill({ status: 409, json: { error: 'unavailable' } }) : route.fallback();
    });
    await expect(button(page, '录音')).toBeVisible();
    await page.clock.pauseAt(Date.now() + 10_000);
    await start(page, '录音');
    await signal(page, 'segment');
    await button(page, '结束录音').click();
    await passUntil(page, () => numbers.length === 3);
    await expect(page.locator('.mine')).toContainText('今天路过一片银杏林。');
    await expect(page.getByText('语音提交结果待确认')).toHaveCount(0);
    expect(numbers).toHaveLength(3);
    expect(new Set(numbers).size).toBe(1);
    expect(state.turns).toHaveLength(1);
  });
});

// Says something that gets the numbers for help, and sees the whole answer with nothing over the number.
async function help(page: Page, state: Awaited<ReturnType<typeof mockServer>>, language: 'zh-CN' | 'en' = 'zh-CN') {
  state.answer = { kind: 'crisis', reply: support('CN', language, { region: 'CN', phone: '12356' }) };
  await page.goto('/');
  await box(page).fill('我不想活了');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  const reply = page.locator('.reply-row p');
  await expect(reply).toContainText('12356');
  await expect(reply).toBeInViewport({ ratio: 1 });
  // What a finger on the number would touch.
  expect(
    await reply.getByRole('link', { name: '12356' }).evaluate(number => {
      const { x, y, width, height } = number.getBoundingClientRect();
      return number.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    })
  ).toBe(true);
  return reply;
}

// Phones on their side, a laptop's page at 200 percent and a small old window. The last three are an ordinary phone, a
// small window on a computer with room for three columns, and an ordinary computer. They stay as they were.
for (const [width, height] of [
  [844, 340],
  [844, 390],
  [932, 380],
  [768, 400],
  [800, 600],
  [390, 844],
  [960, 600],
  [1280, 800]
] as const)
  test(`001.16 · ${width}×${height}：求助的回复整段看得到，号码没有被挡住；「记忆与数据」打得开也关得上`, async ({
    page
  }) => {
    await page.setViewportSize({ width, height });
    const state = await chatting(page);
    const reply = await help(page, state);
    expect(await page.locator('html').evaluate(html => [html.scrollWidth, html.scrollHeight])).toEqual([width, height]);

    const panel = page.locator('.memory-inspector');
    const close = page.getByRole('button', { name: '关闭记忆与数据' });
    if (width > 930 && height > 590) {
      // Beside a wide chat it is always there.
      await expect(panel).toBeInViewport({ ratio: 1 });
      await expect(close).toBeHidden();
      return;
    }
    await expect(panel).toBeHidden();
    await page.getByRole('button', { name: '会话与设置' }).click();
    await page.getByRole('button', { name: '记忆与数据' }).click();
    await expect(panel).toBeInViewport({ ratio: 0.9 });
    await close.click();
    await expect(panel).toBeHidden();
    await expect(reply).toBeInViewport({ ratio: 1 });
  });

// The English answer is the longest. Windows that are only a little low.
for (const [width, height] of [
  [800, 680],
  [931, 561]
] as const)
  test(`001.16 · ${width}×${height}：英文的求助回复更长，也整段看得到，号码没有被挡住`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await help(page, await chatting(page), 'en');
  });

// A browser that does not know the property: neither the rule nor the question whether it is there says yes.
const fixedBoxes = (page: Page) =>
  page.route('**/*.css', async route => {
    const response = await route.fetch();
    const css = await response.text();
    expect(css).toContain('field-sizing');
    await route.fulfill({ response, body: css.replaceAll('field-sizing', 'x-not-known') });
  });
for (const grows of [true, false])
  test(`001.17 · ${grows ? '新的' : '旧一点的'}浏览器：写了四行就看得到四行，太长时框里能滚动，发出去以后变回一行`, async ({
    page,
    browserName
  }) => {
    // The others may not know the property yet. For them both are the second one.
    test.skip(grows && browserName !== 'chromium');
    if (!grows) await fixedBoxes(page);
    await page.setViewportSize({ width: 375, height: 667 });
    await chatting(page);
    await page.goto('/');
    const height = () => box(page).evaluate(field => field.clientHeight);
    const hidden = () => box(page).evaluate(field => field.scrollHeight - field.clientHeight);
    await expect.poll(height).toBe(24);
    // One line wraps into three, and one is empty so far.
    await box(page).fill(
      '今天和以前的同事吃了顿饭，聊了很多以前的事，回来的路上一直在想，当时要是没有离开会怎么样。\n'
    );
    expect(await height()).toBe(4 * 24);
    expect(await hidden()).toBeLessThanOrEqual(0);
    await box(page).fill('一行\n'.repeat(30));
    expect(await height()).toBeLessThan(6 * 24);
    expect(await hidden()).toBeGreaterThan(10 * 24);
    await page.getByRole('button', { name: '发送', exact: true }).click();
    await expect(page.getByText('我在听。')).toBeVisible();
    await expect.poll(height).toBe(24);
  });

test('001.15、001.17 · 旧一点的浏览器，手机大小：求助的回复整段看得到，号码没有被挡住', async ({ page }) => {
  await older(page);
  await fixedBoxes(page);
  await page.setViewportSize({ width: 375, height: 667 });
  await help(page, await chatting(page));
});

// What a keyboard says while the letters of a Chinese word are not chosen yet.
const composing = (page: Page, held: { ctrlKey?: boolean } = {}) =>
  box(page).evaluate(
    (field, held) =>
      field.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true, ...held })
      ),
    held
  );
test('001.17 · 电脑上按回车还是发送，Shift 加回车换行；拼音还没选好时按回车不发送', async ({ page }) => {
  const state = await chatting(page);
  await page.goto('/');
  await box(page).fill('第一行');
  await expect(page.getByText('Enter 发送，Shift + Enter 换行')).toBeVisible();
  expect(await composing(page)).toBe(true);
  await box(page).press('Shift+Enter');
  await page.keyboard.type('第二行');
  await expect(box(page)).toHaveValue('第一行\n第二行');
  expect(state.turns).toHaveLength(0);
  await box(page).press('Enter');
  await expect.poll(() => state.turns.map(turn => turn.input)).toEqual(['第一行\n第二行']);
});

test.describe('001.17 · 手机', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 667 } });
  // Firefox cannot imitate a phone.
  test.skip(({ browserName }) => browserName === 'firefox');
  test('001.17 · 手机上按回车是换行，点发送才发出去；也不再念「Enter 发送」', async ({ page }) => {
    const state = await chatting(page);
    await page.goto('/');
    await box(page).tap();
    await page.keyboard.type('第一行');
    expect(await composing(page)).toBe(true);
    await page.keyboard.press('Enter');
    await page.keyboard.type('第二行');
    await expect(box(page)).toHaveValue('第一行\n第二行');
    await expect(box(page)).toHaveAccessibleDescription('');
    expect(state.turns).toHaveLength(0);
    await page.getByRole('button', { name: '发送', exact: true }).tap();
    await expect.poll(() => state.turns.map(turn => turn.input)).toEqual(['第一行\n第二行']);
    await expect(box(page)).toHaveValue('');
  });
  test('001.17 · 只接了键盘的平板：按 Ctrl 或 Cmd 加回车发送，拼音还没选好时不发送', async ({ page }) => {
    const state = await chatting(page);
    await page.goto('/');
    for (const key of ['Control', 'Meta']) {
      await box(page).fill(`按 ${key} 发的`);
      expect(await composing(page, { ctrlKey: true })).toBe(true);
      await box(page).press(`${key}+Enter`);
      await expect(box(page)).toHaveValue('');
    }
    expect(state.turns.map(turn => turn.input)).toEqual(['按 Control 发的', '按 Meta 发的']);
  });
  test('001.17 · 触屏手机：求助的回复整段看得到，号码没有被挡住', async ({ page }) => {
    await help(page, await chatting(page));
  });
});

// Long enough that the last button of the panel is far below what is in view.
const remembered = Array.from({ length: 12 }, (_, i) => ({
  turn_id: `turn-${i}`,
  conversation_id: conversation.id,
  fact_key: 'city',
  item: '',
  value: `住过的第 ${i + 1} 个城市`,
  state: 'active',
  active: true,
  source_no: i + 1,
  valid_from: '2026-12-20T02:00:00Z'
}));
async function longMemory(page: Page) {
  await page.route('**/api/local/memory', async route => {
    if (route.request().method() !== 'GET') return route.fallback();
    await route.fulfill({
      json: {
        enabled: true,
        version: 1,
        reflection: false,
        events: false,
        people: false,
        traits: false,
        timezone: 'Asia/Shanghai',
        facts: remembered,
        candidates: [],
        about: { facts: [], events: [], habits: [], people: [], traits: [] }
      }
    });
  });
}
const panel = (page: Page) => page.getByRole('complementary', { name: '记忆与数据' });
for (const [name, width, height] of [
  ['电脑', 1280, 720],
  ['手机', 375, 667]
] as const)
  test(`013.5 · ${name}上点「删除我的数据」，直接到「删除全部数据」，焦点在上面，但没有替人按下去`, async ({
    page
  }) => {
    await page.setViewportSize({ width, height });
    const state = await chatting(page);
    await longMemory(page);
    await page.goto('/');
    const erase = page.locator('.memory-inspector button', { hasText: '删除全部数据' });
    await expect(erase).toHaveCount(1);
    await expect(erase).not.toBeInViewport();
    const entry = page.getByRole('button', { name: '投诉与退出' });
    for (const how of ['mouse', 'keyboard']) {
      await entry.click();
      const leads = page.getByRole('dialog').getByRole('button', { name: '删除我的数据' });
      if (how === 'mouse') await leads.click();
      else await leads.press('Enter');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(erase).toBeInViewport({ ratio: 1 });
      await expect(erase).toBeFocused();
      // And it stays there, once the window that led here is gone for good.
      await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 400)));
      await expect(erase).toBeFocused();
      if (how === 'keyboard') break;
      if (width > 1000) {
        await page.keyboard.press('Escape');
        await expect(panel(page)).toBeVisible();
        await page.locator('.memory-inspector').evaluate(panel => panel.scrollTo(0, 0));
        continue;
      }
      // A phone has no Escape key. The title and the way out stay in view, and nothing is written through them.
      const close = page.getByRole('button', { name: '关闭记忆与数据' });
      await expect(page.getByRole('heading', { name: '记忆与数据' })).toBeInViewport({ ratio: 1 });
      await expect(close).toBeInViewport({ ratio: 1 });
      await close.click();
      await expect(panel(page)).toBeHidden();
      // From the menu it opens at its top again, and not where somebody was led before.
      await page.getByRole('button', { name: '会话与设置' }).click();
      await page.getByRole('button', { name: '记忆与数据' }).click();
      await expect(panel(page)).toBeFocused();
      await expect(page.getByText('住过的第 1 个城市')).toBeInViewport();
      await expect(erase).not.toBeInViewport();
      await close.click();
    }
    expect(state.requests.filter(request => request.includes('/deletions'))).toEqual([]);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toContainText('全部数据');
    // Escape closes what is on top first.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(panel(page)).toBeVisible();
  });

for (const [name, width, height] of [
  ['电脑', 1280, 720],
  ['手机', 375, 667]
] as const)
  test(`013.5 · ${name}上点「删除我的数据」时记忆还没读到：焦点先到「记忆与数据」，读到以后再到「删除全部数据」`, async ({
    page
  }) => {
    await page.setViewportSize({ width, height });
    await chatting(page);
    await longMemory(page);
    let ready = false;
    await page.route('**/api/local/memory', route =>
      ready ? route.fallback() : route.fulfill({ status: 503, json: { error: 'unavailable' } })
    );
    await page.clock.install();
    await page.goto('/');
    await page.getByRole('button', { name: '投诉与退出' }).click();
    await page.getByRole('dialog').getByRole('button', { name: '删除我的数据' }).click();
    await expect(panel(page)).toBeFocused();
    await expect(panel(page).getByRole('alert')).toBeVisible();
    // However long it takes.
    await page.clock.runFor(20_000);
    await expect(panel(page)).toBeFocused();
    ready = true;
    await page.clock.runFor(5000);
    const erase = panel(page).getByRole('button', { name: '删除全部数据' });
    await expect(erase).toBeFocused();
    await expect(erase).toBeInViewport({ ratio: 1 });
  });

test('013.5 · 记忆还没读到时已经去做别的：读到以后，焦点不会被拉回来', async ({ page }) => {
  await chatting(page);
  await longMemory(page);
  let ready = false;
  await page.route('**/api/local/memory', route =>
    ready ? route.fallback() : route.fulfill({ status: 503, json: { error: 'unavailable' } })
  );
  await page.goto('/');
  await page.getByRole('button', { name: '投诉与退出' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '删除我的数据' }).click();
  await expect(panel(page)).toBeFocused();
  await box(page).click();
  ready = true;
  await expect(panel(page).getByRole('button', { name: '删除全部数据' })).toBeVisible();
  // Long enough for the page to look for it once more.
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 400)));
  await expect(box(page)).toBeFocused();
});

test('013.5 · 手机上从菜单打开「记忆与数据」，焦点进到里面；按 Esc 关上，焦点回到菜单按钮', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await chatting(page);
  await longMemory(page);
  await page.goto('/');
  const menu = page.getByRole('button', { name: '会话与设置' });
  await menu.focus();
  await page.keyboard.press('Enter');
  const open = page.getByRole('button', { name: '记忆与数据' });
  await open.focus();
  await page.keyboard.press('Enter');
  await expect(panel(page)).toBeFocused();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  // The next stop is inside it, not behind it.
  await page.keyboard.press('Tab');
  await expect(panel(page).getByRole('button', { name: '刷新记忆' })).toBeFocused();
  // Going back up with the keyboard, nothing stops under the title that stays there.
  const forget = panel(page).getByRole('button', { name: '忘记居住地' });
  await forget.last().focus();
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press('Shift+Tab');
    expect(
      await page.evaluate(() => {
        const { x, y, width, height } = document.activeElement!.getBoundingClientRect();
        return !!document.elementFromPoint(x + width / 2, y + height / 2)?.closest('.memory-title');
      })
    ).toBe(false);
  }
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(menu).toBeFocused();
});

const focused = (page: Page) => page.evaluate(() => document.activeElement!.textContent);
// The heading has the focus, and the title says the same step. Nothing else is told to whoever does not see the page.
async function step(page: Page, heading: string, title = heading) {
  await expect(page.getByRole('heading', { name: heading, exact: true })).toBeFocused();
  await expect(page).toHaveTitle(`${title} · Momo`);
}
for (const old of [false, true])
  test(`404.12 · ${old ? '旧一点的' : '新的'}浏览器：刚打开页面，还没有人按过什么，焦点不动，登录没登录都一样`, async ({
    page
  }) => {
    if (old) await older(page);
    const state = await chatting(page);
    // Whatever Playwright runs in the page may count as somebody's press, so the page itself tells how it opened.
    await page.addInitScript(() => {
      const look = () => {
        if (!document.querySelector('.login-panel h1, .composer')) return requestAnimationFrame(look);
        requestAnimationFrame(() => setTimeout(() => console.log(`focus: ${document.activeElement?.tagName}`), 50));
      };
      look();
    });
    for (const signedIn of [true, false]) {
      state.signedIn = signedIn;
      const opened = page.waitForEvent('console', message => message.text().startsWith('focus: '));
      await page.goto('/');
      expect((await opened).text()).toBe('focus: BODY');
      await expect(page).toHaveTitle(signedIn ? '聊天 · Momo' : '登录 · Momo');
    }
  });
const codeOnce = '请保存你的恢复码，它只显示这一次';
test('404.12 · 只用键盘注册：每一步焦点都到新的标题，页面标题写明这一步，恢复码那一页写明只显示一次', async ({
  page
}) => {
  const state = await mockServer(page);
  Object.assign(state, { signupOpen: 'anyone', recoveryCode: 'ABCD-EFGH-JKMN-PQRS' });
  await page.goto('/');
  await expect(page).toHaveTitle('登录 · Momo');
  const signup = page.getByRole('button', { name: '没有账号，注册一个' });
  await signup.press('Enter');
  await step(page, '注册新账号');
  await page.getByRole('button', { name: '已有账号，去登录' }).press('Enter');
  await step(page, '与 Momo 聊聊', '登录');
  await signup.press('Enter');
  await step(page, '注册新账号');
  await page.getByLabel('账号名').fill('xiaoyu');
  await page.getByLabel('口令').fill('sample-password');
  await page.getByRole('checkbox').press('Space');
  await page.getByRole('button', { name: '注册', exact: true }).press('Enter');
  await step(page, codeOnce);
  // The next stop is the box below the code, so the heading has to say the code itself.
  await expect(page.getByRole('heading', { name: codeOnce })).toHaveAccessibleDescription('ABCD-EFGH-JKMN-PQRS');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('checkbox', { name: '我已经保存好了' })).toBeFocused();
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: '继续' }).press('Enter');
  await step(page, '你好，我是 Momo', '聊天');
  // The first choices.
  await page.getByRole('button', { name: '跳过，直接聊天' }).press('Enter');
  await expect(page.getByRole('region', { name: '聊天' })).toBeFocused();
  await expect(page).toHaveTitle('聊天 · Momo');
  await page.getByRole('button', { name: /^退出 / }).press('Enter');
  await step(page, '与 Momo 聊聊', '登录');
});

test('509.2、404.12 · 只用键盘找回账号：每一步焦点都到新的标题，新的恢复码那一页也是', async ({ page }) => {
  const state = await mockServer(page);
  Object.assign(state, { onboarding: 'done', conversations: [{ ...conversation }] });
  await page.goto('/');
  await page.getByRole('button', { name: '忘了口令？' }).press('Enter');
  await page.getByRole('button', { name: '我有恢复码，设新口令' }).press('Enter');
  await step(page, '用恢复码设新口令');
  await page.getByLabel('账号名').fill('xiaoyu');
  await page.getByRole('textbox', { name: '恢复码' }).fill('GOOD-CODE');
  await page.getByLabel('新口令（至少 8 位）').fill('another-password');
  await page.getByLabel('再输一次新口令').fill('another-password');
  await page.keyboard.press('Enter');
  await step(page, codeOnce);
  await expect(page.getByRole('heading', { name: codeOnce })).toHaveAccessibleDescription('NEXT-CODE');
  await page.getByRole('checkbox').press('Space');
  await page.getByRole('button', { name: '继续' }).press('Enter');
  await step(page, '与 Momo 聊聊', '登录');
  // With a temporary password there is one more step.
  state.temporary = true;
  await page.getByLabel('账号', { exact: true }).fill('xiaoyu');
  await page.getByLabel('口令', { exact: true }).fill('another-password');
  await page.keyboard.press('Enter');
  await step(page, '请先设一个新口令');
  await page.getByLabel('新口令（至少 8 位）').fill('third-password');
  await page.getByLabel('再输一次新口令').fill('third-password');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: '聊天' })).toBeFocused();
  await expect(page).toHaveTitle('聊天 · Momo');
});

test('509.1、404.12 · 登录以后换一个恢复码：新的码出现时，焦点到写明只显示一次的标题，关掉以后页面标题换回来', async ({
  page
}) => {
  await chatting(page);
  await page.goto('/');
  await page.getByRole('button', { name: '换一个恢复码' }).press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('当前口令').fill('sample-password');
  await page.keyboard.press('Enter');
  await expect(dialog.locator('.recovery-code')).toHaveText('AGAIN-CODE');
  await step(page, codeOnce);
  await expect(dialog.getByRole('heading', { name: codeOnce })).toHaveAccessibleDescription('AGAIN-CODE');
  await dialog.getByRole('checkbox').press('Space');
  await dialog.getByRole('button', { name: '继续' }).press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveTitle('聊天 · Momo');
  await expect.poll(() => focused(page)).toContain('换一个恢复码');
});

test('404.12 · 登录后说明更新了：焦点到说明的标题，同意以后到聊天', async ({ page }) => {
  const state = await mockServer(page);
  Object.assign(state, { onboarding: 'done', conversations: [{ ...conversation }], agreed: false });
  await page.goto('/');
  await page.getByLabel('账号', { exact: true }).fill('xiaoyu');
  await page.getByLabel('口令', { exact: true }).fill('sample-password');
  await page.keyboard.press('Enter');
  await step(page, '说明更新了，请先看一下');
  await page.getByRole('checkbox', { name: /同意/ }).press('Space');
  await page.getByRole('button', { name: '同意并继续聊天' }).press('Enter');
  await expect(page.getByRole('region', { name: '聊天' })).toBeFocused();
  await expect(page).toHaveTitle('聊天 · Momo');
});

const starting = (page: Page) => page.getByText('正在打开 Momo…');
const late = (page: Page) => page.getByText('一直没打开的话，请检查网络，再刷新页面。');
// The lines wait by their styles, which page.clock does not move.
const wait = (page: Page, ms: number) =>
  page.evaluate(ms => document.getAnimations().forEach(animation => (animation.currentTime = ms)), ms);
for (const [why, script] of [
  ['断在一半', (route: Route) => route.abort()],
  ['浏览器读不懂', (route: Route) => route.fulfill({ contentType: 'text/javascript', body: 'let = => {' })],
  ['一直没有来', () => undefined]
] as const)
  test(`001.18 · 页面的脚本${why}：先写明正在打开，再写明该怎么办，不是一片白`, async ({ page }) => {
    await mockServer(page);
    await page.route(/\/assets\/.*\.js$/, script);
    await page.goto('/', { waitUntil: 'commit' });
    await expect(starting(page)).toBeVisible();
    await expect(starting(page)).toContainText('Opening Momo…');
    await wait(page, 14_900);
    await expect(late(page)).toBeHidden();
    await wait(page, 15_000);
    await expect(late(page)).toBeVisible();
    // The page cannot tell a slow line from a lost script, and a reload would start the script from nothing.
    await expect(late(page)).toContainText('网络慢时请再等一会儿。');
    await expect(late(page)).toContainText('update your browser');
    await expect(late(page)).toBeInViewport({ ratio: 1 });
  });

test('001.18 · 样式也没有来：几行字都在，不用等', async ({ page }) => {
  await mockServer(page);
  await page.route('**/assets/**', route => route.abort());
  await page.goto('/');
  await expect(starting(page)).toBeVisible();
  await expect(late(page)).toBeVisible();
});

test('001.18 · 正常打开：该怎么办的那一行一下也不闪', async ({ page }) => {
  await mockServer(page);
  await page.addInitScript(() => {
    const look = () => {
      const line = document.querySelector('.starting-late');
      if (line && getComputedStyle(line).visibility === 'visible') console.log('flash');
      requestAnimationFrame(look);
    };
    look();
  });
  const seen: string[] = [];
  page.on('console', message => seen.push(message.text()));
  // Slow enough that there are frames before the app.
  await page.route(/\/assets\/.*\.js$/, async route => {
    await new Promise(resolve => setTimeout(resolve, 1000));
    await route.fallback();
  });
  await page.goto('/', { waitUntil: 'commit' });
  await expect(starting(page)).toBeVisible();
  await expect(page.locator('.login-panel')).toBeVisible();
  await expect(page.locator('.starting')).toHaveCount(0);
  expect(seen).not.toContain('flash');
});

test.describe('没有 JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('001.18 · 浏览器关掉了 JavaScript：直接写明', async ({ page }) => {
    await page.goto('/');
    // getByText leaves out what is in a <noscript>.
    const line = page.locator('noscript p');
    await expect(line).toBeVisible();
    await expect(line).toContainText('浏览器关掉了 JavaScript，这个页面打不开。');
    // It never opens, and neither the network nor the browser's age is why.
    await wait(page, 60_000);
    await expect(line).toBeVisible();
    await expect(starting(page)).toBeHidden();
    await expect(late(page)).toBeHidden();
  });
});
