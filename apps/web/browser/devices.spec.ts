import { expect, test, type Page } from '@playwright/test';
import type { DeviceRecord, Devices, LoginRecord } from '@meetmomo/momo-contract';
import { answer, toast } from './overlays.ts';

// MOMO-US-601, 621, 624 in the browser, with a simulated chat API. The API integration suites cover the server side
// (logins, devices and shared-room); here the page has to show what the server reports and send what the user chose.
const at = '2026-12-24T01:00:00.000Z';
const login = (id: string, client: LoginRecord['client'], name: string | null, current = false): LoginRecord => ({
  id,
  client,
  name,
  created_at: at,
  last_used: at,
  current
});
const device = (id: string, extra: Partial<DeviceRecord> = {}) =>
  ({
    id,
    name: '客厅',
    board: 'esp-box-3',
    firmware: '2.0.0',
    bound_at: at,
    last_used: at,
    recall: false,
    remember: false,
    outdated: false,
    ...extra
  }) as DeviceRecord;

async function mock(page: Page, devices: Partial<Devices> = {}) {
  const server = {
    logins: [login('here', 'web', null, true), login('phone', 'android', '旧手机'), login('box', 'device', '客厅')],
    devices: {
      address: 'https://momo.example/api/device/',
      receiver: 'aliyun',
      memory: true,
      devices: [device('box')],
      ...devices
    } as Devices,
    requests: [] as [string, unknown?][],
    fail: 0
  };
  await page.route('**/api/local/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/local', '');
    const method = request.method();
    if (method === 'GET' && path === '/conversations')
      return route.fulfill({
        json: { user: 'local:test', agent: { name: 'Momo', description: '', style: '', version: 0 }, conversations: [] }
      });
    if (method === 'GET' && path === '/sessions') return route.fulfill({ json: server.logins });
    if (method === 'GET' && path === '/devices') return route.fulfill({ json: server.devices });
    const [, kind, id] = path.split('/');
    if (kind !== 'sessions' && kind !== 'devices') return route.fulfill({ status: 404, json: { error: 'unmocked' } });
    const body = request.postDataJSON();
    server.requests.push([`${method} ${path}`, body]);
    if (server.fail) return route.fulfill({ status: server.fail, json: { error: 'failed' } });
    if (method === 'DELETE') {
      server.logins = server.logins.filter(entry => entry.id !== id);
      server.devices.devices = server.devices.devices.filter(entry => entry.id !== id);
    } else if (method === 'POST') {
      server.logins.push(login('new', 'device', body.name));
      server.devices.devices.push(device('new', { name: body.name }));
      return route.fulfill({ status: 201, json: { id: 'new' } });
    } else if (kind === 'sessions') server.logins.find(entry => entry.id === id)!.name = body.name;
    else {
      const { receiver, ...settings } = body;
      Object.assign(
        server.devices.devices.find(entry => entry.id === id)!,
        settings,
        receiver && { outdated: false }
      );
    }
    return route.fulfill({ status: 204 });
  });
  await page.goto('/local');
  await page.getByRole('button', { name: '设备与登录' }).click();
  const dialog = page.getByRole('dialog', { name: '设备与登录' });
  await expect(dialog.getByRole('listitem').first()).toBeVisible();
  return { server, dialog };
}

test('601 · 看得到每个登录，能改名，停用要再点一次，当前窗口不能停用', async ({ page }) => {
  const { server, dialog } = await mock(page);
  await expect(dialog.getByText('正在使用')).toBeVisible();
  await expect(dialog.getByRole('button', { name: '停用 · 网页' })).toHaveCount(0);
  await dialog.getByRole('button', { name: '改名 · 旧手机' }).click();
  await dialog.getByRole('textbox', { name: '名称', exact: true }).fill('妈妈的手机');
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(dialog.getByText('妈妈的手机')).toBeVisible();
  await dialog.getByRole('button', { name: '停用 · 妈妈的手机' }).click();
  expect(server.requests).toEqual([['PUT /sessions/phone', { name: '妈妈的手机' }]]);
  // Saying no changes nothing, and leaves the list open.
  await answer(page, '取消');
  await expect(dialog.getByText('妈妈的手机')).toBeVisible();
  await dialog.getByRole('button', { name: '停用 · 妈妈的手机' }).click();
  await expect(page.getByRole('alertdialog', { name: '停用「妈妈的手机」？' })).toContainText('要重新登录');
  await answer(page, '确认停用');
  await expect(dialog.getByText('妈妈的手机')).toHaveCount(0);
  expect(server.requests.at(-1)![0]).toBe('DELETE /sessions/phone');
});

