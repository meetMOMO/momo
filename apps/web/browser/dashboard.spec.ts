import { once } from 'node:events';
import { expect, test } from '@playwright/test';
import { dashboard } from '../../../scripts/dev/dashboard.mjs';
import { address, backends, host, internal, sites } from '../../../scripts/dev/config.mjs';

test('聊天入口区分 OpenAI 未配置、旧版模型状态和接口不可用', async ({ page }) => {
  const name = 'gpt-test-with-a-very-long-model-identifier';
  let model: any = { provider: 'openai', model: name, state: 'ready' };
  const server = dashboard({ inspect: async () => ({ checks: [], model }) });
  server.listen(0, host);
  await once(server, 'listening');
  try {
    await page.setViewportSize({ width: 320, height: 820 });
    await page.goto(address(server.address()));
    const refresh = page.getByRole('button', { name: '刷新' });
    const indicator = page.locator('#model');
    const chat = page.getByRole('link', { name: /OpenAI 聊天/ });
    await expect(chat).toHaveAttribute('href', 'http://127.0.0.1:5173/local');
    await expect(indicator).toHaveText(`${name} · 已就绪`);
    await expect(indicator).toHaveAttribute('data-ok', 'true');
    expect(await page.locator('html').evaluate(el => el.scrollWidth)).toBe(320);

    model.state = 'offline';
    await refresh.click();
    await expect(indicator).toHaveText(`${name} · 离线`);
    await expect(indicator).toHaveAttribute('data-ok', 'false');
    await expect(chat).toBeVisible();
    model.state = 'missing';
    await refresh.click();
    await expect(indicator).toHaveText(`${name} · 未找到模型`);
    await expect(chat).toBeVisible();

    model = { model: 'qwen3:8b', state: 'missing' };
    await refresh.click();
    await expect(page.getByText('Ollama 聊天')).toBeVisible();
    await expect(indicator).toHaveText('请安装 qwen3:8b');

    model = { provider: 'openai', state: 'unconfigured', model: null, options: [] };
    await refresh.click();
    await expect(chat).toHaveText(/^\s*OpenAI 聊天\s*未配置\s*$/);
    await expect(indicator).toHaveText('未配置');
    await expect(indicator).toHaveAttribute('data-ok', 'false');

    model = { model: name, state: 'missing' };
    await refresh.click();
    await expect(indicator).toHaveText(`${name} · 未找到模型`);
    await expect(page.getByText('AI 聊天', { exact: true })).toBeVisible();
    model = { state: 'unavailable' };
    await refresh.click();
    await expect(indicator).toHaveText('无法连接模型接口');
    await expect(page.getByText('AI 聊天', { exact: true })).toBeVisible();
  } finally {
    await server[Symbol.asyncDispose]();
  }
});

// The ephemeral dashboard exercises the real Vite proxy without requiring Wrangler in the chat CI job.
test('本地调试面板可刷新、检测链路、复制口令，窄屏无横向溢出', async ({ page, context }) => {
  const checks = [...sites, ...backends, ...internal].map(({ id }) => ({ id, ready: true }));
  const model = { provider: 'ollama', model: 'qwen3:8b', state: 'ready' };
  const server = dashboard({ inspect: async () => ({ checks, migrated: true, model }) });
  server.listen(0, host);
  await once(server, 'listening');
  try {
    const origin = address(server.address());
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    await page.goto(origin);
    await expect(page.getByText('6/6 就绪')).toBeVisible();
    await expect(page.getByRole('link', { name: /Ollama 聊天/ })).toHaveAttribute(
      'href',
      'http://127.0.0.1:5173/local'
    );
    await expect(page.getByText('qwen3:8b · 已就绪')).toBeVisible();
    model.state = 'offline';
    await page.getByRole('button', { name: '刷新' }).click();
    await expect(page.getByText('qwen3:8b · 离线')).toBeVisible();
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
