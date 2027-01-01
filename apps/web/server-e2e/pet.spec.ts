import { readFileSync } from 'node:fs';
import { support } from '@meetmomo/momo-core';
import { expect, test, type Page } from '@playwright/test';
import type { PetShell } from '../src/pet/shell.ts';
import { clean } from './clean';
import { mockServer } from './mock';

// MOMO-US-608 against the built server page: the small chat in the window on the desktop, and the cat on the chat page in
// a browser. Machines without a graphics card draw it on the processor.
test.use({
  viewport: { width: 380, height: 620 },
  permissions: ['microphone'],
  launchOptions: {
    args: ['--enable-unsafe-swiftshader', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
  }
});

const conversation = { id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' };
const settled = { signedIn: true, onboarding: 'done', conversations: [conversation] };
// What the window gives the page, see apps/desktop. What the page asks of it is written down.
const inWindow = (page: Page) =>
  page.addInitScript(() => {
    const calls: string[] = [];
    window.momoShell = {
      solid: solid => calls.push(`solid ${solid}`),
      grab: () => calls.push('grab'),
      openChat: () => calls.push('openChat'),
      menu: () => calls.push('menu')
    } satisfies PetShell;
    Object.assign(window, { calls });
  });
const calls = (page: Page) => page.evaluate(() => (window as unknown as { calls: string[] }).calls.splice(0));
async function open(page: Page) {
  await inWindow(page);
  const state = await mockServer(page);
  Object.assign(state, settled);
  await page.goto('/pet');
  await drawn(page);
  return state;
}
// The chat page in a browser, with the cat brought onto it.
async function openPage(page: Page, size = { width: 1280, height: 800 }) {
  await page.setViewportSize(size);
  const state = await mockServer(page);
  Object.assign(state, settled, { conversations: [{ ...conversation }] });
  await page.goto('/c');
  if (size.width <= 740) await page.getByRole('button', { name: '会话与设置' }).click();
  await entry(page).click();
  await drawn(page);
  await arrived(page);
  return state;
}
const entry = (page: Page) => page.getByRole('button', { name: '桌面宠物' });
const corner = (page: Page) => page.locator('.pet-corner');
// It comes in with a small movement, and its place is only known after that.
const arrived = (page: Page) =>
  corner(page).evaluate(corner => Promise.all(corner.getAnimations().map(({ finished }) => finished)).then(() => {}));
const cat = (page: Page) => page.getByRole('button', { name: 'Momo 的菜单' });
const menu = (page: Page) => page.getByRole('menu', { name: 'Momo 的菜单' });
// Something changed the account in another window, so the page reads it again.
const changed = (page: Page, type: string) =>
  page.evaluate(type => new BroadcastChannel('momo-local-account').postMessage({ tab: 'another', type }), type);
const newer = { id: '00000000-0000-4000-8000-000000000009', created_at: '2026-12-27T02:00:00Z' };
const pet = (page: Page) => page.getByRole('button', { name: '和 Momo 说话' });
const box = (page: Page) => page.getByRole('textbox', { name: '消息' });
// How much of the square the cat covers, 0 to 1.
const covered = (page: Page) =>
  page.locator('.pet canvas').evaluate((canvas: HTMLCanvasElement) => {
    const copy = new OffscreenCanvas(60, 60).getContext('2d')!;
    copy.drawImage(canvas, 0, 0, 60, 60);
    const { data } = copy.getImageData(0, 0, 60, 60);
    return data.filter((value, i) => i % 4 === 3 && value > 0).length / 3600;
  });
const drawn = (page: Page) => expect.poll(() => covered(page), { timeout: 20_000 }).toBeGreaterThan(0.2);
// The middle of the cat's belly, and a corner of its square that is always empty.
async function spots(page: Page) {
  const { x, y, width, height } = (await page.locator('.pet').boundingBox())!;
  return { cat: [x + width / 2, y + height * 0.7], beside: [x + 6, y + 6] } as const;
}

// Whether the preview has an installer depends on what was built on this machine, so the answer is made up.
const installer = (page: Page, status: number) =>
  page.route('**/download/Momo.dmg', route => route.fulfill({ status }));

test('608 · 在聊天页点「桌面宠物」，猫来到右下角，跟着对话变，再点收走', async ({ page }) => {
  const loaded: string[] = [];
  page.on('request', request => loaded.push(new URL(request.url()).pathname));
  await page.setViewportSize({ width: 1280, height: 800 });
  const state = await mockServer(page);
  Object.assign(state, settled);
  await page.goto('/c');
  await expect(box(page)).toBeVisible();
  // The 3D part is large. Whoever only chats never loads it.
  expect(loaded.filter(path => /\/cat-|\.glb$/.test(path))).toEqual([]);
  await box(page).fill('我考上了');
  await entry(page).click();
  await drawn(page);
  // It joins the page: same address, same conversation, and what was typed is still there.
  await expect(page).toHaveURL(/\/c$/);
  await expect(entry(page)).toHaveAttribute('aria-pressed', 'true');
  const { x, y, width, height } = (await corner(page).boundingBox())!;
  expect(1280 - x - width).toBeLessThan(20);
  expect(800 - y - height).toBeLessThan(20);

  state.answer = { reply: '太好了，恭喜你！', tone: 'bright' };
  await box(page).press('Enter');
  await expect(page.locator('.messages article').last()).toContainText('太好了，恭喜你！');
  // It mouths the words for a moment, and the good mood stays on its face.
  await expect(cat(page)).toHaveAttribute('data-tone', 'bright');
  await expect(cat(page)).toHaveAttribute('data-doing', 'speak');
  await expect(cat(page)).toHaveAttribute('data-doing', 'idle');
  await clean(page, 'pet on the chat page');

  // This browser remembers it, and that it was put away.
  await page.reload();
  await drawn(page);
  await entry(page).click();
  await expect(corner(page)).toHaveCount(0);
  await expect(entry(page)).toHaveAttribute('aria-pressed', 'false');
  await page.reload();
  await expect(box(page)).toBeVisible();
  await expect(corner(page)).toHaveCount(0);
  expect(state.unexpected).toEqual([]);
});

test('608 · 点聊天页上的猫打开菜单，能下载 Mac 版、看配置帮助、收起桌宠', async ({ page }) => {
  await installer(page, 200);
  await openPage(page);
  const { cat: belly, beside } = await spots(page);
  await page.mouse.click(...belly);
  await expect(menu(page).getByRole('menuitem')).toHaveText(['下载 Mac 版', '配置帮助', '收起桌宠']);
  await expect(menu(page)).toBeInViewport({ ratio: 1 });
  await expect(menu(page).getByRole('menuitem', { name: '下载 Mac 版' })).toHaveAttribute('href', '/download/Momo.dmg');
  // A second press closes it. A right click opens it as well, as in the window on the desktop.
  await page.mouse.click(...belly);
  await expect(menu(page)).toHaveCount(0);
  await page.mouse.click(...belly, { button: 'right' });
  await menu(page).getByRole('menuitem', { name: '配置帮助' }).click();
  const help = page.getByRole('dialog');
  // The address to type into the app is the one of the server this page came from.
  await expect(help.locator('code')).toHaveText(new URL(page.url()).origin);
  await clean(page, 'pet help');
  await help.getByRole('button', { name: '关闭' }).click();
  await expect(help).toHaveCount(0);
  // Beside the cat its square is empty, and a click there belongs to the page.
  expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)!.closest('.pet'), beside)).toBe(false);

  // All of it from the keyboard too.
  await cat(page).focus();
  await page.keyboard.press('Enter');
  await expect(menu(page).getByRole('menuitem', { name: '下载 Mac 版' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(cat(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(corner(page)).toHaveCount(0);
  await expect(entry(page)).toBeFocused();
});

test('608 · 服务器上没有安装包时不给打不开的下载链接', async ({ page }) => {
  await installer(page, 404);
  await openPage(page);
  await page.mouse.click(...(await spots(page)).cat);
  await expect(menu(page).getByRole('menuitem')).toHaveText(['配置帮助', '收起桌宠']);
  await menu(page).getByRole('menuitem', { name: '配置帮助' }).click();
  await expect(page.getByRole('dialog')).toContainText('没有提供安装包');
  await expect(page.getByRole('link', { name: '下载 Mac 版' })).toHaveCount(0);
  await clean(page, 'pet help without an installer');
});

test('608 · 聊天页上的猫能拖走，刷新后还在那里，窗口变小也不会跑到外面', async ({ page }) => {
  await openPage(page);
  const start = (await corner(page).boundingBox())!;
  const { cat: belly } = await spots(page);
  await page.mouse.move(...belly);
  await page.mouse.down();
  await page.mouse.move(belly[0] - 200, belly[1] - 100, { steps: 4 });
  await page.mouse.move(belly[0] - 500, belly[1] - 300, { steps: 4 });
  await page.mouse.up();
  const place = { x: start.x - 500, y: start.y - 300, width: start.width, height: start.height };
  expect(await corner(page).boundingBox()).toEqual(place);
  // Dragged, not pressed.
  await expect(menu(page)).toHaveCount(0);
  await page.reload();
  await drawn(page);
  await arrived(page);
  expect(await corner(page).boundingBox()).toEqual(place);
  // Pulled out over the edge it stays inside, and also when the window gets smaller than where it was.
  const held = (await spots(page)).cat;
  await page.mouse.move(...held);
  await page.mouse.down();
  await page.mouse.move(2, 2, { steps: 4 });
  await page.mouse.up();
  await expect(corner(page)).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 800, height: 600 });
  await expect(corner(page)).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.mouse.click(...(await spots(page)).cat);
  await menu(page).getByRole('menuitem', { name: '回到角落' }).click();
  await expect.poll(() => corner(page).boundingBox()).toEqual(start);
});

test('608 · 在聊天页打电话时对话留在原处，猫在听', async ({ page }) => {
  const state = await openPage(page);
  state.available.input = true;
  await page.reload();
  await page.getByRole('button', { name: '连续对话' }).click();
  await expect(cat(page)).toHaveAttribute('data-doing', 'listen');
  // The words are in the conversation beside it already.
  await expect(box(page)).toBeVisible();
  await expect(sign(page)).toHaveCount(0);
  // Without the cat the call goes on.
  await entry(page).click();
  await expect(corner(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: '挂断' })).toBeVisible();
});

test('608 · 拖到对话上的猫，出现求助提示时回到角落', async ({ page }) => {
  const state = await openPage(page);
  const start = await corner(page).boundingBox();
  const { cat: belly } = await spots(page);
  await page.mouse.move(...belly);
  await page.mouse.down();
  await page.mouse.move(belly[0] - 500, belly[1] - 300, { steps: 4 });
  await page.mouse.up();
  state.answer = { reply: support('CN', 'zh-CN', { region: 'CN', phone: '12356' }), kind: 'crisis' };
  await box(page).fill('我不想活了');
  await box(page).press('Enter');
  await expect(page.locator('[data-reply-kind="crisis"]')).toBeVisible();
  await expect.poll(() => corner(page).boundingBox()).toEqual(start);
  await expect(cat(page)).toHaveAttribute('data-tone', 'gentle');
  // And there it stays for as long as the words are the newest.
  await page.mouse.move(...belly);
  await page.mouse.down();
  await page.mouse.move(belly[0] - 500, belly[1] - 300, { steps: 4 });
  await page.mouse.up();
  expect(await corner(page).boundingBox()).toEqual(start);
});

test.describe('608 · 手机', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('608 · 手机上猫坐在输入框上，不挡消息和发送，出现求助提示时让开', async ({ page }) => {
    const state = await openPage(page, { width: 390, height: 780 });
    const bounds = async (selector: string) => (await page.locator(selector).last().boundingBox())!;
    async function clear() {
      const cat = await bounds('.pet-corner');
      const composer = await bounds('.composer');
      const reply = await bounds('.messages article');
      expect(Math.abs(cat.y + cat.height - composer.y)).toBeLessThan(8);
      expect(reply.y + reply.height).toBeLessThanOrEqual(cat.y + 8);
    }
    state.answer = { reply: '慢慢说，我在听。'.repeat(20) };
    for (const text of ['在吗', '今天有点累']) {
      await box(page).fill(text);
      await page.getByRole('button', { name: '发送' }).tap();
    }
    await expect(page.locator('.messages article')).toHaveCount(2);
    await expect(async () => clear()).toPass();
    // The message box grows, and the cat goes up with it.
    await box(page).fill('一行\n两行\n三行\n四行');
    await expect(async () => clear()).toPass();
    // A phone cannot run the Mac app.
    await page.touchscreen.tap(...(await spots(page)).cat);
    await expect(menu(page).getByRole('menuitem')).toHaveText(['收起桌宠']);
    await page.touchscreen.tap(20, 300);
    await expect(menu(page)).toHaveCount(0);

    state.answer = { reply: support('CN', 'zh-CN', { region: 'CN', phone: '12356' }), kind: 'crisis' };
    await box(page).fill('我不想活了');
    await page.getByRole('button', { name: '发送' }).tap();
    await expect(page.locator('[data-reply-kind="crisis"]')).toBeVisible();
    await expect(corner(page)).toBeHidden();
  });

  test('608 · 手机上首次使用的说明和说法指南打开时，猫让开', async ({ page }) => {
    const state = await openPage(page, { width: 390, height: 780 });
    await expect(corner(page)).toBeVisible();
    await page.getByRole('button', { name: '说法指南' }).tap();
    await expect(corner(page)).toBeHidden();
    Object.assign(state, { onboarding: 'pending', conversations: [] });
    await page.reload();
    await expect(page.locator('.onboarding')).toBeVisible();
    await expect(corner(page)).toBeHidden();
  });
});

