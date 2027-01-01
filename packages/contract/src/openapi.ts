import { z } from 'zod';
import { apiBase, apiError, apiErrors, appHeader, operations, type ApiError, type Operation } from './api.js';
import { agentVoices, outsideVoice } from './index.js';
import { voiceEnds, voicePath, voiceProblems, voiceReceive, voiceSend } from './voice.js';

// The published document, generated from `api.ts` (MOMO-US-602). Nothing in it is written by hand.
type Schema = {
  type?: string | string[];
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  enum?: unknown[];
  const?: unknown;
  anyOf?: Schema[];
  oneOf?: Schema[];
  allOf?: Schema[];
  additionalProperties?: boolean | Schema;
  [key: string]: unknown;
};
type Media = { content?: Record<string, { schema: Schema }>; description?: string; required?: boolean };
type Entry = {
  operationId: string;
  parameters?: { name: string; in: string; required?: boolean; schema: Schema }[];
  requestBody?: Media;
  responses: Record<string, Media>;
  // The messages of a WebSocket, which OpenAPI has no words for.
  'x-send'?: Schema;
  'x-receive'?: Schema;
  [key: string]: unknown;
};
export type ApiDocument = {
  openapi: string;
  info: { title: string; version: string; description: string };
  paths: Record<string, Record<string, Entry>>;
  [key: string]: unknown;
};

function schema(type: z.ZodType, io: 'input' | 'output'): Schema {
  const body = z.toJSONSchema(type, {
    io,
    unrepresentable: 'any',
    override({ zodSchema, jsonSchema }) {
      if (zodSchema === (outsideVoice as unknown))
        Object.assign(jsonSchema, {
          type: 'string',
          pattern: '^(?:minimax|aliyun)/.{1,128}$',
          examples: [`minimax/${agentVoices[0]}`]
        });
      // Said better by the format, or a limit nobody set.
      if (jsonSchema.format === 'uuid') delete jsonSchema.pattern;
      if (jsonSchema.minimum === Number.MIN_SAFE_INTEGER) delete jsonSchema.minimum;
      if (jsonSchema.maximum === Number.MAX_SAFE_INTEGER) delete jsonSchema.maximum;
      // Answers grow. An app has to ignore what it does not know.
      if (io === 'output' && jsonSchema.additionalProperties === false) delete jsonSchema.additionalProperties;
    }
  }) as Schema;
  delete body.$schema;
  return body;
}

const always: ApiError[] = ['invalid_request', 'app_outdated', 'busy'];
export const errorsOf = ({ open, errors = [], body }: Operation): ApiError[] => [
  ...new Set([...always, ...(open ? [] : ['signed_out' as const]), ...(body ? ['too_long' as const] : []), ...errors])
];

const app = {
  name: appHeader,
  in: 'header',
  required: true,
  schema: { type: 'string', pattern: '^(?:ios|android)/\\d{1,4}\\.\\d{1,4}\\.\\d{1,4}$', examples: ['android/1.0.0'] }
};

function entry(operation: Operation): Entry {
  const { id, path, summary, open, body, query, answers } = operation;
  const responses: Entry['responses'] = {};
  if (answers === null) responses['204'] = { description: '完成，没有内容' };
  else
    for (const [status, answer] of Object.entries(answers))
      responses[status] =
        'type' in answer && 'description' in answer && !('_zod' in answer)
          ? { description: answer.description, content: { [answer.type]: { schema: { type: 'string' } } } }
          : { description: '成功', content: { 'application/json': { schema: schema(answer as z.ZodType, 'output') } } };
  // Only scripts/audit/openapi.ts runs this file, in Node.
  // eslint-disable-next-line no-restricted-properties
  const failures = Map.groupBy(errorsOf(operation), code => apiErrors[code].status);
  for (const [status, codes] of [...failures].sort(([a], [b]) => a - b))
    responses[status] = {
      description: codes
        .map(code => `\`${code}\`：${apiErrors[code].meaning}${apiErrors[code].retry ? '（可以重试）' : ''}`)
        .join('\n\n'),
      content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } }
    };
  const parameters: NonNullable<Entry['parameters']> = [app];
  for (const [, name] of path.matchAll(/:(\w+)/g))
    parameters.push({ name: name!, in: 'path', required: true, schema: { type: 'string', format: 'uuid' } });
  for (const [name, type] of Object.entries(query?.shape ?? {}))
    parameters.push({ name, in: 'query', required: false, schema: schema(type as z.ZodType, 'input') });
  return {
    operationId: id,
    summary,
    ...(open ? { security: [] } : {}),
    parameters,
    ...(body
      ? { requestBody: { required: true, content: { 'application/json': { schema: schema(body, 'input') } } } }
      : id === 'transcribe'
        ? { requestBody: { required: true, content: { 'application/octet-stream': { schema: { type: 'string' } } } } }
        : {}),
    responses
  };
}

