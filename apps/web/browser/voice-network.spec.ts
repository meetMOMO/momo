import { expect, test, type Page } from '@playwright/test';
import { active, button, draft, network, pass, released, setup, signal, start } from './voice-fixture.ts';
import { started } from './conversations.ts';
import { answer, problems, toast } from './overlays.ts';

// What becomes of a recording (303) and a call (304) when the connection goes, and what the page says when it ends one.
test.use({ locale: 'zh-CN', viewport: { width: 360, height: 730 } });

const closed = '语音输入现在用不了，已停止收音。没发出去的已丢弃。';
const changed = '会话内容或设置有变化，已停止收音。没发出去的已丢弃。';
const other = '正在发送另一条消息，语音已停止。没发出去的已丢弃。';
const unsent = '连接中断，录音没有发出去。请重新录音。';
const offline = '连接中断，语音已停止。请核对会话记录。';
const waiting = '连接中断，恢复后发送';

const finish = (page: Page) => button(page, '结束录音').click();
const channels = (page: Page) => page.waitForResponse('**/channels');
// Stopped right after an answer, which is the longest way to the next one.
async function stopped(page: Page) {
  await page.clock.install();
  const state = await setup(page);
  const net = await network(page);
  await expect(button(page, '录音')).toBeEnabled();
  await page.clock.pauseAt(Date.now() + 10_000);
  const read = channels(page);
  await page.clock.runFor(2500);
  await read;
  await expect(button(page, '录音')).toBeEnabled();
  return { state, net };
}

for (const mode of ['录音', '连续对话'] as const)
  test(`304.12 · ${mode}时有一次问不到语音能不能用，照常收音，说的话照样发出去`, async ({ page }) => {
    const state = await setup(page);
    await start(page, mode);
    // Only this question. A history that cannot be read means that the connection is gone.
    const missed = page.waitForEvent('requestfailed', request => request.url().endsWith('/channels'));
    await page.route('**/api/local/channels', route => route.abort('internetdisconnected'), { times: 1 });
    await missed;
    await channels(page);
    expect(await active(page)).toBe('live');
    await signal(page, 'segment');
    if (mode === '录音') await finish(page);
    await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第1段']);
    await expect(problems(page)).toHaveCount(0);
    if (mode === '连续对话') expect(await active(page)).toBe('live');
  });

test('304.8 · 一直问不到：通话最晚在最后一次答复以后 15 秒停下，写明连接中断', async ({ page }) => {
  const { state, net } = await stopped(page);
  await start(page);
  net.state = 'silent';
  // The first question goes out after 2.5 s and is given up at 7.5 s, just when the page would ask again. Whether it still
  // does or waits for the next time is a matter of luck, so the second one is over after 12.5 or 15 s.
  await pass(page, 12);
  expect(net.missed).toBe(2);
  expect(await active(page)).toBe('live');
  await pass(page, 3);
  await released(page);
  await expect(page.getByText(offline)).toBeVisible();
  await expect(button(page, '连续对话')).toBeDisabled();
  expect(state.asr).toHaveLength(0);
});

for (const status of [401, 403])
  test(`304.8 · 服务器回 ${status}，一次就停，并写明`, async ({ page }) => {
    await setup(page);
    await start(page);
    await page.route('**/api/local/channels', route => route.fulfill({ status, json: {} }));
    await released(page);
    await expect(toast(page, closed)).toBeVisible();
  });

test('303.10 · 录音时断网照样录，结束后写明在等，网一回来只发一次', async ({ page }) => {
  const { state, net } = await stopped(page);
  await draft(page).fill('原有草稿');
  await start(page, '录音');
  await signal(page, 'segment');
  await net.lose();
  // Far longer than a call may go on.
  await pass(page, 30);
  expect(await active(page)).toBe('live');
  await signal(page, 'segment');
  await finish(page);
  await released(page);
  await expect(page.getByText(waiting)).toBeVisible();
  await expect(button(page, '取消录音')).toBeVisible();
  await expect(problems(page)).toHaveCount(0);
  expect(state.asr).toHaveLength(0);

  await net.find();
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第1段']);
  // Both halves, as one recording.
  expect(state.asr).toEqual([2 * 8192 * 4]);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.mine')).toHaveCount(1);
  await expect(button(page, '回听我的录音')).toBeVisible();
  await expect(button(page, '录音')).toBeVisible();
  await expect(draft(page)).toHaveValue('原有草稿');
  expect(state.posts).toHaveLength(1);
});