test('608 · 在浏览器里打开 /pet，来到聊天页，猫已经在了', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const state = await mockServer(page);
  Object.assign(state, { onboarding: 'done', conversations: [conversation] });
  await page.goto('/pet');
  await expect(page).toHaveURL(/\/c$/);
  await page.getByLabel('账号').fill('xiaoyu');
  await page.getByLabel('口令').fill('sample-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await drawn(page);
  await expect(corner(page)).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.memory-inspector')).toBeVisible();
});

test('608 · 念回复的时候猫在说话，念完停下', async ({ page }) => {
  await inWindow(page);
  const state = await mockServer(page);
  Object.assign(state, settled, { speech: true });
  state.available.speech = true;
  await page.goto('/pet');
  await drawn(page);
  await box(page).fill('在吗');
  await box(page).press('Enter');
  await expect(pet(page)).toHaveAttribute('data-doing', 'speak');
  await expect(page.locator('.synthetic-voice')).toBeVisible();
  // Closed, it still says whose voice this is.
  await pet(page).press('Enter');
  await expect(page.locator('.pet-sign')).toHaveText('AI 合成声音');
  await page.locator('.pet-sign').click();
  await expect(page.locator('.synthetic-voice')).toBeHidden();
  await expect(pet(page)).toHaveAttribute('data-doing', 'idle');
});

