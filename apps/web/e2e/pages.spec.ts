import { expect, test } from '@playwright/test';

test('Pages 深链接、静态内容、复制报告和重试', async ({ page, context, baseURL }) => {
  const problems = [];
  page.on('console', msg => {
    if (msg.type() === 'error') problems.push(msg.text());
  });
  page.on('pageerror', e => problems.push(e.message));
  page.on('request', req => {
    const url = new URL(req.url());
    if (url.origin !== baseURL || url.pathname.startsWith('/api')) problems.push(url.pathname);
  });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/cloudflare/verify');
  await expect(page.getByRole('status')).toHaveText('全部检测通过');
  await expect(page.getByText('通过', { exact: true })).toHaveCount(4);
  await page.getByText('响应头配置').click();
  await expect(page.getByText(/X-Momo-Preview: static/)).toBeVisible();
  await page.getByRole('button', { name: '复制报告' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('GET /cloudflare/verify · 通过');
  expect(problems).toEqual([]);
  await page.route('**/probe.json', route =>
    route.request().method() === 'GET' ? route.fulfill({ status: 503 }) : route.continue()
  );
  await page.getByRole('button', { name: '重新检测' }).click();
  await expect(page.getByRole('status')).toHaveText('1 项未通过');
  await page.getByText('静态资源', { exact: true }).click();
  await expect(page.getByText('HTTP 503')).toBeVisible();
  await page.unroute('**/probe.json');
  await page.getByRole('button', { name: '重新检测' }).click();
  await expect(page.getByRole('status')).toHaveText('全部检测通过');
});

test('窄屏下图标、名称、结果对齐，切换主题不影响检测', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('status')).toHaveText('全部检测通过');
  await page.getByRole('button', { name: '切换深色模式' }).click();
  await expect(page.getByRole('button', { name: '切换浅色模式' })).toBeVisible();
  for (const width of [320, 390, 580, 768]) {
    await page.setViewportSize({ width, height: 850 });
    const [icon, name, status] = await Promise.all(
      ['.icon', '.name', '.outcome'].map(target => page.locator(target).first().boundingBox())
    );
    expect(icon.x + icon.width).toBeLessThan(name.x);
    expect(name.x + name.width).toBeLessThan(status.x);
    expect(await page.locator('html').evaluate(element => element.scrollWidth)).toBe(width);
  }
});

test('本地评审入口打开独立标注页并保持同源本地处理', async ({ page }) => {
  await page.goto('/local/review');
  await expect(page.getByRole('link', { name: '独立标注', exact: true })).toBeVisible();
  await page.getByRole('link', { name: '打开独立标注工具' }).click();
  await expect(page.getByText('理解层评审 · 仅在本机处理')).toBeVisible();
  await expect(page.getByRole('button', { name: '选择题卡或进度文件' })).toBeVisible();
  await page.getByRole('button', { name: '加载旧题 A（755 道）' }).click();
  await expect(page.getByText('评审 A · 已确认 0 / 755')).toBeVisible();
});
