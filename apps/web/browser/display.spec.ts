import { expect, test, type Page } from '@playwright/test';
import type { Devices, LoginRecord } from '@meetmomo/momo-contract';
import { devicesCopy, displayCopy, uiWording, type UiLanguage } from '@meetmomo/momo-wording';
import type { DisplayState } from '@meetmomo/momo-display';
import { displayId, sessionSecret } from '@meetmomo/momo-display/keys';
import type { FakeDisplay } from '@meetmomo/momo-display/testing';
import type { FakeBluetooth } from './fixtures/fake-bluetooth.ts';
import { answer } from './overlays.ts';

// MOMO-US-627 in the browser: the real page and the real protocol, with a round display and a Bluetooth made of nothing
// (packages/display/src/testing.ts) and a simulated API. Real displays are tried by hand.
declare global {
  interface Window {
    display: FakeDisplay;
    bluetooth: FakeBluetooth;
  }
}
const at = '2026-12-24T01:00:00.000Z';
const token = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.c2lnbmF0dXJl';
const ticket = 'ab'.repeat(32);
const address = 'aa:bb:cc:dd:ee:ff';
const client = '7c1f1a52-8f0e-4e6e-9d7c-0a5f3b1c2d3e';
const mine = displayId(address, client);

type Setup = {
  linked?: boolean;
  listed?: boolean;
  closed?: boolean;
  bluetooth?: boolean;
  phone?: boolean;
  language?: UiLanguage;
};
async function open(
  page: Page,
  { linked = false, listed = linked, closed = false, bluetooth = true, phone = false, language = 'zh-CN' }: Setup = {}
) {
  const server = {
    logins: [] as LoginRecord[],
    devices: {
      ...(closed ? {} : { address: 'https://momo.example/api/device/' }),
      receiver: 'aliyun',
      memory: true,
      devices: []
    } as Devices,
    requests: [] as [string, unknown][],
    fail: {} as Record<string, number>,
    add(name: string) {
      const id = `device-${server.logins.length}`;
      const record = { id, name, last_used: at };
      server.logins.push({ ...record, client: 'device', created_at: at, current: false });
      server.devices.devices.push({
        ...record,
        board: 'momo146',
        firmware: '0.11.0',
        bound_at: at,
        recall: false,
        remember: false,
        outdated: false,
        display: mine
      });
    }
  };
  if (listed) server.add('客厅');
  await page.route('**/api/local/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/local', '');
    const body = request.postDataJSON();
    if (path === '/conversations' && !server.fail[path])
      return route.fulfill({
        json: { user: 'local:test', agent: { name: 'Momo', description: '', style: '', version: 0 }, conversations: [] }
      });
    if (path === '/sessions') return route.fulfill({ json: server.logins });
    const status = server.fail[path] ?? (path.startsWith('/devices') ? undefined : 404);
    if (request.method() === 'POST') server.requests.push([path, body]);
    if (status) return route.fulfill({ status, json: { error: 'failed' } });
    if (path === '/devices') return route.fulfill({ json: server.devices });
    if (path === '/devices/tickets') return route.fulfill({ status: 201, json: { ticket, expires: at } });
    return route.fulfill({ json: { secret: sessionSecret(token, mine, body.phone, body.display) } });
  });
  if (phone) await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(language => localStorage.setItem('momo.ui.language', language), language);
  await page.goto('/local');
  await page.evaluate(
    async ({ linked, bluetooth, token, address, client }) => {
      // Vite serves the file, so the display runs in the page and answers as fast as a real one.
      const file = '/browser/fixtures/fake-bluetooth.ts';
      const fixture = (await import(file)) as typeof import('./fixtures/fake-bluetooth.ts');
      window.display = fixture.fakeDisplay({
        random: count => crypto.getRandomValues(new Uint8Array(count)),
        token: linked ? token : undefined,
        address,
        client
      });
      window.bluetooth = fixture.fakeBluetooth(window.display);
      Object.defineProperty(navigator, 'bluetooth', { value: bluetooth ? window.bluetooth : undefined });
    },
    { linked, bluetooth, token, address, client }
  );
  if (phone) await page.getByRole('button', { name: uiWording.table[language].chatMenu }).click();
  await page.getByRole('button', { name: devicesCopy[language].open }).click();
  await page.getByRole('button', { name: displayCopy[language].open }).click();
  return { server, panel: page.getByRole('dialog', { name: displayCopy[language].title }) };
}