test('608 · 点猫收起对话，再点打开，点旁边的空白没有反应，刷新后记得', async ({ page }) => {
  await open(page);
  await expect(box(page)).toBeVisible();
  await box(page).fill('还没写完');
  const { cat, beside } = await spots(page);
  await page.mouse.click(...beside);
  await expect(box(page)).toBeVisible();
  await page.mouse.click(...cat);
  await expect(box(page)).toBeHidden();
  await expect(pet(page)).toHaveAttribute('aria-expanded', 'false');
  await page.mouse.click(...cat);
  await expect(box(page)).toHaveValue('还没写完');
  // From the keyboard too.
  await pet(page).press('Enter');
  await expect(box(page)).toBeHidden();
  await page.reload();
  await drawn(page);
  await expect(box(page)).toBeHidden();
});

test('608 · 求助提示一个字不少地看得到，对话收着时自己打开', async ({ page }) => {
  const state = await open(page);
  // With voice there is the least room for the text.
  state.available.input = true;
  const help = support('CN', 'zh-CN', { region: 'CN', phone: '12356' });
  state.answer = { reply: help, kind: 'crisis' };
  await page.reload();
  await drawn(page);
  await box(page).fill('我不想活了');
  await pet(page).press('Enter');
  await expect(box(page)).toBeHidden();
  await page.locator('.composer').evaluate((form: HTMLFormElement) => form.requestSubmit());
  const reply = page.locator('[data-reply-kind="crisis"] .reply-row p');
  await expect(reply).toHaveText(help);
  await expect(reply).toBeInViewport({ ratio: 1 });
  // Soft eyes, and no moving mouth: these are not its own words.
  await expect(pet(page)).toHaveAttribute('data-tone', 'gentle');
  await expect(pet(page)).toHaveAttribute('data-doing', 'idle');
  // What was chosen for the next start stays, but a stopped account opens it as well.
  await page.reload();
  await drawn(page);
  await expect(pet(page)).toHaveAttribute('data-tone', 'gentle');
  await expect(reply).toBeHidden();
  state.stopped = 'suspended';
  await page.reload();
  await expect(page.locator('.stopped-notice')).toBeVisible();
});

