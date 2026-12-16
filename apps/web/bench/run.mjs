/* global window, document, MutationObserver, HTMLAudioElement, requestAnimationFrame */
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { join } from 'node:path';
import assert from 'node:assert/strict';

export async function runBrowser(api, mode) {
  const root = join(import.meta.dirname, '..');
  const server = await createServer({
    root,
    logLevel: 'error',
    server: { port: 0, host: '127.0.0.1', strictPort: false, proxy: { '/api': api.url }, hmr: false }
  });
  await server.listen();
  const baseURL = `http://127.0.0.1:${server.httpServer.address().port}`;
  const browser = await chromium.launch();
  try {
    const speech = mode === 'speech';
    const contexts = await Promise.all(
      Array.from({ length: speech ? 1 : 10 }, async (_, i) => {
        const page = await browser.newPage({ baseURL });
        const req = page.request;
        const headers = { 'X-Ember': 'chat' };
        const login = await req.post('/api/chat/login', {
          headers,
          data: { user: `lab-${i}`, password: `lab-only-${i}` }
        });
        assert.equal(login.status(), 200);
        const settings = await (await req.get('/api/chat/channels')).json();
        assert.deepEqual(settings.available, { greeting: false, speech });
        const { id } = await (await req.post('/api/chat/conversations', { headers })).json();
        await page.addInitScript(() => {
          window.displayTimes = {};
          new MutationObserver(() => {
            for (const node of document.querySelectorAll('article[data-reply-id]')) {
              const key = node.dataset.replyId;
              if (key in window.displayTimes) continue;
              window.displayTimes[key] = null;
              requestAnimationFrame(() => {
                if (node.isConnected && node.getClientRects().length > 0) window.displayTimes[key] = Date.now();
              });
            }
          }).observe(document, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['data-reply-id']
          });
        });
        if (speech) {
          await page.addInitScript(() => {
            document.addEventListener(
              'canplay',
              event => {
                if (event.target instanceof HTMLAudioElement) window.canplayTime = Date.now();
              },
              true
            );
            const Native = window.Audio;
            window.Audio = class extends Native {
              constructor(...args) {
                super(...args);
                this.muted = true;
                document.body.append(this);
              }
            };
          });
        }
        await page.goto(`/chat/${id}`);
        await page.getByLabel('消息', { exact: true }).waitFor();
        if (speech) {
          const check = page.getByLabel(/自动朗读/);
          await check.click();
          await check.waitFor();
          await page.waitForFunction(() => document.querySelector('.channel-panel input')?.checked);
        }
        return { page, i, id };
      })
    );
    const rows = [];
    async function round({ page, i, id }, n) {
      const key = `${mode}-${i}-${n}`;
      const input = `${['这周有一件很开心的事', '今天工作有一点累', '我们一起聊聊最近看的书', '早上出门时天气很好'][n % 4]} ${key}`;
      const box = page.getByLabel('消息', { exact: true });
      await box.fill(input);
      const start = Date.now();
      const result = { id: key, outcome: 'failed', elapsed: 0 };
      try {
        await box.press('Enter', { timeout: 2000 });
        const article = page.locator('article[data-reply-id]').filter({ hasText: key });
        await article.waitFor({ state: 'visible', timeout: Math.max(1, 8000 - (Date.now() - start)) });
        const reply = await article.getAttribute('data-reply-id');
        await page.waitForFunction(id => window.displayTimes[id] > 0, reply, { timeout: 1000 });
        result.reply = reply;
        result.start = start;
        result.elapsed = (await page.evaluate(id => window.displayTimes[id], reply)) - start;
        result.outcome = (await article.getAttribute('data-reply-kind')) === 'normal' ? 'normal' : 'fallback';
        result.length = ((await article.locator('p').last().innerText()).match(/\p{Script=Han}/gu) ?? []).length;
        if (speech) {
          await page.waitForFunction(start => window.canplayTime >= start, start, { timeout: 5000 });
          const ready = await page.evaluate(() => window.canplayTime);
          result.play = ready - start;
          result.reply = await article.getAttribute('data-reply-id');
          result.ready = ready;
          const stop = article.getByRole('button', { name: '停止朗读' });
          if (await stop.isVisible()) await stop.click();
        }
      } catch (error) {
        if (result.outcome === 'normal' && speech)
          throw new Error(`audio did not become playable for ${key}`, { cause: error });
        result.elapsed = Date.now() - start;
        result.outcome = result.elapsed >= 7990 ? 'timeout' : 'failed';
        result.late = await page.locator('article[data-reply-id]').filter({ hasText: key }).isVisible();
      }
      if (n) rows.push(result);
      else assert.equal(result.outcome, 'normal', `warmup failed ${id}`);
    }
    await Promise.all(contexts.map(c => round(c, 0)));
    for (let n = 1; n <= (speech ? 30 : 20); n++) await Promise.all(contexts.map(c => round(c, n)));
    return rows;
  } finally {
    await browser.close();
    await server.close();
  }
}
