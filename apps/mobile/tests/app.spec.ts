import { beforeEach, expect, test, vi } from 'vitest';
import { signupNoticeVersion } from '@meetmomo/momo-contract';
import type { Receipt } from '../src/app.ts';
import { appCopy } from '../src/copy.ts';

// MOMO-US-611 AC 5, 7 and 604 AC 5: whose things stay on the phone. The phone's own storage and network are stand-ins.
const phone = vi.hoisted(() => ({
  kept: new Map<string, string>(),
  files: new Set<string>(),
  refuses: false,
  answer: (() => Response.json({})) as (path: string, body?: any) => Response
}));
vi.mock('expo-constants', () => ({
  default: { expoConfig: { version: '1.0.0', extra: { server: 'https://momo.test', apple: true } } }
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock('expo-file-system', () => ({
  Paths: {
    document: '/documents',
    cache: {
      list: () =>
        [...phone.files]
          .filter(path => path.startsWith('/cache/'))
          .map(path => ({ name: path.slice('/cache/'.length), delete: () => phone.files.delete(path) }))
    }
  },
  File: class {
    path: string;
    constructor(...parts: string[]) {
      this.path = parts.join('/');
    }
    get exists() {
      return phone.files.has(this.path);
    }
    create() {
      phone.files.add(this.path);
    }
  }
}));
vi.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
  getItemAsync: async (name: string) => phone.kept.get(name) ?? null,
  setItemAsync: async (name: string, value: string) => {
    if (phone.refuses) throw new Error('A required entitlement is not present.');
    phone.kept.set(name, value);
  },
  setItem: (name: string, value: string) => void phone.kept.set(name, value),
  deleteItemAsync: async (name: string) => void phone.kept.delete(name)
}));
vi.mock('expo/fetch', () => ({
  fetch: async (url: string, { body }: RequestInit) =>
    phone.answer(url.replace('https://momo.test/api/v1', ''), body && JSON.parse(String(body)))
}));
vi.mock('react-native', () => ({ Platform: { OS: 'ios', Version: '27.1' } }));
vi.mock('../modules/voice/index.ts', () => ({ voice: { phone: 'iPhone18,1' } }));

const later = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const server = (path: string, body?: any) => {
  if (['/login', '/register', '/login/apple', '/register/apple'].includes(path))
    return Response.json({
      user: body.user ?? 'local:apple-abcdefghjk',
      login: crypto.randomUUID(),
      access: 'access',
      accessExpires: later(15),
      refresh: 'refresh',
      refreshExpires: later(9999)
    });
  if (path === '/conversations') return Response.json({ user: 'xiaoyu', conversations: [] });
  // Everyone here has one already.
  if (path === '/recovery-code') return Response.json({ error: 'not_allowed', retry: false }, { status: 403 });
  return new Response(null, { status: 204 });
};
const ended = () => Response.json({ error: 'signed_out', retry: false }, { status: 401 });

beforeEach(() => {
  phone.kept.clear();
  phone.files.clear();
  phone.refuses = false;
  phone.answer = server;
  vi.resetModules();
});
const start = async () => {
  const app = await import('../src/app.ts');
  await app.open();
  return app;
};
const draft = { text: '还没发出去的话' };

test('611.7 · 发送时登录失效：同一个人重新登录，字还在，回到原来的会话', async () => {
  const app = await start();
  await app.signIn('xiaoyu', 'secret-one', '手机');
  await app.reloadAccount();
  app.visited('conversation');
  phone.answer = ended;
  await expect(app.client.call('GET', '/conversations')).rejects.toThrow();
  expect(app.current()).toMatchObject({ stage: 'signed_out', expired: true });
  await app.drafts.write('conversation', draft);
  phone.answer = server;
  await app.signIn('xiaoyu', 'secret-one', '手机');
  expect(await app.drafts.read('conversation')).toEqual(draft);
  expect(app.current()).toMatchObject({ stage: 'signed_in', expired: false, last: 'conversation' });
});

test('611.7 · 手机的安全存储拒绝保存：不算登录成功，说得出原因，好了以后能再登录', async () => {
  const app = await start();
  const { told } = await import('../src/client.ts');
  phone.refuses = true;
  const error = await app.signIn('xiaoyu', 'secret-one', '手机').catch(told);
  expect(error).toMatchObject({ code: 'device', retry: true });
  expect(appCopy['zh-CN'].failures.device).toContain('这台手机');
  expect(app.current().stage).toBe('signed_out');
  phone.refuses = false;
  await app.signIn('xiaoyu', 'secret-one', '手机');
  expect(app.current().stage).toBe('signed_in');
});