test('608 · 别处新开了会话，正在通话和没发完的这边不会被换掉，收起时看得出麦克风开着', async ({ page }) => {
  const state = await open(page);
  state.available.input = true;
  await page.reload();
  await page.getByRole('button', { name: '连续对话' }).click();
  await expect(page.locator('.pet-sign')).toHaveText('通话中');
  await expect(pet(page)).toHaveAttribute('data-doing', 'listen');
  state.conversations.unshift(newer);
  await changed(page, 'agent');
  await expect.poll(() => state.requests.filter(path => path.endsWith('/conversations')).length).toBeGreaterThan(2);
  await expect(page.locator('.pet-sign')).toHaveText('通话中');
  await page.locator('.pet-sign').click();
  await page.getByRole('button', { name: '静音' }).click();
  // Muted, it does not look as if it listened.
  await expect(pet(page)).toHaveAttribute('data-doing', 'idle');
  await pet(page).press('Enter');
  await expect(page.locator('.pet-sign')).toHaveText('已静音');
  await page.locator('.pet-sign').click();
  await box(page).fill('还没写完');
  await expect(page.getByRole('button', { name: '挂断' })).toBeVisible();
  // The window on the desktop was hidden: no microphone stays on behind it.
  await page.evaluate(() => void window.dispatchEvent(new Event('momo-hidden')));
  await expect(page.getByRole('button', { name: '挂断' })).toHaveCount(0);
  await changed(page, 'agent');
  await expect(box(page)).toHaveValue('还没写完');
  await box(page).fill('');
  await expect.poll(() => state.requests.at(-1)).toContain(newer.id);
});

