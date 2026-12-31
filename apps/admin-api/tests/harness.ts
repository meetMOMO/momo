import type { TestContext } from 'node:test';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { signupNoticeVersion } from '@meetmomo/momo-contract';
import { connect, recordRegistration, reportSettings, sql } from '@meetmomo/momo-database';
import { keep } from '@meetmomo/momo-probe/secret';
import { chatRoutes } from '../../api/dist/chat/routes.js';
import { createEngine, startRunner } from '../../api/dist/chat/engine.js';
import { createAccount, createAppleAccount } from '../../api/dist/chat/local-account.js';
import { openSession } from '../../api/dist/chat/store.js';
import { consoleRoutes } from '../dist/routes.js';

// The console and the chat service on one database, each under its own role. The operator connection stands for the
// commands somebody runs on the server.
export const operator = connect(process.env.TEST_OPERATOR_URL, 2);
export const rows = async (statement: any): Promise<any[]> => (await operator.execute(statement)).rows;
export const setSwitch = (name: string, on: boolean) => rows(sql`select admin.set_switch(${name},${on})`);
export const newName = (start = 'u') => `${start}${randomUUID().slice(0, 12)}`;
export const audit = (action: string) =>
  rows(sql`select operator_name,action,target,reason,detail from admin.audit where action=${action} order by at,id`);

export async function addOperator(
  role: 'duty' | 'ops' | 'admin',
  name = newName('op'),
  password = 'operator-password'
) {
  const { salt, key } = await keep(password);
  await rows(sql`select admin.save_operator(${name},${role},${salt},${key})`);
  return { name, password };
}

type Send = { method?: string; body?: unknown; source?: string; headers?: Record<string, string> };
export function browser(app: any, prefix: string, header: string) {
  let cookie = '';
  return async (path: string, { method, body, source = '203.0.113.1', headers = {} }: Send = {}) => {
    const response: Response = await app.request(prefix + path, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: {
        'X-Momo': header,
        'Content-Type': 'application/json',
        'X-Forwarded-For': source,
        ...(cookie ? { cookie } : {}),
        ...headers
      },
      body: body === undefined || body instanceof Uint8Array ? (body as any) : JSON.stringify(body)
    });
    const set = response.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await response.text();
    // A reply that is read aloud comes back as sound.
    const json = text && response.headers.get('content-type')?.includes('json');
    return { status: response.status, body: json ? JSON.parse(text) : undefined, set, text };
  };
}
export type Browser = ReturnType<typeof browser>;

// The same server, another database on it.
export const on = (url: string | undefined, database?: string) => {
  const address = new URL(url!);
  if (database) address.pathname = `/${database}`;
  return address.href;
};
export function site(t: TestContext, { oncall = {}, prices = new Map(), database, evidence }: any = {}) {
  const consoleDb = connect(on(process.env.TEST_CONSOLE_URL, database), 4);
  const db = connect(on(process.env.DATABASE_URL, database), 6);
  const engine = createEngine(db, { generate: async () => '好的。' } as any, () => true);
  engine.hosted = true;
  engine.unchecked = true;
  engine.support = { region: 'CN' };
  const runner = startRunner(engine);
  const stopped = runner.stop.bind(runner);
  let closing: Promise<void> | undefined;
  const close = () =>
    (closing ??= (async () => {
      await stopped();
      await db.$client.end();
      await consoleDb.$client.end();
    })());
  t.after(close);
  const login = {
    local: true as const,
    key: randomUUID() + randomUUID(),
    server: { idleMs: 3_600_000, maxMs: 3_600_000, signup: true }
  };
  const chat = chatRoutes(engine, login, runner.wake);
  const app = consoleRoutes({ db: consoleDb, prices, oncall: { plan: () => undefined, ...oncall }, evidence });
  const signIn = async (role: 'duty' | 'ops' | 'admin') => {
    const who = await addOperator(role);
    const open = browser(app, '/api', 'console');
    const answer = await open('/login', { body: who });
    if (answer.status !== 200) throw new Error(`console login ${answer.status} ${answer.text}`);
    return Object.assign(open, { who });
  };
  return {
    db,
    consoleDb,
    engine,
    app,
    close,
    signIn,
    page: () => browser(chat, '', 'chat'),
    // An account somebody made on the server, logged in, with the current notice agreed to unless told otherwise.
    async user({ agreed = true, contact = false } = {}) {
      await reportSettings(db, { notice: signupNoticeVersion });
      const name = newName();
      const password = 'sample-password';
      await createAccount(db, name, password, 'CN', {
        after: async (tx, user) => {
          if (agreed) await recordRegistration(tx, user, signupNoticeVersion);
        }
      });
      if (contact)
        await rows(
          sql`update registrations set contact_name='小林',contact_phone='13800000000' where user_id=${`local:${name}`}`
        );
      const page = browser(chat, '', 'chat');
      const answer = await page('/login', { body: { user: name, password } });
      if (answer.status !== 200) throw new Error(`login ${answer.status}`);
      return { name, id: `local:${name}`, password, page };
    },
    // Somebody who came with Apple and is logged in on a phone (MOMO-US-615).
    async joined(subject = `001234.${randomUUID()}`) {
      await reportSettings(db, { notice: signupNoticeVersion });
      const id = await createAppleAccount(db, subject, 'CN', {
        after: (tx, user) => recordRegistration(tx, user, signupNoticeVersion, 'open')
      });
      await openSession(db, id, randomUUID(), new Date(Date.now() + 3_600_000), 'CN', undefined, undefined, {
        type: 'ios'
      });
      return { name: id.slice('local:'.length), id, subject };
    }
  };
}
export async function say(page: Browser, input: string, conversation?: string) {
  const id = conversation ?? (await page('/conversations', { method: 'POST' })).body.id;
  const client = randomUUID();
  const sent = await page(`/conversations/${id}/turns`, { body: { client_message_id: client, input } });
  return { conversation: id as string, client, sent };
}
export async function until<T>(read: () => Promise<T | undefined | false>, what = 'condition'): Promise<T> {
  for (let i = 0; i < 200; i++) {
    const value = await read();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error(`timed out: ${what}`);
}
export const answered = (id: string) =>
  until(
    async () =>
      (
        await rows(
          sql`select id,kind,reply_id from turns where user_id=${id} and state='committed' order by source_no desc`
        )
      )[0],
    'reply'
  );

// The robot of a chat group. `answer` is what it says to a message, and `silent` keeps it from answering at all.
export async function group(t: TestContext) {
  const messages: string[] = [];
  const state = { answer: { code: 0 } as object, silent: false };
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    messages.push(body);
    if (!state.silent) response.end(JSON.stringify(state.answer));
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return { messages, state, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook` };
}
