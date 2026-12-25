import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// The page alone (MOMO-US-501 to 507). What the database and the API allow is tested in apps/admin-api.
type Answer = { status?: number; body?: unknown };
async function open(page: Page, path: string, me: object, answers: Record<string, Answer> = {}) {
  const sent: { path: string; body: any }[] = [];
  const table: Record<string, Answer> = {
    'GET /me': { body: { name: 'lin', role: 'admin', debug: false, registration: false, ...me } },
    'GET /cases': { body: [] },
    ...answers
  };
  await page.route('**/api/**', route => {
    const request = route.request();
    const url = new URL(request.url());
    const name = `${request.method()} ${url.pathname.slice(4)}`;
    if (request.method() !== 'GET') sent.push({ path: name, body: request.postDataJSON() });
    const { status = 200, body } = table[name] ?? { status: 404, body: { error: 'refused' } };
    return route.fulfill({ status, json: body ?? null });
  });
  await page.goto(path);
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
  reviewed_at: null,
  reviewed_by: null
};
const status = {
  at: '2026-12-24T10:00:00Z',
  alerts: ['screen_errors'],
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
  incidents: []
};

test('501.1 · 没登录时只有登录框，没有注册入口', async ({ page }) => {
  const { table } = await open(page, '/audit', {}, { 'GET /me': { status: 401 }, 'POST /login': { status: 401 } });
  await page.getByLabel('账号').fill('lin');
  await page.getByLabel('口令').fill('not-the-password');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(alert(page)).toHaveText('账号或口令不对。');
  await expect(page.getByRole('link')).toHaveCount(0);
  table['POST /login'] = { status: 429 };
  await page.getByRole('button', { name: '登录' }).click();
  await expect(alert(page)).toContainText('15 分钟后再试');
});

test('501.4, 503.5 · 值班员看不到管理员的页面，调试开关关着时谁都没有查看聊天', async ({ page }) => {
  await open(page, '/audit', { role: 'duty' });
  await expect(page.getByText('没有这一页')).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('link')).toHaveText(['危机个案', '投诉和申诉', '服务状态']);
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

test('501 · 按上线时的安全头打开，弹出框和提示都正常', async ({ page }) => {
  const site = readFileSync(new URL('../../../deploy/server/console-on.caddy', import.meta.url), 'utf8');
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
});