test('611.8 · 改了名字，各页马上用新的；答复来晚、已经换人登录时，不写进后一个人的账号', async () => {
  const app = await start();
  await app.signIn('xiaoyu', 'secret-one', '手机');
  const agent = { name: '小满', description: '', style: '', version: 1 };
  phone.answer = (path, body) => (path === '/agent' ? Response.json({ ...body, version: 2 }) : server(path, body));
  await app.saveAgent(agent);
  expect(app.current().account).toBeUndefined();
  await app.reloadAccount();
  await app.saveAgent({ ...agent, version: 2 });
  expect(app.current().account).toMatchObject({ user: 'xiaoyu', agent: { name: '小满' } });
  const onItsWay = Promise.withResolvers<Response>();
  phone.answer = (path, body) =>
    path === '/agent'
      ? (onItsWay.promise as unknown as Response)
      : path === '/conversations'
        ? Response.json({ user: 'laowang', conversations: [] })
        : server(path, body);
  const late = app.saveAgent({ ...agent, name: '团子', version: 2 });
  await app.signIn('laowang', 'secret-two', '手机');
  await app.reloadAccount();
  onItsWay.resolve(Response.json({ ...agent, name: '团子', version: 3 }));
  await late;
  expect(app.current().account).toEqual({ user: 'laowang', conversations: [] });
});

const typing = { name: '小满', description: '养了一盆薄荷', style: '' };
const named = { name: '小陈', phone: '139 1111 2222' };
test.each([
  ['611.8 · 写了一半的名字和介绍', 'profileDraft', { known: [{ ...typing, name: 'Momo' }], now: typing }],
  ['404.7 · 写了一半的紧急联系人', 'contactDraft', { known: [{ ...named, name: '小林' }], now: named }]
] as const)('%s：登录失效时留着，只给同一个人，不存到手机上；自己返回或退出就没有', async (_, page, draft) => {
  const app = await start();
  const typed = app[page] as { read(): unknown; leave(draft?: unknown): void };
  const enter = async (user = 'xiaoyu') => {
    await app.signIn(user, 'secret-one', '手机');
    if (user === 'xiaoyu') await app.reloadAccount();
  };
  const expire = async () => {
    phone.answer = ended;
    await expect(app.client.call('GET', '/conversations')).rejects.toThrow();
    phone.answer = server;
    typed.leave(draft);
  };
  await enter();
  typed.leave(draft);
  expect(typed.read()).toBeUndefined();
  await expire();
  expect([...phone.kept.keys()]).toEqual([]);
  await enter();
  expect(typed.read()).toEqual(draft);
  await app.signOut();
  await enter();
  expect(typed.read()).toBeUndefined();
  await expire();
  await enter('laowang');
  expect(typed.read()).toBeUndefined();
  await enter();
  expect(typed.read()).toBeUndefined();
});

test('404.7 · 换了紧急联系人：App 只记得有这么一个，名字和电话不存到手机上；没换成或者已经换人登录，就不说换好了', async () => {
  const app = await start();
  const contact = { name: '小陈', phone: '139 1111 2222' };
  const sent: object[] = [];
  let answer: () => Response = () => new Response(null, { status: 204 });
  let user = 'xiaoyu';
  phone.answer = (path, body) => {
    if (path === '/conversations') return Response.json({ user, conversations: [], contact: 'check' });
    if (path !== '/contact') return server(path, body);
    sent.push(body);
    return answer();
  };
  await app.signIn(user, 'secret-one', '手机');
  await app.reloadAccount();
  answer = () => Response.json({ error: 'invalid_request', retry: false }, { status: 400 });
  await expect(app.saveContact(contact)).rejects.toMatchObject({ code: 'invalid_request' });
  expect(app.current().account?.contact).toBe('check');
  answer = () => new Response(null, { status: 204 });
  await app.saveContact(contact);
  expect(sent).toEqual(Array(2).fill({ contact, agreed: true }));
  expect(app.current().account?.contact).toBe('given');
  expect(JSON.stringify([[...phone.kept], [...phone.files], app.current()])).not.toMatch(/小陈|139 1111/);
  const onItsWay = Promise.withResolvers<Response>();
  answer = () => onItsWay.promise as unknown as Response;
  const late = app.saveContact(contact);
  await app.signIn((user = 'laowang'), 'secret-two', '手机');
  await app.reloadAccount();
  onItsWay.resolve(new Response(null, { status: 204 }));
  await late;
  expect(app.current().account).toMatchObject({ user: 'laowang', contact: 'check' });
});