// What only the screen of the display shows.
const digits = (page: Page) => page.evaluate(() => window.display.code);
const tell = (page: Page, state: Partial<DisplayState>) =>
  page.evaluate(state => {
    Object.assign(window.display.state, state);
    window.display.changed();
  }, state);
async function pair(page: Page, panel: ReturnType<Page['getByRole']>) {
  await panel.getByRole('button', { name: '搜索圆屏' }).click();
  await expect(panel.getByRole('heading', { name: '输入圆屏上的数字' })).toBeVisible();
  await panel.getByLabel('六位数字').fill((await digits(page))!);
  await panel.getByRole('button', { name: '确认' }).click();
  await expect(panel.getByRole('heading', { name: 'Momo 圆屏' })).toBeFocused();
}

test('627.2 · 列表里的圆屏连上就能设置，不用输数字；离开就断开', async ({ page }) => {
  const { server, panel } = await open(page, { linked: true });
  await panel.getByRole('button', { name: '搜索圆屏' }).click();
  await expect(panel.getByRole('heading', { name: '客厅' })).toBeFocused();
  expect(await digits(page)).toBeUndefined();
  expect(server.requests.map(([path]) => path)).toEqual(['/devices/device-0/secret']);
  await expect(panel.getByText('已经绑定到你的账户。连上 Wi-Fi 以后就能和它说话。')).toBeVisible();
  await tell(page, { wifi: { state: 'online', name: 'Home' } });
  await expect(panel.getByText('已经绑定到你的账户，可以和它说话。')).toBeVisible();
  await expect(panel.getByRole('button', { name: '绑定到我的账户' })).toHaveCount(0);
  // Out of reach is not unlinked.
  await tell(page, { link: 'offline' });
  await expect(panel.getByText('圆屏连不上 Momo 服务器，它会自己再试。')).toBeVisible();
  await expect(panel.getByRole('button', { name: '绑定到我的账户' })).toHaveCount(0);

  const settings = () => page.evaluate(() => window.display.state.settings);
  await panel.getByLabel('音量').selectOption('高');
  await panel.getByLabel('自动休眠').selectOption('15 分钟');
  await panel.getByLabel('屏幕上的文字').selectOption('English');
  await panel.getByRole('checkbox', { name: '待机动画' }).click();
  await expect.poll(settings).toEqual({ light: 65, animate: 0, sleep: 2, volume: 2, language: 'en' });
  // Every press of a key is one step. None of them gets lost while another is on its way.
  await panel.getByRole('slider', { name: '亮度' }).focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await settings()).light).toBe(70);
  await expect(panel.getByRole('slider', { name: '亮度' })).toBeFocused();
  await expect(panel.getByRole('slider', { name: '亮度' })).toHaveValue('70');

  // Told to be silent by voice (MOMO-US-628). Any step ends it, also the one that it had before.
  const volume = panel.getByLabel('音量');
  await expect(volume.getByRole('option', { name: '静音' })).toHaveCount(0);
  await tell(page, { settings: { ...(await settings()), muted: 1 } });
  await expect(volume.locator('option:checked')).toHaveText('静音');
  await volume.selectOption('高');
  await expect.poll(async () => (await settings()).muted).toBeUndefined();
  await expect(volume.locator('option:checked')).toHaveText('高');
  await expect(volume.getByRole('option', { name: '静音' })).toHaveCount(0);

  await panel.getByRole('button', { name: '关闭' }).click();
  await expect(panel).toHaveCount(0);
  expect(await page.evaluate(() => window.bluetooth.calls.at(-1))).toBe('disconnected');
  await expect(page.getByRole('dialog', { name: '设备与登录' })).toBeVisible();
});

