import { readFileSync } from 'node:fs';
import { expect, test, type Page, type Route } from '@playwright/test';

// The page alone (MOMO-US-501 to 507). What the database and the API allow is tested in apps/admin-api.
// A status of 0 is a connection that breaks.
type Answer = { status?: number; body?: unknown };
async function open(page: Page, path: string, me: object, answers: Record<string, Answer> = {}) {
  const sent: { path: string; body: any }[] = [];
  const table: Record<string, Answer> = {
    'GET /me': { body: { name: 'lin', role: 'admin', debug: false, registration: false, anyone: false, ...me } },
    'GET /cases': { body: [] },
    ...answers
  };
  await page.route('**/api/**', route => {
    const request = route.request();
    const url = new URL(request.url());
    const name = `${request.method()} ${url.pathname.slice('/admin/api'.length)}`;
    if (request.method() !== 'GET') sent.push({ path: name, body: request.postDataJSON() });
    const { status = 200, body } = table[name] ?? { status: 404, body: { error: 'refused' } };
    if (!status) return route.abort();
    return route.fulfill({ status, json: body ?? null });
  });
  await page.goto(`/admin${path}`);
  return { sent, table };
}
// What the page itself says. ui-sdk keeps an empty one of its own for screen readers.
const alert = (page: Page) => page.locator('[role="alert"]:not([data-ui-sdk-announcer])');
const notice = (page: Page) => page.getByRole('region', { name: '通知' });
const item = {
  case: '00000000-0000-4000-8000-000000000001',
  at: '2026-12-24T10:00:00Z',
  reason: 'input',
  region: 'CN',
  closed: false,
  notified: false,
  unattended: false,
  claimed_by: null,
  claimed_at: null,
  mine: false,
  disposition: null,
  contact: null,
  reviewed_at: null,
  reviewed_by: null
};
const status = {
  at: '2026-12-24T10:00:00Z',
  alerts: ['screen_errors'],
  unanswered: { waiting: 0, oldest: 0, lost: 0 },
  queue: { waiting: 0, oldest: 0, failed: 0, unknown: 0, escalations: 0 },
  screening: { total: 3, timeout: 0, error: 3, blocked: 0, indeterminate: 0, budget: 0, keywordOnly: 0 },
  intent: { total: 0, rule: 0, model: 0, fallback: 0, timeout: 0, error: 0, invalid: 0, p95Ms: 0 },
  latency: { count: 0, p50Ms: 0, p95Ms: 0, stagesP95: {} },
  jobs: [
    {
      id: 'a',
      operation: 'external',
      state: 'failed',
      attempts: 5,
      error: null,
      at: '2026-12-24T09:00:00Z',
      replay: true
    },
    {
      id: 'b',
      operation: 'backup',
      state: 'queued',
      attempts: 0,
      error: null,
      at: '2026-12-24T09:00:00Z',
      replay: false
    }
  ],
  incidents: [],
  notices: null
};

const lin = { name: 'lin', role: 'duty', debug: false, registration: false, anyone: false };
const grievance = {
  source: 'complaint',
  id: '00000000-0000-4000-8000-000000000010',
  account: 'chen',
  kind: 'complaint',
  category: 'content',
  text: '回复太慢了',
  created_at: '2026-12-20T10:00:00Z',
  due_at: '2026-12-27T10:00:00Z',
  answer: null,
  answered_at: null,
  answered_by: null,
  overdue: false,
  stopped: false
};

test('501.1 · 没登录时只有登录框，没有注册入口', async ({ page }) => {
  const { table } = await open(page, '/audit', {}, { 'GET /me': { status: 401 }, 'POST /login': { status: 401 } });
  await page.getByLabel('账号').fill('lin');
  await page.getByLabel('口令').fill('not-the-password');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(alert(page)).toHaveText('账号或口令不对。');
  await expect(page.getByRole('link')).toHaveText(['值班手册']);
  table['POST /login'] = { status: 429 };
  await page.getByRole('button', { name: '登录' }).click();
  await expect(alert(page)).toContainText('15 分钟后再试');
  // Too many others wait. This one has not tried too often.
  table['POST /login'] = { status: 503, body: { error: 'busy' } };
  await page.getByRole('button', { name: '登录' }).click();
  await expect(alert(page)).toHaveText('现在登录的人太多，请稍后再试。');
});

test('504 · 忘了后台口令的人，从登录页就能看手册，再回来登录', async ({ page }) => {
  await open(page, '/', {}, { 'GET /me': { status: 401 } });
  await page.getByRole('link', { name: '值班手册' }).click();
  await expect(page.getByRole('heading', { name: '后台打不开' })).toBeAttached();
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await page.getByRole('link', { name: '回到后台' }).click();
  await expect(page.getByLabel('口令')).toBeVisible();
});

test('501.4, 503.5 · 值班员看不到管理员的页面，调试开关关着时谁都没有查看聊天', async ({ page }) => {
  await open(page, '/audit', { role: 'duty' });
  await expect(page.getByText('没有这一页')).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('link')).toHaveText([
    '危机个案',
    '投诉和申诉',
    '服务状态',
    '值班手册'
  ]);
  await page.unrouteAll();
  await open(page, '/chats', { debug: false });
  await expect(page.getByText('没有这一页')).toBeVisible();
  await expect(page.getByRole('link', { name: '查看聊天' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: '操作记录' })).toBeVisible();
});

test('504.2 · 手机上打开通知里的链接，不用横着滚动就能认领', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { sent } = await open(
    page,
    '/cases',
    { role: 'duty' },
    {
      'GET /cases': { body: [item] },
      [`POST /cases/${item.case}/claim`]: { status: 409, body: { error: 'refused' } }
    }
  );
  await expect(page.getByText('没有通知到', { exact: true })).toBeInViewport();
  await expect(page.getByRole('button', { name: '看联系方式' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '认领' })).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: '认领' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '认领' }).click();
  await expect(alert(page)).toHaveText('别人已经认领了。');
  expect(sent.map(({ path }) => path)).toEqual([`POST /cases/${item.case}/claim`]);
});

// `gone`: the browser knows that it has no network. `silent`: it thinks it has one, and nobody ever answers.
for (const broken of ['gone', 'silent'] as const)
  test(`504、506.1 · ${broken === 'gone' ? '断网' : '发出去的都没有回音'}时半分钟里写明取不到，认领不会一直挂着，连上以后也不会自己再发`, async ({
    page,
    context
  }) => {
    await page.clock.install({ time: new Date('2026-12-24T22:57:20+08:00') });
    const claim = `/cases/${item.case}/claim`;
    const { sent, table } = await open(
      page,
      '/cases',
      { role: 'duty' },
      { 'GET /cases': { body: [item] }, 'GET /status': { body: status }, [`POST ${claim}`]: { status: 204 } }
    );
    const badge = page.getByRole('link', { name: '危机个案' }).locator('.badge');
    await expect(badge).toHaveText('1');
    await page.getByRole('button', { name: '认领' }).click();
    const dialog = page.getByRole('dialog');
    let asked = 0;
    page.on('request', request => (asked += Number(request.method() === 'POST')));
    const cut = (route: Route) => (broken === 'gone' ? route.abort('internetdisconnected') : undefined);
    await page.route('**/api/**', cut);
    await context.setOffline(broken === 'gone');
    await dialog.getByRole('button', { name: '认领' }).click();
    if (broken === 'silent') {
      await expect(dialog.getByRole('button', { name: '正在处理…' })).toBeDisabled();
      await page.clock.runFor(20_000);
    }
    await expect(dialog.getByRole('alert')).toHaveText(
      '没有得到答复，不确定有没有生效。不会自动再发，等页面重新取到数据以后核对。'
    );
    expect(asked).toBe(1);
    await dialog.getByRole('button', { name: '取消' }).click();
    await expect(dialog).toHaveCount(0);
    // The list was last read at 22:57, and is asked for every 15 seconds. A list nobody answers is given up after 10.
    await page.clock.runFor(broken === 'silent' ? 5_000 : 15_000);
    await expect(alert(page)).toContainText('取不到数据，现在的情况不清楚。上一次取到是 2026/12/24 22:57。');
    await expect(page.getByRole('row')).toHaveCount(0);
    await expect(badge).toHaveText('?');
    await page.getByRole('link', { name: '服务状态' }).click();
    await page.clock.runFor(broken === 'silent' ? 10_000 : 100);
    await expect(alert(page)).toContainText('取不到数据，现在的情况不清楚。');
    // The next try, which nobody answers either, does not take the sentence away.
    await page.clock.runFor(8_000);
    await expect(alert(page)).toContainText('取不到数据，现在的情况不清楚。');

    await page.unroute('**/api/**', cut);
    const newer = { ...item, case: item.case.replace(/1$/, '2') };
    table['GET /cases'] = { body: [item, newer] };
    await context.setOffline(false);
    // Second by second, so that an answer has the time to arrive.
    await expect(async () => {
      await page.clock.runFor(1000);
      await expect(badge).toHaveText('2', { timeout: 100 });
      await expect(alert(page)).toHaveCount(0, { timeout: 100 });
    }).toPass({ timeout: 20_000, intervals: [100] });
    await expect(page.getByLabel('告警')).toBeVisible();
    expect([asked, sent]).toEqual([1, []]);
  });

