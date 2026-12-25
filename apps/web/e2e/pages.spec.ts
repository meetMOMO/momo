import { expect, test, type Page } from '@playwright/test';

async function expectAiAnswers(page: Page, count: number) {
  const issues = await page.evaluate(total => {
    const missing = [],
      prefilled = [];
    for (let i = 0; i < total; i++) {
      const answer = document.querySelector('#ai-answer').textContent;
      if (!answer || answer === '暂无答案') missing.push(i + 1);
      if (document.querySelector('#expected-answer').textContent !== '待填写') prefilled.push(i + 1);
      document.querySelector<HTMLButtonElement>('#next').click();
    }
    return { missing, prefilled };
  }, count);
  expect(issues).toEqual({ missing: [], prefilled: [] });
  await expect(page.locator('#number')).toHaveValue(String(count));
}

test('Pages 深链接、静态内容、复制报告和重试', async ({ page, context, baseURL, browserName }) => {
  const problems = [];
  page.on('console', msg => {
    if (msg.type() === 'error') problems.push(msg.text());
  });
  page.on('pageerror', e => problems.push(e.message));
  page.on('request', req => {
    const url = new URL(req.url());
    if (url.origin !== baseURL || url.pathname.startsWith('/api')) problems.push(url.pathname);
  });
  // Playwright can only hand the clipboard to a page in Chromium.
  const readable = browserName === 'chromium';
  if (readable) await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/cloudflare/verify');
  await expect(page.getByRole('status')).toHaveText('全部检测通过');
  await expect(page.getByText('通过', { exact: true })).toHaveCount(4);
  await page.getByText('响应头配置').click();
  await expect(page.getByText(/X-Momo-Preview: static/)).toBeVisible();
  await page.getByRole('button', { name: '复制报告' }).click();
  if (readable)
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

test('没有聊天的正式构建在聊天地址显示检测页，不留空白', async ({ page }) => {
  for (const path of ['/local', '/chat/any', '/missing']) {
    await page.goto(path);
    await expect(page.getByRole('status')).toHaveText('全部检测通过');
    await expect(page.getByRole('banner')).toBeVisible();
  }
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

test('本地评审入口打开独立标注页并保持同源本地处理', async ({ page, baseURL }) => {
  const external = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin !== baseURL || url.pathname.startsWith('/api')) external.push(request.url());
  });
  await page.goto('/local/review');
  await page.waitForURL(/\/review\/labels(?:\.html)?$/);
  await expect(page.locator('#status')).toContainText('评审 A · 已确认 0 / 570');
  await expect(page.getByRole('button', { name: '导入题卡或进度文件' })).toBeVisible();
  await expect(page.getByText('AI 当前答案', { exact: true })).toBeVisible();
  await expect(page.locator('#ai-answer')).toHaveText(/^(?!暂无答案$).+/);
  await expect(page.locator('#ai-source')).toContainText('题卡随附的当前结果');
  await expect(page.locator('#expected-answer')).toHaveText('待填写');
  await expectAiAnswers(page, 570);
  expect(external).toEqual([]);
});

test('导入旧版 B 题卡后全部 755 道题显示同批 AI 答案', async ({ page }) => {
  const response = await page.request.get('/review/cards/legacy-b.json');
  expect(response.ok()).toBe(true);
  const { aiAnswers, aiModel, ...older } = await response.json();
  expect(older.reviewer).toBe('B');
  expect(Object.keys(aiAnswers)).toHaveLength(755);
  await page.goto('/review/labels.html');
  await expect(page.locator('#status')).toContainText('评审 A · 已确认 0 / 570');
  const fileChooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '导入题卡或进度文件' }).click();
  await (
    await fileChooser
  ).setFiles({ name: 'B.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(older)) });
  await expect(page.locator('#status')).toContainText('评审 B · 已确认 0 / 755');
  await expect(page.locator('#ai-source')).toContainText(aiModel);
  await expectAiAnswers(page, 755);
});

test('旧进度文件在同批内补齐 AI 答案，人工标注仍可继续', async ({ page }) => {
  const first = '1'.repeat(16),
    second = '2'.repeat(16);
  const card = {
    reviewer: 'A',
    batch: 'a'.repeat(64),
    questions: [
      { id: first, task: 'intent', input: '今天出了太阳。' },
      { id: second, task: 'sequence', messages: [{ input: '我每天早起。', conversation: 1, hours: 0 }] }
    ],
    answers: { [first]: null, [second]: null },
    aiModel: 'fixture-model',
    aiAnswers: { [first]: 'vent', [second]: ['routine'] }
  };
  await page.route('**/review/cards/v05-a.json', route => route.fulfill({ json: card }));
  await page.goto('/review/labels.html');
  await expect(page.locator('#status')).toContainText('评审 A · 已确认 0 / 2');
  const older = {
    reviewer: card.reviewer,
    batch: card.batch,
    questions: card.questions,
    answers: { ...card.answers, [first]: 'share' }
  };
  const fileChooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '导入题卡或进度文件' }).click();
  await (
    await fileChooser
  ).setFiles({
    name: 'A.progress.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(older))
  });
  await expect(page.locator('#status')).toContainText('评审 A · 已确认 1 / 2');
  await expect(page.locator('#ai-answer')).toHaveText('日常作息');
  await expect(page.locator('#number')).toHaveValue('2');
  await expect(page.locator('#expected-answer')).toHaveText('待填写');
  await page.locator('#prev').click();
  await expect(page.locator('#expected-answer')).toHaveText('日常分享');
  await expect(page.locator('#ai-answer')).toHaveText('倾诉');
  await page.reload();
  await expect(page.locator('#status')).toContainText('评审 A · 已确认 1 / 2');
  await expect(page.locator('#number')).toHaveValue('2');
  await expect(page.locator('#ai-answer')).toHaveText('日常作息');
});