test('505 · 写到一半的投诉：登录失效后同一个人还看得到，不存到手机上；退出、全部删除或换人登录就没有', async () => {
  const app = await start();
  const draft = { kind: 'complaint', category: 'privacy', text: '我看到了别人的聊天' } as const;
  const enter = async (user = 'xiaoyu') => {
    await app.signIn(user, 'secret-one', '手机');
    if (user === 'xiaoyu') await app.reloadAccount();
  };
  const expire = async () => {
    phone.answer = ended;
    await expect(app.client.call('GET', '/conversations')).rejects.toThrow();
    phone.answer = server;
  };
  await enter();
  app.complaintDraft.keep(draft);
  expect([...phone.kept.values()].join()).not.toContain(draft.text);
  await expire();
  await enter();
  expect(app.complaintDraft.read()).toEqual(draft);
  await app.signOut();
  expect(app.complaintDraft.read()).toBeUndefined();
  await enter();
  app.complaintDraft.keep(draft);
  await expire();
  await enter('laowang');
  expect(app.complaintDraft.read()).toBeUndefined();
  app.complaintDraft.keep(draft);
  await app.eraseAll(async () => ({ user: 'laowang' }) as Receipt);
  expect(app.complaintDraft.read()).toBeUndefined();
});

test('614.5 · 一页画不出来也记下来，下次打开时报告一次，不带出错的文字', async () => {
  let app = await start();
  await app.signIn('xiaoyu', 'secret-one', '手机');
  app.noteCrash(new TypeError('小雨说：今天很难过'));
  vi.resetModules();
  const told: unknown[] = [];
  phone.answer = (path, body) => (path === '/crashes' && told.push(body), server(path, body));
  app = await start();
  await vi.waitFor(() => expect(phone.kept.has('crash')).toBe(false));
  expect(told).toMatchObject([{ app: 'ios/1.0.0', error: 'TypeError' }]);
  expect(JSON.stringify(told)).not.toContain('小雨');
  expect(app.current().stage).toBe('signed_in');
});

test('604.5 · 登录失效后换一个人登录：看不到前一个人的字和会话', async () => {
  const app = await start();
  await app.signIn('xiaoyu', 'secret-one', '手机');
  await app.reloadAccount();
  app.visited('conversation');
  await app.drafts.write('conversation', draft);
  phone.answer = ended;
  await expect(app.client.call('GET', '/conversations')).rejects.toThrow();
  phone.answer = server;
  await app.signIn('laowang', 'secret-two', '手机');
  expect(await app.drafts.read('conversation')).toBeUndefined();
  expect(app.current().last).toBeUndefined();
  expect(app.current().account).toBeUndefined();
});

test('604.5 · 前一个人的会话列表来晚了：换了人登录或已经退出，都不显示', async () => {
  const app = await start();
  await app.signIn('xiaoyu', 'secret-one', '手机');
  const slow = async () => {
    let arrive!: () => void;
    const answer = new Promise(resolve => {
      arrive = () => resolve(Response.json({ user: 'xiaoyu', conversations: [{ id: 'hers' }] }));
    });
    let asked = false;
    phone.answer = (path, body) => {
      if (path !== '/conversations') return server(path, body);
      asked = true;
      return answer as unknown as Response;
    };
    const late = app.reloadAccount();
    await vi.waitFor(() => expect(asked).toBe(true));
    phone.answer = server;
    return async () => (arrive(), late);
  };
  let arrive = await slow();
  await app.signOut();
  await arrive();
  expect(app.current().account).toBeUndefined();
  await app.signIn('xiaoyu', 'secret-one', '手机');
  arrive = await slow();
  await app.signOut();
  await app.signIn('laowang', 'secret-two', '手机');
  await arrive();
  expect(app.current()).toMatchObject({ stage: 'signed_in', account: undefined });
  await app.signOut();
  await app.signIn('xiaoyu', 'secret-one', '手机');
  await app.reloadAccount();
  expect(app.current().account?.user).toBe('xiaoyu');
});

test('611.3 · 退出后手机上什么都不剩；重装后从头开始，换版本照旧登录着', async () => {
  let app = await start();
  await app.signIn('xiaoyu', 'secret-one', '手机');
  await app.agreed.write('自己的服务');
  await app.drafts.write('conversation', draft);
  vi.resetModules();
  app = await start();
  expect(app.current().stage).toBe('signed_in');
  phone.files.clear();
  vi.resetModules();
  app = await start();
  expect(app.current().stage).toBe('signed_out');
  expect([...phone.kept.keys()]).toEqual([]);
  await app.signIn('xiaoyu', 'secret-one', '手机');
  await app.drafts.write('conversation', draft);
  await app.signOut();
  expect([...phone.kept.keys()]).toEqual([]);
});