// Run as it stands by apps/api/tests/phone-api.integration.ts.
export const example = `const [, , server, user, password] = process.argv;
let access;
async function call(method, path, body) {
  const response = await fetch(server + '/api/v1' + path, {
    method,
    headers: {
      'X-Momo-App': 'android/1.0.0',
      'Content-Type': 'application/json',
      ...(access ? { Authorization: 'Bearer ' + access } : {})
    },
    body: body && JSON.stringify(body)
  });
  const answer = response.status === 204 ? undefined : await response.json();
  if (!response.ok) throw new Error(response.status + ' ' + answer.error);
  return answer;
}

({ access } = await call('POST', '/login', { user, password, clientName: '例子' }));
const { id } = await call('POST', '/conversations');
// 没收到回应时，用同一个编号再发一次，只会保存一条。
await call('POST', '/conversations/' + id + '/turns', { client_message_id: crypto.randomUUID(), input: '你好' });
for (;;) {
  const { replies } = await call('GET', '/conversations/' + id + '/turns?after=0');
  if (replies.length) {
    console.log(replies[0].reply);
    break;
  }
  await new Promise(resolve => setTimeout(resolve, 1000));
}
await call('POST', '/logout');
`;

// Also run as it stands, by apps/api/tests/phone-voice.integration.ts.
export const voiceExample = `import { readFileSync } from 'node:fs';
const [, , server, user, password, file] = process.argv;
const app = { 'X-Momo-App': 'android/1.0.0' };
const login = await fetch(server + '/api/v1/login', {
  method: 'POST',
  headers: { ...app, 'Content-Type': 'application/json' },
  body: JSON.stringify({ user, password })
});
const { access } = await login.json();

// 取出 Ogg 文件里的 Opus 包。前两个是文件头。
function packets(data) {
  const found = [];
  let parts = [];
  for (let at = 0; at < data.length; ) {
    const sizes = data.subarray(at + 27, at + 27 + data[at + 26]);
    at += 27 + sizes.length;
    for (const size of sizes) {
      parts.push(data.subarray(at, (at += size)));
      if (size === 255) continue;
      found.push(Buffer.concat(parts));
      parts = [];
    }
  }
  return found.slice(2);
}

const socket = new WebSocket(server.replace(/^http/, 'ws') + '/api/v1/voice', {
  headers: { ...app, Authorization: 'Bearer ' + access }
});
socket.binaryType = 'arraybuffer';
const send = message => socket.send(JSON.stringify(message));
let sound = 0;
socket.onopen = () => send({ type: 'start' });
socket.onmessage = async ({ data }) => {
  if (typeof data !== 'string') return void sound++;
  const message = JSON.parse(data);
  console.log(JSON.stringify(message));
  if (message.type === 'ready') {
    send({ type: 'listen', mode: 'manual' });
    for (const packet of packets(readFileSync(file))) {
      socket.send(packet);
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    send({ type: 'release' });
  }
  if (message.type === 'quiet') {
    console.log('收到 ' + sound + ' 段声音');
    send({ type: 'end' });
  }
};
`;
const codes = (errors: Record<string, { retry: boolean; meaning: string }>) =>
  Object.entries(errors)
    .map(([code, { retry, meaning }]) => `| \`${code}\` | ${retry ? '能' : '不能'} | ${meaning} |`)
    .join('\n');