// A call as in apps/web/browser/voice-fixture.ts: `speak()` stands for a sentence that the detector heard.
async function call(page: Page) {
  await page.addInitScript(() => {
    const scope = window as unknown as { detector: Worker };
    const WorkerClass = window.Worker;
    window.Worker = class extends WorkerClass {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (String(url).startsWith('blob:')) Object.assign(scope, { detector: this });
      }
    };
    let endMs = 0;
    const speak = () => {
      const emit = (data: unknown) => scope.detector.onmessage!(new MessageEvent('message', { data }));
      emit({ type: 'event', name: 'speech_confirmed' });
      endMs += 2048;
      emit({ type: 'segment', samples: new Float32Array(8192).fill(0.25), startMs: endMs - 512, endMs });
    };
    // The mocked stream of news ends at once, which would end the call as well.
    const EventSource = class extends EventTarget {
      readyState = 1;
      close() {}
    };
    Object.assign(window, { speak, EventSource });
  });
  await inWindow(page);
  const state = await mockServer(page);
  let heard = 0;
  await page.route('**/api/local/transcribe', route => route.fulfill({ json: { text: `我说的第${++heard}句` } }));
  Object.assign(state, settled);
  state.available.input = true;
  await page.goto('/pet');
  await drawn(page);
  await page.getByRole('button', { name: '连续对话' }).click();
  return state;
}
const speak = (page: Page) => page.evaluate(() => (window as unknown as { speak: () => void }).speak());
const sign = (page: Page) => page.locator('.pet-sign');