test('627.6 · 拖动亮度，松手才发给圆屏', async ({ page }) => {
  const { panel } = await open(page, { linked: true });
  await panel.getByRole('button', { name: '搜索圆屏' }).click();
  const slider = panel.getByRole('slider', { name: '亮度' });
  await slider.scrollIntoViewIfNeeded();
  const box = (await slider.boundingBox())!;
  const asked = () => page.evaluate(() => window.display.asked.filter(op => op === 'set').length);
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2, { steps: 5 });
  await page.mouse.move(box.x + 1, box.y + box.height / 2, { steps: 5 });
  await expect(slider).toHaveValue('5');
  expect(await asked()).toBe(0);
  await page.mouse.up();
  await expect.poll(asked).toBe(1);
  expect(await page.evaluate(() => window.display.state.settings.light)).toBe(5);
});

test('627.3 · 新圆屏：输数字、绑定、配 Wi-Fi、装上脸，后面的列表也有它', async ({ page }) => {
  const { server, panel } = await open(page);
  await panel.getByRole('button', { name: '搜索圆屏' }).click();
  const field = panel.getByLabel('六位数字');
  await expect(field).toBeFocused();
  await expect(panel.getByRole('timer')).toHaveText(/还有 \d+ 秒/);
  const shown = (await digits(page))!;
  await field.fill(shown === '000000' ? '000001' : '000000');
  await field.press('Enter');
  await expect(panel.getByRole('alert')).toHaveText(
    '数字不对，请看着圆屏再输一次。圆屏上已经没有数字的话，过一会儿再让它显示新的。'
  );
  await expect(field).toBeFocused();
  await field.fill(shown);
  await field.press('Enter');
  await expect(panel.getByRole('heading', { name: 'Momo 圆屏' })).toBeFocused();
  // It had no language yet, so it gets the one of the page.
  await expect.poll(() => page.evaluate(() => window.display.state.settings.language)).toBe('zh');
  // Without a network nothing else helps, so that comes first.
  expect(await panel.getByRole('heading', { level: 4 }).allTextContents()).toEqual([
    'Wi-Fi',
    '账户',
    '画面和声音',
    '它的脸'
  ]);

  const link = panel.getByRole('button', { name: '绑定到我的账户' });
  await expect(panel.getByText(/录音会发给阿里云百炼/)).toBeVisible();
  await panel.getByLabel('给设备起个名字').fill('书房');
  await link.click();
  expect(server.requests).toEqual([]);
  await panel.getByRole('checkbox', { name: /我知道了/ }).check();
  await link.click();
  await expect(panel.getByText('连上 Wi-Fi 以后会自动绑定。')).toBeVisible();
  await expect(panel.getByRole('heading', { name: '账户' })).toBeFocused();
  expect(server.requests).toEqual([['/devices/tickets', { name: '书房', receiver: 'aliyun', understood: true }]]);
  expect(await page.evaluate(() => window.display.ticket)).toBe(ticket);

  await panel.getByRole('button', { name: '搜索网络' }).click();
  await panel.getByLabel('选择网络').selectOption('咖啡馆');
  const password = panel.getByLabel('密码');
  await password.fill('not-this-one');
  await panel.getByRole('button', { name: '连接', exact: true }).click();
  await expect(panel.getByRole('alert')).toHaveText('没有连上。请检查密码，也看看它是不是 2.4 GHz 的网络。');
  await expect(password).toBeFocused();
  await expect(password).toHaveValue('not-this-one');
  await password.fill('password');
  await password.press('Enter');
  await expect(panel.getByText('已经连上「咖啡馆」。')).toBeVisible();
  await expect(password).toHaveCount(0);
  await expect(panel.getByRole('heading', { name: 'Wi-Fi' })).toBeFocused();
  await expect(panel.getByText('正在绑定…')).toBeVisible();

  // The display was online and handed the ticket in.
  server.add('书房');
  await tell(page, { link: 'linked' });
  await expect(panel.getByText('已经绑定到你的账户，可以和它说话。')).toBeVisible();
  await expect(panel.getByRole('heading', { name: '书房' })).toBeVisible();

  await expect(panel.getByText('圆屏里还没有脸。')).toBeVisible();
  // Slow until the page was looked at.
  await page.evaluate(() => void (window.bluetooth.delay = 50));
  await panel.getByRole('button', { name: '装上 Momo 的脸' }).click();
  await expect(panel.getByText('正在传送 0%，请先别离开这一页…')).toBeVisible();
  const progress = panel.getByRole('progressbar');
  await expect.poll(() => progress.evaluate((bar: HTMLProgressElement) => bar.value)).toBeGreaterThan(0);
  await expect(panel.getByRole('button', { name: '搜索网络' })).toBeDisabled();
  await page.evaluate(() => void (window.bluetooth.delay = 0));
  await expect(panel.getByText('换好了。')).toBeVisible({ timeout: 20_000 });
  await expect(panel.getByRole('button', { name: '搜索网络' })).toBeEnabled();
  expect(await page.evaluate(() => window.display.face!.length)).toBeGreaterThan(1000);

  await panel.getByRole('button', { name: '关闭' }).click();
  const list = page.getByRole('dialog', { name: '设备与登录' });
  await expect(list.getByRole('listitem').filter({ hasText: '书房' }).first()).toBeVisible();
  await expect(list.getByRole('button', { name: '解绑 · 书房' })).toBeVisible();
});