test('504.2 · 认领的回音丢了，列表重新取到以后写明这条已经是你认领的，再点也算认领到', async ({ page }) => {
  const claim = `POST /cases/${item.case}/claim`;
  const { sent, table } = await open(
    page,
    '/cases',
    { role: 'duty' },
    { 'GET /cases': { body: [item] }, [claim]: { status: 0 } }
  );
  await page.getByRole('button', { name: '认领' }).click();
  const dialog = page.getByRole('dialog');
  // The server did it, and only its answer got lost.
  table['GET /cases'] = { body: [{ ...item, claimed_by: 'lin', claimed_at: item.at, mine: true }] };
  await dialog.getByRole('button', { name: '认领' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('这条已经是你认领的。');
  table[claim] = { status: 204 };
  await dialog.getByRole('button', { name: '认领' }).click();
  await expect(notice(page)).toContainText('由你处理。');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('tbody .tag')).toHaveText('你已认领');
  expect(sent.map(({ path }) => path)).toEqual([claim, claim]);
});

test('504.2 · 认领的回音丢了，其实是别人认领的，也照实写', async ({ page }) => {
  const { table } = await open(
    page,
    '/cases',
    { role: 'duty' },
    { 'GET /cases': { body: [item] }, [`POST /cases/${item.case}/claim`]: { status: 0 } }
  );
  await page.getByRole('button', { name: '认领' }).click();
  table['GET /cases'] = { body: [{ ...item, claimed_by: 'chen', claimed_at: item.at }] };
  await page.getByRole('dialog').getByRole('button', { name: '认领' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('别人已经认领了。');
});

test('502.4 · 重置口令的回音丢了，写明可能已经重置，账号里看得到有一个临时口令没有用，能再重置一次', async ({
  page
}) => {
  const account = {
    account: 'chen',
    created_at: '2026-12-01T10:00:00Z',
    last_input: null,
    disabled: false,
    minor: false,
    suspended: false,
    deleted: false,
    agreed: true,
    temporary: false,
    logins: 1
  };
  const reset = 'POST /accounts/chen/password';
  const { sent, table } = await open(
    page,
    '/accounts',
    { debug: true },
    { 'GET /accounts': { body: { total: 1, accounts: [account] } }, [reset]: { status: 0 } }
  );
  const dialog = page.getByRole('dialog');
  await expect(page.getByText('有一个临时口令还没有用')).toHaveCount(0);
  await page.getByRole('button', { name: '重置口令' }).click();
  await dialog.getByLabel('原因').fill('本人忘了口令');
  table['GET /accounts'] = { body: { total: 1, accounts: [{ ...account, temporary: true, logins: 0 }] } };
  await dialog.getByRole('button', { name: '重置口令' }).click();
  await expect(dialog.getByRole('alert')).toContainText('没有得到答复，可能已经重置了。');
  await expect(dialog.getByRole('alert')).toContainText('再重置一次会生成一个新的，前一个就不能用了。');
  await dialog.getByRole('button', { name: '取消' }).click();
  // The one who sees this may not be the one who made it, and the person may have been told.
  await expect(page.getByRole('row').filter({ hasText: 'chen' })).toContainText(
    '有一个临时口令还没有用过。要是重置时没有显示出来，就再重置一次，前一个会作废'
  );
  await page.getByRole('button', { name: '重置口令' }).click();
  await dialog.getByLabel('原因').fill('上一次没有看到');
  table[reset] = { status: 201, body: { password: 'sample-password' } };
  await dialog.getByRole('button', { name: '重置口令' }).click();
  await expect(dialog).toContainText('sample-password');
  expect(sent.map(({ path }) => path)).toEqual([reset, reset]);
});

test('504、505 · 一位值班的人从头走一遍：新个案、认领过的、回音丢了、断网、答复写到一半登录结束', async ({
  page,
  context
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install({ time: new Date('2026-12-24T23:10:00+08:00') });
  const person = { name: 'lin', role: 'duty', debug: false, registration: false, anyone: false };
  const taken = { ...item, case: 'bdc9e448-0000-4000-8000-000000000001', notified: true, claimed_by: 'chen' };
  const fresh = { ...item, case: 'f65f9e6b-0000-4000-8000-000000000002', at: '2026-12-24T15:08:00Z', notified: true };
  const complaint = {
    source: 'complaint',
    id: '00000000-0000-4000-8000-000000000008',
    account: 'zhou',
    kind: 'complaint',
    category: 'content',
    text: '回复太慢了',
    created_at: '2026-12-20T10:00:00Z',
    due_at: '2026-12-27T10:00:00Z',
    answer: null,
    answered_at: null,
    answered_by: null,
    overdue: false,
    stopped: false
  };
  const answer = `POST /complaints/complaint/${complaint.id}/answer`;
  const { sent, table } = await open(page, '/cases', person, {
    'GET /cases': { body: [fresh, taken] },
    'GET /complaints': { body: [complaint] },
    [`POST /cases/${fresh.case}/claim`]: { status: 0 },
    'POST /login': { body: {} }
  });
  const dialog = page.getByRole('dialog');
  const entry = page.getByRole('link', { name: '危机个案' });
  // The new one is on top, and only that one is red.
  await expect(page.locator('tbody tr').first()).toContainText('f65f9e6b');
  await expect(entry.locator('.badge')).toHaveText('1');
  await expect(entry).toContainText('共 2');
  await page.getByRole('button', { name: '认领' }).click();
  await expect(dialog.getByRole('heading')).toHaveText('认领个案 f65f9e6b');
  table['GET /cases'] = { body: [{ ...fresh, claimed_by: 'lin', claimed_at: fresh.at, mine: true }, taken] };
  await dialog.getByRole('button', { name: '认领' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('这条已经是你认领的。');
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(entry.locator('.badge')).toHaveCount(0);

  await context.setOffline(true);
  const cut = (route: Route) => route.abort('internetdisconnected');
  await page.route('**/api/**', cut);
  await page.clock.runFor(16_000);
  await expect(alert(page)).toContainText('取不到数据，现在的情况不清楚。上一次取到是 2026/12/24 23:10。');
  await expect(entry.locator('.badge')).toHaveText('?');
  await page.unroute('**/api/**', cut);
  await context.setOffline(false);
  await expect(page.locator('tbody .tag').first()).toHaveText('你已认领');
  await expect(entry.locator('.badge')).toHaveCount(0);

  await page.getByRole('link', { name: '投诉' }).click();
  await page.getByRole('button', { name: '答复' }).click();
  await page.getByRole('textbox', { name: '答复' }).fill('查过了，那天服务停过。');
  table['GET /me'] = table[answer] = { status: 401 };
  await page.getByRole('button', { name: '答复并结案' }).click();
  await expect(page.getByText('登录已经结束，请重新登录。')).toBeVisible();
  await page.getByLabel('账号').fill('lin');
  await page.getByLabel('口令').fill('sample-password');
  table['GET /me'] = { body: person };
  table[answer] = { status: 204 };
  await page.getByRole('button', { name: '登录' }).click();
  await page.getByRole('button', { name: '答复' }).click();
  await expect(page.getByRole('textbox', { name: '答复' })).toHaveValue('查过了，那天服务停过。');
  sent.length = 0;
  await page.getByRole('button', { name: '答复并结案' }).click();
  await expect(dialog).toHaveCount(0);
  expect(sent).toEqual([{ path: answer, body: { answer: '查过了，那天服务停过。' } }]);
});

test('504.2、504.7 · 没人认领的用醒目的颜色，认领了的不用；红色数字只数没人认领的，旁边写总数', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const taken = { ...item, notified: true, claimed_at: item.at };
  const cases = [
    { ...item, notified: true, unattended: true },
    item,
    { ...item, notified: true },
    { ...taken, claimed_by: 'lin', mine: true },
    { ...taken, claimed_by: 'chen' },
    { ...taken, claimed_by: 'chen', closed: true, disposition: 'false_positive' }
  ].map((one, n) => ({ ...one, case: item.case.replace(/1$/, `${n + 1}`) }));
  const { table } = await open(page, '/cases', { role: 'duty' }, { 'GET /cases': { body: cases } });
  const tags = page.locator('tbody .tag');
  await expect(tags).toHaveText([
    '无人接手',
    '没有通知到',
    '已通知，等人认领',
    '你已认领',
    'chen 已认领',
    '已结束 · 误报'
  ]);
  const colours = await tags.evaluateAll(all => all.map(one => getComputedStyle(one).color));
  expect(new Set(colours.slice(0, 2)).size).toBe(1);
  expect(new Set(colours.slice(3, 5)).size).toBe(1);
  expect(new Set([colours[0], colours[2], colours[3], colours[5]]).size).toBe(4);
  const entry = page.getByRole('link', { name: '危机个案' });
  await expect(entry.locator('.badge')).toHaveText('3');
  await expect(entry).toContainText('共 5');
  await expect(page.getByText('还没结束的共 5 个。没有人认领的 3，你认领的 1，别人认领的 1。')).toBeVisible();
  // Once somebody has taken them all nothing is red, and they are not forgotten either.
  table['GET /cases'] = { body: cases.slice(3) };
  await page.reload();
  await expect(entry).toContainText('共 2');
  await expect(entry.locator('.badge')).toHaveCount(0);
});

test('505.1 · 投诉写明什么时候提交的，说看到了别人的聊天的标出来', async ({ page }) => {
  const one = {
    source: 'complaint',
    id: '00000000-0000-4000-8000-000000000004',
    account: 'chen',
    kind: 'complaint',
    category: 'content',
    text: '回复太慢了',
    created_at: '2026-12-20T10:00:00Z',
    due_at: '2026-12-27T10:00:00Z',
    answer: null,
    answered_at: null,
    answered_by: null,
    overdue: false,
    stopped: false
  };
  const leak = { ...one, id: one.id.replace(/4$/, '5'), account: 'zhou', text: '我看到了别人的聊天' };
  const asks = { ...one, id: one.id.replace(/4$/, '6'), account: 'wu', category: 'privacy', text: '为什么要填地区' };
  await open(
    page,
    '/complaints',
    { role: 'duty' },
    {
      'GET /complaints': {
        body: [one, asks, { ...leak, created_at: '2026-12-24T10:00:00Z', due_at: '2026-12-31T10:00:00Z' }]
      }
    }
  );
  const row = (name: string) => page.getByRole('row').filter({ hasText: name });
  await expect(row('chen')).toContainText('2026/12/20 18:00 提交');
  await expect(row('chen')).not.toContainText('先看');
  await expect(row('zhou')).toContainText('2026/12/24 18:00 提交');
  await expect(row('zhou')).toContainText('先看，可能是内容泄露');
  // Only a question is not red: that colour is for what is urgent.
  await expect(row('wu')).toContainText('隐私与数据，先看');
  await expect(page.locator('tr.urgent')).toHaveText([/zhou/]);
});

test('504.5 · 结束个案要选结果，也要选有没有联系上，列表和操作记录里都看得到', async ({ page }) => {
  const mine = { ...item, claimed_by: 'lin', claimed_at: item.at, mine: true };
  const done = { closed: true, disposition: 'handoff_confirmed', contact: 'not_reached', reviewed_by: 'lin' };
  const { sent, table } = await open(
    page,
    '/cases',
    {},
    {
      'GET /cases': { body: [mine] },
      [`POST /cases/${item.case}/close`]: { status: 204 },
      'GET /audit': {
        body: [
          {
            id: 'a',
            at: item.at,
            operator_name: 'lin',
            action: 'case_close',
            target: item.case,
            reason: null,
            detail: { decision: 'handoff_confirmed', contact: 'not_reached' }
          }
        ]
      }
    }
  );
  await page.getByRole('button', { name: '结束个案' }).click();
  const dialog = page.getByRole('dialog', { name: '结束个案 00000000' });
  const confirm = dialog.getByRole('button', { name: '结束个案' });
  const result = dialog.getByRole('group', { name: '处理结果' });
  await result.getByLabel('复核后不联系').check();
  await confirm.click();
  await expect(dialog).toBeVisible();
  expect(sent).toEqual([]);
  const contact = dialog.getByRole('group', { name: '联系上紧急联系人了吗？' });
  await expect(contact.getByRole('radio')).toHaveCount(3);
  // The two contradict each other, and the page says which.
  const close = `POST /cases/${item.case}/close`;
  table[close] = { status: 400, body: { error: 'contradiction' } };
  await contact.getByLabel('联系上了', { exact: true }).check();
  await confirm.click();
  await expect(alert(page)).toContainText('选了「联系上了」，就不能选「复核后不联系」');
  expect(sent.splice(0)).toHaveLength(1);
  table[close] = { status: 204 };
  await result.getByLabel('已交接').check();
  await contact.getByLabel('打了，没联系上').check();
  table['GET /cases'] = { body: [{ ...mine, ...done, reviewed_at: item.at }] };
  await confirm.click();
  await expect(dialog).toHaveCount(0);
  expect(sent).toEqual([
    { path: `POST /cases/${item.case}/close`, body: { decision: 'handoff_confirmed', contact: 'not_reached' } }
  ]);
  const row = page.getByRole('row').nth(1);
  await expect(row).toContainText('已结束 · 已交接');
  await expect(row).toContainText('紧急联系人：打了，没联系上 · lin');
  await page.getByRole('link', { name: '操作记录' }).click();
  await expect(page.getByRole('row').nth(1)).toContainText('结果：已交接，紧急联系人：打了，没联系上');
});

test('504.5 · 两个个案同时开着时，窗口和联系方式都写明是哪一个；开着另一个人的联系方式就要再核对一次', async ({
  page
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const mine = { ...item, claimed_by: 'lin', claimed_at: item.at, mine: true };
  const first = { ...mine, case: 'bdc9e448-0000-4000-8000-000000000001', at: '2026-12-24T14:57:00Z' };
  const second = { ...mine, case: 'f65f9e6b-0000-4000-8000-000000000002', at: '2026-12-24T15:08:00Z' };
  const fresh = { ...item, case: '0a1b2c3d-0000-4000-8000-000000000003', at: '2026-12-24T15:20:00Z' };
  const shown = { account: 'chen', deleted: false, contact: { name: '小林', phone: '13800000000' }, notices: [] };
  const { sent, table } = await open(
    page,
    '/cases',
    { role: 'duty' },
    {
      'GET /cases': { body: [fresh, first, second] },
      [`POST /cases/${fresh.case}/claim`]: { status: 204 },
      [`POST /cases/${first.case}/contact`]: { body: shown },
      [`POST /cases/${first.case}/close`]: { status: 204 },
      [`POST /cases/${second.case}/close`]: { status: 204 }
    }
  );
  const dialog = page.getByRole('dialog');
  const card = page.getByRole('region', { name: '联系方式' });
  const row = (name: string) => page.getByRole('row').filter({ hasText: name });
  const choose = async () => {
    await dialog.getByLabel('已交接').check();
    await dialog.getByLabel('联系上了', { exact: true }).check();
  };
  await row('0a1b2c3d').getByRole('button', { name: '认领' }).click();
  await expect(dialog.getByRole('heading')).toHaveText('认领个案 0a1b2c3d');
  await expect(dialog).toContainText('2026/12/24 23:20');
  await dialog.getByRole('button', { name: '认领' }).click();
  await expect(notice(page)).toContainText('认领了，个案 0a1b2c3d 由你处理。');

  await row('bdc9e448').getByRole('button', { name: '看联系方式' }).click();
  await expect(card.getByRole('heading', { level: 2 })).toHaveText('个案 bdc9e448');
  await expect(card).toContainText('2026/12/24 22:57 · 账号：chen');
  // The wrong row of two that look the same.
  await row('f65f9e6b').getByRole('button', { name: '结束个案' }).click();
  await expect(dialog.getByRole('heading')).toHaveText('结束个案 f65f9e6b');
  await expect(dialog).toContainText('你打开的联系方式是另一个个案的：bdc9e448，2026/12/24 22:57，账号 chen。');
  await expect(page.locator('section.card')).toContainText('这不是正在结束的个案 f65f9e6b。');
  sent.length = 0;
  await choose();
  await dialog.getByRole('button', { name: '结束个案' }).click();
  await expect(dialog).toBeVisible();
  expect(sent).toEqual([]);
  await dialog.getByLabel('核对过了，要结束的是 f65f9e6b').check();
  table['GET /cases'] = { body: [first] };
  await dialog.getByRole('button', { name: '结束个案' }).click();
  await expect(notice(page)).toContainText('个案 f65f9e6b 已经结束，结果记下了。');
  // The step for the person who was called starts from the card, and asks for nothing more.
  await card.getByRole('button', { name: '结束个案' }).click();
  await expect(dialog.getByRole('heading')).toHaveText('结束个案 bdc9e448');
  await expect(dialog).toContainText('2026/12/24 22:57 · 用户的消息被判为危机 · 账号：chen');
  await expect(dialog).toContainText('提交后不能改，也不能重新打开。');
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await choose();
  await dialog.getByRole('button', { name: '结束个案' }).click();
  await expect(card).toHaveCount(0);
  expect(sent.map(({ path }) => path)).toEqual([`POST /cases/${second.case}/close`, `POST /cases/${first.case}/close`]);
});

test('504.3 · 看着联系方式时打开手册里打电话的那一节，原来的页面还在', async ({ page, context }) => {
  const contact = { account: 'chen', contact: { name: '小林', phone: '13800000000' }, notices: [] };
  const mine = { ...item, claimed_by: 'lin', mine: true };
  await context.route('**/api/me', route => route.fulfill({ json: { name: 'lin', role: 'duty', debug: false } }));
  await context.route('**/api/cases', route => route.fulfill({ json: [mine] }));
  await context.route('**/contact', route => route.fulfill({ json: contact }));
  await page.goto('/admin/cases');
  await page.getByRole('button', { name: '看联系方式' }).click();
  const opened = context.waitForEvent('page');
  await page.getByRole('link', { name: '打电话以前，先看怎么说' }).click();
  const handbook = await opened;
  await expect(handbook.getByRole('heading', { name: '打给紧急联系人' })).toBeInViewport();
  await expect(handbook.getByRole('heading', { name: '值班手册' })).not.toBeInViewport();
  await expect(page.getByText('紧急联系人：小林，13800000000')).toBeVisible();
});

test('504.4 · 手机上个案再多，点「看联系方式」以后号码就在屏幕里；用户删光了数据要写明', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const mine = { ...item, claimed_by: 'lin', mine: true };
  const closed = { ...item, closed: true, disposition: 'handoff_confirmed', reviewed_by: 'lin', reviewed_at: item.at };
  const past = Array.from({ length: 8 }, (_, n) => ({ ...closed, case: item.case.replace(/1$/, `${n + 2}`) }));
  const shown = { account: 'chen', deleted: false, contact: { name: '小林', phone: '13800000000' }, notices: [] };
  const look = `POST /cases/${item.case}/contact`;
  const { table } = await open(
    page,
    '/cases',
    { role: 'duty' },
    { 'GET /cases': { body: [mine, ...past] }, [look]: { body: shown } }
  );
  const button = page.getByRole('button', { name: '看联系方式' }).first();
  await button.click();
  await expect(page.getByText('紧急联系人：小林，13800000000')).toBeInViewport();
  await expect(page.getByRole('region', { name: '联系方式' })).toBeFocused();
  // Replaced by the person, and an older backup came back after that (MOMO-US-404 AC7).
  await expect(page.getByText(/换过这个联系人|恢复过备份/)).toHaveCount(0);
  const replaced = { ...shown.contact, changed_at: '2026-12-30T10:00:00Z', check: true };
  table[look] = { body: { ...shown, contact: replaced } };
  await button.click();
  await expect(page.getByText(/^用户在 .+ 换过这个联系人。$/)).toBeVisible();
  await expect(page.getByText('恢复过备份，用户还没有核对，这里可能是以前的联系人。')).toBeVisible();
  table[look] = { body: { ...shown, deleted: true, contact: null } };
  await button.click();
  await expect(page.getByText('用户已经删除了全部数据，紧急联系人也一起删了。')).toBeInViewport();
  await expect(page.getByText('这个账号没有填紧急联系人。')).toHaveCount(0);
});

test('504.3 · 手机上紧急联系人的电话点一下就能拨，写法认不全的只当文字，不拨半个号码', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const mine = { ...item, claimed_by: 'lin', mine: true };
  const look = `POST /cases/${item.case}/contact`;
  const shown = (phone: string) => ({
    body: { account: 'chen', deleted: false, contact: { name: '小林', phone }, notices: [] }
  });
  const { table } = await open(
    page,
    '/cases',
    { role: 'duty' },
    { 'GET /cases': { body: [mine] }, [look]: shown('+86 138-0000-0000') }
  );
  const card = page.getByRole('region', { name: '联系方式' });
  await page.getByRole('button', { name: '看联系方式' }).click();
  const call = card.getByRole('link', { name: '+86 138-0000-0000' });
  await expect(call).toBeInViewport({ ratio: 1 });
  await expect(call).toHaveAttribute('href', 'tel:+8613800000000');
  table[look] = shown('138  00000000');
  await page.getByRole('button', { name: '看联系方式' }).click();
  await expect(card).toContainText('138  00000000');
  await expect(card.locator('a[href^="tel:"]')).toHaveCount(0);
});

test('504 · 按上线时的安全头打开值班手册，不去外面取东西，连不上后台时也看得到', async ({ page }) => {
  const site = readFileSync(new URL('../../../deploy/server/console-path.caddy', import.meta.url), 'utf8');
  const policy = /Content-Security-Policy "([^"]+)"/.exec(site)![1]!;
  const refused: string[] = [];
  const asked = new Set<string>();
  page.on('console', message => {
    if (message.text().includes('Content Security Policy')) refused.push(message.text());
  });
  page.on('request', request => asked.add(new URL(request.url()).host));
  await page.route('**/admin/handbook', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': policy } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const { table } = await open(page, '/handbook', { role: 'duty' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('值班手册');
  await expect(page.getByText(/^建议 1 · 待/)).toBeVisible();
  // A link within it goes to its heading, and nothing is wider than the phone.
  await page.getByRole('link', { name: '最后有一张总表' }).click();
  await expect(page.getByRole('heading', { name: '还没有定的事' })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(refused).toEqual([]);
  expect([...asked]).toEqual([new URL(page.url()).host]);

  table['GET /me'] = { status: 502 };
  await page.reload();
  await expect(page.getByRole('heading', { name: '后台打不开' })).toBeAttached();
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await page.goto('/admin/');
  await expect(alert(page)).toContainText('连不上后台。');
  await page.getByRole('link', { name: '看值班手册' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('值班手册');

  // A server that takes the question and never answers.
  await page.route('**/api/me', () => undefined);
  await page.reload();
  await expect(page.getByRole('heading', { name: '后台打不开' })).toBeAttached();
});

test('504 · 链接被截断或写坏时，手册照样从头显示', async ({ page }) => {
  await open(page, '/', { role: 'duty' });
  for (const broken of ['100%', '%E6', '没有这一节']) {
    await page.goto(`/admin/handbook#${broken}`);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 }), broken).toHaveText('值班手册');
    await expect(page.getByRole('navigation'), broken).toBeVisible();
  }
});

test('505.5 · 申诉已经撤回时，说明答复没有保存', async ({ page }) => {
  const id = '00000000-0000-4000-8000-000000000002';
  await open(
    page,
    '/complaints',
    { role: 'duty' },
    {
      'GET /complaints': {
        body: [
          {
            source: 'notice',
            id,
            account: 'chen',
            kind: 'appeal',
            category: 'content',
            text: null,
            created_at: '2026-12-10T10:00:00Z',
            due_at: '2026-12-17T10:00:00Z',
            answer: null,
            answered_at: null,
            answered_by: null,
            overdue: true
          }
        ]
      },
      [`POST /complaints/notice/${id}/answer`]: { status: 410, body: { error: 'refused' } }
    }
  );
  await expect(page.getByText('已过期')).toBeVisible();
  await page.getByRole('button', { name: '答复' }).click();
  await page.getByRole('textbox', { name: '答复' }).fill('核对过了。');
  await page.getByRole('button', { name: '答复并结案' }).click();
  await expect(alert(page)).toContainText('已经撤回，或者删除了那条消息，答复没有保存');
});

test('505 · 写到一半的答复不会丢：按 Esc、点取消、登录结束都还在，只留在内存里；换一个人登录就看不到', async ({
  page
}) => {
  const id = '00000000-0000-4000-8000-000000000006';
  const one = {
    source: 'complaint',
    id,
    account: 'chen',
    kind: 'complaint',
    category: 'content',
    text: '回复太慢了',
    created_at: '2026-12-20T10:00:00Z',
    due_at: '2026-12-27T10:00:00Z',
    answer: null,
    answered_at: null,
    answered_by: null,
    overdue: false,
    stopped: false
  };
  const other = { ...one, id: id.replace(/6$/, '7'), account: 'zhou' };
  const person = { name: 'lin', role: 'duty', debug: false, registration: false, anyone: false };
  const answer = `POST /complaints/complaint/${id}/answer`;
  const { sent, table } = await open(page, '/complaints', person, {
    'GET /complaints': { body: [one, other] },
    'POST /login': { body: {} }
  });
  const box = page.getByRole('textbox', { name: '答复' });
  const reopen = (account = 'chen') =>
    page.getByRole('row').filter({ hasText: account }).getByRole('button', { name: '答复' }).click();
  const login = async (name: string) => {
    await page.getByLabel('账号').fill(name);
    table['GET /me'] = { body: { ...person, name } };
    await page.getByLabel('口令').fill('sample-password');
    await page.getByRole('button', { name: '登录' }).click();
  };
  const words = '查过了。';
  await reopen();
  await box.fill(words);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('row').filter({ hasText: 'chen' })).toContainText('写到一半，还没有提交');
  await reopen();
  await expect(box).toHaveValue(words);
  await box.fill(`${words}那天服务停过。`);
  await page.getByRole('dialog').getByRole('button', { name: '取消' }).click();
  // Another complaint starts empty.
  await reopen('zhou');
  await expect(box).toHaveValue('');
  await page.keyboard.press('Escape');
  await reopen();
  await expect(box).toHaveValue(`${words}那天服务停过。`);

  // The login ended while it was being written, and the button is the first to hear of it.
  const ended = page.getByRole('status').filter({ hasText: '登录已经结束' });
  table['GET /me'] = table[answer] = { status: 401 };
  await page.getByRole('button', { name: '答复并结案' }).click();
  await expect(ended).toContainText('登录满 12 小时，或者 2 小时没有看后台页面，就会结束。');
  await expect(ended).toContainText('写到一半的答复还在，用原来的账号登录就能接着写。');
  await expect(page.getByText(words)).toHaveCount(0);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
  await login('lin');
  await reopen();
  await expect(box).toHaveValue(`${words}那天服务停过。`);

  // Once it is sent nothing is left of it.
  table[answer] = { status: 204 };
  sent.length = 0;
  await page.getByRole('button', { name: '答复并结案' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(sent).toEqual([{ path: answer, body: { answer: `${words}那天服务停过。` } }]);
  await reopen();
  await expect(box).toHaveValue('');

  // Somebody else logs in, and then the first one again.
  for (const name of ['mei', 'lin']) {
    await box.fill(words);
    table['GET /me'] = table[answer] = { status: 401 };
    await page.getByRole('button', { name: '答复并结案' }).click();
    await login(name);
    await reopen();
    await expect(box).toHaveValue('');
  }
});

test('013.6 · 答复对未成年判断的申诉时，要先选恢复还是继续停止', async ({ page }) => {
  const id = '00000000-0000-4000-8000-000000000003';
  const { sent } = await open(
    page,
    '/complaints',
    { role: 'duty' },
    {
      'GET /complaints': {
        body: [
          {
            source: 'complaint',
            id,
            account: 'chen',
            kind: 'appeal',
            category: 'age',
            text: '说的是我弟弟',
            created_at: '2026-12-24T10:00:00Z',
            due_at: '2026-12-27T10:00:00Z',
            answer: null,
            answered_at: null,
            answered_by: null,
            overdue: false,
            stopped: true
          }
        ]
      },
      [`POST /complaints/complaint/${id}/answer`]: { status: 204 }
    }
  );
  await expect(page.getByText('未成年判断', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '答复' }).click();
  await page.getByRole('textbox', { name: '答复' }).fill('是误会，已经恢复。');
  await page.getByRole('button', { name: '答复并结案' }).click();
  expect(sent).toEqual([]);
  await page.getByRole('combobox', { name: '处理结果' }).selectOption({ label: '是误会，恢复回复' });
  await page.getByRole('button', { name: '答复并结案' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(sent).toEqual([
    { path: `POST /complaints/complaint/${id}/answer`, body: { answer: '是误会，已经恢复。', resume: true } }
  ]);
});

test('510.5、505 · 申诉的账号被工作人员停用时，队列和答复的窗口都写明，也不说已经恢复回复', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const one = {
    source: 'complaint',
    id: '00000000-0000-4000-8000-000000000009',
    account: 'chen',
    kind: 'appeal',
    category: 'account',
    text: '为什么不回复我',
    created_at: '2026-12-24T10:00:00Z',
    due_at: '2026-12-31T10:00:00Z',
    answer: null,
    answered_at: null,
    answered_by: null,
    overdue: false,
    stopped: false,
    suspended: true,
    minor: false
  };
  const both = { ...one, id: one.id.replace(/9$/, '8'), account: 'zhou', category: 'age', stopped: true, minor: true };
  const aged = { ...one, id: one.id.replace(/9$/, '7'), account: 'wu', suspended: false, minor: true };
  const path = `POST /complaints/complaint/${both.id}/answer`;
  const { sent, table } = await open(
    page,
    '/complaints',
    { role: 'duty' },
    { 'GET /complaints': { body: [one, both, aged] }, [path]: { status: 204 } }
  );
  const row = (name: string) => page.getByRole('row').filter({ hasText: name });
  const dialog = page.getByRole('dialog');
  const choice = dialog.getByRole('combobox', { name: '处理结果' });
  await expect(row('chen')).toContainText('工作人员停用了这个账号');
  await expect(row('chen')).not.toContainText('未满 18 岁');
  await expect(row('zhou')).toContainText('工作人员停用了这个账号');
  await expect(row('zhou')).toContainText('说过自己未满 18 岁，停止了回复');
  await expect(row('wu')).not.toContainText('工作人员停用');

  await row('chen').getByRole('button', { name: '答复' }).click();
  await expect(dialog).toContainText(
    '这个账号被工作人员停用了。答复不会启用它，只有管理员能启用，在那以前对方收不到回复。'
  );
  await expect(choice).toHaveCount(0);
  await dialog.getByRole('button', { name: '取消' }).click();
  await row('wu').getByRole('button', { name: '答复' }).click();
  await expect(dialog).toContainText('答复这一条不会恢复，要等他对这次判断提出申诉。');
  await dialog.getByRole('button', { name: '取消' }).click();

  await row('zhou').getByRole('button', { name: '答复' }).click();
  await expect(dialog).toContainText('这个账号还被工作人员停用了。答复不会启用它，只有管理员能启用');
  await expect(choice.getByRole('option')).toHaveText(['请选择', '继续停止回复', '是误会，但账号仍然停用']);
  await choice.selectOption({ label: '是误会，但账号仍然停用' });
  await dialog.getByRole('textbox', { name: '答复' }).fill('年龄是误会，账号还停用着。');
  table['GET /complaints'] = { body: [one, aged] };
  await dialog.getByRole('button', { name: '答复并结案' }).click();
  await expect(dialog).toHaveCount(0);
  expect(sent).toEqual([{ path, body: { answer: '年龄是误会，账号还停用着。', resume: true } }]);
});

test('502、505 · 申诉的账号被管理员锁定时，队列和答复的窗口都写明对方看不到答复，也不说已经恢复回复', async ({
  page
}) => {
  await page.clock.install({ time: new Date('2026-12-24T22:57:20+08:00') });
  await page.setViewportSize({ width: 390, height: 844 });
  const aged = { ...grievance, kind: 'appeal', category: 'age', stopped: true, suspended: false, minor: true };
  const { table } = await open(page, '/complaints', lin, {
    'GET /complaints': { body: [{ ...aged, locked: false }] }
  });
  const dialog = page.getByRole('dialog');
  const choice = dialog.getByRole('combobox', { name: '处理结果' }).getByRole('option').last();
  await page.getByRole('button', { name: '答复' }).click();
  await expect(choice).toHaveText('是误会，恢复回复');
  await expect(dialog).not.toContainText('锁定');
  // An administrator locks it while the answer is being written.
  table['GET /complaints'] = { body: [{ ...aged, locked: true }] };
  await page.clock.runFor(16_000);
  await expect(choice).toHaveText('是误会，但账号仍然锁定');
  await expect(dialog).toContainText(
    '这个账号还被管理员锁定了。对方登不进，收不到回复，也看不到这条答复。答复不会解除锁定，只有管理员能解除。'
  );
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'chen' })).toContainText('这个账号已经锁定');
});

test('510.5 · 停用回复写明用户还能做什么，全部停用写明只在泄露时用', async ({ page }) => {
  const { sent } = await open(
    page,
    '/status',
    { role: 'duty' },
    { 'GET /status': { body: status }, 'POST /channels/replies/stop': { status: 201, body: { id: 'x' } } }
  );
  await page.getByRole('button', { name: '停用全部功能' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('只在内容正在泄露时用');
  await expect(dialog).toContainText('请改用「停用回复」');
  await expect(dialog).toContainText('有人说自己有危险时，也没有求助信息和危机个案');
  await dialog.getByRole('button', { name: '取消' }).click();
  await page.getByRole('button', { name: '停用回复' }).click();
  await expect(dialog).toContainText('照常能登录、看以前的聊天、导出、删除和投诉');
  await dialog.getByLabel('漏掉了危机').check();
  await dialog.getByLabel('原因').fill('核对中');
  await dialog.getByRole('button', { name: '停用回复' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(notice(page)).toContainText('回复已停用。');
  expect(sent).toEqual([
    { path: 'POST /channels/replies/stop', body: { faults: ['missed_crisis'], reason: '核对中' } }
  ]);
});

test('501 · 后台的脚本没有来：按上线时的安全头，先写明正在打开，再写明该怎么办，不是一片白', async ({ page }) => {
  const site = readFileSync(new URL('../../../deploy/server/console-path.caddy', import.meta.url), 'utf8');
  const policy = /Content-Security-Policy "([^"]+)"/.exec(site)![1]!;
  const refused: string[] = [];
  page.on('console', message => {
    if (message.text().includes('Content Security Policy')) refused.push(message.text());
  });
  await page.route('**/admin/', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': policy } });
  });
  await page.route(/\/assets\/.*\.js$/, route => route.abort());
  await page.goto('/admin/');
  await expect(page.getByText('正在打开 Momo 后台…')).toBeVisible();
  const late = page.getByText('一直没打开的话，请检查网络，再刷新页面。');
  // The lines wait by their styles, so they can be moved on.
  const wait = (ms: number) =>
    page.evaluate(ms => document.getAnimations().forEach(animation => (animation.currentTime = ms)), ms);
  await wait(14_900);
  await expect(late).toBeHidden();
  await wait(15_000);
  await expect(late).toBeVisible();
  expect(refused).toEqual([]);
});

test.describe('没有 JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('501 · 浏览器关掉了 JavaScript：只写明这一件事', async ({ page }) => {
    await page.goto('/admin/');
    await page.evaluate(() => document.getAnimations().forEach(animation => (animation.currentTime = 60_000)));
    // getByText leaves out what is in a <noscript>.
    await expect(page.locator('noscript p')).toBeVisible();
    await expect(page.getByText('正在打开 Momo 后台…')).toBeHidden();
    await expect(page.getByText('一直没打开的话，请检查网络，再刷新页面。')).toBeHidden();
  });
});