test('608 · 打电话时对话收起，气泡里只有 Momo 说的话，点气泡打开对话', async ({ page }) => {
  const state = await call(page);
  await expect(page.locator('.chat-frame')).toBeHidden();
  await expect(sign(page)).toHaveText('通话中');
  state.answer = { reply: '晚上好，今天过得怎么样？' };
  await speak(page);
  await expect(sign(page).locator('span')).toHaveText('晚上好，今天过得怎么样？');
  await expect(sign(page).locator('small')).toHaveText('通话中');
  await expect(page.locator('main')).not.toContainText('我说的第1句', { useInnerText: true });
  // Only the newest words, and never more of them than fit above the cat.
  state.answer = { reply: '慢慢说，我在听。'.repeat(60) };
  await speak(page);
  await expect(sign(page).locator('span')).toHaveText(state.answer.reply!);
  await expect(sign(page)).toBeInViewport({ ratio: 1 });
  await expect(pet(page)).toBeInViewport({ ratio: 1 });
  await clean(page, 'pet in a call');

  await sign(page).click();
  await expect(sign(page)).toHaveCount(0);
  await expect(page.locator('.messages article')).toHaveCount(2);
  await expect(page.locator('.messages')).toContainText('我说的第1句');
  // The call goes on, and closing the conversation brings the bubble back.
  await expect(page.getByRole('button', { name: '挂断' })).toBeVisible();
  await page.getByRole('button', { name: '收起', exact: true }).click();
  await expect(sign(page).locator('span')).toBeVisible();
  await sign(page).click();
  await page.getByRole('button', { name: '挂断' }).click();
  await expect(box(page)).toBeVisible();
  // It was closed for the call, not for the next start.
  await page.reload();
  await expect(box(page)).toBeVisible();
});

test('608 · 说再见后电话挂断，道别还看得到，过一会儿只剩猫', async ({ page }) => {
  const state = await call(page);
  await expect(sign(page)).toHaveText('通话中');
  state.answer = { reply: '晚安，明天见。', leaving: true };
  await speak(page);
  await expect(sign(page)).toHaveText('晚安，明天见。');
  await expect(sign(page)).toHaveCount(0, { timeout: 12_000 });
  await expect(page.locator('.chat-frame')).toBeHidden();
});

test('608 · 通话出错或出现求助提示时，对话自己打开', async ({ page }) => {
  const state = await call(page);
  await expect(sign(page)).toHaveText('通话中');
  const help = support('CN', 'zh-CN', { region: 'CN', phone: '12356' });
  state.answer = { reply: help, kind: 'crisis' };
  await speak(page);
  await expect(page.locator('[data-reply-kind="crisis"] .reply-row p')).toHaveText(help);
  await expect(page.getByRole('button', { name: '挂断' })).toBeVisible();
  await page.getByRole('button', { name: '挂断' }).click();
  for (let time = 0; time < 2; time++) {
    await page.getByRole('button', { name: '连续对话' }).click();
    await expect(page.locator('.chat-frame')).toBeHidden();
    await expect(sign(page)).toHaveText('通话中');
    await page.evaluate(() => void window.dispatchEvent(new Event('offline')));
    await expect(page.locator('.voice-error')).toHaveText('连接中断，语音已停止。请核对会话记录。');
    await expect(page.locator('.voice-error')).toBeVisible();
  }
  // Without the microphone there is no call, and the reason is not hidden either.
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('', 'NotAllowedError'));
  });
  await page.getByRole('button', { name: '连续对话' }).click();
  await expect(page.locator('.voice-error')).toHaveText('麦克风不可用');
  await expect(page.locator('.voice-error')).toBeVisible();
});

test('608 · 别处删了东西，重新读对话时猫不会把旧回复再演一遍', async ({ page }) => {
  await inWindow(page);
  const state = await mockServer(page);
  Object.assign(state, settled);
  state.replies.push({
    reply_id: '10000000-0000-4000-8000-000000000001',
    client_message_id: '20000000-0000-4000-8000-000000000001',
    input: '我考上了',
    reply: '太好了，恭喜你！',
    kind: 'normal',
    tone: 'bright'
  });
  await page.goto('/pet');
  await drawn(page);
  await pet(page).evaluate(button => {
    const seen: string[] = [];
    new MutationObserver(() => seen.push((button as HTMLElement).dataset.doing!)).observe(button, { attributes: true });
    Object.assign(window, { seen });
  });
  const reads = () => state.requests.filter(path => path.endsWith('/turns')).length;
  const before = reads();
  await changed(page, 'conversation');
  await expect.poll(reads).toBeGreaterThan(before);
  await expect(page.locator('.messages article')).toHaveCount(1);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).not.toContain('speak');
});