test('627.4 · 没搜到或不在列表里的网络可以自己填名称；忘掉网络要先问', async ({ page }) => {
  const { panel } = await open(page, { linked: true });
  await panel.getByRole('button', { name: '搜索圆屏' }).click();
  const search = panel.getByRole('button', { name: '搜索网络' });
  await expect(search).toBeVisible();
  // 圆屏一时搜不了，也能直接填。
  await page.evaluate(() => (window.display.busy = true));
  await search.click();
  await expect(panel.getByRole('alert')).toContainText('圆屏正忙');
  await expect(panel.getByLabel('网络名称')).toBeFocused();
  await page.evaluate(() => (window.display.busy = false));
  // With the keyboard, one goes on where the networks appear.
  await search.focus();
  await page.keyboard.press('Enter');
  await expect(panel.getByLabel('选择网络')).toBeFocused();
  await panel.getByLabel('选择网络').selectOption('其他网络…');
  await panel.getByLabel('网络名称').fill('Hidden');
  const password = panel.getByLabel('密码');
  await expect(password).toHaveAttribute('type', 'password');
  await expect(password).toHaveAttribute('autocomplete', 'off');
  await password.fill('short');
  await panel.getByRole('button', { name: '连接', exact: true }).click();
  expect(await page.evaluate(() => window.display.asked)).not.toContain('join');
  await password.fill('password');
  await panel.getByRole('button', { name: '连接', exact: true }).click();
  await expect(panel.getByText('已经连上「Hidden」。')).toBeVisible();
  await panel.getByRole('button', { name: '忘掉这个网络' }).click();
  await answer(page, '取消');
  expect(await page.evaluate(() => window.display.asked)).not.toContain('leave');
  await panel.getByRole('button', { name: '忘掉这个网络' }).click();
  await answer(page, '忘掉这个网络');
  await expect(panel.getByText('还没有连 Wi-Fi。')).toBeVisible();
});