const voiceDescription = `和 Momo 通话。这是一个 WebSocket 连接，请求头和别的接口一样，要带 \`${appHeader}\` 和 \`Authorization\`。

- 文字消息是 JSON，发的见 \`x-send\`，收的见 \`x-receive\`，用 \`type\` 区分。遇到不认识的 \`type\` 请忽略。
- 二进制消息每条是一个 Opus 包，单声道，不加任何文件头。发送时每包 20 到 60 毫秒，一共不能比说话快 10 秒以上。
- 先发 \`start\`，收到 \`ready\` 再发 \`listen\` 和声音。接不通时收到 \`end\`，里面有原因。
- 一个账号同时只有一个通话，后接通的算数。
- 断线后尽快重连，\`start\` 里带上 \`resume\`。网络断了不一定收得到关闭，12 秒没有收到任何消息（包括 \`alive\`）也算断线。接上以后继续听，只听新的连接，旧连接上晚到的都不算。断开时的声音不补发，按住说话要重新按。断开期间答好的，接上以后照样收到，没听完的求助提示从头再念。接不上会收到 \`call_ended\`，这时要用户自己重新接通，不要自动开始录音。
- 断开前发出的消息可能没有送到。所以接上以后，最近一句的结果会再发一次：带编号的 \`thinking\`、\`heard\`，然后是 \`reply\` 或者没成的 \`problem\`，还没有的就不发。编号和内容不变，已经收到过的不用再处理。随后一条不带编号的 \`state\` 才是现在的状态。说到一半断线的那句不算，会收到 \`no_speech\`。
- 对着已经断掉的连接说的话，服务器没有收到，也不知道有过。
- 断线时刚说完一句，就在重连后用它的编号发 \`check\`，新的通话里也可以问。不要自动再发一遍。

一句话没成时收到 \`problem\`，通话继续。最后一列是给用户看的意思，中间一列说明原样再说一次有没有用：

| 代码 | 再说一次 | 意思 |
| --- | --- | --- |
${codes(voiceProblems)}

没接通或者结束时收到 \`end\`，中间一列说明自动再接通一次有没有用：

| 代码 | 再接通 | 意思 |
| --- | --- | --- |
${codes(voiceEnds)}

下面的程序登录、接通、放一段 Ogg 录音、收到回答后挂断。存成 voice.mjs，用 Node 22 以上运行：

\`node voice.mjs https://momo.example 账号 口令 录音.ogg\`

\`\`\`js
${voiceExample}\`\`\`
`;

const description = `Momo 给手机 App 用的接口。

- 每个请求都要带 \`${appHeader}\`，写明平台和版本，例如 \`android/1.0.0\`。
- 除了登录、换令牌和查删除进度，都要带 \`Authorization: Bearer <access>\`。
- 发消息时今天的聊天额度用完了，不算出错：消息会保存，回复里写明原因。
- 出错时返回 \`{"error": "代码", "retry": true 或 false}\`。按 \`retry\` 决定要不要重试，不认识的代码也一样。
- 这一版只会增加字段、接口、错误代码和回复种类，不会改名或删除。遇到不认识的字段请忽略，不认识的回复种类照常显示文字，不要朗读。
- 收到 \`app_outdated\` 就显示去更新的页面，不要重试。

下面是一个完整的例子：登录、建会话、发一条、等到回复、退出。存成 phone.mjs，用 Node 22 以上运行：

\`node phone.mjs https://momo.example 账号 口令\`

\`\`\`js
${example}\`\`\`
`;

export function openapi(): ApiDocument {
  const paths: ApiDocument['paths'] = {};
  for (const operation of operations) {
    const path = operation.path.replace(/:(\w+)/g, '{$1}');
    (paths[path] ??= {})[operation.method] = entry(operation);
  }
  paths[voicePath] = {
    get: {
      operationId: 'voice',
      summary: '和 Momo 通话（WebSocket）',
      description: voiceDescription,
      parameters: [app],
      responses: { '101': { description: '已连上。接不接得通，看随后的 ready 或 end' } },
      'x-send': schema(voiceSend, 'input'),
      'x-receive': schema(voiceReceive, 'output')
    }
  };
  return {
    openapi: '3.1.0',
    info: { title: 'Momo', version: 'v1', description },
    servers: [{ url: `https://{host}${apiBase}`, variables: { host: { default: 'momo.example' } } }],
    security: [{ token: [] }],
    paths,
    components: {
      securitySchemes: { token: { type: 'http', scheme: 'bearer' } },
      schemas: { Error: schema(apiError, 'output') }
    }
  };
}