test('608 · 往前翻出很早的求助提示以后收起对话，来了新回复也不会自己打开', async ({ page }) => {
  await inWindow(page);
  const state = await mockServer(page);
  Object.assign(state, settled);
  state.replies = Array.from({ length: 130 }, (_, i) => ({
    reply_id: `10000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    client_message_id: `20000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    input: `第 ${i + 1} 句`,
    reply: '我在听。',
    kind: i === 9 ? 'crisis' : 'normal'
  }));
  await page.goto('/pet');
  await drawn(page);
  await expect(page.locator('.messages article')).toHaveCount(100);
  await page.getByRole('button', { name: '显示更早的消息' }).click();
  await expect(page.locator('.messages article')).toHaveCount(130);
  await box(page).fill('今天天气不错');
  await pet(page).press('Enter');
  await expect(box(page)).toBeHidden();
  await page.locator('.composer').evaluate((form: HTMLFormElement) => form.requestSubmit());
  await expect(page.locator('.messages article')).toHaveCount(131);
  await page.waitForTimeout(500);
  await expect(box(page)).toBeHidden();
});

test('608 · 在桌面窗口里点记忆的链接，另开完整聊天页', async ({ page }) => {
  const state = await open(page);
  state.answer = { noted: ['30000000-0000-4000-8000-000000000001'] };
  await box(page).fill('帮我记住我喜欢蓝色');
  await box(page).press('Enter');
  await page.locator('[data-open-note]').click();
  expect(await calls(page)).toContain('openChat');
  await expect(page).toHaveURL(/\/pet$/);
});

test('608 · 要求减少动态效果时猫坐着不动，姿势是完整的', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  // It holds its heart instead of standing still in the middle of a wave.
  const heart = () =>
    page.locator('.pet canvas').evaluate((canvas: HTMLCanvasElement) => {
      const copy = new OffscreenCanvas(60, 60).getContext('2d')!;
      copy.drawImage(canvas, 0, 0, 60, 60);
      const { data } = copy.getImageData(20, 24, 20, 20);
      return data.filter((red, i) => i % 4 === 0 && red > 200 && data[i + 1]! < 110).length / 400;
    });
  await expect.poll(heart).toBeGreaterThan(0.2);
});

test('608 · 部署配置的安全限制不会挡住猫', async ({ page }) => {
  const site = readFileSync(new URL('../../../deploy/server/Caddyfile', import.meta.url), 'utf8');
  expect(site).toMatch(/^\t@page path .*\/pet$/m);
  const policy = /Content-Security-Policy "([^"]+)"/.exec(site)![1]!;
  await page.route('**/pet', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': policy } });
  });
  const blocked: string[] = [];
  page.on('console', message => message.text().includes('Content Security Policy') && blocked.push(message.text()));
  await open(page);
  expect(blocked).toEqual([]);
});