test('627.3 · 绑在别人账户上的圆屏先问，输对数字后可以绑定过来', async ({ page }) => {
  const { panel } = await open(page, { linked: true, listed: false });
  await panel.getByRole('button', { name: '搜索圆屏' }).click();
  await expect(panel.getByRole('heading', { name: '这块圆屏不在你的设备列表里' })).toBeFocused();
  expect(await digits(page)).toBeUndefined();
  await panel.getByRole('button', { name: '继续' }).click();
  await expect(panel.getByLabel('六位数字')).toBeFocused();
  await panel.getByLabel('六位数字').fill((await digits(page))!);
  await panel.getByRole('button', { name: '确认' }).click();
  const link = panel.getByRole('button', { name: '绑定到我的账户' });
  await expect(link).toBeVisible();
  await expect(panel.getByText('这块圆屏不在你的设备列表里')).toBeVisible();
  await expect(panel.getByText(/已经绑定到你的账户/)).toHaveCount(0);
  // While it does something else, nothing is being linked.
  await page.evaluate(() => void (window.bluetooth.delay = 300));
  await panel.getByRole('button', { name: '搜索网络' }).click();
  await expect(panel.getByText('正在搜索…')).toBeVisible();
  await expect(link).toBeDisabled();
  await page.evaluate(() => void (window.bluetooth.delay = 0));
  await expect(link).toBeEnabled();
  await panel.getByLabel('给设备起个名字').fill('书房');
  await panel.getByRole('checkbox', { name: /我知道了/ }).check();
  await link.click();
  await expect(panel.getByText('连上 Wi-Fi 以后会自动绑定。')).toBeVisible();
  await expect(link).toHaveCount(0);
  // The server did not take the ticket, so it still belongs to the other account.
  await tell(page, { link: 'refused' });
  await expect(panel.getByRole('alert')).toHaveText('没有绑定成功，请再试一次。');
  await expect(panel.getByText('这块圆屏不在你的设备列表里')).toBeVisible();
  await expect(link).toBeVisible();
});

test('627.3 · 圆屏收起了数字就要新的；错到第三次说明要等', async ({ page }) => {
  const { panel } = await open(page);
  await panel.getByRole('button', { name: '搜索圆屏' }).click();
  const field = panel.getByLabel('六位数字');
  await expect(field).toBeFocused();
  // Somebody touched it.
  const shown = (await digits(page))!;
  await page.evaluate(() => void (window.display.code = undefined));
  await field.fill(shown);
  await field.press('Enter');
  await expect(panel.getByRole('alert')).toHaveText('圆屏已经不显示这组数字了。请让它显示新的，再输一次。');
  const again = panel.getByRole('button', { name: '显示新的数字' });
  await expect(again).toBeFocused();
  await expect(panel.getByRole('timer')).toHaveCount(0);
  await again.click();
  await expect(field).toBeFocused();
  const wrong = displayCopy['zh-CN'].problems.code;
  for (const said of [wrong, wrong, '错了太多次，圆屏暂时不再显示数字。请过几分钟再试。']) {
    await field.fill((await digits(page)) === '000000' ? '000001' : '000000');
    await field.press('Enter');
    await expect(field).toHaveJSProperty('readOnly', false);
    await expect(panel.getByRole('alert')).toHaveText(said);
  }
  await expect(panel.getByRole('button', { name: '确认' })).toBeDisabled();
});

test('627.3 · 数字过期后能要新的', async ({ page }) => {
  await page.clock.install();
  const { panel } = await open(page);
  await panel.getByRole('button', { name: '搜索圆屏' }).click();
  await expect(panel.getByRole('timer')).toBeVisible();
  const before = await digits(page);
  // Also after a wrong try, which nobody can repeat now.
  await panel.getByLabel('六位数字').fill(before === '000000' ? '000001' : '000000');
  await panel.getByRole('button', { name: '确认' }).click();
  await expect(panel.getByRole('alert')).toHaveText(displayCopy['zh-CN'].problems.code);
  await page.clock.runFor(61_000);
  await expect(panel.getByRole('status')).toHaveText('这组数字过期了。');
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: '确认' })).toBeDisabled();
  await panel.getByRole('button', { name: '显示新的数字' }).click();
  await expect(panel.getByRole('timer')).toBeVisible();
  await expect(panel.getByLabel('六位数字')).toBeFocused();
  expect(await digits(page)).not.toBe(before);
});

