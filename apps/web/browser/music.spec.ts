import { expect, test, type Page } from '@playwright/test';
import { button, draft, setup } from './voice-fixture.ts';

// MOMO-US-702: the page plays what the server says and tells it when a song has ended. What the server decides is
// tested in apps/api/tests/music.integration.ts, so the one here only counts.
test.use({ locale: 'zh-CN', viewport: { width: 360, height: 730 } });

function tone(seconds: number) {
  const wav = Buffer.alloc(44 + 48_000 * seconds);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(24_000, 24);
  wav.writeUInt32LE(48_000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 44; i < wav.length; i += 2) wav.writeInt16LE(Math.round(3000 * Math.sin(i / 20)), i);
  return wav;
}
async function rig(page: Page, seconds = 30) {
  await page.addInitScript(() => {
    window.Audio = new Proxy(window.Audio, {
      construct(Native, args) {
        const audio = new Native(...args);
        audio.muted = true;
        (window as any).song ??= audio;
        return audio;
      }
    });
  });
  const songs = ['晨光', '小雨', '星空'].map((title, i) => ({ id: `s${i}`, title, ms: seconds * 1000 }));
  const player = { state: 'stopped', songs, at: undefined as number | undefined, all: false, start: 0 };
  const asked: { pages: Set<string>; actions: any[]; sounds: string[] } = {
    pages: new Set(),
    actions: [],
    sounds: []
  };
  const begin = (at: number) => Object.assign(player, { at, state: 'playing', start: player.start + 1 });
  // What `setup` opens has no music. The page is loaded again below, with it.
  const chat = await setup(page);
  await page.route('**/api/local/conversations', route =>
    route.fulfill({ json: { user: 'local:demo', music: true, conversations: [{ id: 'first' }, { id: 'second' }] } })
  );
  await page.route('**/api/local/players/*', route => {
    asked.pages.add(route.request().url().split('/').at(-1)!);
    if (route.request().method() === 'POST') {
      const action = route.request().postDataJSON();
      asked.actions.push(action);
      const at = player.at ?? 0;
      if (action.do === 'play') {
        player.all = !!action.all;
        begin(action.song ? songs.findIndex(({ id }) => id === action.song) : 0);
      } else if (action.do === 'next') begin((at + 1) % 3);
      else if (action.do === 'previous') begin((at + 2) % 3);
      else if (action.do === 'pause') player.state = 'paused';
      else if (action.do === 'resume') player.state = 'playing';
      else if (action.do === 'stop') player.state = 'stopped';
      else if (action.start === player.start) {
        if (player.all && at < 2) begin(at + 1);
        else player.state = 'stopped';
      }
    }
    return route.fulfill({ json: player });
  });
  await page.route('**/api/local/songs/*/sound*', route => {
    asked.sounds.push(route.request().url().split('/').at(-2)!);
    return route.fulfill({ contentType: 'audio/wav', body: tone(seconds) });
  });
  await page.reload();
  await expect(button(page, '音乐')).toBeVisible({ timeout: 15_000 });
  return { chat, player, asked, begin };
}
const bar = (page: Page) => page.getByRole('region', { name: '音乐' });
const paused = (page: Page) => page.evaluate(() => (window as any).song.paused);
const at = (page: Page) => page.evaluate(() => (window as any).song.currentTime);

test('打字点歌以后网页自己放，暂停、继续、切歌、关掉都跟着服务端', async ({ page }) => {
  const { chat, asked, begin } = await rig(page);
  await expect(bar(page)).toHaveCount(0);
  chat.reply = '好，放《小雨》。';
  begin(1);
  await draft(page).fill('播放小雨');
  await button(page, '发送').click();
  await expect(bar(page).getByText('小雨')).toBeVisible();
  await expect.poll(() => at(page)).toBeGreaterThan(0.3);
  // The message names the same player the page reads.
  expect([...asked.pages]).toEqual([chat.posts[0].player]);

  await button(page, '暂停').click();
  await expect.poll(() => paused(page)).toBe(true);
  const stopped = await at(page);
  await button(page, '播放').click();
  await expect.poll(() => paused(page)).toBe(false);
  // It goes on, and is not fetched again.
  await expect.poll(() => at(page)).toBeGreaterThan(stopped);
  expect(asked.sounds).toEqual(['s1']);

  await button(page, '下一首').click();
  await expect(bar(page).getByText('星空')).toBeVisible();
  await expect.poll(() => at(page)).toBeGreaterThan(0);
  // Another conversation is still the same page with the same music.
  await button(page, '会话与设置').click();
  await page.getByRole('navigation').getByRole('button').nth(1).click();
  await expect(bar(page).getByText('星空')).toBeVisible();
  expect(await paused(page)).toBe(false);

  await button(page, '关掉音乐').click();
  await expect(bar(page)).toHaveCount(0);
  expect(await paused(page)).toBe(true);
});

test('从列表里选；全部播放时放完一首接下一首，最后一首放完就停', async ({ page }) => {
  const { asked, player } = await rig(page, 1);
  await button(page, '音乐').click();
  await bar(page).getByRole('list').getByRole('button', { name: /星空/ }).click();
  await expect.poll(() => player.state).toBe('stopped');
  expect(asked.sounds).toEqual(['s2']);
  await button(page, '全部播放').click();
  await expect.poll(() => asked.sounds, { timeout: 15_000 }).toEqual(['s2', 's0', 's1', 's2']);
  await expect.poll(() => player.state).toBe('stopped');
  expect(asked.actions.filter(action => action.do === 'ended')).toHaveLength(4);
});

test('浏览器不让自动播放时，点一下就放；取不到声音时说明', async ({ page }) => {
  const { player } = await rig(page);
  await page.evaluate(() => {
    const { song } = window as any;
    const play = song.play.bind(song);
    song.play = () => {
      song.play = play;
      return Promise.reject(new DOMException('', 'NotAllowedError'));
    };
  });
  await button(page, '音乐').click();
  await button(page, '随便放一首').click();
  await button(page, '点一下播放').click();
  await expect.poll(() => at(page)).toBeGreaterThan(0);
  expect(player.state).toBe('playing');
  await page.route('**/api/local/songs/*/sound*', route => route.fulfill({ status: 503, json: {} }));
  await button(page, '下一首').click();
  await expect(bar(page).getByText('这首现在放不了')).toBeVisible();
});

test('没开音乐的服务器：没有按钮，也不多发请求', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', request => /players|songs/.test(request.url()) && asked.push(request.url()));
  const chat = await setup(page);
  await draft(page).fill('放首歌');
  await button(page, '发送').click();
  await expect(page.getByText('已接收')).toBeVisible();
  await expect(button(page, '音乐')).toHaveCount(0);
  expect(asked).toEqual([]);
  expect(chat.posts[0]).not.toHaveProperty('player');
});