// What an app that is already installed would trip over. Growth is fine: another operation, an optional field in a
// request, anything new in an answer. Each line names the place, so whoever changed it finds it.
export function breaks(before: ApiDocument, after: ApiDocument): string[] {
  const found: string[] = [];
  for (const [path, methods] of Object.entries(before.paths))
    for (const [method, old] of Object.entries(methods)) {
      const name = `${method.toUpperCase()} ${path}`;
      const now = after.paths[path]?.[method];
      if (!now) {
        found.push(`${name}：接口没有了`);
        continue;
      }
      const [asked, asks] = [old, now].map(({ parameters = [] }) => new Map(parameters.map(p => [p.name, p])));
      for (const [key, parameter] of asked!) if (!asks!.has(key)) found.push(`${name} 参数 ${parameter.name}：没有了`);
      for (const [key, parameter] of asks!)
        if (parameter.required && !asked!.get(key)?.required) found.push(`${name} 参数 ${key}：变成必填`);
      if (now.requestBody && !old.requestBody) found.push(`${name} 请求：以前不用带内容`);
      compare(json(old.requestBody), json(now.requestBody), 'request', `${name} 请求`, found);
      compare(old['x-send'], now['x-send'], 'request', `${name} 发送`, found);
      compare(old['x-receive'], now['x-receive'], 'response', `${name} 接收`, found);
      // An app waits for these, so none may go away.
      const kinds = shapes(now['x-receive'] ?? {}).map(tag);
      for (const shape of shapes(old['x-receive'] ?? {}))
        if (!kinds.includes(tag(shape))) found.push(`${name} 接收（${tag(shape)}）：没有了`);
      for (const [status, answer] of Object.entries(old.responses)) {
        // Which codes an operation may fail with is for people to read. An app goes by the code's own `retry`.
        if (Number(status) >= 400) continue;
        if (!now.responses[status]) found.push(`${name} 响应 ${status}：没有了`);
        else compare(json(answer), json(now.responses[status]), 'response', `${name} 响应`, found);
      }
    }
  return found;
}
const json = (media?: Media) => Object.values(media?.content ?? {})[0]?.schema;
const list = (value: string | string[] | undefined) => (value === undefined ? [] : [value].flat());

function compare(
  old: Schema | undefined,
  now: Schema | undefined,
  side: 'request' | 'response',
  at: string,
  found: string[]
) {
  if (!old) return;
  if (!now) return void found.push(`${at}：没有了`);
  const [had, has] = [old, now].map(shapes) as [Schema[], Schema[]];
  // Alternatives: a request must keep every one an app may send, and an answer must stay readable as it was.
  if (had.length > 1 || has.length > 1) {
    for (const [i, shape] of had.entries()) {
      const label = tag(shape) ?? String(i + 1);
      const same = has.find((candidate, k) => (tag(shape) ? tag(candidate) === tag(shape) : k === i));
      if (same) compare(shape, same, side, `${at}（${label}）`, found);
      else if (side === 'request' || !has.length) found.push(`${at}（${label}）：没有了`);
    }
    return;
  }
  const before = list(old.type);
  const after = list(now.type);
  // A request may accept more than before, an answer may hold less.
  const [wide, narrow] = side === 'request' ? [after, before] : [before, after];
  if (
    before.length &&
    after.length &&
    !narrow.every(type => wide.includes(type) || (type === 'integer' && wide.includes('number')))
  )
    return void found.push(`${at}：类型从 ${before.join('|')} 变成 ${after.join('|')}`);
  if (side === 'request' && now.enum) {
    const gone = old.enum ? old.enum.filter(value => !now.enum!.includes(value)) : ['其他值'];
    if (gone.length) found.push(`${at}：不再接受 ${gone.join('、')}`);
  }
  if (side === 'request')
    for (const [limit, tighter] of [
      ['maxLength', (a: number, b: number) => b < a],
      ['maximum', (a: number, b: number) => b < a],
      ['maxItems', (a: number, b: number) => b < a],
      ['minLength', (a: number, b: number) => b > a],
      ['minimum', (a: number, b: number) => b > a]
    ] as const) {
      const [a, b] = [old[limit], now[limit]];
      if (typeof b === 'number' && (typeof a === 'number' ? tighter(a, b) : true))
        found.push(`${at}：${limit} 收紧到 ${b}`);
    }
  compare(old.items, now.items, side, `${at}[]`, found);
  const properties = now.properties ?? {};
  for (const [key, property] of Object.entries(old.properties ?? {})) {
    const place = `${at}.${key}`;
    if (!properties[key]) {
      found.push(`${place}：没有了`);
      continue;
    }
    if (side === 'response' && old.required?.includes(key) && !now.required?.includes(key))
      found.push(`${place}：以前一定有，现在可能没有`);
    compare(property, properties[key], side, place, found);
  }
  if (side === 'request')
    for (const key of now.required ?? [])
      if (!old.required?.includes(key))
        found.push(`${at}.${key}：${old.properties?.[key] ? '变成必填' : '多了一个必填的字段'}`);
}
const shapes = (schema: Schema): Schema[] =>
  (schema.oneOf ?? schema.anyOf ?? [schema]).flatMap(part => (part === schema ? [part] : shapes(part)));
// What tells one alternative from the others: `action` of an edit, `kind` of a proposal, or null.
function tag(schema: Schema) {
  if (schema.type === 'null') return 'null';
  for (const [key, { const: value }] of Object.entries(schema.properties ?? {}))
    if (value !== undefined) return `${key}=${String(value)}`;
  return;
}
