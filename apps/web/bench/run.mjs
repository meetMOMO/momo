/* global window, document, MutationObserver, HTMLAudioElement, requestAnimationFrame */
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { join } from 'node:path';
import assert from 'node:assert/strict';

// Observe native opens, including automatic reconnects on the same EventSource.
// A successful HTTP read can repair the UI while its notification stream is still silent.
function observeChanges(id) {
  const Native = window.EventSource;
  const probe = (window.notificationProbe = { opens: 0, revision: -1 });
  window.EventSource = class extends Native {
    constructor(...args) {
      super(...args);
      if (!this.url.endsWith(`/conversations/${id}/events`)) return;
      this.addEventListener('open', () => {
        probe.stream = this;
        probe.opens++;
        probe.revision = -1;
        probe.changedMs = null;
      });
      this.addEventListener('change', event => {
        if (probe.stream !== this) return;
        const { revision } = JSON.parse(event.data);
        if (!Number.isSafeInteger(revision)) return;
        probe.revision = revision;
        if (revision > probe.baseline && probe.started !== undefined)
          probe.changedMs ??= Math.ceil(performance.now() - probe.started);
      });
    }
  };
}

async function notificationSnapshot({ page, id }, n) {
  // Read the current revision outside the timed rounds, without re-fetching the transcript.
  const response = await page.request.get(`/api/chat/conversations/${id}/turns?after=${n + 1}`);
  assert.equal(response.status(), 200);
  const { revision } = await response.json();
  assert.ok(Number.isSafeInteger(revision));
  await page.waitForFunction(
    target => {
      const probe = window.notificationProbe;
      return probe.stream?.readyState === window.EventSource.OPEN && probe.revision === target;
    },
    revision,
    { timeout: 8000 }
  );
  const snapshot = await page.evaluate(() => {
    const probe = window.notificationProbe;
    if (probe.stream.readyState !== window.EventSource.OPEN) throw Error('subscription closed');
    probe.baseline = probe.revision;
    return { opens: probe.opens, revision: probe.revision, changedMs: probe.changedMs };
  });
  assert.equal(snapshot.revision, revision);
  return { id, ...snapshot };
}

export async function withBrowser(api, run, capture) {
  const proxy = capture
    ? {
        target: api.url,
        configure(server) {
          server.on('proxyRes', (response, request) => {
            const match = /^\/api\/chat\/audio\/([0-9a-f-]{36})$/.exec(request.url);
            if (
              !match ||
              request.method !== 'GET' ||
              response.statusCode !== 200 ||
              response.headers['content-type'] !== 'audio/wav'
            )
              return;
            // Test-only, synthetic responses. Observe the downstream stream without blocking canplay or making a second request.
            const chunks = [];
            response.on('data', chunk => chunks.push(chunk));
            response.on('end', () => {
              if (response.complete) capture.set(match[1], Buffer.concat(chunks));
            });
          });
        }
      }
    : api.url;
  const root = join(import.meta.dirname, '..');
  const server = await createServer({
    root,
    logLevel: 'error',
    server: { port: 0, host: '127.0.0.1', strictPort: false, proxy: { '/api': proxy }, hmr: false }
  });
  await server.listen();
  const baseURL = `http://127.0.0.1:${server.httpServer.address().port}`;
  const browser = await chromium.launch();
  try {
    return await run(browser, baseURL);
  } finally {
    await browser.close();
    await server.close();
  }
}

