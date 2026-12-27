import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

// The two pages that come with the app, without a browser: only the parts that their scripts touch.
let answers: Record<string, () => Promise<unknown>>;
let invoke: ReturnType<typeof vi.fn>;
const parts = new Map<string, any>();
const html = (name: string) => readFileSync(new URL(`../src/${name}.html`, import.meta.url), 'utf8');

async function open(name: 'setup' | 'error', language = 'zh-Hans-CN') {
  for (const [, id] of html(name).matchAll(/\sid="(\w+)"/g)) {
    const listeners: Record<string, (event: object) => void> = {};
    parts.set(id!, {
      value: '',
      hidden: true,
      select: vi.fn(),
      focus: vi.fn(),
      addEventListener: (type: string, listener: () => void) => (listeners[type] = listener),
      fire: (type: string) => listeners[type]!({ preventDefault() {} })
    });
  }
  const root = { lang: '' };
  vi.stubGlobal('navigator', { language });
  vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } });
  vi.stubGlobal('document', { documentElement: root, getElementById: (id: string) => parts.get(id) });
  await (name === 'setup' ? import('../src/setup.ts') : import('../src/error.ts'));
  await new Promise(setImmediate);
  return root;
}
beforeEach(() => {
  answers = { current_server: async () => 'https://momo.example.com' };
  invoke = vi.fn((command: string) => (answers[command] ?? (async () => null))());
});
afterEach(() => {
  parts.clear();
  vi.resetModules();
  vi.unstubAllGlobals();
});

test('MOMO-US-608: the setup page sends the address and says when it cannot be used', async () => {
  await open('setup');
  const [address, wrong, form] = ['address', 'wrong', 'form'].map(id => parts.get(id));
  expect(address.value).toBe('https://momo.example.com');

  answers.use_server = () => Promise.reject(null);
  address.value = 'http://momo.example.com';
  form.fire('submit');
  await new Promise(setImmediate);
  expect(invoke).toHaveBeenLastCalledWith('use_server', { address: 'http://momo.example.com' });
  expect(wrong.hidden).toBe(false);
  address.fire('input');
  expect(wrong.hidden).toBe(true);
});

test('MOMO-US-608: the first start has an empty address', async () => {
  answers.current_server = async () => null;
  await open('setup');
  expect(parts.get('address').value).toBe('');
});

test('MOMO-US-608: the error page names the server and tries again', async () => {
  await open('error');
  expect(parts.get('server').textContent).toBe('https://momo.example.com');
  parts.get('again').fire('click');
  expect(invoke).toHaveBeenLastCalledWith('try_again');
  expect(parts.get('again').disabled).toBe(true);
});

test('MOMO-US-608: both pages speak Chinese and English', async () => {
  expect((await open('setup', 'zh-CN')).lang).toBe('zh');
  vi.resetModules();
  expect((await open('error', 'fr')).lang).toBe('en');
  for (const name of ['setup', 'error']) {
    const languages = [...html(name).matchAll(/<span lang="(\w+)"/g)].map(([, language]) => language);
    expect(languages).toEqual(languages.map((_, i) => (i % 2 ? 'en' : 'zh')));
    expect(languages.length).toBeGreaterThan(4);
  }
});
