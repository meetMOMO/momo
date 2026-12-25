import { randomUUID } from 'node:crypto';
import { chromium, expect, type Page } from '@playwright/test';
import { createServer } from 'vite';
import { resolve } from 'node:path';
import { failure, problems } from '../browser/overlays.ts';

export async function enableTrialSpeech(page: Page) {
  await page.getByRole('button', { name: '智能体设置', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '智能体设置' });
  await expect(dialog.getByRole('combobox', { name: '朗读音色' })).toHaveValue('Serena');
  const speech = dialog.getByRole('checkbox', { name: '本机自动朗读新回复' });
  if (!(await speech.isChecked())) await speech.click();
  await expect(speech).toBeEnabled();
  await expect(speech).toBeChecked();
  // Confirm persisted consent independently of the dialog before sending the first trial message.
  const enabled = await page.evaluate(async () => {
    const response = await fetch('/api/local/channels', { cache: 'no-store' });
    if (!response.ok) return false;
    const { available, speech } = await response.json();
    return available?.localSpeech === true && available.speech === true && speech === true;
  });
  if (!enabled) throw Error('Local speech consent not confirmed');
  await dialog.getByRole('button', { name: '关闭设置' }).click();
  await expect(dialog).toBeHidden();
}

export async function measure(
  api: string,
  rows: { id: string; language: string; input: string }[],
  name: string,
  onSample: (sample: object) => void
) {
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
    const origin = new URL(url).origin;
    const clients: string[] = [];
    const tickets: string[] = [];
    let blocked = false;
    await page.route('**/*', route => {
      const req = route.request();
      const target = new URL(req.url());
      if (target.origin !== origin) blocked = true;
      if (req.method() === 'POST' && target.pathname.endsWith('/turns')) {
        const post = req.postDataJSON();
        if (post.externalModel || post.input !== rows[clients.length]?.input) blocked = true;
        clients.push(post.client_message_id);
      }
      if (req.method() === 'GET' && target.pathname.startsWith('/api/local/audio/'))
        tickets.push(target.pathname.split('/').at(-1));
      return blocked ? route.abort() : route.continue();
    });
    const login = await page.request.post(url + 'api/local/login', {
      headers: { 'X-Momo': 'chat' },
      data: {
        user: name,
        password: randomUUID(),
        register: true
      }
    });
    if (!login.ok()) throw Error('Trial account unavailable');
    await page.goto(url + 'local');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await button('开始聊天').click();
    await enableTrialSpeech(page);
    const transcript = [];
    const articles = page.locator('article[data-reply-id]');
    for (const { id, language, input } of rows) {
      const n = Number(id);
      await page.getByLabel('消息', { exact: true }).fill(input);
      await button('发送').click();
      await page.waitForFunction(
        ([expected, stop]) => (window as any).samples.length === expected || !!document.querySelector(stop),
        [n, `${failure}, article[data-reply-kind]:not([data-reply-kind="normal"])`] as const,
        { timeout: 70000 }
      );
      const sample = await page.evaluate(index => (window as any).samples[index], n - 1);
      if (!sample || (await articles.count()) !== n) throw Error('Missing normal reply');
      await button('停止朗读').waitFor({ state: 'hidden', timeout: 65000 });
      const { started, ended, errors } = await page.evaluate(() => (window as any).playback);
      if (
        blocked ||
        errors ||
        started !== n ||
        ended !== n ||
        clients.length !== n ||
        tickets.length !== n ||
        (await problems(page).count())
      )
        throw Error('Playback interrupted');
      const item = articles.nth(n - 1);
      if (
        (await item.getAttribute('data-reply-kind')) !== 'normal' ||
        (await item.locator('.mine').textContent()) !== input
      )
        throw Error('Unexpected browser turn');
      transcript.push({
        client: clients[n - 1],
        ticket: tickets[n - 1],
        id: await item.getAttribute('data-reply-id'),
        reply: await item.locator('.reply-row p').textContent()
      });
      // Keep local identifiers and dialogue out of the timing log and offline ballot.
      const { sentAt, committedAt, displayedAt, playableAt, config, tone } = sample;
      onSample({ id, language, sentAt, committedAt, displayedAt, playableAt, config, tone });
    }
    return { transcript, version: browser.version(), playback: await page.evaluate(() => (window as any).playback) };
  } finally {
    await browser?.close();
    await web.close();
  }
}