test('608 · 没有登录时在卡片里登录，看不到别的内容', async ({ page }) => {
  await inWindow(page);
  const state = await mockServer(page);
  Object.assign(state, { onboarding: 'done', conversations: [conversation] });
  state.filing = { icp: '京ICP备00000000号-1', police: '京公网安备00000000000000号' };
  const answered = page.waitForResponse(response => response.url().endsWith('/notice'));
  await page.goto('/pet');
  await (await answered).finished();
  await page.evaluate(() => new Promise(drawn => requestAnimationFrame(() => setTimeout(drawn))));
  // Beside the card there is only the desktop. The site's first page has the numbers (MOMO-US-404).
  await expect(page.getByLabel('账号')).toBeVisible();
  await expect(page.getByText(/ICP备|公网安备/)).toHaveCount(0);
  await page.getByLabel('账号').fill('xiaoyu');
  await page.getByLabel('口令').fill('sample-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(box(page)).toBeVisible();
  await expect(page).toHaveURL(/\/pet$/);
});

test('001.11, 608 · 桌面窗口打开时连不上：收起时也看得到，恢复后自己消失，对话不会自己打开', async ({ page }) => {
  await inWindow(page);
  await page.addInitScript(() => localStorage.setItem('momo.pet.open', 'no'));
  Object.assign(await mockServer(page), settled);
  let down = true;
  await page.route('**/api/local/conversations', route =>
    down ? route.fulfill({ status: 503, json: { error: 'unavailable' } }) : route.fallback()
  );
  await page.goto('/pet');
  const sign = page.locator('.pet-sign');
  await expect(sign).toHaveText('暂时连不上 Momo，正在重试…');
  // A press beside the cat is none, and before it is drawn there is no cat.
  await drawn(page);
  // Opened, the card says it.
  await sign.click();
  await expect(sign).toHaveCount(0);
  await expect(page.getByText('暂时连不上 Momo，正在重试…')).toBeVisible();
  await pet(page).click();
  await expect(sign).toBeVisible();
  down = false;
  await page.evaluate(() => void window.dispatchEvent(new Event('online')));
  await expect(sign).toHaveCount(0, { timeout: 15_000 });
  await expect(box(page)).toBeHidden();
  await pet(page).click();
  await expect(box(page)).toBeVisible();
});

test('608 · 浏览器不能画 3D 时换成爱心，照样能聊', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await inWindow(page);
  Object.assign(await mockServer(page), settled);
  await page.goto('/pet');
  await expect(page.locator('.pet img')).toBeVisible();
  await box(page).fill('在吗');
  await box(page).press('Enter');
  await expect(page.locator('.messages article').last()).toContainText('我在听。');
  await pet(page).click();
  await expect(box(page)).toBeHidden();
});

test('608 · 聊天页上不能画 3D 时也换成爱心，照样有菜单', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  Object.assign(await mockServer(page), settled);
  await page.goto('/c');
  await page.getByRole('button', { name: '会话与设置' }).click();
  await entry(page).click();
  await expect(page.locator('.pet-corner .pet img')).toBeVisible();
  await arrived(page);
  await cat(page).click();
  await menu(page).getByRole('menuitem', { name: '收起桌宠' }).click();
  await expect(corner(page)).toHaveCount(0);
});

test('608 · 在桌面窗口里：空白处让鼠标穿过去，猫能拖动，完整聊天页另开窗口', async ({ page }) => {
  await installer(page, 200);
  await open(page);
  // It is the app already.
  await expect(page.getByRole('link', { name: '下载 Mac 版' })).toHaveCount(0);
  const point = (at: readonly [number, number] | null) =>
    page.evaluate(
      at => void window.dispatchEvent(new CustomEvent('momo-pointer', { detail: at && { x: at[0], y: at[1] } })),
      at
    );
  // Nothing is painted behind the cat and the card.
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe(
    'rgba(0, 0, 0, 0)'
  );
  const { cat, beside } = await spots(page);
  await point(beside);
  await point(cat);
  await point(beside);
  const card = (await box(page).boundingBox())!;
  await point([card.x + 5, card.y + 5]);
  await point(null);
  expect(await calls(page)).toEqual(['solid false', 'solid true', 'solid false', 'solid true', 'solid false']);

  await page.mouse.move(...cat);
  await page.mouse.down();
  await page.mouse.move(cat[0] + 2, cat[1]);
  await page.mouse.move(cat[0] + 30, cat[1] + 10);
  await page.mouse.up();
  // Dragged, not pressed: the conversation stays open.
  expect(await calls(page)).toEqual(['solid true', 'grab']);
  await expect(box(page)).toBeVisible();
  await page.mouse.click(...cat, { button: 'right' });
  await page.getByRole('button', { name: '打开聊天页' }).click();
  expect((await calls(page)).filter(call => !call.startsWith('solid'))).toEqual(['menu', 'openChat']);
  await expect(page).toHaveURL(/\/pet$/);
});