export async function runBrowser(api, mode, scenarios, afterRound) {
  const captures = scenarios && mode === 'speech' ? new Map() : undefined;
  if (scenarios) assert.ok(['speech', 'text'].includes(mode));
  return withBrowser(
    api,
    async (browser, baseURL) => {
      const speech = mode === 'speech';
      async function open(i) {
        // Fresh profiles follow the browser language. This benchmark uses Chinese labels throughout.
        const page = await browser.newPage({ baseURL, locale: 'zh-CN' });
        const req = page.request;
        const headers = { 'X-Momo': 'chat' };
        const login = await req.post('/api/chat/login', {
          headers,
          data: { user: `lab-${i}`, password: `lab-only-${i}` }
        });
        assert.equal(login.status(), 200);
        const settings = await (await req.get('/api/chat/channels')).json();
        assert.deepEqual(settings.available, { greeting: false, speech });
        if (mode === 'memory') {
          const preference = await req.put('/api/chat/memory', { headers, data: { enabled: true } });
          assert.equal(preference.status(), 204);
        }
        const { id } = await (await req.post('/api/chat/conversations', { headers })).json();
        if (afterRound) await page.addInitScript(observeChanges, id);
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
          const enabled = await req.put('/api/chat/speech', { headers, data: { enabled: true } });
          assert.equal(enabled.status(), 204);
          await page.addInitScript(() => {
            document.addEventListener(
              'canplay',
              event => {
                if (event.target instanceof HTMLAudioElement) {
                  window.canplayTime = Date.now();
                  window.playbackId = event.target.currentSrc.split('/').at(-1);
                }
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
        const channelsLoaded = speech
          ? page.waitForResponse(response => {
              const url = new URL(response.url());
              return url.pathname === '/api/chat/channels' && response.status() === 200;
            })
          : undefined;
        await page.goto(`/chat/${id}`);
        await page.getByLabel('消息', { exact: true }).waitFor();
        if (channelsLoaded) {
          await channelsLoaded;
          await page.evaluate(
            () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
          );
        }
        return { page, i, id };
      }
      const rows = [];
      async function round({ page, i, id }, n, scenario) {
        const key = scenario?.input ?? `${mode}-${i}-${n}`;
        const input =
          scenario?.input ??
          `${mode === 'memory' ? '我在找房。' : ''}${['这周有一件很开心的事', '今天工作有一点累', '我们一起聊聊最近看的书', '早上出门时天气很好'][n % 4]} ${key}`;
        const box = page.getByLabel('消息', { exact: true });
        await box.fill(input);
        const start = Date.now();
        const result = { id: scenario?.id ?? key, outcome: 'failed', elapsed: 0 };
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
          if (speech) {
            await page.waitForFunction(start => window.canplayTime >= start, start, { timeout: 5000 });
            const ready = await page.evaluate(() => window.canplayTime);
            result.play = ready - start;
            result.reply = await article.getAttribute('data-reply-id');
            result.ready = ready;
            if (scenario) {
              result.ticket = await page.evaluate(() => window.playbackId);
              const deadline = Date.now() + 3500;
              while (!captures.has(result.ticket) && Date.now() < deadline)
                await new Promise(resolve => setTimeout(resolve, 20));
              result.wav = captures.get(result.ticket);
              assert.ok(result.wav?.length > 44, `incomplete audio for ${scenario.id}`);
            }
            const stop = article.getByRole('button', { name: '停止朗读' });
            if (await stop.isVisible()) await stop.click();
          }
          // The first paint can be a prefix. Verify the complete reply after playback stops.
          const text = await article.locator('.reply-row p').innerText();
          result.length = (text.match(/\p{Script=Han}/gu) ?? []).length;
          if (scenario) {
            assert.ok(text.includes(scenario.expected), scenario.id);
            result.text = text;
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
      if (scenarios) {
        for (const [i, scenario] of scenarios.entries()) {
          const context = await open(i);
          await round(context, 1, scenario);
          assert.equal(rows.at(-1).outcome, 'normal', scenario.id);
          await context.page.close();
        }
        if (captures) assert.equal(captures.size, scenarios.length);
        return rows;
      }
      const contexts = await Promise.all(Array.from({ length: speech ? 1 : 10 }, (_, i) => open(i)));
      await Promise.all(contexts.map(c => round(c, 0)));
      for (let n = 1; n <= (speech ? 30 : 20); n++) {
        await Promise.all(contexts.map(c => round(c, n)));
        if (!afterRound) continue;
        const notices =
          n === 5 || n === 10 ? await Promise.all(contexts.map(c => notificationSnapshot(c, n))) : undefined;
        await afterRound(n, notices);
        if (n === 5)
          await Promise.all(
            contexts.map(({ page }) =>
              page.evaluate(() => {
                window.notificationProbe.started = performance.now();
              })
            )
          );
      }
      return rows;
    },
    captures
  );
}