test('627.5 · 接收录音的服务换了要重新同意；票没用上能再试；服务器没开放就不能绑定', async ({ page }) => {
  const { server, panel } = await open(page);
  await pair(page, panel);
  const agree = panel.getByRole('checkbox', { name: /我知道了/ });
  await panel.getByLabel('给设备起个名字').fill('书房');
  await agree.check();
  server.fail['/devices/tickets'] = 409;
  server.devices.receiver = 'openai';
  await panel.getByRole('button', { name: '绑定到我的账户' }).click();
  await expect(panel.getByRole('alert')).toHaveText('接收录音的服务刚刚变了，请重新看一遍说明。');
  await expect(panel.getByText(/录音会发给 ?OpenAI/)).toBeVisible();
  await expect(agree).not.toBeChecked();
  await agree.check();
  server.fail['/devices/tickets'] = 503;
  await panel.getByRole('button', { name: '绑定到我的账户' }).click();
  await expect(panel.getByRole('alert')).toHaveText('暂时连不上 Momo 服务器，请检查网络后再试。');
  server.fail = {};
  await panel.getByRole('button', { name: '绑定到我的账户' }).click();
  await expect(panel.getByText('连上 Wi-Fi 以后会自动绑定。')).toBeVisible();
  await tell(page, { link: 'code' });
  await expect(panel.getByRole('alert')).toHaveText('没有绑定成功，请再试一次。');
  await expect(panel.getByRole('button', { name: '绑定到我的账户' })).toBeVisible();

  await page.unrouteAll();
  const closed = await open(page, { closed: true });
  await pair(page, closed.panel);
  await expect(closed.panel.getByText(/这台服务器还没有开放设备/)).toBeVisible();
  await expect(closed.panel.getByRole('button', { name: '绑定到我的账户' })).toHaveCount(0);
});

test('627.8 · 断开、连不上都说明原因，再连一次不用重新选；登录过期就回到登录', async ({ page }) => {
  const { server, panel } = await open(page, { linked: true });
  await page.evaluate(() => void (window.bluetooth.choice = 'nothing'));
  await panel.getByRole('button', { name: '搜索圆屏' }).click();
  // Closing the browser's list is no error.
  await expect(panel.getByRole('button', { name: '搜索圆屏' })).toBeVisible();
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await page.evaluate(() => void (window.bluetooth.choice = 'display'));
  await panel.getByRole('button', { name: '搜索圆屏' }).click();
  await expect(panel.getByRole('heading', { name: '客厅' })).toBeVisible();
  await page.evaluate(() => window.display.unplug());
  await expect(panel.getByRole('alert')).toHaveText('和圆屏的连接断了。请靠近一点，再连一次。');
  const again = panel.getByRole('button', { name: '再连一次' });
  await expect(again).toBeFocused();
  await page.evaluate(() => void (window.bluetooth.reachable = false));
  await again.click();
  await expect(panel.getByRole('alert')).toHaveText('和圆屏的连接断了。请靠近一点，再连一次。');
  await page.evaluate(() => void (window.bluetooth.reachable = true));
  await again.click();
  await expect(panel.getByRole('heading', { name: '客厅' })).toBeVisible();
  const calls = await page.evaluate(() => window.bluetooth.calls);
  expect(calls.filter(call => call.startsWith('choose'))).toHaveLength(2);

  await panel.getByRole('button', { name: '断开' }).click();
  server.fail = { '/devices/device-0/secret': 401, '/conversations': 401 };
  await panel.getByRole('button', { name: '搜索圆屏' }).click();
  await expect(page.locator('.login-panel')).toBeVisible();
  expect(await page.evaluate(() => window.bluetooth.calls.at(-1))).toBe('disconnected');
});