test('615 · 退出时服务器没有确认：手机照样清空，登录页说一次，换谁登录以后都不再说', async () => {
  const app = await start();
  await app.signIn('xiaoyu', 'secret-one', '手机');
  await app.signOut();
  expect(app.current()).toMatchObject({ stage: 'signed_out', untold: false });
  await app.signIn('xiaoyu', 'secret-one', '手机');
  phone.answer = (path, body) =>
    path === '/logout' ? Response.json({ error: 'busy', retry: true }, { status: 503 }) : server(path, body);
  await app.signOut();
  expect(app.current()).toMatchObject({ stage: 'signed_out', untold: true });
  expect([...phone.kept.keys()]).toEqual([]);
  phone.answer = server;
  await app.signIn('laowang', 'secret-two', '手机');
  expect(app.current().untold).toBeUndefined();
  await app.signOut();
  expect(app.current().untold).toBe(false);
});
test('611.3 · 退出时一直没有答复，App 被关掉：下次打开已经退出，没发出去的字也不留', async () => {
  let app = await start();
  await app.signIn('xiaoyu', 'secret-one', '手机');
  await app.drafts.write('conversation', draft);
  let asked = false;
  phone.answer = path => {
    asked ||= path === '/logout';
    return new Promise(() => {}) as unknown as Response;
  };
  void app.signOut();
  await vi.waitFor(() => expect(asked).toBe(true));
  expect([...phone.kept.keys()]).toEqual([]);
  phone.answer = server;
  vi.resetModules();
  app = await start();
  expect(app.current().stage).toBe('signed_out');
});

test('611.3 · 退出时还在等答复，这时碰屏幕、打字、同意录音，都不会再写到手机上', async () => {
  let app = await start();
  await app.signIn('xiaoyu', 'secret-one', '手机');
  await app.reloadAccount();
  let asked = false;
  phone.answer = (path, body) => {
    if (path !== '/logout') return server(path, body);
    asked = true;
    return new Promise(() => {}) as unknown as Response;
  };
  // Typed just before the tap, and still on its way to the storage.
  void app.drafts.write('conversation', draft);
  void app.signOut();
  await vi.waitFor(() => expect(asked).toBe(true));
  expect([...phone.kept.keys()]).toEqual([]);
  await app.active();
  await app.drafts.write('conversation', { text: '写了一半的话' });
  await app.agreed.write('momo');
  expect([...phone.kept.keys()]).toEqual([]);
  phone.answer = server;
  vi.resetModules();
  app = await start();
  expect([app.current().stage, ...phone.kept.keys()]).toEqual(['signed_out']);
});
test('611.3 · 全部删除以后还在等服务器，App 被关掉：手机上只剩查进度的凭证', async () => {
  const app = await start();
  await app.signIn('xiaoyu', 'secret-one', '手机');
  await app.reloadAccount();
  await app.active();
  await app.drafts.write('conversation', draft);
  let asked = false;
  phone.answer = path => {
    asked ||= path === '/logout';
    return new Promise(() => {}) as unknown as Response;
  };
  const receipt = { id: 'receipt', proof: 'proof', user: 'xiaoyu' } as unknown as Receipt;
  void app.eraseAll(async () => receipt);
  await vi.waitFor(() => expect(asked).toBe(true));
  expect([...phone.kept.keys()]).toEqual(['receipt']);
});
test('615 · 退出还在等答复时别人登录了：后来的人留着，登录页不说前一个人的退出，他写的字也照样保存', async () => {
  const app = await start();
  await app.signIn('xiaoyu', 'secret-one', '手机');
  await app.reloadAccount();
  app.visited('conversation');
  const answer = Promise.withResolvers<Response>();
  let over = false;
  phone.answer = (path, body) => {
    if (path === '/logout') over = true;
    return path === '/logout' ? (answer.promise as unknown as Response) : over ? ended() : server(path, body);
  };
  const leaving = app.signOut();
  await vi.waitFor(() => expect(over).toBe(true));
  // The chat page is still there and asks again. The server says that the login is over.
  await expect(app.client.call('GET', '/conversations')).rejects.toThrow();
  expect(app.current()).toMatchObject({ stage: 'signed_out', expired: false, untold: false, last: undefined });
  phone.answer = server;
  await app.signIn('laowang', 'secret-two', '手机');
  answer.reject(new TypeError('Network request failed'));
  await leaving;
  expect(app.current()).toMatchObject({ stage: 'signed_in', untold: undefined });
  expect(await app.client.user()).toBe('laowang');
  await app.drafts.write('conversation', draft);
  expect([...phone.kept.keys()].sort()).toEqual(['drafts', 'tokens']);
});
test('615 · 退出没等到答复，但服务器已经说登录停了：不说「没有确认」', async () => {
  const app = await start();
  await app.signIn('xiaoyu', 'secret-one', '手机');
  const answer = Promise.withResolvers<Response>();
  let over = false;
  phone.answer = path => {
    if (path === '/logout') over = true;
    return path === '/logout' ? (answer.promise as unknown as Response) : ended();
  };
  const leaving = app.signOut();
  await vi.waitFor(() => expect(over).toBe(true));
  await expect(app.client.call('GET', '/conversations')).rejects.toThrow();
  answer.reject(new TypeError('Network request failed'));
  await leaving;
  expect(app.current()).toMatchObject({ stage: 'signed_out', untold: false });
});