test('621 · 绑定前写明录音发给谁，没勾选不能绑定，数字不对有提示', async ({ page }) => {
  const { server, dialog } = await mock(page);
  await expect(dialog.getByText('https://momo.example/api/device/')).toBeVisible();
  await expect(dialog.getByText(/录音会发给阿里云百炼/)).toBeVisible();
  await dialog.getByLabel('六位数字').fill('123456');
  await dialog.getByLabel('给设备起个名字').fill('卧室');
  await dialog.getByRole('button', { name: '绑定', exact: true }).click();
  expect(server.requests).toEqual([]);
  await dialog.getByRole('checkbox', { name: /我知道了/ }).check();
  server.fail = 404;
  await dialog.getByRole('button', { name: '绑定', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('数字不对或已经过期');
  await expect(dialog.getByLabel('六位数字')).toHaveValue('123456');
  server.fail = 0;
  await dialog.getByRole('button', { name: '绑定', exact: true }).click();
  await expect(toast(page, '绑定好了')).toBeVisible();
  await expect(dialog.getByText('卧室')).toBeVisible();
  expect(server.requests.at(-1)).toEqual([
    'POST /devices',
    { code: '123456', name: '卧室', receiver: 'aliyun', understood: true }
  ]);
});

test('624 · 两个开关默认关，逐台打开；长期记忆关着时打不开', async ({ page }) => {
  const { server, dialog } = await mock(page);
  const recall = dialog.getByRole('checkbox', { name: /可以说我的私事/ });
  await expect(recall).not.toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: /可以记新的事/ })).not.toBeChecked();
  await recall.click();
  await expect(recall).toBeChecked();
  expect(server.requests).toEqual([['PUT /devices/box', { recall: true }]]);
  await page.unrouteAll();
  const off = await mock(page, { memory: false });
  await expect(off.dialog.getByRole('checkbox', { name: /可以说我的私事/ })).toBeDisabled();
  await expect(off.dialog.getByText('长期记忆关着，这两项打不开。')).toBeVisible();
});

test('621 · 接收录音的服务换了，重新同意后才继续；服务器没开放时说清楚', async ({ page }) => {
  const { server, dialog } = await mock(page, { devices: [device('box', { outdated: true })], address: undefined });
  await expect(dialog.getByText('这台服务器还没有开放小智设备。')).toBeVisible();
  await expect(dialog.getByLabel('六位数字')).toHaveCount(0);
  await dialog.getByRole('button', { name: '同意并继续使用' }).click();
  await expect(dialog.getByRole('button', { name: '同意并继续使用' })).toHaveCount(0);
  expect(server.requests).toEqual([['PUT /devices/box', { receiver: 'aliyun' }]]);
});

test('手机宽度下不横向滚动', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.route('**/api/local/**', route =>
    route.fulfill({
      json: route.request().url().endsWith('/devices')
        ? {
            address: 'https://a-rather-long-server-name.example.com/api/device/',
            receiver: 'momo',
            memory: true,
            devices: [device('box')]
          }
        : route.request().url().endsWith('/sessions')
          ? [login('box', 'device', '一个很长很长很长很长很长很长的设备名字')]
          : { user: 'local:test', agent: { name: 'Momo', description: '', style: '', version: 0 }, conversations: [] }
    })
  );
  await page.goto('/local');
  const open = page.getByRole('button', { name: '设备与登录' });
  await page.getByRole('button', { name: '会话与设置' }).click();
  await open.click();
  const body = page.getByRole('dialog').locator('.agent-body');
  await expect(body.getByRole('listitem').first()).toBeVisible();
  expect(await body.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
});
