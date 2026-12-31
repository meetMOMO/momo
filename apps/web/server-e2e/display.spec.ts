import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { mockServer } from './mock';

// MOMO-US-627 against the built server page. What the window does is tested in browser/display.spec.ts.
test('627.1 · 部署配置放行蓝牙，也不挡住打开时才加载的圆屏设置', async ({ page, browserName }) => {
  const site = readFileSync(new URL('../../../deploy/server/Caddyfile', import.meta.url), 'utf8');
  const header = (name: string) => new RegExp(`${name} "([^"]+)"`).exec(site)![1]!;
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done' });
  await page.route('**/api/local/sessions', route => route.fulfill({ json: [] }));
  await page.route('**/api/local/devices', route => route.fulfill({ json: { receiver: 'momo', devices: [] } }));
  await page.route(
    url => url.pathname === '/',
    async route => {
      const response = await route.fetch();
      const headers = {
        ...response.headers(),
        'content-security-policy': header('Content-Security-Policy'),
        'permissions-policy': header('Permissions-Policy')
      };
      await route.fulfill({ response, headers });
    }
  );
  const blocked: string[] = [];
  page.on('console', message => message.text().includes('Content Security Policy') && blocked.push(message.text()));
  await page.goto('/');
  // Only Chromium has Web Bluetooth, and only it can be asked.
  if (browserName === 'chromium') {
    const allowed = (feature: string) =>
      page.evaluate(
        feature =>
          (
            document as unknown as { featurePolicy: { allowsFeature(name: string): boolean } }
          ).featurePolicy.allowsFeature(feature),
        feature
      );
    expect(await allowed('bluetooth')).toBe(true);
    expect(await allowed('camera')).toBe(false);
  }
  await page.getByRole('button', { name: '设备与登录' }).click();
  await page.getByRole('button', { name: '用蓝牙设置圆屏' }).click();
  await expect(page.getByRole('dialog', { name: '设置圆屏' })).toBeVisible();
  expect(blocked).toEqual([]);
});