test('604.5, 612.1 · 换一个人登录，不会沿用前一个人对录音的同意', async () => {
  const app = await start();
  await app.signIn('xiaoyu', 'secret-one', '手机');
  await app.agreed.write('自己的服务');
  expect(await app.agreed.read()).toMatchObject({ receiver: '自己的服务' });
  phone.answer = ended;
  await expect(app.client.call('GET', '/conversations')).rejects.toThrow();
  phone.answer = server;
  await app.signIn('laowang', 'secret-two', '手机');
  expect(await app.agreed.read()).toBeUndefined();
});

test('613.4 · 分享到一半 App 被关掉，导出的文件下次打开和退出时删掉', async () => {
  const left = ['/cache/momo-2026-12-24.json', '/cache/other.json'];
  for (const path of left) phone.files.add(path);
  const app = await start();
  expect([...phone.files].filter(path => path.startsWith('/cache/'))).toEqual(['/cache/other.json']);
  await app.signIn('xiaoyu', 'secret-one', '手机');
  phone.files.add(left[0]!);
  await app.signOut();
  expect(phone.files.has(left[0]!)).toBe(false);
});

test('612.1 · 只有点了通话按钮才直接接通，链接打开的要再点一下', async () => {
  const app = await start();
  expect(app.dialed('conversation')).toBe(false);
  app.dial('conversation');
  expect(app.dialed('another')).toBe(false);
  expect(app.dialed('conversation')).toBe(false);
  app.dial('conversation');
  expect(app.dialed('conversation')).toBe(true);
  expect(app.dialed('conversation')).toBe(false);
});

test('509.1 · 第一次登录显示恢复码，手机上不保存；已经有的不再显示', async () => {
  const app = await start();
  phone.answer = (path, body) =>
    path === '/recovery-code' ? Response.json({ code: 'ABCD-EFGH' }, { status: 201 }) : server(path, body);
  await app.signIn('xiaoyu', 'secret-one', '手机');
  expect(app.current().recoveryCode).toBe('ABCD-EFGH');
  expect([...phone.kept.values()].join()).not.toContain('ABCD-EFGH');
  app.codeKept();
  expect(app.current().recoveryCode).toBeUndefined();
  phone.answer = server;
  await app.signIn('xiaoyu', 'secret-one', '手机');
  expect(app.current()).toMatchObject({ stage: 'signed_in' });
  expect(app.current().recoveryCode).toBeUndefined();
});

const lost = () => {
  throw new TypeError('Network request failed');
};
// What the code was asked for with.
const codes = (answers: (() => Response)[]) => {
  const asked: object[] = [];
  phone.answer = (path, body) => {
    if (path !== '/recovery-code') return server(path, body);
    asked.push(body);
    return answers[asked.length - 1]!();
  };
  return asked;
};
const given = () => Response.json({ code: 'AAAA-BBBB' }, { status: 201 });
const busy = () => Response.json({ error: 'busy', retry: true }, { status: 503 });

test('509.6 · 注册后恢复码的答复丢了：用刚设的口令再要一次，换成新的并显示', async () => {
  const app = await start();
  const asked = codes([lost, given]);
  await app.signUp('xiaoyu', 'secret-one', undefined, '手机');
  expect(asked).toEqual([{}, { password: 'secret-one' }]);
  expect(app.current()).toMatchObject({ stage: 'signed_in', recoveryCode: 'AAAA-BBBB' });
  expect(app.current().codeMissed).toBeFalsy();
});