test('303.10 · 等网络时可以取消，网回来以后什么也不发', async ({ page }) => {
  const state = await setup(page);
  const net = await network(page);
  await start(page, '录音');
  await signal(page, 'segment');
  await net.lose();
  await finish(page);
  await expect(page.getByText(waiting)).toBeVisible();
  await button(page, '取消录音').click();
  await expect(page.getByText(waiting)).toHaveCount(0);
  const read = channels(page);
  await net.find();
  await read;
  await expect(button(page, '录音')).toBeEnabled();
  await expect(problems(page)).toHaveCount(0);
  expect(state.asr).toHaveLength(0);
  expect(state.posts).toHaveLength(0);
});

test('303.10 · 两分钟还没有网就不再等，写明录音没有发出去，网回来以后也不补发', async ({ page }) => {
  const { state, net } = await stopped(page);
  await start(page, '录音');
  await signal(page, 'segment');
  await net.lose();
  await finish(page);
  await expect(page.getByText(waiting)).toBeVisible();
  await pass(page, 119);
  await expect(page.getByText(waiting)).toBeVisible();
  await pass(page, 1);
  await expect(page.getByText(unsent)).toBeVisible();
  const read = channels(page);
  await net.find();
  await pass(page, 5);
  await read;
  await expect(button(page, '录音')).toBeEnabled();
  expect(state.asr).toHaveLength(0);
  expect(state.posts).toHaveLength(0);
});

test('303.10 · 网断了却没有人说：识别等不到答复时不算超时，网回来再识别一次', async ({ page }) => {
  const { state, net } = await stopped(page);
  await start(page, '录音');
  await signal(page, 'segment');
  net.state = 'silent';
  const sent = page.waitForRequest('**/transcribe');
  await finish(page);
  await sent;
  await expect(page.getByText('识别中', { exact: true })).toBeVisible();
  await pass(page, 15);
  await expect(page.getByText(waiting)).toBeVisible();
  await pass(page, 16);
  await expect(page.getByText(waiting)).toBeVisible();
  await net.find();
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第1段']);
  expect(state.asr).toHaveLength(1);
});

test('303.10 · 识别的答复和消息的答复都丢了：再识别一次，消息沿用原来的编号，对话里只有一条', async ({ page }) => {
  const state = await setup(page);
  let asked = 0;
  await page.route('**/api/local/transcribe', route => (asked++ ? route.fallback() : route.abort('connectionreset')));
  const posts: any[] = [];
  await page.route('**/api/local/conversations/first/turns', route => {
    posts.push(route.request().postDataJSON());
    if (posts.length > 1) return route.fulfill({ status: 202, json: { state: 'queued' } });
    state.replies.push({ ...posts[0], conversation: 'first', reply_id: 'r1', reply: '已接收', kind: 'normal' });
    return route.abort('connectionreset');
  });
  await start(page, '录音');
  await signal(page, 'segment');
  await finish(page);
  await expect(page.locator('.mine')).toContainText('第1段');
  await expect(button(page, '录音')).toBeVisible();
  await expect(button(page, '回听我的录音')).toBeVisible();
  await expect(problems(page)).toHaveCount(0);
  expect(asked).toBe(2);
  expect(posts).toHaveLength(2);
  expect(posts[1]).toEqual(posts[0]);
  await expect(page.locator('.mine')).toHaveCount(1);
});

test('303.10 · 识别每次都断，问三次就停下，写明没有发出去', async ({ page }) => {
  const state = await setup(page);
  let asked = 0;
  await page.route('**/api/local/transcribe', route => {
    asked++;
    return route.abort('connectionreset');
  });
  await start(page, '录音');
  await signal(page, 'segment');
  await finish(page);
  await expect(page.getByText(unsent)).toBeVisible();
  expect(asked).toBe(3);
  expect(state.posts).toHaveLength(0);
});

