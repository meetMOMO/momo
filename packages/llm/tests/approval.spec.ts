import { afterEach, expect, test, vi } from 'vitest';
import { admitModel } from '../dist/index.js';

// MOMO-US-209 AC4: a local understanding model is used only when its fingerprint passed the evaluation.
afterEach(() => vi.unstubAllGlobals());
const tags = (models: { name: string; digest: string }[]) =>
  vi.stubGlobal('fetch', async (path: string, options: RequestInit) => {
    expect(path).toBe('http://ollama:11434/api/tags');
    expect(options.redirect).toBe('error');
    return Response.json({ models });
  });
const installed = [{ name: 'qwen3:8b', digest: '500a1f067a9f782620b40bee' }];

test('意图模型的指纹即便匹配也不使用指向云端的别名', async () => {
  for (const field of ['remote_host', 'remote_model']) {
    tags([{ ...installed[0], [field]: 'remote' }]);
    expect((await admitModel('intent', 'http://ollama:11434', 'qwen3:8b', { approved: () => true })).use).toBe(false);
  }
});

test('通过评估的指纹才使用，未登记的版本回到规则', async () => {
  tags(installed);
  const approved = (task: string, model: string, digest?: string) =>
    task === 'intent' && model === 'qwen3:8b' && digest === '500a1f067a9f';
  expect(await admitModel('intent', 'http://ollama:11434', 'qwen3:8b', { approved })).toEqual({
    use: true,
    reason: 'approved',
    digest: '500a1f067a9f'
  });
  expect(await admitModel('extraction', 'http://ollama:11434', 'qwen3:8b', { approved })).toEqual({
    use: false,
    reason: 'unapproved',
    digest: '500a1f067a9f'
  });
  // The real registry is empty until a version passes.
  expect((await admitModel('intent', 'http://ollama:11434', 'qwen3:8b')).use).toBe(false);
});

test('开发机试验可以绕过登记并留下原因；未安装的模型试验也不用', async () => {
  tags(installed);
  expect(await admitModel('intent', 'http://ollama:11434', 'qwen3:8b', { trial: true })).toEqual({
    use: true,
    reason: 'trial',
    digest: '500a1f067a9f'
  });
  expect(await admitModel('intent', 'http://ollama:11434', 'qwen3:14b', { trial: true })).toEqual({
    use: false,
    reason: 'missing'
  });
  vi.stubGlobal('fetch', async () => {
    throw new Error('offline');
  });
  expect(await admitModel('intent', 'http://ollama:11434', 'qwen3:8b')).toEqual({ use: false, reason: 'unreachable' });
});
