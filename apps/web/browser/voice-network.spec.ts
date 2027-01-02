import { expect, test, type Page } from '@playwright/test';
import { active, button, draft, network, pass, passUntil, released, setup, signal, start } from './voice-fixture.ts';
import { started } from './conversations.ts';
import { answer, problems, toast } from './overlays.ts';

// What becomes of a recording (303) and a call (304) when the connection goes, and what the page says when it ends one.
test.use({ locale: 'zh-CN', viewport: { width: 360, height: 730 } });

const closed = '语音输入现在用不了，已停止收音。没发出去的已丢弃。';
const changed = '会话内容或设置有变化，已停止收音。没发出去的已丢弃。';
const gone = '这个会话现在用不了，已停止收音。没发出去的已丢弃。';
const other = '正在发送另一条消息，语音已停止。没发出去的已丢弃。';
const unsent = '连接中断，录音没有发出去。请重新录音。';
const offline = '连接中断，语音已停止。请核对会话记录。';
const waiting = '连接中断，恢复后发送';
const unconfirmed = '语音提交结果待确认。请核对会话记录，消息不会自动重发。';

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
// Says something, ends the recording and waits until the page asks for what belongs to it.
async function said(page: Page, next?: string) {
  await start(page, '录音');
  await signal(page, 'segment');
  const asked = next && page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith(next));
  await finish(page);
  await asked;
}
const arrived = (message: object) => ({
  ...message,
  conversation: 'first',
  reply_id: 'r1',
  reply: '已接收',
  kind: 'normal'
});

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

