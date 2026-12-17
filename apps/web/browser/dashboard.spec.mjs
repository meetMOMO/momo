import { once } from 'node:events';
import { expect, test } from '@playwright/test';
import { dashboard } from '../../../scripts/dev/dashboard.mjs';
import { address, backends, host, internal, sites } from '../../../scripts/dev/config.mjs';

// The ephemeral dashboard exercises the real Vite proxy without requiring Wrangler in the chat CI job.
test('本地调试面板可刷新、检测链路、复制口令，窄屏无横向溢出', async ({ page, context }) => {
  const checks = [...sites, ...backends, ...internal].map(({ id }) => ({ id, ready: true }));
  const model = { model: 'qwen3:8b', state: 'ready' };
  const server = dashboard({ inspect: async () => ({ checks, migrated: true, model }) });
  server.listen(0, host);
  await once(server, 'listening');
  try {
    const origin = address(server.address());
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    await page.goto(origin);
    await expect(page.getByText('6/6 就绪')).toBeVisible();
    await expect(page.getByRole('link', { name: /本机聊天/ })).toHaveAttribute('href', 'http://127.0.0.1:5173/local');
    await expect(page.getByText('qwen3:8b · 已就绪')).toBeVisible();
    model.state = 'offline';
    await page.getByRole('button', { name: '刷新' }).click();
    await expect(page.getByText('Ollama 离线')).toBeVisible();
    await page.getByRole('button', { name: '运行联调' }).click();
    await expect(page.getByText(/联调通过/)).toBeVisible({ timeout: 12000 });
    checks[0].ready = false;
    await page.getByRole('button', { name: '刷新' }).click();
    await expect(page.getByText('5/6 就绪')).toBeVisible();
    await page.getByRole('button', { name: '复制 synthetic-a 口令' }).click();
    await expect(page.getByText('已复制')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('local-a');
    for (const width of [320, 390, 768, 1024]) {
      await page.setViewportSize({ width, height: 820 });
      expect(await page.locator('html').evaluate(el => el.scrollWidth)).toBe(width);
    }
  } finally {
    await server[Symbol.asyncDispose]();
  }
});
