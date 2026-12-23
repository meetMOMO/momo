import { describe, expect, test } from 'vitest';
import { endpointProblem, serviceAt } from '../dist/index.js';

describe('408.2 · 地址规则', () => {
  test('外部接口要用 https，只有本机回环地址可以用 http', () => {
    for (const address of [
      'https://dashscope.aliyuncs.com/compatible-mode/v1',
      'https://10.0.0.5/v1',
      'http://127.0.0.1:8080/v1',
      'http://127.8.9.1/v1',
      'http://localhost/v1',
      'http://[::1]:8080/v1'
    ])
      expect(endpointProblem(address), address).toBeUndefined();
    for (const address of ['http://example.com/v1', 'http://10.0.0.5/v1', 'http://gpu:8080', 'http://[fd00::1]/v1'])
      expect(endpointProblem(address), address).toBe('https');
  });

  test('外部接口只填到版本前缀，整条接口地址不接受', () => {
    for (const path of ['/v1/chat/completions', '/compatible-mode/v1/chat/completions/', '/v1/responses'])
      expect(endpointProblem(`https://dashscope.aliyuncs.com${path}`), path).toBe('endpoint');
  });

  test('自己的模型在本机和内部网络可以用 http，公网地址用什么协议都不行', () => {
    for (const host of [
      '127.0.0.1',
      'localhost',
      '[::1]',
      '10.1.2.3',
      '172.16.0.1',
      '172.31.255.254',
      '192.168.0.2',
      '100.64.0.1',
      '100.127.255.254',
      '[fd12::5]',
      'ollama',
      'gpu.internal',
      'gpu.local',
      'gpu.lan'
    ])
      expect(endpointProblem(`http://${host}:11434`, true), host).toBeUndefined();
    expect(endpointProblem('https://gpu.internal', true)).toBeUndefined();
    // It has no key, so whatever answers on a public address is not ours to vouch for.
    for (const host of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '192.169.0.1', '[2001:db8::1]', 'gpu.example.com'])
      for (const protocol of ['http', 'https'])
        expect(endpointProblem(`${protocol}://${host}`, true), host).toBe('public');
  });

  test('自己的模型地址不带路径，也认得出还留着外部接口的地址', () => {
    expect(endpointProblem('https://dashscope.aliyuncs.com/compatible-mode/v1', true)).toBe('public');
    expect(endpointProblem('http://127.0.0.1:11434/v1', true)).toBe('origin');
    expect(endpointProblem('http://127.0.0.1:11434/', true)).toBeUndefined();
  });

  test.each([
    'dashscope.aliyuncs.com/v1',
    'ftp://example.com',
    'file:///tmp/model',
    'https://user:secret@example.com/v1',
    'https://secret@example.com/v1',
    'https://example.com/v1?key=secret',
    'https://example.com/v1#secret',
    'https://example.com/v 1',
    'https://example.com\\v1',
    ''
  ])('不接受带账号、口令、参数或写错的地址 %j', address => {
    expect(endpointProblem(address)).toBe('invalid');
    expect(endpointProblem(address, true)).toBe('invalid');
  });
});

// The deletion page names the service that was sent the chat, so a look-alike host must not borrow the name.
test('408.7 · 按主机名认出阿里云和 OpenAI，相似的域名不算', () => {
  for (const host of ['dashscope.aliyuncs.com', 'dashscope-intl.aliyuncs.com', 'aliyuncs.com'])
    expect(serviceAt(`https://${host}/v1`), host).toBe('aliyun');
  expect(serviceAt('https://api.openai.com/v1')).toBe('openai');
  for (const host of [
    'fake-aliyuncs.com',
    'aliyuncs.com.example.net',
    'api.openai.com.example.net',
    'proxy.example.com'
  ])
    expect(serviceAt(`https://${host}/v1`), host).toBe('external');
});
