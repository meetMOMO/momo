import { randomUUID } from 'node:crypto';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { resolve } from 'node:path';

export async function measure(api: string, rows: { id: string; language: string; input: string; tone: string }[]) {
  const root = resolve(import.meta.dirname, '..');
  const web = await createServer({
    root,
    cacheDir: 'node_modules/.vite-voice',
    logLevel: 'error',
    server: { port: 0, strictPort: false, host: '127.0.0.1', hmr: false, watch: null, proxy: { '/api': api } }
  });
  let browser;
  try {
    await web.listen();
    browser = await chromium.launch();
    const page = await browser.newPage({ locale: 'zh-CN' });
    await page.addInitScript(() => {
      const events = [];
      (window as any).samples = events;
      window.addEventListener('momo-speech-sample', e => events.push((e as CustomEvent).detail));
      // canplay alone cannot distinguish a complete playback from a later broken stream.
      const playback = { started: 0, ended: 0, errors: 0 };
      (window as any).playback = playback;
      const Native = window.Audio;
      window.Audio = class extends Native {
        constructor(...args: ConstructorParameters<typeof Native>) {
          super(...args);
          playback.started++;
          this.addEventListener('ended', () => playback.ended++, { once: true });
          this.addEventListener('error', () => playback.errors++, { once: true });
        }
      };
    });
    const url = web.resolvedUrls.local[0];
    const login = await page.request.post(url + 'api/local/login', {
      headers: { 'X-Momo': 'chat' },
      data: {
        user: randomUUID().slice(0, 12),
        password: randomUUID(),
        register: true
      }
    });
    if (!login.ok()) throw Error('Trial account unavailable');
    await page.goto(url + 'local');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await button('开始聊天').click();
    const speech = page.getByRole('checkbox', { name: '本机自动朗读新回复' });
    // The checkbox reflects the server's consent read after the PUT, not the native click state.
    await speech.click();
    await page.waitForFunction(() => document.querySelector<HTMLInputElement>('.channel-panel input')?.checked);
    const results = [];
    for (const { id, language, input, tone } of rows) {
      await page.getByLabel('消息', { exact: true }).fill(input);
      await button('发送').click();
      await page.waitForFunction(n => (window as any).samples.length === n, Number(id), { timeout: 70000 });
      const sample = await page.evaluate(() => (window as any).samples.at(-1));
      if (sample.tone !== tone) throw Error('Unexpected tone at sample ' + id);
      await button('停止朗读').waitFor({ state: 'hidden', timeout: 65000 });
      const { started, ended, errors } = await page.evaluate(() => (window as any).playback);
      if (errors || started !== Number(id) || ended !== Number(id) || (await page.getByRole('alert').count()))
        throw Error('Playback interrupted at sample ' + id);
      results.push({ id, language, ...sample });
      console.log(JSON.stringify(results.at(-1)));
    }
    const p95 = key => results.map(r => r.playableAt - r[key]).sort((a, b) => a - b)[28];
    console.log(
      JSON.stringify({
        browser: browser.version(),
        chat: 'voice-fixture',
        samples: results.length,
        playback: await page.evaluate(() => (window as any).playback),
        textFirst: results.filter(r => r.displayedAt < r.playableAt).length,
        commitP95Ms: p95('committedAt'),
        sendP95Ms: p95('sentAt')
      })
    );
    return results;
  } finally {
    await browser?.close();
    await web.close();
  }
}