test('304.8 · 电脑睡了一会儿，醒来第一次就问不到：不等第二次，通话马上停下', async ({ page }) => {
  await stopped(page);
  await start(page);
  let missed = 0;
  // Only this question, and only once.
  await page.route('**/api/local/channels', route => (missed++ ? route.fallback() : route.abort('failed')));
  // The clock goes on, and the timers of the page have stood still.
  await page.clock.setSystemTime((await page.evaluate(() => Date.now())) + 60_000);
  while (!missed) await page.clock.runFor(500);
  await released(page);
  await expect(page.getByText(offline)).toBeVisible();
  expect(missed).toBe(1);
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

test('303.10 · 消息在路上时网断了再取消：收回请求，写明结果待确认，其实到了就照样显示', async ({ page }) => {
  const state = await setup(page);
  const net = await network(page);
  let message = {};
  // Neither answered nor refused.
  await page.route('**/api/local/conversations/first/turns', route => void (message = route.request().postDataJSON()));
  await said(page, '/turns');
  await expect(page.getByText('发送中', { exact: true })).toBeVisible();
  await expect(button(page, '取消录音')).toHaveCount(0);
  await net.lose();
  const taken = page.waitForEvent('requestfailed', request => request.method() === 'POST');
  await button(page, '取消录音').click();
  expect((await taken).url()).toContain('/turns');
  await expect(page.getByText(unconfirmed)).toBeVisible();
  await expect(page.getByText(waiting)).toHaveCount(0);
  await net.find();
  await expect(button(page, '录音')).toBeEnabled();
  await expect(page.locator('.mine')).toHaveCount(0);
  await expect(page.getByText(unconfirmed)).toBeVisible();
  // The server had it before the page gave up on it.
  state.replies.push(arrived(message));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.mine')).toHaveCount(1);
  await expect(page.getByText(unconfirmed)).toHaveCount(0);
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

for (const away of [50, 112])
  test(`303.10 · 断了 ${away} 秒，网回来却没有人说：几秒内就发出去，不再写连接中断`, async ({ page }) => {
    // The pauses between the questions are long by now, and always the same here.
    await page.addInitScript(() => (Math.random = () => 0.5));
    const { state, net } = await stopped(page);
    await start(page, '录音');
    await signal(page, 'segment');
    await net.lose();
    await finish(page);
    await pass(page, away);
    await expect(page.getByText(waiting)).toBeVisible();
    net.state = 'on';
    await pass(page, 6);
    await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第1段']);
    await expect(page.getByText(waiting)).toHaveCount(0);
    await expect(problems(page)).toHaveCount(0);
  });

test('303.10 · 网什么都不放行，好了也没有人说：页面别的请求一有答复就发出去', async ({ page }) => {
  const { state, net } = await stopped(page);
  await start(page, '录音');
  await signal(page, 'segment');
  net.state = 'silent';
  await pass(page, 20);
  await finish(page);
  // The question of the recording hangs for up to 30 s, and the one before it is over.
  await pass(page, 35);
  await expect(page.getByText(waiting)).toBeVisible();
  net.state = 'on';
  await pass(page, 8);
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第1段']);
  await expect(problems(page)).toHaveCount(0);
});

test('303.10 · 等网络时电脑睡着了，一小时以后才醒：录音不再发出去，并写明', async ({ page }) => {
  const { state, net } = await stopped(page);
  await start(page, '录音');
  await signal(page, 'segment');
  await net.lose();
  await finish(page);
  await pass(page, 5);
  await expect(page.getByText(waiting)).toBeVisible();
  // The clock goes on, and the timers of the page have stood still.
  await page.clock.setSystemTime((await page.evaluate(() => Date.now())) + 3600_000);
  await net.find();
  await expect(page.getByText(unsent)).toBeVisible();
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
  // It rests for two seconds after a try that was lost.
  await pass(page, 2);
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第1段']);
  expect(state.asr).toHaveLength(1);
});

test('303.10 · 网回来只答了一句又断了：等不到识别结果不算超时，网好了再发', async ({ page }) => {
  const { state, net } = await stopped(page);
  await start(page, '录音');
  await signal(page, 'segment');
  net.state = 'silent';
  // Long enough for the page to know that it does not know.
  await pass(page, 20);
  await finish(page);
  await expect(page.getByText(waiting)).toBeVisible();
  await page.route('**/api/local/transcribe', () => void (net.state = 'silent'), { times: 1 });
  const sent = page.waitForRequest('**/transcribe');
  await net.find();
  await sent;
  await pass(page, 35);
  await expect(page.getByText(waiting)).toBeVisible();
  await expect(problems(page)).toHaveCount(0);
  await net.find();
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第1段']);
});

test('303.10 · 网一会儿有一会儿没有，每次都不够识别完：隔得越来越久再试，网稳了就发出去', async ({ page }) => {
  const { state, net } = await stopped(page);
  let seconds = 0;
  // Hearing takes three seconds, and until the end the network holds for two.
  await page.route('**/api/local/transcribe', async route => {
    for (const end = seconds + 3; seconds < end; await new Promise(resolve => setTimeout(resolve, 5)))
      if (net.state === 'off') return route.abort('internetdisconnected');
    return route.fallback();
  });
  await start(page, '录音');
  await signal(page, 'segment');
  await net.lose();
  await finish(page);
  for (; seconds < 24; seconds++) {
    if (seconds % 4 === 2) await net.find();
    else if (seconds && seconds % 4 === 0) await net.lose();
    await pass(page, 1);
  }
  await expect(problems(page)).toHaveCount(0);
  await net.find();
  for (; seconds < 100 && !state.posts.length; seconds++) await pass(page, 1);
  expect(state.posts.map(post => post.input)).toEqual(['第1段']);
  expect(state.asr).toHaveLength(1);
});

test('303.10 · 识别到一半服务器重启一分钟：等它好了再发，只发一次', async ({ page }) => {
  const { state } = await stopped(page);
  let down = false;
  // What stands in front of the server answers for it.
  await page.route('**/api/local/**', route => (down ? route.fulfill({ status: 502 }) : route.fallback()));
  await page.route(
    '**/api/local/transcribe',
    route => {
      down = true;
      return route.fallback();
    },
    { times: 1 }
  );
  await said(page, '/transcribe');
  await pass(page, 60);
  await expect(page.getByText(waiting)).toBeVisible();
  await expect(problems(page)).toHaveCount(0);
  down = false;
  await pass(page, 6);
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第1段']);
  expect(state.asr).toHaveLength(1);
});

test('303.10 · 断掉的那次还占着服务器的位置：答了正忙就再等等，不算识别失败', async ({ page }) => {
  const { state } = await stopped(page);
  let asked = 0;
  await page.route('**/api/local/transcribe', route => {
    asked++;
    if (asked === 1) return route.abort('connectionreset');
    return asked === 2 ? route.fulfill({ status: 429, json: { error: 'busy' } }) : route.fallback();
  });
  await said(page);
  await passUntil(page, () => state.posts.length);
  await expect.poll(() => state.posts.map(post => post.input)).toEqual(['第1段']);
  expect(asked).toBe(3);
  await expect(problems(page)).toHaveCount(0);
});

test('303.10 · 识别的答复和消息的答复都丢了：再识别一次，消息沿用原来的编号，对话里只有一条', async ({ page }) => {
  const { state } = await stopped(page);
  let asked = 0;
  await page.route('**/api/local/transcribe', route => (asked++ ? route.fallback() : route.abort('connectionreset')));
  const posts: any[] = [];
  await page.route('**/api/local/conversations/first/turns', route => {
    posts.push(route.request().postDataJSON());
    if (posts.length === 1) return route.abort('connectionreset');
    state.replies.push(arrived(posts[0]));
    return route.fulfill({ status: 202, json: { state: 'queued' } });
  });
  await said(page, '/transcribe');
  // It rests after each of the two.
  await passUntil(page, () => posts.length === 2);
  await expect(page.locator('.mine')).toContainText('第1段');
  await expect(button(page, '录音')).toBeVisible();
  await expect(button(page, '回听我的录音')).toBeVisible();
  await expect(problems(page)).toHaveCount(0);
  expect(asked).toBe(2);
  expect(posts).toHaveLength(2);
  expect(posts[1]).toEqual(posts[0]);
  await expect(page.locator('.mine')).toHaveCount(1);
});

test('303.10 · 消息其实到了，答复却一直丢：对话里看得到它就不再等', async ({ page }) => {
  const { state } = await stopped(page);
  await page.route('**/api/local/conversations/first/turns', route => {
    if (!state.replies.length) state.replies.push(arrived(route.request().postDataJSON()));
    return route.abort('connectionreset');
  });
  await said(page, '/turns');
  await expect(page.getByText(waiting)).toBeVisible();
  // The page reads the conversation every four seconds. The next try would come after six.
  await pass(page, 4);
  await expect(page.locator('.mine')).toHaveCount(1);
  await expect(button(page, '录音')).toBeVisible();
  await expect(button(page, '回听我的录音')).toBeVisible();
  await expect(problems(page)).toHaveCount(0);
});

test('303.10 · 识别每次都断：隔得越来越久再问，两分钟到了才停下，写明没有发出去', async ({ page }) => {
  const { state } = await stopped(page);
  let asked = 0;
  await page.route('**/api/local/transcribe', route => {
    asked++;
    return route.abort('connectionreset');
  });
  await said(page, '/transcribe');
  await pass(page, 115);
  await expect(page.getByText(waiting)).toBeVisible();
  await pass(page, 5);
  await expect(page.getByText(unsent)).toBeVisible();
  // Each one may have been heard and paid for.
  expect(asked).toBeGreaterThan(3);
  expect(asked).toBeLessThan(8);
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
    gone,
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
    '手机上移除了这个会话',
    gone,
    async (page, _state, list) => {
      list.shift();
      await page.route('**/api/local/conversations/first/turns**', route => route.fulfill({ status: 404, json: {} }));
      await page.evaluate(() => (window as any).events.dispatchEvent(new Event('unavailable')));
    }
  ],
  [
    '别的窗口移除了这个会话',
    gone,
    async (page, _state, list) => {
      list.shift();
      await announce(page, 'conversation');
    }
  ],
  ['别的窗口换了登录', gone, page => announce(page, 'account')],
  [
    '聊天模型用不了',
    closed,
    async page => {
      await page.route('**/api/local/model', route =>
        route.fulfill({ json: { provider: 'ollama', model: 'qwen3:8b', state: 'offline' } })
      );
      // The page asks every five seconds, as long as a test waits for anything.
      await page.waitForResponse('**/model');
    }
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
