import assert from 'node:assert/strict';
import { expect, test } from '@playwright/test';
import { enableTrialSpeech } from '../tests/voice-trial.ts';
import { button, draft, setup } from './voice-fixture.ts';

test('305 · 新账号打字授权后仅朗读下一轮，显示首字到全文且不申请麦克风', async ({ page }) => {
  const requested: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/local/speech/')) requested.push(path);
  });
  await page.addInitScript(() => {
    const browser = window as any;
    browser.starts = [];
    browser.ended = 0;
    browser.Audio = class extends window.Audio {
      override async play() {
        const reply = document.querySelector('[data-reply-id="r2"] .reply-row p');
        browser.starts.push(reply?.textContent);
        this.addEventListener('ended', () => browser.ended++);
        await super.play();
      }
    };
  });
  const state = await setup(page, ['first'], 'trial', { input: false });
  const replies = page.locator('.reply-row p');
  await expect(button(page, '录音')).toBeDisabled();
  await draft(page).fill('你好');
  await button(page, '发送').click();
  await expect(replies).toHaveText(['已接收']);
  expect(requested).toEqual([]);

  await enableTrialSpeech(page);
  expect(requested).toEqual([]);
  state.reply = '欢迎回来';
  await draft(page).fill('我回来了');
  await button(page, '发送').click();
  await expect.poll(() => page.evaluate(() => (window as any).ended)).toBe(1);
  await expect(replies).toHaveText(['已接收', state.reply]);
  expect(requested).toEqual(['/api/local/speech/r2']);
  expect(await page.evaluate(() => (window as any).starts)).toEqual(['欢']);
  expect(await page.evaluate(() => (window as any).count)).toBe(0);
  expect(state.asr).toEqual([]);
});

for (const persist of [true, false]) {
  test(`305 · 朗读试验${persist ? '确认授权后关闭智能体设置' : '回读授权未生效时中止'}`, async ({ page }) => {
    const user = 'local:trial';
    const agent = { name: 'Momo', description: '', style: '', voice: 'Serena', version: 0 };
    const writes: unknown[] = [];
    await page.route('**/api/**', route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === '/api/local/conversations') return route.fulfill({ json: { user, agent, conversations: [] } });
      if (path === '/api/local/channels')
        return route.fulfill({
          json: {
            user,
            available: { localSpeech: true, speech: true, greeting: false },
            speech: persist && !!writes.length
          }
        });
      if (path === '/api/local/speech' && request.method() === 'PUT') {
        writes.push(request.postDataJSON());
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ status: 404 });
    });
    await page.goto('/local');
    if (persist) {
      await enableTrialSpeech(page);
      await expect(page.getByRole('dialog')).toBeHidden();
      await enableTrialSpeech(page);
    } else {
      await assert.rejects(enableTrialSpeech(page), /Local speech consent not confirmed/);
      await expect(page.getByRole('dialog')).toBeVisible();
    }
    expect(writes).toEqual([{ enabled: true }]);
  });
}
