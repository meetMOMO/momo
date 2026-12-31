import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { apiErrors, older, operations, parseApp } from '../src/api.ts';
import { breaks, errorsOf, openapi, type ApiDocument } from '../src/openapi.ts';

// MOMO-US-602. The document a phone app is written against, and what may still change once one is out.
const now = openapi();
const text = JSON.stringify(now);
const change = (edit: (document: any) => void) => {
  const next = JSON.parse(text);
  edit(next);
  return breaks(now, next as ApiDocument);
};
const send = (document: any) => document.paths['/conversations/{id}/turns'].post;
const message = (document: any) => send(document).requestBody.content['application/json'].schema;
const history = (document: any) =>
  document.paths['/conversations/{id}/turns'].get.responses['200'].content['application/json'].schema;

test('602.1 · 文档就是代码现在的样子，覆盖全部接口', () => {
  const saved = readFileSync(new URL('../openapi.json', import.meta.url), 'utf8');
  expect(JSON.parse(saved)).toEqual(JSON.parse(text));
  const listed = Object.entries(now.paths).flatMap(([path, methods]) => Object.keys(methods).map(m => `${m} ${path}`));
  expect(listed.sort()).toEqual(
    [...operations.map(o => `${o.method} ${o.path.replace(/:(\w+)/g, '{$1}')}`), 'get /voice'].sort()
  );
  expect(new Set(operations.map(({ id }) => id)).size).toBe(operations.length);
});

test('602.3 · 只增加可以通过', () => {
  const grown = change(document => {
    document.paths['/new'] = { get: send(document) };
    message(document).properties.weather = { type: 'string' };
    history(document).properties.extra = { type: 'string' };
    history(document).required.push('extra');
    history(document).properties.replies.items.properties.kind.enum.push('song');
    message(document).properties.input.maxLength = 4000;
  });
  expect(grown).toEqual([]);
});

test.each<[string, (document: any) => void, RegExp]>([
  [
    '请求字段改名',
    document => {
      const schema = message(document);
      schema.properties.text = schema.properties.input;
      delete schema.properties.input;
      schema.required = ['client_message_id', 'text'];
    },
    /POST .*turns.*input：没有了/
  ],
  [
    '通话少一种消息',
    document => document.paths['/voice'].get['x-receive'].oneOf.splice(2, 1),
    /GET \/voice 接收（type=heard）：没有了/
  ],
  ['响应少一个字段', document => delete history(document).properties.cursor, /GET .*turns.*cursor：没有了/],
  [
    '可选变成必填',
    document => {
      const speech = document.paths['/speech'].put.requestBody.content['application/json'].schema;
      speech.required.push('receiver');
    },
    /PUT \/speech.*receiver：变成必填/
  ],
  [
    '多一个必填字段',
    document => {
      message(document).properties.weather = { type: 'string' };
      message(document).required.push('weather');
    },
    /weather：多了一个必填的字段/
  ],
  ['一定有变成可能没有', document => (history(document).required = ['revision']), /cursor：以前一定有/],
  ['类型变了', document => (history(document).properties.cursor.type = 'string'), /cursor：类型从 integer 变成 string/],
  ['长度收紧', document => (message(document).properties.input.maxLength = 100), /maxLength 收紧到 100/],
  [
    '不再接受某个值',
    document => {
      const scope = document.paths['/deletions/preview'].post.requestBody.content['application/json'].schema;
      scope.properties.key.enum = scope.properties.key.enum.slice(1);
    },
    /不再接受 city/
  ],
  [
    '修改人物少了一种动作',
    document => {
      const edit = document.paths['/people/{id}'].post.requestBody.content['application/json'].schema;
      (edit.oneOf ?? edit.anyOf).pop();
    },
    /action=merge）：没有了/
  ],
  ['少一个接口', document => delete document.paths['/exports'], /POST \/exports：接口没有了/],
  [
    '成功的状态变了',
    document => {
      send(document).responses['200'] = send(document).responses['202'];
      delete send(document).responses['202'];
    },
    /响应 202：没有了/
  ]
])('602.3 · %s：不通过，指出是哪一个', (_, edit, reason) => {
  const found = change(edit);
  expect(found.join('\n')).toMatch(reason);
});

test('602.6 · 能给团队以外的人看：没有内部地址、开发接口和运营接口', () => {
  expect(text).not.toMatch(/api\/local|api\/chat|localhost|127\.0\.0\.1|:3000|postgres|MOMO_|mock/i);
  for (const { path } of operations) expect(path).not.toMatch(/model|speaker|probe|health|oncall|admin/);
  expect(text).not.toMatch(/externalModel/);
});

test('602.7 · 每个错误代码都有固定的状态、能不能重试和说明，登录后才能用的接口都写了 signed_out', () => {
  for (const { status, meaning } of Object.values(apiErrors)) {
    expect(status).toBeGreaterThanOrEqual(400);
    expect(meaning.length).toBeGreaterThan(5);
  }
  expect(
    Object.entries(apiErrors)
      .filter(([, { retry }]) => retry)
      .map(([code]) => code)
  ).toEqual(['too_many', 'busy']);
  for (const operation of operations)
    expect(errorsOf(operation).includes('signed_out')).toBe(
      !operation.open || ['refresh', 'handoff'].includes(operation.id)
    );
});

test('版本号的写法和比较', () => {
  expect(parseApp('ios/1.20.3')).toEqual({ platform: 'ios', version: '1.20.3' });
  for (const wrong of [undefined, '', 'ios', 'ios/1.2', 'web/1.0.0', 'ios/1.0.0/x', 'ios/1.0.0-beta', '1.0.0'])
    expect(parseApp(wrong)).toBeUndefined();
  expect(older('1.9.9', '1.10.0')).toBe(true);
  expect(older('1.10.0', '1.10.0')).toBe(false);
  expect(older('2.0.0', '1.10.0')).toBe(false);
  expect(older('1.10.0', '1.10.1')).toBe(true);
});
