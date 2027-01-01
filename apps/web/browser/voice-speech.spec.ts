import { once } from 'node:events';
import { createServer, type ServerResponse } from 'node:http';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { button, draft, setup } from './voice-fixture.ts';
import { started } from './conversations.ts';
import { answer, problems, toast } from './overlays.ts';

// 305 AC6/AC7 in the real chat page: native Audio is muted and fed by a local streaming server,
// while the API is the shared voice fixture. The API side lives in voice.integration.ts and beta.integration.ts.
test.use({ locale: 'zh-CN', viewport: { width: 360, height: 730 } });
test.setTimeout(90_000);

const toggle = '本机自动朗读新回复';

async function openSettings(page: Page) {
  await button(page, '会话与设置').click();
  await button(page, '智能体设置').click();
}

// Four seconds of silence in the receiver's streaming mono PCM32 format. The header has no length.
function silence(seconds = 4) {
  const rate = 24_000;
  const wav = Buffer.alloc(44 + rate * 4 * seconds);
  wav.write('RIFF');
  wav.writeUInt32LE(0xffffffff, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 4, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(32, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(0xffffffff, 40);
  return { wav, tail: Buffer.alloc(rate * 4) };
}

type Failure = 'ok' | 'missing' | 'cut-before-sound' | 'cut-after-sound';

// A muted native Audio probe, a streaming audio server and counters for every speech request.
async function rig(page: Page, options: { conversations?: string[]; consent?: { enabled: boolean } } = {}) {
  await page.addInitScript(() => {
    const probe = { audio: undefined as HTMLAudioElement | undefined, playing: 0, created: 0 };
    (window as any).probe = probe;
    window.Audio = new Proxy(window.Audio, {
      construct(Native, args) {
        const audio = new Native(...args);
        audio.muted = true;
        audio.addEventListener('playing', () => probe.playing++);
        probe.audio = audio;
        probe.created++;
        return audio;
      }
    });
  });
  const consent = options.consent ?? { enabled: true };
  const state = await setup(page, options.conversations ?? ['first'], true, { consent });
  const media = {
    mode: 'ok' as Failure,
    sockets: [] as ServerResponse[],
    requests: 0,
    tickets: [] as string[],
    deletes: [] as string[],
    revoked: new Set<string>(),
    served: new Set<string>(),
    ticketGate: undefined as Promise<void> | undefined,
    refuse: false,
    stale: [] as string[],
    origins: new Set<string>()
  };
  page.on('request', request => {
    if (request.url().startsWith('http')) media.origins.add(new URL(request.url()).origin);
  });
  const { wav, tail } = silence();
  const server = createServer((_, response) => {
    media.requests++;
    media.sockets.push(response);
    if (media.mode === 'cut-before-sound') return void response.destroy();
    response.writeHead(200, { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' });
    response.write(wav);
    if (media.mode === 'cut-after-sound') setTimeout(() => response.destroy(), 700);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Missing audio fixture');
  const origin = 'http://127.0.0.1:' + address.port;
  const route = async (page: Page) => {
    await page.route('**/api/chat/speech/*', async route => {
      if (route.request().method() !== 'POST') return route.fallback();
      const reply = new URL(route.request().url()).pathname.split('/').at(-1)!;
      media.tickets.push(reply);
      await media.ticketGate;
      if (media.refuse || !consent.enabled) return route.fulfill({ status: 404, json: { error: 'not found' } });
      return route.fulfill({
        json: { id: 'a' + reply.slice(1), committedAt: Date.now(), tone: 'warm', config: 'local-tts' }
      });
    });
    await page.route('**/api/chat/audio/*', route => {
      const id = new URL(route.request().url()).pathname.split('/').at(-1)!;
      if (route.request().method() === 'DELETE') {
        media.deletes.push(id);
        media.revoked.add(id);
        return route.fulfill({ status: 204 });
      }
      // A revoked or deleted link behaves like the API: one 404 with no body to play.
      // Playback is single-use: a link that already streamed, failed or was cut off is not served again.
      if (media.revoked.has(id) || media.served.has(id)) {
        media.stale.push(id);
        return route.fulfill({ status: 404, json: { error: 'not found' } });
      }
      media.served.add(id);
      if (media.mode === 'missing') return route.fulfill({ status: 503, json: { error: 'unavailable' } });
      return route.continue({ url: origin + '/' + id });
    });
  };
  await route(page);
  const player = () =>
    page.evaluate(() => {
      const { audio, playing } = (window as any).probe;
      if (!audio) return undefined;
      return {
        paused: audio.paused,
        src: audio.src,
        hasSource: audio.hasAttribute('src'),
        empty: audio.networkState === audio.NETWORK_EMPTY && audio.readyState === audio.HAVE_NOTHING,
        buffered: audio.buffered.length,
        time: audio.currentTime,
        playing
      };
    });
  const stopped = { paused: true, src: '', hasSource: false, empty: true, buffered: 0, time: 0, playing: 1 };
  const send = async (input = '试试朗读') => {
    await draft(page).fill(input);
    await button(page, '发送').click();
  };
  const playingNow = async () => {
    await expect.poll(async () => (await player())?.time ?? 0).toBeGreaterThan(0.1);
    expect((await player())?.paused).toBe(false);
  };
  const close = async () => {
    server.close();
    server.closeAllConnections();
  };
  return { state, media, route, player, stopped, send, playingNow, tail, close, consent };
}

test('305.6 · 停止朗读清空 src 与播放时间并中止下载，迟到的 WAV 尾段不会恢复播放', async ({ page }) => {
  const r = await rig(page);
  try {
    await r.send();
    await r.playingNow();
    expect(r.media.sockets[0].destroyed).toBe(false);
    await draft(page).fill('停止后仍可编辑');
    await button(page, '停止朗读').click();
    await expect.poll(() => r.media.deletes).toEqual(['a1']);
    await expect.poll(r.player).toEqual(r.stopped);
    // The browser must abort the open response before the producer finishes the last block.
    await expect.poll(() => r.media.sockets[0].destroyed).toBe(true);
    r.media.sockets[0].end(r.tail);
    // Observe for longer than the interval that advanced the media clock before the click.
    await page.waitForTimeout(500);
    expect(await r.player()).toEqual(r.stopped);
    // Stopping makes the old link and reply id unusable and the page never asks for them again.
    expect(r.media.requests).toBe(1);
    expect(r.media.tickets).toEqual(['r1']);
    expect(r.media.stale).toEqual([]);
    await expect(button(page, '停止朗读')).toHaveCount(0);
    await expect(problems(page)).toHaveCount(0);
    await expect(page.getByText('已接收')).toBeVisible();
    await expect(draft(page)).toHaveValue('停止后仍可编辑');
    expect(await page.evaluate(() => (window as any).count)).toBe(0);
  } finally {
    await r.close();
  }
});

test('305.6 · 停止时票据还未返回：迟到的票据被回收，旧回复编号不会取到音频', async ({ page }) => {
  const r = await rig(page);
  const gate = Promise.withResolvers<void>();
  r.media.ticketGate = gate.promise;
  try {
    await r.send();
    await expect.poll(() => r.media.tickets).toEqual(['r1']);
    await button(page, '停止朗读').click();
    await expect(button(page, '停止朗读')).toHaveCount(0);
    gate.resolve();
    await expect.poll(() => r.media.deletes).toEqual(['a1']);
    await page.waitForTimeout(500);
    expect(r.media.requests).toBe(0);
    expect(r.media.tickets).toEqual(['r1']);
    expect(await r.player()).toMatchObject({ paused: true, hasSource: false, time: 0 });
    await expect(problems(page)).toHaveCount(0);
    await expect(page.getByText('已接收')).toBeVisible();
  } finally {
    gate.resolve();
    await r.close();
  }
});

test('305.6 · 切换会话立即停止播放，回来后不会自动重播', async ({ page }) => {
  const r = await rig(page, { conversations: ['second', 'first'] });
  try {
    await r.send();
    await r.playingNow();
    await draft(page).fill('第一个会话的草稿');
    await button(page, '会话与设置').click();
    await button(page, started(2)).click();
    await expect(page).toHaveURL(/\/chat\/second$/);
    await expect.poll(() => r.media.deletes).toEqual(['a1']);
    await expect.poll(r.player).toEqual(r.stopped);
    await expect.poll(() => r.media.sockets[0].destroyed).toBe(true);
    r.media.sockets[0].end(r.tail);
    await button(page, '会话与设置').click();
    await page.getByRole('button', { name: started(1) }).click();
    await expect(page).toHaveURL(/\/chat\/first$/);
    await page.waitForTimeout(500);
    expect(await r.player()).toEqual(r.stopped);
    expect(r.media.requests).toBe(1);
    expect(r.media.tickets).toEqual(['r1']);
    await expect(button(page, '停止朗读')).toHaveCount(0);
    await expect(draft(page)).toHaveValue('第一个会话的草稿');
  } finally {
    await r.close();
  }
});

test('305.6 · 在设置里关闭朗读立即停止，保留草稿，之后的回复不再申请朗读', async ({ page }) => {
  const r = await rig(page);
  try {
    await r.send();
    await r.playingNow();
    await draft(page).fill('关闭朗读时的草稿');
    await openSettings(page);
    await page.getByRole('checkbox', { name: toggle }).click();
    await expect(page.getByRole('checkbox', { name: toggle })).not.toBeChecked();
    await expect.poll(() => r.media.deletes).toEqual(['a1']);
    await expect.poll(r.player).toEqual(r.stopped);
    await expect.poll(() => r.media.sockets[0].destroyed).toBe(true);
    expect(r.consent.enabled).toBe(false);
    await button(page, '关闭设置').click();
    await expect(draft(page)).toHaveValue('关闭朗读时的草稿');
    await button(page, '发送').click();
    await expect.poll(() => r.state.posts.map(post => post.input)).toEqual(['试试朗读', '关闭朗读时的草稿']);
    await page.waitForTimeout(500);
    expect(r.media.tickets).toEqual(['r1']);
    expect(r.media.requests).toBe(1);
    await expect(problems(page)).toHaveCount(0);
  } finally {
    await r.close();
  }
});

test('305.6 · 其他标签页关闭朗读会停止本页播放，保留草稿', async ({
  page,
  context
}: {
  page: Page;
  context: BrowserContext;
}) => {
  const consent = { enabled: true };
  const r = await rig(page, { consent });
  try {
    await r.send();
    await r.playingNow();
    await draft(page).fill('跨窗口保留');
    const other = await context.newPage();
    await setup(other, ['first'], true, { consent });
    await openSettings(other);
    await other.getByRole('checkbox', { name: toggle }).click();
    await expect(other.getByRole('checkbox', { name: toggle })).not.toBeChecked();
    expect(consent.enabled).toBe(false);
    await expect.poll(() => r.media.deletes).toEqual(['a1']);
    await expect.poll(r.player).toEqual(r.stopped);
    await expect.poll(() => r.media.sockets[0].destroyed).toBe(true);
    await expect(button(page, '停止朗读')).toHaveCount(0);
    await expect(draft(page)).toHaveValue('跨窗口保留');
    // The page re-reads the revoked consent and does not request the same reply again.
    await page.waitForTimeout(500);
    expect(r.media.tickets).toEqual(['r1']);
    expect(r.media.requests).toBe(1);
    await expect(problems(page)).toHaveCount(0);
  } finally {
    await r.close();
  }
});

test('305.6 · 账号或会话失效通知立即停止播放，不等历史重新读取', async ({ page }) => {
  const r = await rig(page);
  try {
    await r.send();
    await r.playingNow();
    await draft(page).fill('失效时保留');
    await page.evaluate(() => (window as any).events.dispatchEvent(new Event('unavailable')));
    await expect.poll(() => r.media.deletes).toEqual(['a1']);
    await expect.poll(r.player).toEqual(r.stopped);
    await expect.poll(() => r.media.sockets[0].destroyed).toBe(true);
    r.media.sockets[0].end(r.tail);
    await page.waitForTimeout(500);
    expect(await r.player()).toEqual(r.stopped);
    expect(r.media.requests).toBe(1);
    expect(r.media.tickets).toEqual(['r1']);
    await expect(draft(page)).toHaveValue('失效时保留');
  } finally {
    await r.close();
  }
});

test('305.6 · 数据版本变化（删除或撤权后）立即停止已缓冲音频，不等历史重载', async ({ page }) => {
  const r = await rig(page);
  const reload = Promise.withResolvers<void>();
  try {
    await r.send();
    await r.playingNow();
    // The first read after the change reports the new version. Hold the reload that follows it.
    let reads = -1;
    await page.route('**/api/chat/conversations/*/turns*', async route => {
      if (route.request().method() === 'GET' && reads >= 0 && reads++ >= 1) await reload.promise;
      return route.fallback();
    });
    r.state.replies = [];
    r.state.dataVersion++;
    reads = 0;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect.poll(() => r.media.deletes).toEqual(['a1']);
    await expect.poll(r.player).toEqual(r.stopped);
    await expect.poll(() => r.media.sockets[0].destroyed).toBe(true);
    // The old transcript is gone while the reload is still pending.
    await expect(page.getByText('已接收')).toHaveCount(0);
    reload.resolve();
    await expect(button(page, '发送')).toBeVisible();
    await page.waitForTimeout(500);
    expect(r.media.tickets).toEqual(['r1']);
    expect(r.media.requests).toBe(1);
    expect(r.media.stale).toEqual([]);
    await expect(page.getByText('已接收')).toHaveCount(0);
    await expect(problems(page)).toHaveCount(0);
  } finally {
    reload.resolve();
    await r.close();
  }
});

test('305.6 · 删除正在朗读的会话立即停止播放，旧链接与回复编号不再被请求', async ({ page }) => {
  const r = await rig(page, { conversations: ['second', 'first'] });
  const removed: string[] = [];
  await page.route('**/api/chat/conversations/first', route => {
    if (route.request().method() !== 'DELETE') return route.fallback();
    removed.push('first');
    return route.fulfill({ status: 204 });
  });
  try {
    await r.send();
    await r.playingNow();
    await button(page, '会话与设置').click();
    await button(page, '移除本会话').click();
    await answer(page, '移除');
    await expect.poll(() => removed).toEqual(['first']);
    await expect.poll(() => r.media.deletes).toEqual(['a1']);
    await expect.poll(r.player).toEqual(r.stopped);
    await expect.poll(() => r.media.sockets[0].destroyed).toBe(true);
    r.media.sockets[0].end(r.tail);
    await page.waitForTimeout(500);
    expect(await r.player()).toEqual(r.stopped);
    expect(r.media.requests).toBe(1);
    expect(r.media.tickets).toEqual(['r1']);
    expect(r.media.stale).toEqual([]);
  } finally {
    await r.close();
  }
});

// WebKit does not play a sound that arrives like this, see useSpeech. The maker of the browser is all that the page asks
// about, so Chromium can stand in for it.
const inWebKit = (page: Page) =>
  page.addInitScript(() => Object.defineProperty(navigator, 'vendor', { get: () => 'Apple Computer, Inc.' }));

test('608.9 · Safari 和 Mac 桌宠先取下整段声音再播，停止后清空，只取一次', async ({ page }) => {
  await inWebKit(page);
  const r = await rig(page);
  try {
    await r.send();
    await expect.poll(() => r.media.requests).toBe(1);
    expect(await r.player()).toMatchObject({ hasSource: false, playing: 0 });
    r.media.sockets[0].end(r.tail);
    await r.playingNow();
    expect((await r.player())!.src).toMatch(/^blob:/);
    await button(page, '停止朗读').click();
    await expect.poll(() => r.media.deletes).toEqual(['a1']);
    await expect.poll(r.player).toEqual(r.stopped);
    expect(r.media.requests).toBe(1);
    expect(r.media.tickets).toEqual(['r1']);
    expect(r.media.stale).toEqual([]);
    await expect(problems(page)).toHaveCount(0);
  } finally {
    await r.close();
  }
});

test('608.9 · Safari 和 Mac 桌宠还在取声音时停止：中止下载，不出声也不报错', async ({ page }) => {
  await inWebKit(page);
  const r = await rig(page);
  try {
    await r.send();
    await expect.poll(() => r.media.requests).toBe(1);
    await button(page, '停止朗读').click();
    await expect.poll(() => r.media.deletes).toEqual(['a1']);
    await expect.poll(() => r.media.sockets[0].destroyed).toBe(true);
    await page.waitForTimeout(500);
    expect(await r.player()).toMatchObject({ paused: true, hasSource: false, time: 0, playing: 0 });
    expect(r.media.tickets).toEqual(['r1']);
    await expect(problems(page)).toHaveCount(0);
  } finally {
    await r.close();
  }
});

// AC7: the local model is missing, times out or the stream breaks.
const failures: Array<[string, Failure]> = [
  ['本机模型缺失（503）', 'missing'],
  ['超时（未出声即被切断）', 'cut-before-sound'],
  ['播放中途断流', 'cut-after-sound']
];
for (const [label, mode] of failures)
  test(`305.7 · ${label}显示失败，保留回复和编辑中的草稿，不重试，仍可继续打字`, async ({ page }) => {
    const r = await rig(page);
    r.media.mode = mode;
    try {
      await r.send('申请朗读');
      await draft(page).fill('继续打字');
      await expect(toast(page, '语音暂不可用')).toBeVisible();
      await expect(button(page, '停止朗读')).toHaveCount(0);
      await expect(page.getByText('已接收')).toHaveCount(1);
      await expect(draft(page)).toHaveValue('继续打字');
      await expect.poll(() => r.media.deletes).toEqual(['a1']);
      await expect.poll(r.player).toMatchObject({ paused: true, hasSource: false, time: 0 });
      // No retry, no other model and no other host: one ticket and at most one stream for this reply.
      await page.waitForTimeout(500);
      expect(r.media.tickets).toEqual(['r1']);
      expect(r.media.requests).toBeLessThanOrEqual(1);
      expect([...r.media.origins]).toEqual([new URL(page.url()).origin]);
      // Chromium itself re-requests a cut stream once. The single-use link answers 404, which ends playback.
      if (mode !== 'cut-after-sound') expect(r.media.stale).toEqual([]);
      expect(await page.evaluate(() => (window as any).probe.created)).toBe(1);
      // The next text message is accepted and its reply is still requested separately.
      await button(page, '发送').click();
      await expect.poll(() => r.state.posts.map(post => post.input)).toEqual(['申请朗读', '继续打字']);
      await expect(page.getByText('已接收')).toHaveCount(2);
    } finally {
      await r.close();
    }
  });

test('305.7 · 朗读票据被拒绝（授权已撤回或回复已删）显示失败，回复与草稿保留，不重试', async ({ page }) => {
  const r = await rig(page);
  try {
    // The server refuses the ticket once consent is gone or the reply is deleted, while this page still shows it.
    r.media.refuse = true;
    await r.send('申请朗读');
    await draft(page).fill('继续打字');
    await expect(toast(page, '语音暂不可用')).toBeVisible();
    await expect(page.getByText('已接收')).toHaveCount(1);
    await expect(draft(page)).toHaveValue('继续打字');
    await page.waitForTimeout(500);
    expect(r.media.tickets).toEqual(['r1']);
    expect(r.media.requests).toBe(0);
    expect(r.media.deletes).toEqual([]);
    expect([...r.media.origins]).toEqual([new URL(page.url()).origin]);
  } finally {
    await r.close();
  }
});