test('627.1 · 浏览器没有蓝牙也能打开，说明该用什么；不让用会提醒，放行后就不再说', async ({ page }) => {
  const { panel } = await open(page, { bluetooth: false });
  await expect(panel.getByText(/这个浏览器不能用蓝牙。.*Chrome 或 Edge.*Momo App/)).toBeVisible();
  await expect(panel.getByRole('button', { name: '搜索圆屏' })).toHaveCount(0);
  await panel.getByRole('button', { name: '关闭' }).click();
  await expect(page.getByRole('button', { name: '用蓝牙设置圆屏' })).toBeFocused();

  await page.unrouteAll();
  const off = await open(page);
  await off.panel.getByRole('button', { name: '关闭' }).click();
  await page.evaluate(() => void (window.bluetooth.available = false));
  await page.getByRole('button', { name: '用蓝牙设置圆屏' }).click();
  const refused = '现在用不了蓝牙。请看看蓝牙有没有打开，浏览器有没有允许这个网站使用它，然后再搜索。';
  await expect(off.panel.getByRole('alert')).toHaveText(refused);
  await page.evaluate(() => void (window.bluetooth.available = true));
  await off.panel.getByRole('button', { name: '搜索圆屏' }).click();
  await expect(off.panel.getByLabel('六位数字')).toBeVisible();
  await off.panel.getByRole('button', { name: '关闭' }).click();
  await page.getByRole('button', { name: '用蓝牙设置圆屏' }).click();
  await expect(off.panel.getByRole('alert')).toHaveCount(0);
  await page.evaluate(() => void (window.bluetooth.choice = 'refused'));
  await off.panel.getByRole('button', { name: '搜索圆屏' }).click();
  await expect(off.panel.getByRole('alert')).toHaveText(refused);
  await expect(off.panel.getByRole('button', { name: '搜索圆屏' })).toBeVisible();

  // Also after a connection that ended. Connecting again says what is wrong then.
  await page.evaluate(() => void (window.bluetooth.choice = 'display'));
  await off.panel.getByRole('button', { name: '搜索圆屏' }).click();
  await expect(off.panel.getByLabel('六位数字')).toBeVisible();
  await page.evaluate(() => window.display.unplug());
  const ended = '和圆屏的连接断了。请靠近一点，再连一次。';
  await expect(off.panel.getByRole('alert')).toHaveText(ended);
  await page.evaluate(() => void (window.bluetooth.choice = 'refused'));
  await off.panel.getByRole('button', { name: '搜索圆屏' }).click();
  await expect(off.panel.getByRole('alert')).toHaveText(refused);
  await page.evaluate(() => void (window.bluetooth.reachable = false));
  await off.panel.getByRole('button', { name: '再连一次' }).click();
  await expect(off.panel.getByRole('alert')).toHaveText(ended);
});

for (const language of ['zh-CN', 'en'] as const)
  test(`627.6 · 手机宽度下每一步都不横向滚动 · ${language}`, async ({ page }) => {
    const { panel } = await open(page, { phone: true, language });
    const text = displayCopy[language];
    const body = panel.locator('.agent-body');
    const fits = async () =>
      expect(await body.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
    await expect(panel.getByText(text.intro)).toBeVisible();
    await fits();
    await panel.getByRole('button', { name: text.search }).click();
    await expect(panel.getByRole('timer')).toBeVisible();
    await fits();
    await panel.getByLabel(text.code.field).fill((await digits(page))!);
    await panel.getByRole('button', { name: text.code.submit }).click();
    await panel.getByRole('button', { name: text.wifi.scan }).click();
    await panel.getByLabel(text.wifi.choose).selectOption(text.wifi.other);
    await expect(panel.getByLabel(text.wifi.name)).toBeVisible();
    await fits();
  });
