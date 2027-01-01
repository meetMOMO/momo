import { expect, test } from '@playwright/test';
import { mockServer } from './mock';

// MOMO-US-401 AC5 · the server page under a real domain name, which resolves to the preview on this machine.
const port = Number(process.env.MOMO_SERVER_WEB_PORT ?? 5290);
test.use({
  baseURL: `http://momo.test:${port}`,
  // A proxy set on this machine would look the name up itself.
  launchOptions: { args: ['--proxy-server=direct://', '--host-resolver-rules=MAP momo.test 127.0.0.1'] }
});

test('capabilities are honoured on a host that is not localhost', async ({ page }) => {
  // A real domain is served over HTTPS, where `randomUUID` exists. A blob address carries a fresh UUID on plain HTTP.
  await page.addInitScript(() => {
    crypto.randomUUID ??= () => URL.createObjectURL(new Blob()).slice(-36) as ReturnType<Crypto['randomUUID']>;
  });
  const state = await mockServer(page);
  Object.assign(state, { signedIn: true, onboarding: 'done' });
  state.conversations.push({ id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-22T02:00:00Z' });
  state.available = { greeting: true, speech: true, input: true, speaker: 'campplus' };
  await page.goto('/');
  expect(await page.evaluate(() => location.hostname)).toBe('momo.test');
  for (const name of ['录音', '连续对话']) await expect(page.getByRole('button', { name, exact: true })).toBeEnabled();
  await expect(page.getByRole('checkbox', { name: 'Momo 可以先开口' })).toBeVisible();
  await expect(page.getByText('只听我的声音')).toHaveCount(0);
  await page.getByLabel('消息', { exact: true }).fill('打字照常');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.locator('[data-reply-kind="normal"]')).toContainText('我在听。');
  expect(state.turns).toHaveLength(1);
  expect(state.unexpected).toEqual([]);
});