test('509.6 · 恢复码一直没有答复：照样进得去，写明没能显示。登录时不拿口令去换，免得抄下来的那个失效', async () => {
  const app = await start();
  const asked = codes([lost, busy, lost]);
  await app.signUp('xiaoyu', 'secret-one', undefined, '手机');
  expect(asked).toHaveLength(2);
  expect(app.current()).toMatchObject({ stage: 'signed_in', recoveryCode: undefined, codeMissed: 'unseen' });
  await app.signOut();
  expect(app.current().codeMissed).toBeUndefined();
  await app.signIn('xiaoyu', 'secret-one', '手机');
  expect(asked.slice(2)).toEqual([{}]);
  expect(app.current()).toMatchObject({ stage: 'signed_in', codeMissed: 'unseen' });
  app.codeKept();
  expect(app.current().codeMissed).toBeUndefined();
  // Whoever has one already is told so, and there is nothing to say.
  phone.answer = server;
  await app.signIn('xiaoyu', 'secret-one', '手机');
  expect(app.current().codeMissed).toBeFalsy();
});

test('509.5 · 用恢复码设新口令，答复丢了：再点一次就用新口令登录，并拿到新的恢复码', async () => {
  for (const first of [lost, () => new Response('{"code":'), busy]) {
    vi.resetModules();
    const app = await start();
    const asked: [string, any][] = [];
    phone.answer = first;
    await expect(app.recover('xiaoyu', 'OLD-CODE', 'secret-two', '手机')).rejects.toThrow();
    phone.answer = (path, body) => {
      asked.push([path, body]);
      if (path === '/recover') return no('wrong_password');
      return path === '/recovery-code' ? given() : server(path, body);
    };
    expect(await app.recover('xiaoyu', 'OLD-CODE', 'secret-two', '手机')).toBeUndefined();
    expect(asked.map(([path]) => path)).toEqual(['/recover', '/login', '/recovery-code']);
    expect(asked[1]![1]).toMatchObject({ user: 'xiaoyu', password: 'secret-two' });
    // The account has one that nobody has seen. Only with the password there is another.
    expect(asked[2]![1]).toEqual({ password: 'secret-two' });
    expect(app.current()).toMatchObject({ stage: 'signed_in', recoveryCode: 'AAAA-BBBB' });
    expect([...phone.kept.values()].join()).not.toMatch(/OLD-CODE|secret-two|AAAA-BBBB/);
  }
});

test('509.5 · 答复丢了以后直接去登录，或者新的恢复码一直没有答复：写明用过的那个可能已经失效，不替人换掉', async () => {
  const app = await start();
  const lose = async () => {
    phone.answer = lost;
    await expect(app.recover('xiaoyu', 'OLD-CODE', 'secret-two', '手机')).rejects.toMatchObject({ code: 'offline' });
  };
  await lose();
  phone.answer = server;
  // Nobody else hears of it.
  await app.signIn('laowang', 'secret-one', '手机');
  expect(app.current().codeMissed).toBeUndefined();
  await app.signOut();
  const asked = codes([() => no('changed', 409), lost, lost]);
  await app.signIn('xiaoyu', 'secret-two', '手机');
  expect(asked).toEqual([{}]);
  expect(app.current()).toMatchObject({ stage: 'signed_in', codeMissed: 'used' });
  // Said once.
  phone.answer = server;
  await app.signOut();
  await app.signIn('xiaoyu', 'secret-two', '手机');
  expect(app.current().codeMissed).toBeUndefined();
  await app.signOut();
  await lose();
  phone.answer = (path, body) => {
    if (path === '/recovery-code') return lost();
    return path === '/recover' ? no('wrong_password') : server(path, body);
  };
  await app.recover('xiaoyu', 'OLD-CODE', 'secret-two', '手机');
  expect(app.current()).toMatchObject({ stage: 'signed_in', recoveryCode: undefined, codeMissed: 'used' });
});

test('509.5 · 恢复码真的不对：没丢过答复就不试登录，丢过的每点一次最多试一次，登不上时还是说恢复码不对', async () => {
  const app = await start();
  const asked: string[] = [];
  const refuse = (login: () => Response) => {
    phone.answer = path => {
      asked.push(path);
      return path === '/recover' ? no('wrong_password') : login();
    };
  };
  refuse(given);
  await expect(app.recover('xiaoyu', 'BAD', 'secret-two', '手机')).rejects.toMatchObject({ code: 'wrong_password' });
  phone.answer = lost;
  await expect(app.recover('xiaoyu', 'BAD', 'secret-two', '手机')).rejects.toMatchObject({ code: 'offline' });
  refuse(() => no('wrong_password'));
  // Another name had no try that got lost.
  await expect(app.recover('laowang', 'BAD', 'secret-two', '手机')).rejects.toMatchObject({ code: 'wrong_password' });
  expect(asked).toEqual(['/recover', '/recover']);
  await expect(app.recover('xiaoyu', 'BAD', 'secret-two', '手机')).rejects.toMatchObject({ code: 'wrong_password' });
  expect(asked.slice(2)).toEqual(['/recover', '/login']);
  await expect(app.recover('xiaoyu', 'BAD', 'secret-two', '手机')).rejects.toMatchObject({ code: 'wrong_password' });
  expect(asked.slice(4)).toEqual(['/recover', '/login']);
  // A login that fails for another reason says that one.
  refuse(() => no('too_many', 429));
  await expect(app.recover('xiaoyu', 'BAD', 'secret-two', '手机')).rejects.toMatchObject({ code: 'too_many' });
  expect(app.current().stage).toBe('signed_out');
});