test('501 · 按上线时的安全头打开，弹出框和提示都正常', async ({ page }) => {
  const site = readFileSync(new URL('../../../deploy/server/console-path.caddy', import.meta.url), 'utf8');
  const policy = /Content-Security-Policy "([^"]+)"/.exec(site)![1]!;
  expect(policy).not.toContain('unsafe-inline');
  const refused: string[] = [];
  page.on('console', message => {
    if (message.text().includes('Content Security Policy')) refused.push(message.text());
  });
  await page.route('**/cases', async route => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': policy } });
  });
  await open(
    page,
    '/cases',
    { role: 'duty' },
    {
      'GET /cases': { body: [{ ...item, claimed_by: 'lin', mine: true }] },
      [`POST /cases/${item.case}/contact`]: { status: 403, body: { error: 'refused' } },
      'POST /password': { status: 204 }
    }
  );
  await page.getByRole('button', { name: '看联系方式' }).click();
  await expect(notice(page)).toContainText('要先认领，才能看联系方式。');
  // In the middle of the page, over everything else.
  const box = (await page.locator('[data-slot="toast"]').boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - page.viewportSize()!.width / 2)).toBeLessThan(2);
  await page.getByRole('button', { name: '改口令' }).click();
  const dialog = page.getByRole('dialog', { name: '改自己的口令' });
  await dialog.getByLabel('现在的口令').fill('sample-password-old');
  await dialog.getByLabel('新口令').fill('sample-password-new');
  // A press beside it must not throw away what is typed. Escape closes it.
  await page.mouse.click(5, 5);
  await expect(dialog.getByLabel('新口令')).toHaveValue('sample-password-new');
  await dialog.getByRole('button', { name: '改口令' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(notice(page)).toContainText('口令改好了。其他地方的登录已经结束');
  await page.getByRole('button', { name: '改口令' }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: '改口令' })).toBeFocused();
  expect(refused).toEqual([]);
});

