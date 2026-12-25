import { test, expect } from '@playwright/test';

// These scenarios assert the Chinese UI. Keep locale and dates deterministic.
test.use({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });

test('102,103 · cross-window memory, export revocation and deletion', async ({ page, context }) => {
  await page.goto('/chat');
  await page.getByLabel('测试账号').selectOption('synthetic-b');
  await page.getByLabel('测试口令').fill('local-b');
  await page.getByRole('button', { name: '登录' }).click();
  await page.getByRole('heading', { name: '记忆与数据', exact: true }).click();
  // A new account also sees the first-run explanation (MOMO-US-112), which lists the same switch.
  const toggle = page.getByRole('complementary', { name: '记忆与设计' }).getByLabel('允许长期记忆');
  if (!(await toggle.isChecked())) await toggle.click();
  await expect(toggle).toBeChecked();
  const newConversation = page.waitForURL(/\/chat\/.+/);
  await page.getByRole('button', { name: '新建会话' }).click();
  await newConversation;
  const message = page.getByLabel('消息', { exact: true });
  await message.fill('我住在苏州，最近在找房');
  await message.press('Enter');
  await expect(page.locator('article')).toHaveCount(1);
  await expect(page.locator('article[data-reply-id]')).toHaveCount(1);
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(other.locator('article[data-reply-id]')).toHaveCount(1);
  await page.getByRole('heading', { name: '记忆与数据', exact: true }).click();
  await expect(page.getByText('居住地 · 苏州').first()).toBeVisible();
  await page.getByRole('button', { name: '创建导出' }).click();
  const link = page.getByRole('link', { name: /下载 JSON/ });
  await expect(link).toBeVisible();
  const url = await link.getAttribute('href');
  expect((await page.request.get(url)).status()).toBe(200);
  await page.getByRole('button', { name: '忘记居住地' }).first().click();
  await page.getByRole('button', { name: '确认删除' }).click();
  await expect(other.locator('article')).toHaveCount(0);
  expect((await page.request.get(url)).status()).toBe(404);
  // The sender must retain its receipt after the account refresh reaches the
  // other window. A transient banner before processing the broadcast is insufficient.
  const receipt = page.getByRole('region', { name: '删除进度' });
  await expect(receipt.getByText('已停止使用相关数据')).toBeVisible();
  await expect(receipt.getByText('备份轮换 · 待处理')).toBeVisible();
  await expect(other.getByRole('region', { name: '删除进度' })).toHaveCount(0);
  await page.getByRole('heading', { name: '记忆与数据', exact: true }).click();
  await expect(page.getByText('找房近况 · 正在找房').first()).toBeVisible();
  await expect(page.getByText('居住地 · 苏州')).toHaveCount(0);
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(receipt).toBeVisible();
  await receipt.getByRole('button', { name: '关闭进度' }).click();
  await expect(receipt).toHaveCount(0);
});