const vouched = { token: 'signed.by.apple', nonce: 'n'.repeat(64), at: 1 };
const no = (error: string, status = 403) => Response.json({ error, retry: false }, { status });
const state = (change = {}) =>
  Response.json({ open: true, notice: signupNoticeVersion, anyone: true, apple: true, ...change });

test('615.1 · 手机上注册：带上同意的说明版本，注册完就登录，拿到恢复码', async () => {
  const app = await start();
  const sent: any[] = [];
  phone.answer = (path, body) => {
    sent.push([path, body]);
    return path === '/recovery-code' ? Response.json({ code: 'AAAA-BBBB' }, { status: 201 }) : server(path, body);
  };
  await app.signUp('xiaoyu', 'secret-one', undefined, '手机');
  expect(sent[0]).toEqual([
    '/register',
    expect.objectContaining({ user: 'xiaoyu', password: 'secret-one', notice: signupNoticeVersion, agreed: true })
  ]);
  expect(sent[0][1]).not.toHaveProperty('invitation');
  expect(app.current()).toMatchObject({ stage: 'signed_in', recoveryCode: 'AAAA-BBBB' });
});

test('615.1 · 注册成功但答复丢了：再点一次就用刚设的口令登录，不会说名字被人用了', async () => {
  const app = await start();
  phone.answer = path => {
    if (path === '/register') throw new TypeError('Network request failed');
    return no('busy', 503);
  };
  await expect(app.signUp('xiaoyu', 'secret-one', undefined, '手机')).rejects.toMatchObject({ code: 'offline' });
  phone.answer = (path, body) => (path === '/register' ? no('name_taken', 409) : server(path, body));
  // A name that was simply taken stays taken.
  await expect(app.signUp('laowang', 'secret-one', undefined, '手机')).rejects.toMatchObject({ code: 'name_taken' });
  // A login that fails says why it failed. Only a password that is not theirs means the name belongs to somebody else.
  const answered = (login: () => Response) => {
    phone.answer = path => (path === '/register' ? no('name_taken', 409) : login());
    return expect(app.signUp('xiaoyu', 'secret-one', undefined, '手机')).rejects;
  };
  await (
    await answered(() => {
      throw new TypeError('Network request failed');
    })
  ).toMatchObject({ code: 'offline' });
  await (await answered(() => no('wrong_password'))).toMatchObject({ code: 'name_taken' });
  phone.answer = (path, body) => (path === '/register' ? no('name_taken', 409) : server(path, body));
  await app.signUp('xiaoyu', 'secret-one', undefined, '手机');
  expect(app.current().stage).toBe('signed_in');
});

test('615.1 · 用邀请码注册，答复丢了、断在一半、服务器正忙或手机存不下，再点一次都能进来', async () => {
  const invited = { invitation: 'AAAA', birthDate: '1990-05-06', contact: { name: '小林', phone: '13800000000' } };
  for (const first of [
    () => {
      throw new TypeError('Network request failed');
    },
    () => new Response('{"user":'),
    () => Response.json({ error: 'busy', retry: true }, { status: 503 }),
    () => {
      phone.refuses = true;
      return server('/register', { user: 'xiaoyu' });
    }
  ]) {
    vi.resetModules();
    phone.refuses = false;
    const app = await start();
    phone.answer = first;
    await expect(app.signUp('xiaoyu', 'secret-one', invited, '手机')).rejects.toThrow();
    phone.refuses = false;
    // The code is looked at before the name, and by now it is used up.
    phone.answer = (path, body) => (path === '/register' ? no('invitation_refused') : server(path, body));
    await app.signUp('xiaoyu', 'secret-one', invited, '手机');
    expect(app.current().stage).toBe('signed_in');
    await app.signOut();
  }
  // Without a signup before it, a refused code is just that.
  vi.resetModules();
  const app = await start();
  phone.answer = (path, body) => (path === '/register' ? no('invitation_refused') : server(path, body));
  await expect(app.signUp('xiaoyu', 'secret-one', invited, '手机')).rejects.toMatchObject({
    code: 'invitation_refused'
  });
});