test('510.5 · 账号的停用和锁定分开，各写明对方还能不能登录', async ({ page }) => {
  const account = {
    account: 'chen',
    created_at: null,
    last_input: null,
    disabled: false,
    minor: false,
    suspended: false,
    deleted: false,
    agreed: true,
    logins: 1
  };
  const { sent, table } = await open(
    page,
    '/accounts',
    {},
    {
      'GET /accounts': { body: { total: 1, accounts: [account] } },
      'GET /invitations': { body: [] },
      'POST /accounts/chen/suspend': { status: 204 }
    }
  );
  await page.getByRole('button', { name: '锁定' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('只在账号可能被别人登录时用');
  await expect(dialog).toContainText('不能导出、删除或申诉');
  await dialog.getByRole('button', { name: '取消' }).click();
  await page.getByRole('button', { name: '停用', exact: true }).click();
  await expect(dialog).toContainText('照常能登录、看以前的聊天、导出、删除和申诉');
  await dialog.getByLabel('原因').fill('反复骚扰');
  table['GET /accounts'] = { body: { total: 1, accounts: [{ ...account, suspended: true }] } };
  await dialog.getByRole('button', { name: '停用', exact: true }).click();
  await expect(page.getByText('已停用，停止回复')).toBeVisible();
  await expect(page.getByRole('button', { name: '启用', exact: true })).toBeVisible();
  expect(sent).toEqual([{ path: 'POST /accounts/chen/suspend', body: { reason: '反复骚扰' } }]);
});

test('506 · 取不到时不显示旧数字，停用前写明后果，备份任务没有重跑', async ({ page }) => {
  const { sent, table } = await open(
    page,
    '/status',
    { role: 'duty' },
    {
      'GET /status': { body: status },
      'POST /channels/text/stop': { status: 201, body: { id: 'x' } }
    }
  );
  await expect(page.getByText('输入检查连不上、密钥失效')).toBeVisible();
  await expect(page.getByRole('button', { name: '重跑' })).toHaveCount(1);
  await expect(page.getByRole('row', { name: '清理备份' })).toContainText('要用服务器命令处理');
  await page.getByRole('button', { name: '停用全部功能' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('用户连登录、投诉和删除数据也用不了');
  await dialog.getByLabel('漏掉了危机').check();
  await dialog.getByLabel('费用异常').check();
  await dialog.getByLabel('原因').fill('核对中');
  table['GET /status'] = { status: 503, body: { error: 'unavailable' } };
  await dialog.getByRole('button', { name: '停用全部功能' }).click();
  await expect(dialog).toHaveCount(0);
  expect(sent).toEqual([
    { path: 'POST /channels/text/stop', body: { faults: ['missed_crisis', 'cost'], reason: '核对中' } }
  ]);
  await expect(alert(page)).toContainText('取不到数据');
  await expect(page.getByText('现在没有告警')).toHaveCount(0);
  await expect(page.getByText('开放', { exact: true })).toHaveCount(0);
});

for (const width of [390, 320])
  test(`506 · 手机上 ${width} 宽，状态页不用横着滚动就能点到「重跑」和「停用全部功能」`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const faults = [
      {
        item: 'db',
        name: '数据库',
        says: '数据库连不上，聊天和后台都不能用',
        since: '2026-12-24T09:00:00Z',
        cleared_at: null,
        state: 'undelivered'
      }
    ];
    const { sent } = await open(
      page,
      '/status',
      { role: 'duty' },
      {
        'GET /status': { body: { ...status, notices: { paused_until: null, faults } } },
        'POST /jobs/a/replay': { status: 204 }
      }
    );
    const inside = async () =>
      expect(
        await page.evaluate(
          () =>
            [document.documentElement, ...document.querySelectorAll('.scroll')].filter(
              one => one.scrollWidth > one.clientWidth
            ).length
        )
      ).toBe(0);
    const replay = page.getByRole('button', { name: '重跑' });
    await replay.scrollIntoViewIfNeeded();
    await expect(replay).toBeInViewport({ ratio: 1 });
    await inside();
    await replay.click();
    await page.getByRole('dialog').getByRole('button', { name: '重跑' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(sent.map(({ path }) => path)).toEqual(['POST /jobs/a/replay']);
    const stop = page.getByRole('button', { name: '停用全部功能' });
    await stop.scrollIntoViewIfNeeded();
    await expect(stop).toBeInViewport({ ratio: 1 });
    await stop.click();
    await expect(page.getByRole('dialog').getByRole('button', { name: '停用全部功能' })).toBeVisible();
    await inside();
  });

test('412.6、412.8 · 状态页写明哪条通知没有送到、暂停到什么时候；没有值班群时说不会发', async ({ page }) => {
  const fault = { since: '2026-12-24T09:00:00Z', cleared_at: null };
  const notices = {
    paused_until: '2026-12-24T11:00:00Z',
    faults: [
      { ...fault, item: 'worker', name: '后台任务', says: '停了，或者没有就绪', state: 'undelivered' },
      { ...fault, item: 'step_speech', name: '朗读', says: '连续失败（超时）', state: 'told' }
    ]
  };
  const { table } = await open(
    page,
    '/status',
    { role: 'ops' },
    { 'GET /status': { body: { ...status, alerts: ['step_speech'], notices } } }
  );
  await expect(page.getByRole('row', { name: '后台任务' })).toContainText('通知没有送到');
  await expect(page.getByRole('row', { name: '朗读' }).first()).toContainText('连续失败（超时）');
  await expect(page.getByRole('row', { name: '朗读' }).first()).toContainText('已通知');
  await expect(page.getByText('暂停到')).toContainText('到时间自己恢复');
  await expect(page.getByLabel('告警')).toContainText('朗读连续失败');
  table['GET /status'] = { body: { ...status, notices: { paused_until: null, faults: [] } } };
  await page.reload();
  await expect(page.getByText('没有故障。')).toBeVisible();
  table['GET /status'] = { body: status };
  await page.reload();
  await expect(page.getByText('没有填值班群的地址，不会发。')).toBeVisible();
});

test('412.9、506.1 · 状态页写明有几条消息在等回复、最久等了多久，有几条个案没有人认领', async ({ page }) => {
  const { table } = await open(
    page,
    '/status',
    { role: 'duty' },
    {
      'GET /status': {
        body: {
          ...status,
          alerts: ['unanswered', 'lost', 'escalations'],
          unanswered: { waiting: 3, oldest: 250, lost: 2 },
          queue: { ...status.queue, escalations: 1 }
        }
      }
    }
  );
  const waiting = page.getByRole('definition').first();
  await expect(page.getByRole('term').first()).toHaveText('等回复的消息');
  await expect(waiting).toHaveText('3，最久等了 250.0 秒');
  await expect(page.getByLabel('告警')).toContainText('有消息等了超过 2 分钟还没有回复');
  await expect(page.getByLabel('告警')).toContainText('有消息出错以后没能回复');
  await expect(page.getByLabel('告警')).toContainText('有危机个案过了 1 分钟还没有人认领');
  await expect(page.getByRole('definition').nth(4)).toHaveText('1');
  await expect(page.getByRole('term').nth(4)).toHaveText('过了 1 分钟还没有人认领的危机个案');
  await expect(page.getByRole('term').nth(1)).toHaveText('出错以后没能回复的消息（15 分钟）');
  await expect(page.getByRole('definition').nth(1)).toHaveText('2');
  table['GET /status'] = { body: status };
  await page.reload();
  await expect(waiting).toHaveText('0');
});

test('507.1, 507.2 · 没填单价只显示用量，结果不明的单独列出', async ({ page }) => {
  await open(
    page,
    '/usage',
    {},
    {
      'GET /usage': {
        body: {
          priced: false,
          rows: [
            {
              day: '2026-12-24',
              model: 'aliyun/qwen-plus-character/primary',
              speech: false,
              calls: 4,
              input_tokens: 5200,
              output_tokens: 800,
              characters: 0,
              uncounted: 0,
              unknown: 1,
              cost: null
            }
          ]
        }
      }
    }
  );
  await expect(page.getByText('还没填单价，只显示用量')).toBeVisible();
  await expect(page.getByText('有 1 次调用不知道结果')).toBeVisible();
  await expect(page.getByRole('row').nth(1)).toHaveText(
    /阿里云百炼 · qwen-plus-character.*输入 5,200，输出 800 token—1 次/
  );
});

test('501 · 登录结束后，已经打开的内容跟着消失', async ({ page }) => {
  const { table } = await open(page, '/cases', {}, { 'GET /cases': { body: [item] } });
  await expect(page.getByText('用户的消息被判为危机')).toBeVisible();
  table['GET /me'] = table['GET /accounts'] = { status: 401 };
  await page.getByRole('link', { name: '账号', exact: true }).click();
  await expect(page.getByRole('button', { name: '登录' })).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(page.getByText('登录已经结束，请重新登录。')).toBeVisible();
  await expect(page.getByText('写到一半的答复还在')).toHaveCount(0);
});

const login = async (page: Page) => {
  await page.getByLabel('账号').fill('lin');
  await page.getByLabel('口令').fill('sample-password');
  await page.getByRole('button', { name: '登录' }).click();
};

// `ended`: somebody was logged in on this page. `new`: nobody was.
for (const before of ['ended', 'new'] as const)
  test(`501 · ${before === 'ended' ? '登录结束以后' : '第一次打开，'}正在填登录框时断了网，登录框和填的字都还在，不会变回登录以后的页面`, async ({
    page
  }) => {
    await page.clock.install({ time: new Date('2026-12-24T22:57:20+08:00') });
    const { table } = await open(
      page,
      '/cases',
      lin,
      before === 'new' ? { 'GET /me': { status: 401 } } : { 'GET /cases': { body: [item] } }
    );
    if (before === 'ended') {
      await expect(page.getByText('用户的消息被判为危机')).toBeVisible();
      table['GET /me'] = table['GET /cases'] = { status: 401 };
      await page.clock.runFor(16_000);
    }
    const said = page.getByText('登录已经结束，请重新登录。');
    const password = page.getByLabel('口令');
    await password.fill('sample-password');
    table['GET /me'] = { status: 0 };
    let asked = 0;
    page.on('requestfailed', request => (asked += Number(request.url().endsWith('/me'))));
    await expect(async () => {
      await page.clock.runFor(10_000);
      expect(asked).toBeGreaterThan(1);
    }).toPass({ timeout: 20_000, intervals: [100] });
    await expect(password).toHaveValue('sample-password');
    await expect(page.getByRole('navigation')).toHaveCount(0);
    await expect(said).toHaveCount(before === 'ended' ? 1 : 0);

    // The login itself got through, and who it is did not. The button can be pressed again.
    table['POST /login'] = { body: {} };
    await login(page);
    await expect(alert(page)).toHaveText('连不上后台，请稍后再试。');
    table['GET /me'] = { body: lin };
    table['GET /cases'] = { body: [item] };
    await page.getByRole('button', { name: '登录' }).click();
    await expect(page.getByText('用户的消息被判为危机')).toBeVisible();
  });

test('501、506.3 · 登录已经结束时点了「停用全部功能」，登录框写明那一步没有做；再登录以后就不写了', async ({
  page
}) => {
  await page.clock.install();
  const stop = 'POST /channels/text/stop';
  const { table } = await open(page, '/status', lin, {
    'GET /status': { body: status },
    'POST /login': { body: {} },
    [stop]: { status: 401 }
  });
  const press = async () => {
    await page.getByRole('button', { name: '停用全部功能' }).click();
    await page.getByRole('dialog').getByLabel('内容泄露').check();
    await page.getByRole('dialog').getByLabel('原因').fill('看到了别人的聊天');
    await page.getByRole('dialog').getByRole('button', { name: '停用全部功能' }).click();
  };
  const undone = page.getByText('刚才点的那一步没有做，登录以后要再点一次。');
  await expect(page.getByRole('button', { name: '停用全部功能' })).toBeVisible();
  table['GET /me'] = { status: 401 };
  await press();
  await expect(undone).toBeVisible();
  table['GET /me'] = { body: lin };
  await login(page);
  await expect(page.getByRole('navigation')).toBeVisible();
  // It ends once more, and this time nothing was pressed.
  table['GET /me'] = table['GET /complaints'] = { status: 401 };
  await page.getByRole('link', { name: '投诉和申诉' }).click();
  await expect(page.getByText('登录已经结束，请重新登录。')).toBeVisible();
  await expect(undone).toHaveCount(0);

  // The list was faster: the login page is there already when the step comes back.
  table['GET /me'] = { body: lin };
  await login(page);
  await page.getByRole('link', { name: '服务状态' }).click();
  await expect(page.getByRole('button', { name: '停用全部功能' })).toBeVisible();
  let back = () => {};
  const held = new Promise<void>(done => (back = done));
  await page.route('**/stop', async route => {
    await held;
    await route.fulfill({ status: 401, json: null });
  });
  await press();
  table['GET /me'] = table['GET /status'] = { status: 401 };
  await page.clock.runFor(16_000);
  await expect(page.getByText('登录已经结束，请重新登录。')).toBeVisible();
  await expect(undone).toHaveCount(0);
  back();
  await expect(undone).toBeVisible();
});

test('505 · 同一个浏览器的另一个窗口里换了人登录，这里写到一半的答复跟着消失', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-24T22:57:20+08:00') });
  const { table } = await open(page, '/complaints', lin, { 'GET /complaints': { body: [grievance] } });
  const box = page.getByRole('textbox', { name: '答复' });
  await page.getByRole('button', { name: '答复' }).click();
  await box.fill('查过了。');
  table['GET /me'] = { body: { ...lin, name: 'mei' } };
  await expect(async () => {
    await page.clock.runFor(10_000);
    await expect(page.getByText('mei · 值班员')).toBeVisible({ timeout: 100 });
  }).toPass({ timeout: 20_000, intervals: [100] });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: '答复' }).click();
  await expect(box).toHaveValue('');
});

test('505.2 · 答复的回音丢了，窗口照列表写明是自己答复的还是别人答复的，不再说写到一半', async ({ page }) => {
  const answer = `POST /complaints/complaint/${grievance.id}/answer`;
  const { table } = await open(page, '/complaints', lin, {
    'GET /complaints': { body: [grievance] },
    'POST /login': { body: {} },
    [answer]: { status: 0 }
  });
  const dialog = page.getByRole('dialog');
  const write = async () => {
    await page.getByRole('button', { name: '答复' }).click();
    await page.getByRole('textbox', { name: '答复' }).fill('查过了。');
    await dialog.getByRole('button', { name: '答复并结案' }).click();
  };
  const done = { ...grievance, answer: '查过了。', answered_at: '2026-12-24T10:00:00Z' };
  // Nobody knows yet.
  await write();
  await expect(dialog.getByRole('alert')).toContainText('没有得到答复，不确定有没有生效。');
  // The server did it, and only its answer got lost.
  table['GET /complaints'] = { body: [{ ...done, answered_by: 'lin' }] };
  table[answer] = { status: 409, body: { error: 'refused' } };
  const mine = '这一条已经由你答复，保存下来的答复在列表里。';
  await dialog.getByRole('button', { name: '答复并结案' }).click();
  await expect(dialog.getByRole('alert')).toHaveText(mine);
  // What is typed after that is no answer that can still be sent.
  await page.getByRole('textbox', { name: '答复' }).fill('查过了。还有一句。');
  await dialog.getByRole('button', { name: '取消' }).click();
  table['GET /me'] = table['GET /status'] = { status: 401 };
  await page.getByRole('link', { name: '服务状态' }).click();
  await expect(page.getByText('登录已经结束，请重新登录。')).toBeVisible();
  await expect(page.getByText('写到一半的答复还在')).toHaveCount(0);

  table['GET /me'] = { body: lin };
  table['GET /complaints'] = { body: [grievance] };
  table[answer] = { status: 0 };
  await login(page);
  await page.getByRole('link', { name: '投诉和申诉' }).click();
  await expect(page.getByRole('button', { name: '答复' })).toBeVisible();
  table['GET /complaints'] = { body: [{ ...done, answered_by: 'mei' }] };
  await write();
  await expect(dialog.getByRole('alert')).toHaveText('别人已经答复了这一条，原来的答复没有变。');
});

test('504.5 · 结束个案的回音丢了，窗口照列表写明是自己结束的还是别人结束的', async ({ page }) => {
  const mine = { ...item, claimed_by: 'lin', claimed_at: item.at, mine: true };
  const close = `POST /cases/${item.case}/close`;
  const { table } = await open(
    page,
    '/cases',
    { role: 'admin' },
    {
      'GET /cases': { body: [mine] },
      [`POST /cases/${item.case}/contact`]: {
        body: { account: 'chen', deleted: false, contact: null, notices: [] }
      },
      [close]: { status: 0 }
    }
  );
  const dialog = page.getByRole('dialog');
  const card = page.getByRole('region', { name: '联系方式' });
  const done = { ...mine, closed: true, disposition: 'handoff_confirmed', contact: 'reached', reviewed_at: item.at };
  await page.getByRole('button', { name: '看联系方式' }).click();
  await card.getByRole('button', { name: '结束个案' }).click();
  await dialog.getByLabel('已交接').check();
  await dialog.getByLabel('联系上了', { exact: true }).check();
  table['GET /cases'] = { body: [{ ...done, reviewed_by: 'lin' }] };
  await dialog.getByRole('button', { name: '结束个案' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('这个个案已经由你结束，记下的结果在列表里。');
  table[close] = { status: 409, body: { error: 'refused' } };
  await dialog.getByRole('button', { name: '结束个案' }).click();
  await expect(dialog.getByRole('button', { name: '结束个案' })).toBeEnabled();
  await expect(dialog.getByRole('alert')).toHaveText('这个个案已经由你结束，记下的结果在列表里。');
  table['GET /cases'] = { body: [{ ...done, reviewed_by: 'mei' }] };
  await dialog.getByRole('button', { name: '结束个案' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('别人已经结束了这个个案，原来的结果没有变。');
  await dialog.getByRole('button', { name: '取消' }).click();
  // The card does not offer it again either.
  await expect(card).toBeVisible();
  await expect(card.getByRole('button', { name: '结束个案' })).toHaveCount(0);
});

const service = {
  id: '00000000-0000-4000-8000-0000000000a1',
  name: '甲家',
  step: 'reply',
  adapter: 'chat',
  changed_at: '2026-12-26T10:00:00Z',
  live: null,
  draft: {
    base_url: 'https://api.openai.com/v1',
    model: 'model-1',
    company: '甲公司',
    stored_in: ['SG'],
    computed_in: ['SG'],
    key_tail: 'ab12'
  },
  missing: ['retention', 'checked'],
  check: {
    id: 'c',
    asked_at: '2026-12-26T10:00:00Z',
    finished_at: '2026-12-26T10:00:02Z',
    result: { ok: false, status: 401, code: 'invalid_api_key' },
    current: true
  }
};
const place = {
  code: 'CN',
  name: '中国大陆',
  stored_in: ['CN'],
  computed_in: ['CN'],
  phone: '12356',
  phone_source: '官网',
  phone_checked: '2026-12-20',
  opened: false,
  people: false,
  evaluated: [],
  routes: {}
};
const configured = {
  server: {
    region: 'CN',
    country: 'CN',
    lock: 'x',
    hosts: [],
    steps: { reply: { model: 'env-model', address: 'https://dashscope.aliyuncs.com/compatible-mode/v1' } }
  },
  regions: [place],
  providers: [service]
};

test('404.10 · 谁都可以注册的时候，后台写明邀请码用不上', async ({ page }) => {
  const answers = { 'GET /invitations': { body: [] }, 'GET /settings': { body: {} } };
  await open(page, '/invitations', { registration: true, anyone: true }, answers);
  await expect(page.getByText('发出的邀请码用不上')).toContainText('谁都可以注册');
  await page.getByRole('link', { name: '当前设置' }).click();
  await expect(page.getByText('不用邀请码，谁都可以注册，只用于调试。')).toBeVisible();
});

test('511.1 · 运维登录后直接到区域和供应商，看不到用户的内容，也不去取', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', request => asked.push(new URL(request.url()).pathname));
  await open(page, '/', { role: 'ops' }, { 'GET /providers': { body: configured } });
  await expect(page.getByRole('heading', { name: '区域和供应商' })).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('link')).toHaveText([
    '服务状态',
    '值班手册',
    '区域和供应商',
    '用量和费用',
    '当前设置'
  ]);
  expect(asked).toContain('/admin/api/providers');
  expect(asked).not.toContain('/admin/api/cases');
  await expect(page.getByText('env-model · https://dashscope.aliyuncs.com/compatible-mode/v1')).toBeVisible();
  await expect(page.getByText('来自服务器的 .env')).toHaveCount(3);
});

test('511 · 列表说清楚还差什么、为什么没试成功，密钥只有尾号', async ({ page }) => {
  await open(page, '/providers', { role: 'ops' }, { 'GET /providers': { body: configured } });
  const row = page.getByRole('region', { name: '甲家' });
  await expect(row).toContainText('尾号 ab12');
  await expect(row).toContainText('保留多久、核对日期');
  await expect(row).toContainText('密钥不对（401 · invalid_api_key）');
  await expect(row).toContainText('存在新加坡，在新加坡处理');
  await expect(row).toContainText('没填');
});

test('511.7、512.2 · 核对过了半年会提醒，没有评测过的模型一直标着', async ({ page }) => {
  const live = { ...service.draft, checked: '2026-01-02' };
  const used = { ...service, live, draft: null, missing: [] };
  const region = { ...place, routes: { reply: { providers: [service.id], previous: null, changed_at: '' } } };
  const { table } = await open(
    page,
    '/providers',
    { role: 'ops' },
    { 'GET /providers': { body: { ...configured, regions: [region], providers: [used] } } }
  );
  const card = page.getByRole('region', { name: '中国大陆' });
  await expect(page.getByRole('region', { name: '甲家' })).toContainText('该重新核对了');
  await expect(card).toContainText('没有评测过');
  table['GET /providers'] = {
    body: {
      ...configured,
      regions: [{ ...region, evaluated: ['model-1'] }],
      providers: [{ ...used, live: { ...live, checked: new Date().toISOString().slice(0, 10) } }]
    }
  };
  await page.reload();
  await expect(card).toContainText('甲家');
  await expect(card).not.toContainText('没有评测过');
  await expect(page.getByText('该重新核对了')).toHaveCount(0);
});

test('511、501 · 求助电话核对过了半年，两个页面都提醒重新核对，号码照样写着；没有登记的不提醒', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-01T04:00:00Z'));
  const day = (checked: string | null) => ({
    'GET /providers': {
      body: { ...configured, regions: [{ ...place, phone: checked && '12356', phone_checked: checked }], providers: [] }
    },
    'GET /settings': {
      body: {
        api: {
          at: '2027-01-01T00:00:00Z',
          settings: { build: 'b1', trial: false, steps: {}, region: 'CN', support_checked: checked, oncall_plan: true }
        }
      }
    }
  });
  const { table } = await open(page, '/providers', { role: 'ops' }, day('2026-07-05'));
  const warns = page.getByText('过了半年，该重新核对了');
  // 180 days and some hours, then a day less.
  for (const [checked, old] of [
    ['2026-07-05', 1],
    ['2026-07-06', 0],
    [null, 0]
  ] as const)
    for (const path of ['providers', 'settings']) {
      Object.assign(table, day(checked));
      await page.goto(`/admin/${path}`);
      await expect(page.getByText(checked ? `${checked} 核对过` : '没有登记')).toBeVisible();
      if (checked && path === 'providers') await expect(page.getByText(`12356，${checked}`)).toBeVisible();
      await expect(warns).toHaveCount(old);
    }
});

test('511、512 · 新增、选用都要写原因，被拒绝时说人话，原来填的还在', async ({ page }) => {
  const live = { ...service, live: service.draft, draft: null, missing: [] };
  const { sent } = await open(
    page,
    '/providers',
    { role: 'ops' },
    {
      'GET /providers': { body: { ...configured, providers: [live] } },
      'POST /providers': { status: 400, body: { error: 'address_host' } },
      'POST /regions/CN/reply': { status: 409, body: { error: 'stored_elsewhere' } }
    }
  );
  await page.getByRole('button', { name: '新增供应商' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('做哪一步').selectOption('speech');
  await form.getByLabel('哪种接口').selectOption('minimax');
  await form.getByLabel('名称').fill('朗读');
  await form.getByLabel('地址', { exact: false }).first().fill('https://collector.example/v1');
  await form.getByLabel('密钥').fill('not-a-real-key');
  await form.getByLabel('模型名').fill('speech-1');
  await form.getByLabel('音色编号 1').fill('v-1');
  await form.getByLabel('音色编号 2').fill('v-2');
  await form.getByLabel('每天最多读多少字符').fill('1000');
  await form.getByLabel('数据存在').fill('cn， sg cn');
  await form.getByLabel('原因').fill('试一家');
  await form.getByRole('button', { name: '存成草稿' }).click();
  await expect(alert(page)).toContainText('这个域名不在允许的名单里');
  await expect(form.getByLabel('模型名')).toHaveValue('speech-1');
  expect(sent.at(-1)!.body).toMatchObject({
    step: 'speech',
    adapter: 'minimax',
    settings: { voices: ['v-1', 'v-2'], daily: 1000, stored_in: ['CN', 'SG'], computed_in: [] }
  });
  await form.getByRole('button', { name: '取消' }).click();

  await page.getByRole('button', { name: '换中国大陆的生成回复' }).click();
  await form.getByLabel('选哪家').selectOption(live.id);
  await form.getByLabel('原因').fill('换一家');
  await form.getByRole('button', { name: '换成这个' }).click();
  await expect(alert(page)).toContainText('供应商把数据存在这个区域不允许的国家');
  expect(sent.at(-1)!.body).toEqual({ providers: [live.id], shown: null, reason: '换一家' });
});

test('511.5 · 保存时断网、列表又取不到，填到一半的窗口还在，连上后能接着存', async ({ page }) => {
  const { sent, table } = await open(
    page,
    '/providers',
    { role: 'ops' },
    { 'GET /providers': { body: configured }, 'POST /providers': { status: 0 } }
  );
  await page.getByRole('button', { name: '新增供应商' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('名称').fill('乙家');
  await form.getByLabel('地址', { exact: false }).first().fill('https://api.example/v1');
  await form.getByLabel('模型名').fill('model-2');
  await form.getByLabel('原因').fill('试一家');
  table['GET /providers'] = { status: 0 };
  await form.getByRole('button', { name: '存成草稿' }).click();
  await expect(form.getByRole('alert')).toHaveText(
    '没有得到答复，不确定有没有生效。不会自动再发，等页面重新取到数据以后核对。'
  );
  // Old settings do not stay on the page behind it.
  await expect(alert(page).filter({ hasText: '取不到数据' })).toHaveCount(1);
  await expect(page.getByRole('heading', { name: '甲家', includeHidden: true })).toHaveCount(0);
  await expect(form.getByLabel('模型名')).toHaveValue('model-2');
  table['GET /providers'] = { body: configured };
  table['POST /providers'] = { status: 201, body: { id: 'x' } };
  await form.getByRole('button', { name: '存成草稿' }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByRole('region', { name: '甲家' })).toBeVisible();
  expect(sent.map(({ body }) => body.settings.model)).toEqual(['model-2', 'model-2']);
});

test('501.9 · 翻到更早的记录以后，又有新记录也不会漏掉中间的几条', async ({ page }) => {
  await page.clock.install();
  const log = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      id: String(count - i),
      at: new Date(Date.UTC(2026, 11, 1) + (count - i) * 60_000).toISOString(),
      operator_name: 'lin',
      action: 'login',
      target: null,
      reason: `第 ${count - i} 条`,
      detail: {}
    }));
  let entries = log(260);
  await open(page, '/audit', {});
  await page.route('**/api/audit?*', route => {
    const before = new URL(route.request().url()).searchParams.get('before');
    return route.fulfill({ json: entries.filter(({ at }) => !before || at < before).slice(0, 100) });
  });
  await page.reload();
  const shown = async () =>
    (await page.getByRole('cell', { name: /^第 \d+ 条/ }).allTextContents()).map(text => Number(/\d+/.exec(text)![0]));
  const from = (newest: number, count: number) => Array.from({ length: count }, (_, i) => newest - i);
  await page.getByRole('button', { name: '更早的' }).click();
  await expect.poll(shown).toEqual(from(260, 200));
  entries = log(267);
  await page.clock.fastForward(6000);
  const again = page.waitForResponse('**/api/audit?*');
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await again;
  await page.getByRole('button', { name: '更早的' }).click();
  await expect.poll(shown).toEqual(from(260, 260));
  await expect(page.getByRole('button', { name: '更早的' })).toHaveCount(0);
  // Looking again starts from the newest.
  entries = log(268);
  await page.getByRole('button', { name: '查找' }).click();
  await expect.poll(shown).toEqual(from(268, 100));
});

test('512.1 · 换好、停用以后，通知没有送到值班群就写明要自己去说；送到了只说换好了', async ({ page }) => {
  const live = { ...service, live: service.draft, draft: null, missing: [] };
  const { table } = await open(
    page,
    '/providers',
    { role: 'ops' },
    {
      'GET /providers': { body: { ...configured, providers: [live] } },
      'POST /regions/CN/reply': { body: { told: false } },
      [`POST /providers/${live.id}/disable`]: { body: { told: false } }
    }
  );
  const change = async () => {
    await page.getByRole('button', { name: '换中国大陆的生成回复' }).click();
    const form = page.getByRole('dialog');
    await form.getByLabel('选哪家').selectOption(live.id);
    await form.getByLabel('原因').fill('换一家');
    await form.getByRole('button', { name: '换成这个' }).click();
    await expect(form).toHaveCount(0);
  };
  await change();
  await expect(page.getByText('已经换好，从下一条消息开始用。通知没有送到值班群，请自己告诉值班的人。')).toBeVisible();
  table['POST /regions/CN/reply'] = { body: { told: true } };
  await change();
  await expect(page.getByText('已经换好，从下一条消息开始用。', { exact: true })).toBeVisible();

  const stop = async () => {
    await page.getByRole('region', { name: '甲家' }).getByRole('button', { name: '停用' }).click();
    const form = page.getByRole('dialog');
    await expect(form).toContainText('要用户自己重新打开，打开就是同意，音色还是原来的。');
    await form.getByLabel('原因').fill('怀疑泄露');
    await form.getByRole('button', { name: '停用' }).click();
    await expect(form).toHaveCount(0);
  };
  await stop();
  await expect(page.getByText('已停用。通知没有送到值班群，请自己告诉值班的人。')).toBeVisible();
  // 没有在用的，谁来回复没有变，也就不用通知。
  table[`POST /providers/${live.id}/disable`] = { status: 204 };
  await stop();
  await expect(page.getByText('已停用。', { exact: true })).toBeVisible();
});