test('303.10 · 网回来时服务器已经不让收音：录音丢掉，不送去识别，并写明', async ({ page }) => {
  const state = await setup(page);
  const net = await network(page);
  await start(page, '录音');
  await signal(page, 'segment');
  await net.lose();
  await finish(page);
  await expect(page.getByText(waiting)).toBeVisible();
  state.input = false;
  await net.find();
  await expect(toast(page, closed)).toBeVisible();
  await expect(button(page, '录音')).toBeDisabled();
  expect(state.asr).toHaveLength(0);
});

test('304.10 · 断网时通话马上停，不等网络，也不补发', async ({ page }) => {
  const state = await setup(page);
  const net = await network(page);
  await start(page);
  await signal(page, 'segment');
  await expect.poll(() => state.posts.length).toBe(1);
  await net.lose();
  await released(page);
  await expect(page.getByText(offline)).toBeVisible();
  const read = channels(page);
  await net.find();
  await read;
  await expect(button(page, '连续对话')).toBeEnabled();
  expect(state.posts).toHaveLength(1);
});

// The page ends it, and not the person who speaks.
const ends: [string, string, (page: Page, state: Awaited<ReturnType<typeof setup>>, list: string[]) => unknown][] = [
  ['服务器关了语音输入', closed, (_page, state) => (state.input = false)],
  [
    '服务器通知登录或会话失效',
    closed,
    page => page.evaluate(() => (window as any).events.dispatchEvent(new Event('unavailable')))
  ],
  [
    '别处删了东西',
    changed,
    async (page, state) => {
      state.dataVersion++;
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    }
  ],
  [
    '别处移除了这个会话',
    changed,
    async (page, _state, list) => {
      list.shift();
      await announce(page, 'conversation');
    }
  ],
  ['别的窗口换了登录', closed, page => announce(page, 'account')],
  [
    '聊天模型用不了',
    closed,
    page =>
      page.route('**/api/local/model', route =>
        route.fulfill({ json: { provider: 'ollama', model: 'qwen3:8b', state: 'offline' } })
      )
  ],
  [
    '打字发了一条',
    other,
    async page => {
      await draft(page).fill('打字消息');
      await button(page, '发送').click();
    }
  ]
];
const announce = (page: Page, type: string) =>
  page.evaluate(type => {
    const bus = new BroadcastChannel('momo-local-account');
    bus.postMessage({ tab: 'another', type });
    bus.close();
  }, type);
for (const mode of ['录音', '连续对话'] as const)
  for (const [what, sentence, happen] of ends)
    test(`303.11/304.12 · ${mode}时${what}：停止收音，并写明为什么`, async ({ page }) => {
      const list = ['first', 'second'];
      const state = await setup(page, list);
      await start(page, mode);
      await happen(page, state, list);
      await released(page);
      await expect(toast(page, sentence)).toBeVisible();
      await expect(toast(page)).toHaveCount(1);
      expect(state.asr).toHaveLength(0);
    });

test('304.12 · 通话留在后台时断网：在正看着的会话里写明', async ({ page }) => {
  await setup(page, ['second', 'first']);
  const net = await network(page);
  await start(page);
  await button(page, '会话与设置').click();
  await button(page, started(2)).click();
  await expect(button(page, '连续对话')).toBeEnabled();
  expect(await active(page)).toBe('live');
  await net.lose();
  await released(page);
  await expect(toast(page, offline)).toBeVisible();
});

test('303.11 · 自己取消、去看另一个会话或移除会话，录音停下，不用再说明', async ({ page }) => {
  const list = ['second', 'first'];
  const state = await setup(page, list);
  const record = async () => {
    await start(page, '录音');
    await signal(page, 'segment');
  };
  await record();
  await button(page, '取消录音').click();
  await released(page);
  await record();
  await button(page, '会话与设置').click();
  await button(page, started(2)).click();
  await released(page);
  await record();
  await page.route('**/api/local/conversations/second', route => {
    list.shift();
    return route.fulfill({ status: 204 });
  });
  await button(page, '会话与设置').click();
  await button(page, '移除本会话').click();
  await answer(page, '移除');
  await released(page);
  await expect(toast(page, '会话已移除')).toBeVisible();
  await expect(problems(page)).toHaveCount(0);
  expect(state.asr).toHaveLength(0);
});