test('615.3 · 没注册过的 Apple 账户先去看说明，注册关着就直接说；登录后不要恢复码', async () => {
  const app = await start();
  const asked: string[] = [];
  phone.answer = (path, body) => {
    asked.push(path);
    if (path === '/register') return state({ open: false });
    return path === '/login/apple' ? no('signup_needed') : server(path, body);
  };
  await app.askSignup();
  expect(app.signupOffered(app.current())).toBe('closed');
  await expect(app.signInWithApple(vouched, '手机')).rejects.toMatchObject({ code: 'signup_needed' });
  phone.answer = (path, body) => {
    asked.push(path);
    if (path === '/register') return state();
    return path === '/login/apple' ? no('signup_needed') : server(path, body);
  };
  await app.askSignup();
  expect(await app.signInWithApple(vouched, '手机')).toBe(false);
  expect(app.current()).toMatchObject({ stage: 'signed_out', vouched });
  // It is a login as good as a password while it lasts, so it is not written down.
  expect(JSON.stringify([...phone.kept])).not.toContain('signed.by.apple');
  await app.signUpWithApple(vouched, undefined, '手机');
  expect(app.current()).toMatchObject({ stage: 'signed_in', vouched: undefined, recoveryCode: undefined });
  expect(asked).not.toContain('/recovery-code');
});

test('615.4 · 第一次就连不上时说得出原因，不会只剩一个登录框；说明旧了就不带 Apple 用户去同意', async () => {
  const app = await start();
  phone.answer = () => {
    throw new TypeError('Network request failed');
  };
  expect(await app.askSignup()).toMatchObject({ code: 'offline', retry: true });
  phone.answer = () => no('not_found', 404);
  expect(await app.askSignup()).toBeUndefined();
  phone.answer = path => (path === '/register' ? state({ notice: '2099-01-01' }) : no('signup_needed'));
  expect(await app.askSignup()).toBeUndefined();
  await expect(app.signInWithApple(vouched, '手机')).rejects.toMatchObject({ code: 'notice_changed' });
  expect(app.current().vouched).toBeUndefined();
});

test('615.4 · 说明比 App 新就请人更新；旧服务器没有注册；一时连不上时保持原样', async () => {
  const app = await start();
  const offered = async (answer: () => Response) => {
    phone.answer = answer;
    await app.askSignup();
    return app.signupOffered(app.current());
  };
  expect(await offered(() => state())).toBe('open');
  expect(await offered(() => state({ notice: '2099-01-01' }))).toBe('outdated');
  expect(
    await offered(() => {
      throw new TypeError('Network request failed');
    })
  ).toBe('outdated');
  expect(await offered(() => no('not_found', 404))).toBe('closed');
});

test('615.6 · 没有口令的账号看不到口令和恢复码；旧服务器没说就照旧显示', async () => {
  const app = await start();
  await app.signIn('xiaoyu', 'secret-one', '手机');
  const seen = async (signIn?: string[]) => {
    phone.answer = () => Response.json({ user: 'xiaoyu', conversations: [], ...(signIn && { signIn }) });
    await app.reloadAccount();
    return [app.hasPassword(app.current()), app.usesApple(app.current())];
  };
  // Until the server has said, neither is offered.
  expect([app.hasPassword(app.current()), app.usesApple(app.current())]).toEqual([false, false]);
  expect(await seen()).toEqual([true, false]);
  expect(await seen(['password'])).toEqual([true, false]);
  expect(await seen(['apple'])).toEqual([false, true]);
});

test('615.7 · 服务器先删完再答复：等答复时别的请求被拒，不会说登录失效；真没删成才说', async () => {
  const app = await start();
  const receipt = { user: 'xiaoyu', id: 'id', proof: 'proof', apple: 'ended' as const };
  const seen: string[] = [];
  const poll = () => app.client.call('GET', '/memory').catch(() => seen.push(app.current().stage));
  await app.signIn('xiaoyu', 'secret-one', '手机');
  phone.answer = ended;
  await app.eraseAll(async () => {
    await poll();
    return receipt;
  });
  expect(seen).toEqual(['signed_in']);
  expect(app.current()).toMatchObject({ stage: 'deleted', expired: false, receipt });
  phone.answer = server;
  await app.signIn('xiaoyu', 'secret-one', '手机');
  phone.answer = ended;
  await expect(
    app.eraseAll(async () => {
      await poll();
      throw new TypeError('Network request failed');
    })
  ).rejects.toThrow();
  expect(app.current()).toMatchObject({ stage: 'signed_out', expired: true });
  // And from then on it is said again.
  phone.answer = server;
  await app.signIn('xiaoyu', 'secret-one', '手机');
  phone.answer = ended;
  await poll();
  expect(app.current()).toMatchObject({ stage: 'signed_out', expired: true });
});
