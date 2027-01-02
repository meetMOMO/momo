import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { accessCopy, contactCopy, feedbackCopy, memoryCopy } from '@meetmomo/momo-wording';
import { Failure, type Client } from '../src/client.ts';
import { openLine, type CallView, type Dial, type Line, type Sound } from '../src/line.ts';
import { show } from './page.ts';

// What single pages do by themselves (MOMO-US-509, 611, 612). The phone and the server are stand-ins.
const phone = vi.hoisted(() => ({
  spoken: [] as string[],
  pushed: [] as unknown[],
  // What a page was opened with.
  params: {} as object,
  app: {} as object,
  // Whoever wants to know that the app came to the front or left it.
  front: new Set<(state: string) => void>(),
  back: [] as (() => boolean)[],
  language: 'zh',
  state: {} as object,
  // What was typed about Momo when the login ended.
  unsaved: undefined as object | undefined,
  // What was typed about the emergency contact when the login ended.
  named: undefined as object | undefined,
  // A complaint that was written and not sent.
  unfiled: undefined as object | undefined,
  // Whether the account has a password.
  password: true,
  // What was said in the conversation.
  replies: [] as object[],
  call: (async () => ({})) as (method: string, path: string, body?: unknown) => Promise<unknown>,
  open: (async () => ({})) as () => Promise<unknown>,
  request: (async () => ({})) as () => Promise<unknown>,
  signIn: (async () => {}) as () => Promise<unknown>,
  signOut: (async () => {}) as () => Promise<unknown>,
  reload: (async () => {}) as () => Promise<unknown>,
  save: (async () => {}) as (edit: object) => Promise<unknown>,
  saveContact: (async () => {}) as (contact: object) => Promise<unknown>,
  opened: [] as string[],
  asked: [] as [string, string, { text: string; onPress?: () => void }[]][]
}));
vi.mock('react', async original => ({ ...(await original<object>()), ...(await import('./page.ts')).hooks }));
vi.mock('react-native', () => {
  const part = (name: string) => Object.assign(() => null, { displayName: name });
  return {
    ...Object.fromEntries(
      ['ActivityIndicator', 'FlatList', 'KeyboardAvoidingView', 'Pressable', 'ScrollView', 'Switch', 'Text']
        .concat(['TextInput', 'View'])
        .map(name => [name, part(name)])
    ),
    Alert: { alert: (...asked: (typeof phone.asked)[number]) => void phone.asked.push(asked) },
    AccessibilityInfo: { announceForAccessibility: (text: string) => void phone.spoken.push(text) },
    AppState: {
      currentState: 'active',
      addEventListener: (_: string, listener: (state: string) => void) => {
        phone.front.add(listener);
        return { remove: () => void phone.front.delete(listener) };
      }
    },
    BackHandler: {
      addEventListener: (_: string, listener: () => boolean) => {
        phone.back.push(listener);
        return { remove: () => void phone.back.splice(phone.back.indexOf(listener), 1) };
      }
    },
    Linking: { openURL: async (address: string) => void phone.opened.push(address) },
    Platform: { OS: 'ios' },
    StyleSheet: { create: (styles: object) => styles },
    useColorScheme: () => 'light',
    useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 })
  };
});
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useIsFocused: () => true,
  useLocalSearchParams: () => ({ id: 'c', ...phone.params }),
  useRouter: () => ({ back() {}, push: (page: unknown) => void phone.pushed.push(page), dismissTo() {} })
}));
vi.mock('expo-router/react-navigation', () => ({ useHeaderHeight: () => 0 }));
vi.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: phone.language }] }));
vi.mock('../src/app.ts', () => ({
  client: {
    call: (method: string, path: string, body?: unknown) => phone.call(method, path, body),
    open: () => phone.open(),
    request: () => phone.request(),
    user: async () => 'local:xiaoyu'
  },
  drafts: { read: async () => undefined, write: async () => {} },
  recover: async () => ((await phone.open()) as { code?: string }).code,
  hasPassword: ({ account }: { account?: object }) => !!account && phone.password,
  codeKept: () => void (phone.app = { ...phone.app, codeMissed: undefined }),
  signOut: () => phone.signOut(),
  useApp: () => ({ ...phone.app, ...phone.state }),
  current: () => ({ ...phone.app, ...phone.state }),
  usesApple: () => false,
  knowAccount: async () => {},
  saveAgent: (edit: object) => phone.save(edit),
  saveContact: (contact: object) => phone.saveContact(contact),
  complaintDraft: { read: () => phone.unfiled, keep: (draft?: object) => void (phone.unfiled = draft) },
  profileDraft: {
    read: () => phone.unsaved,
    leave: (draft?: object) => void (phone.unsaved = 'expired' in phone.state ? draft : undefined)
  },
  contactDraft: {
    read: () => phone.named,
    leave: (draft?: object) => void (phone.named = 'expired' in phone.state ? draft : undefined)
  },
  eraseAll: (ask: () => Promise<unknown>) => ask(),
  forgetVouched() {},
  active: async () => {},
  dial() {},
  agreed: {},
  dialed() {},
  server: 'https://momo.test',
  platform: 'ios',
  version: '1.0.0',
  withApple: false,
  signIn: () => phone.signIn(),
  signupOffered: () => 'closed',
  askSignup: async () => {},
  visited() {},
  reloadAccount: () => phone.reload()
}));
vi.mock('../src/watch.ts', () => ({ useWatch: () => undefined }));
vi.mock('../src/sound.ts', () => ({ microphone: { state: async () => 'granted' }, phoneSound() {} }));
vi.mock('../src/apple.ts', () => ({}));
vi.mock('expo-apple-authentication', () => ({}));
vi.mock('expo-file-system', () => ({}));
vi.mock('expo-sharing', () => ({}));
const { Stack } = await import('expo-router');
const { Running } = await import('../app/call/[id].tsx');
const { default: Chat } = await import('../app/chat/[id].tsx');
const { default: Recover } = await import('../app/recover.tsx');
const { default: Help } = await import('../app/settings/help.tsx');
const { default: Password } = await import('../app/settings/password.tsx');
const { default: Recovery } = await import('../app/settings/recovery.tsx');
const { default: Settings } = await import('../app/settings/index.tsx');
const { default: LoginPage } = await import('../app/login.tsx');
const { default: Momo } = await import('../app/settings/momo.tsx');
const { default: Memory, Deletion } = await import('../app/settings/memory.tsx');
const { default: DevicesPage, Link, Login } = await import('../app/settings/devices.tsx');
const { default: VoicePage } = await import('../app/settings/voice.tsx');
const { Choices } = await import('../src/choices.tsx');
const { Feedback } = await import('../src/feedback.tsx');
const { CodeCard, CodeMissed } = await import('../src/recovery.tsx');
const { Button, Field, Problem, Toggle, Words } = await import('../src/ui.tsx');
const { agent: agentText, devices: devicesText, failed, protection, ui } = await import('../src/text.ts');
const { FlatList, Pressable } = await import('react-native');
const { appCopy } = await import('../src/copy.ts');

let page: ReturnType<typeof show>;
beforeEach(() => {
  Object.assign(phone, { spoken: [], back: [], pushed: [], opened: [], asked: [], app: {}, language: 'zh', state: {} });
  phone.params = {};
  phone.reload = phone.save = async () => {};
  phone.unsaved = phone.named = phone.unfiled = undefined;
  phone.password = true;
  vi.useFakeTimers();
});
afterEach(() => {
  page.close();
  vi.useRealTimers();
});
const options = () => Object.assign({}, ...page.all(Stack.Screen).map(({ props }) => props.options));

// A server that is there or not, and whose news arrive as they do in the app.
function server() {
  phone.replies = [];
  const mine = {
    on: true,
    calls: 'works' as 'works' | 'fails',
    asked: 0,
    replies: phone.replies,
    news: () => {},
    // What another phone or page did to the account.
    account: (() => {}) as (marks: object) => void,
    // What GET /memory says, and how often it was asked.
    memory: (): object => ({ enabled: false, candidates: [] }),
    looked: 0
  };
  const reach = () => {
    if (!mine.on) throw new Failure('offline', true);
  };
  phone.request = async () => {
    reach();
    const body = new ReadableStream({
      start(controller) {
        const tell = (event: string, data: object) =>
          controller.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        mine.news = () => tell('change', { revision: 1 });
        mine.account = marks => tell('account', marks);
        mine.news();
      }
    });
    return { body };
  };
  phone.call = async (_, path) => {
    if (path === '/channels') mine.asked++;
    if (path === '/memory') mine.looked++;
    reach();
    if (path === '/memory') return mine.memory();
    if (path !== '/channels') {
      const replies = mine.replies.slice(Number(path.split('after=')[1]));
      return { replies, pending: [], cursor: mine.replies.length, more: false, dataVersion: 1 };
    }
    if (mine.calls === 'fails') throw new Failure('busy', true);
    return { available: { input: true } };
  };
  const reply = (text: string) => {
    const id = String(mine.replies.length);
    mine.replies.push({ reply_id: id, client_message_id: id, input: '在吗', reply: text, kind: 'normal' });
    mine.news();
  };
  return { mine, reply };
}

test('308 · 在网页上回答过 Momo 主动问的那一句，手机上打开会话也看得到它问了什么，还在等回复的也一样', async () => {
  const { mine, reply } = server();
  reply('那就好。');
  reply('在。');
  Object.assign(mine.replies[0]!, { input: '还行吧', asked: '昨天的面试顺利吗？' });
  const turns = phone.call;
  const waits = { client_message_id: 'w', state: 'queued', input: '挺好的', asked: '昨天的体检顺利吗？' };
  phone.call = async (method, path) =>
    path.includes('/turns') ? { ...((await turns(method, path)) as object), pending: [waits] } : turns(method, path);
  page = show(Chat);
  await settled();
  const [list] = page.all(FlatList);
  const lines = list!.props.data.map((item: object) => {
    const { type: Line, props } = list!.props.renderItem({ item });
    const line = show(() => Line(props));
    return line.all(Words).map(({ props }) => props.children);
  });
  expect(lines[0].slice(0, 2)).toEqual(['昨天的面试顺利吗？', '那就好。']);
  expect(lines[1][0]).toBe('在。');
  expect(lines[2][0]).toBe('昨天的体检顺利吗？');
});

test('611.7, 612.1 · 没有网时打开会话，网络回来后通话按钮自己出现，空的会话也一样', async () => {
  const { mine } = server();
  mine.on = false;
  page = show(Chat);
  await vi.advanceTimersByTimeAsync(3000);
  expect(options().headerRight()).toBeNull();
  mine.on = true;
  await vi.waitFor(() => expect(options().headerRight()).not.toBeNull(), 20_000);
});
test('612.1 · 服务器一直说不出能不能通话时，来了新回复才再问，不会不停地问', async () => {
  const { mine, reply } = server();
  mine.calls = 'fails';
  page = show(Chat);
  await vi.advanceTimersByTimeAsync(10_000);
  const before = mine.asked;
  expect(before).toBeLessThanOrEqual(2);
  reply('在。');
  await vi.advanceTimersByTimeAsync(10_000);
  expect(mine.asked).toBe(before + 1);
  mine.calls = 'works';
  reply('刚坐完一个纸箱。');
  await vi.waitFor(() => expect(options().headerRight()).not.toBeNull());
});
test('611.6 · 打开会话时不念以前的回复，之后来的念一遍', async () => {
  const { reply } = server();
  reply('以前的');
  page = show(Chat);
  await vi.advanceTimersByTimeAsync(1000);
  expect(phone.spoken).toEqual([]);
  reply('新的');
  await vi.waitFor(() => expect(phone.spoken).toEqual(['新的']));
  reply('又一条');
  await vi.advanceTimersByTimeAsync(1000);
  expect(phone.spoken).toEqual(['新的', '又一条']);
});

test('113.6 · 长期记忆关着、没有等确认的、或者问不到时，聊天页上什么都没有', async () => {
  const { mine, reply } = server();
  const proposed = [{ id: 'a', kind: 'event', state: 'proposed' }];
  const lines = () => page.all(Words).filter(({ props }) => String(props.children).includes('等你确认'));
  mine.memory = () => ({ enabled: true, candidates: proposed });
  page = show(Chat);
  await vi.waitFor(() => expect(lines()).toHaveLength(1));
  const answers: (() => object)[] = [
    () => ({ enabled: false, candidates: proposed }),
    () => ({ enabled: true, candidates: [] }),
    () => {
      throw new Failure('busy', true);
    }
  ];
  for (const answer of answers) {
    mine.memory = answer;
    reply('嗯。');
    await vi.waitFor(() => expect(lines()).toEqual([]));
    mine.memory = () => ({ enabled: true, candidates: proposed });
    reply('在。');
    await vi.waitFor(() => expect(lines()).toHaveLength(1));
  }
});

test('113.6 · 在网页上关掉长期记忆或者删了东西，手机聊天页上的那行字马上重新问，别的变化不问', async () => {
  const { mine } = server();
  const lines = () => page.all(Words).filter(({ props }) => String(props.children).includes('等你确认'));
  mine.memory = () => ({ enabled: true, candidates: [{ id: 'a', kind: 'event', state: 'proposed' }] });
  page = show(Chat);
  await vi.waitFor(() => expect(lines()).toHaveLength(1));
  const marks = { settings: 'on', conversations: 'one', data: 1 };
  mine.account(marks);
  mine.account({ ...marks, conversations: 'two' });
  await vi.advanceTimersByTimeAsync(5000);
  expect(mine.looked).toBe(1);
  mine.memory = () => ({ enabled: false, candidates: [] });
  mine.account({ ...marks, settings: 'off' });
  await vi.waitFor(() => expect(lines()).toEqual([]));
  mine.account({ ...marks, settings: 'off', data: 2 });
  await vi.waitFor(() => expect(mine.looked).toBe(3));
});

// A call that does what the test says.
function calling(view: CallView) {
  let drawn = () => {};
  const line = { get: () => view, subscribe: (draw: () => void) => ((drawn = draw), () => {}) } as unknown as Line;
  const change = (next: Partial<CallView>) => {
    view = { ...view, ...next };
    drawn();
  };
  return { line, change };
}
test('013.2 · Momo 在说时通话页写着「AI 合成声音」，不说时没有；读屏每次通话只念一次', () => {
  const label = ui('syntheticVoice');
  expect(label).toBe('AI 合成声音');
  const marks = () => page.all(Words).filter(({ props }) => props.children === label);
  let now = calling({ phase: 'listening' });
  page = show(() => Running({ line: now.line, speech: true, again() {} }));
  expect([marks(), phone.spoken]).toEqual([[], []]);
  for (const said of ['在。', '你说。', '我听着。']) {
    now.change({ phase: 'speaking', said });
    expect(marks().map(({ props }) => props.kind)).toEqual(['note']);
    now.change({ phase: 'listening' });
    expect(marks()).toEqual([]);
  }
  expect(phone.spoken).toEqual([label]);
  // Called again on the same page.
  const { change } = now;
  now = calling({ phase: 'speaking' });
  change({ phase: 'ended' });
  expect(phone.spoken).toEqual([label, label]);
});

test('013.2 · 通话里放歌时不标「AI 合成声音」，歌后面 Momo 开口才标、才念', async () => {
  const label = ui('syntheticVoice');
  const socket = { readyState: 1, send() {}, close() {} } as unknown as ReturnType<Dial>;
  const sound = { start: async () => {}, wait: () => new Promise(() => {}) } as unknown as Sound;
  const client = { server: 'https://momo.test', headers: async () => ({}) } as unknown as Client;
  const line = openLine(client, () => socket, sound, {});
  await line.start();
  const tell = (...messages: object[]) => {
    for (const message of messages) socket.onmessage!({ data: JSON.stringify(message) });
  };
  page = show(() => Running({ line, speech: true, again() {} }));
  // As the server sends a song (apps/api/src/voice/call.ts): with a number that no message has.
  const song = [
    { type: 'speaking', message: 'song', text: '《星空》' },
    { type: 'state', state: 'speaking' }
  ];
  tell({ type: 'ready', call: 'call', resumed: false }, ...song);
  expect(texts()).toContain('《星空》');
  expect([texts().includes(label), phone.spoken]).toEqual([false, []]);
  tell({ type: 'quiet', message: 'song', why: 'done' }, { type: 'state', state: 'listening' });
  tell({ type: 'speaking', message: 'one', text: '在。' }, { type: 'state', state: 'speaking', message: 'one' });
  expect([texts().includes(label), phone.spoken]).toEqual([true, [label]]);
  tell(...song);
  expect(texts()).not.toContain(label);
});

test('612.8 · 断线接回后请用户再说一次的那行字，显示时读屏只念一遍，再断一次才再念', () => {
  const { line, change } = calling({ phase: 'listening', said: '在。' });
  const { sayAgain } = appCopy['zh-CN'].call;
  const lines = () => page.all(Words).filter(({ props }) => props.children === sayAgain);
  page = show(() => Running({ line, speech: true, again() {} }));
  const spoken = () => phone.spoken.filter(said => said === sayAgain);
  expect([lines(), spoken()]).toEqual([[], []]);
  change({ sayAgain: true });
  change({ phase: 'speaking' });
  change({ phase: 'listening' });
  expect(lines()).toHaveLength(1);
  // Not a live region too, or Android would read it a second time.
  expect(lines()[0]!.props.accessibilityLiveRegion).toBeUndefined();
  expect(spoken()).toEqual([sayAgain]);
  change({ phase: 'reconnecting', sayAgain: undefined });
  expect(lines()).toEqual([]);
  change({ phase: 'listening', sayAgain: true });
  expect(spoken()).toEqual([sayAgain, sayAgain]);
});

// Everything that leads away from the page by itself. The router keeps an option until the page says another.
let kept: { headerBackVisible?: boolean; gestureEnabled?: boolean };
beforeEach(() => void (kept = {}));
const waysBack = () => {
  const { headerBackVisible, gestureEnabled } = Object.assign(kept, options());
  return {
    button: headerBackVisible !== false,
    swipe: gestureEnabled !== false,
    android: !phone.back.some(back => back())
  };
};
const [open, shut] = [true, false].map(way => ({ button: way, swipe: way, android: way }));
test.each([
  ['忘了口令', Recover],
  ['在设置里重发', Recovery]
])(
  '509.2 · %s：请求在路上，或新恢复码还没保存时，返回按钮、滑动和安卓的返回键都离不开；没换成就又能返回',
  async (_, Page) => {
    let answer: { resolve: (code: object) => void; reject: (why: Error) => void };
    phone.open = phone.call = () => new Promise((resolve, reject) => (answer = { resolve, reject }));
    page = show(Page);
    // The old code and the new password twice, or the password there is.
    for (const { props } of page.all(Field)) props.onChangeText('secret-two');
    const send = () => page.all(Button)[0]!.props.onPress();
    expect(waysBack()).toEqual(open);
    send();
    expect(waysBack()).toEqual(shut);
    answer!.reject(new Failure('offline', true));
    await vi.waitFor(() => expect(waysBack()).toEqual(open));
    send();
    answer!.resolve({ code: 'ABCD-EFGH' });
    await vi.waitFor(() => expect(page.all(CodeCard)[0]?.props.code).toBe('ABCD-EFGH'));
    await vi.advanceTimersByTimeAsync(0);
    expect(waysBack()).toEqual(shut);
  }
);
test('509.5 · 忘了口令：已经改用新口令登录时，这一页不报错，也不显示空的恢复码', async () => {
  phone.open = async () => ({});
  page = show(Recover);
  for (const { props } of page.all(Field)) props.onChangeText('secret-two');
  page.all(Button)[0]!.props.onPress();
  await vi.advanceTimersByTimeAsync(0);
  expect(page.all(CodeCard)).toEqual([]);
  expect(page.all(Words).filter(({ props }) => props.kind === 'danger')).toEqual([]);
  expect(waysBack()).toEqual(open);
});
test.each(['offline', 'busy'])(
  '509 · 修改口令没有明确答复（%s）：说没能确认；再试时换了新口令也改得成，当前口令真的填错就照常说',
  async code => {
    // The password the account has, as on the server: the one it has already may be set again.
    let kept = 'secret-one';
    let lost: 'after' | 'before' | undefined;
    phone.call = (async (_method: string, _path: string, { current, next }: { current: string; next: string }) => {
      const why = lost;
      lost = undefined;
      if (why === 'before') throw new Failure(code, true);
      if (kept !== current && kept !== next) throw new Failure('wrong_password', false);
      kept = next;
      if (why === 'after') throw new Failure(code, true);
    }) as typeof phone.call;
    const unsure = '没能确认口令改好没有。请检查连接，内容不用改，再试一次。确认以前先别退出登录，新旧口令都留着。';
    const done = '口令已修改，其他窗口的登录已失效。';
    const open = () => {
      page = show(Password);
      const said = () => page.all(Words).flatMap(({ props }) => (props.kind === 'danger' ? [props.children] : []));
      const save = async (current: string, next: string) => {
        const [now, ...fresh] = page.all(Field);
        now!.props.onChangeText(current);
        for (const { props } of fresh) props.onChangeText(next);
        page.all(Button)[0]!.props.onPress();
        await vi.advanceTimersByTimeAsync(0);
        return page.all(Words).some(({ props }) => props.children === done) ? 'done' : said();
      };
      return save;
    };
    let save = open();
    expect(page.all(Words)[0]!.props.children).toContain('恢复码还能用。如果别人可能看到过它，也请换一个恢复码。');
    // Nothing was done, and then it is simply the wrong one.
    lost = 'before';
    expect(await save('secret-one', 'secret-two')).toEqual([unsure]);
    expect(await save('not-the-one', 'secret-two')).toEqual(['当前口令不对。']);
    expect(await save('not-the-one', 'secret-three')).toEqual(['当前口令不对。']);
    // Done, but nobody heard of it. The same again settles it.
    lost = 'after';
    expect(await save('secret-one', 'secret-two')).toEqual([unsure]);
    expect(await save('secret-one', 'secret-two')).toBe('done');
    expect(kept).toBe('secret-two');
    // And so does another one.
    save = open();
    lost = 'after';
    expect(await save('secret-two', 'secret-four')).toEqual([unsure]);
    expect(await save('secret-two', 'secret-five')).toBe('done');
    expect(kept).toBe('secret-five');
  }
);
test.each(['offline', 'busy'])(
  '505 · 提交投诉没有明确答复（%s）：说不确定，字还在，马上重新读名单；被拒绝时照常说',
  async code => {
    const filed: object[] = [];
    let answer: Failure | undefined = new Failure(code, true);
    phone.call = async (method, _path, body) => {
      if (method === 'GET') return [...filed];
      const arrived = !answer || answer.code === code;
      const record = { id: 'a-1', state: 'received', source: 'form', created_at: '2026-12-25T02:00:00Z' };
      if (arrived) filed.push({ ...(body as object), ...record });
      if (answer) throw answer;
      return { id: 'a-1', due_at: '2026-12-28T02:00:00Z', days: 3 };
    };
    page = show(Help);
    await vi.advanceTimersByTimeAsync(0);
    const said = () => page.all(Words).flatMap(({ props }) => (props.kind === 'danger' ? [props.children] : []));
    const shown = () => page.all(Words).map(({ props }) => props.children);
    const submit = async () => {
      page
        .all(Button)
        .find(({ props }) => props.label === '提交')!
        .props.onPress();
      await vi.advanceTimersByTimeAsync(0);
    };
    page.all(Field)[0]!.props.onChangeText('我看到了别人的聊天');
    expect(shown()).not.toContain('a-1');
    await submit();
    expect(said()).toEqual(['不确定提交成功没有。请先看「我提交过的」里有没有这一条，没有再提交一次。说明还在框里。']);
    expect(page.all(Field)[0]!.props.value).toBe('我看到了别人的聊天');
    expect(shown()).toContain('a-1');
    answer = new Failure('limit_reached', false);
    await submit();
    expect(said()).toEqual(['24 小时内最多提交 5 条，请稍后再试。']);
  }
);
test('509.6 · 登录后没能显示恢复码：写明，并能去「换一个恢复码」；账号读到以前不出现', () => {
  phone.app = { stage: 'signed_in', codeMissed: 'unseen' };
  page = show(CodeMissed);
  expect(page.all(Words)).toEqual([]);
  page.close();
  phone.app = { ...phone.app, account: {} };
  page = show(CodeMissed);
  expect(page.all(Words)[0]!.props.children).toContain('没能显示恢复码');
  expect(page.all(Button).map(({ props }) => props.label)).toEqual(['换一个恢复码', '知道了']);
  page.all(Button)[0]!.props.onPress();
  expect(phone.pushed).toEqual(['/settings/recovery']);
  page.close();
  page = show(CodeMissed);
  expect(page.all(Words)).toEqual([]);
  page.close();
  // Whoever reads this has a code in hand, and it may be good for nothing by now.
  phone.app = { ...phone.app, codeMissed: 'used' };
  page = show(CodeMissed);
  expect(page.all(Words)[0]!.props.children).toContain('用过的那个恢复码可能已经失效');
});
test('509.1 · 登录后第一次看到恢复码时，安卓的返回键也关不掉它', () => {
  page = show(() => CodeCard({ code: 'ABCD-EFGH', done() {}, bare: true }));
  expect(waysBack().android).toBe(false);
  page.close();
  expect(phone.back).toEqual([]);
});

test('615 · 退出要等服务器时按钮是忙的，不能再点；服务器没有确认时登录页写明去哪里停用', async () => {
  phone.call = async (_, path) => (path === '/channels' ? { available: {} } : []);
  phone.state = { account: { user: 'local:xiaoyu' } };
  for (const [where, label] of [
    [Settings, ui('logout', { user: 'xiaoyu' })],
    [Help, protection.panel.logout]
  ] as const) {
    const answered = Promise.withResolvers<void>();
    phone.signOut = () => answered.promise;
    page = show(where);
    await settled();
    expect(buttonOf(label)!.busy).toBe(false);
    buttonOf(label)!.onPress();
    expect(buttonOf(label)!.busy).toBe(true);
    answered.resolve();
    await settled();
    expect(buttonOf(label)!.busy).toBe(false);
    page.close();
  }
  phone.state = { untold: true };
  page = show(LoginPage);
  await settled();
  expect(texts()).toContain(own.untold);
  expect(own.untold).toContain(devicesText.title);
  page.close();
  phone.state = { untold: false };
  page = show(LoginPage);
  expect(texts()).not.toContain(own.untold);
});

// The name, the introduction, the style and the voice. `phone.state` is what the server has, once it is read again.
const own = appCopy['zh-CN'];
const agentIs = (agent: object) =>
  void (phone.state = {
    account: { user: 'local:xiaoyu', agent: { name: 'Momo', description: '', style: '', version: 3, ...agent } }
  });
const buttonOf = (label: string) => page.all(Button).find(({ props }) => props.label === label)?.props;
const texts = () => page.all(Words).map(({ props }) => [props.children].flat().join(''));
const written = () => page.all(Field).map(({ props }) => props.value);
const settled = () => vi.advanceTimersByTimeAsync(0);
// Why something did not work, in the places where a page says so.
const reasons = () => page.all(Problem).flatMap(({ props }) => (props.error ? failed(props.error) : []));
test('611.8 · 设置里能改名字、介绍和语气，没存成时写的都还在，说明原因；服务器不能改时没有这一项', async () => {
  phone.call = async () => ({ available: { speech: false } });
  phone.state = { account: { user: 'local:xiaoyu' } };
  page = show(Settings);
  await settled();
  expect(buttonOf(ui('agentSettings'))).toBeUndefined();
  page.close();
  agentIs({});
  page = show(Settings);
  buttonOf(ui('agentSettings'))!.onPress();
  expect(phone.pushed).toEqual(['/settings/momo']);
  page.close();

  page = show(Momo);
  await settled();
  expect(page.all(Field).map(({ props }) => [props.label, props.maxLength])).toEqual([
    [agentText.name, 24],
    [agentText.role, 300],
    [agentText.style, 120]
  ]);
  expect([page.all(Choices), buttonOf(agentText.changeVoice)]).toEqual([[], undefined]);
  expect(buttonOf(agentText.save)!.disabled).toBe(true);
  ['小满', '养了一盆薄荷', '短一点'].forEach((text, i) => page.all(Field)[i]!.props.onChangeText(text));
  const sent: object[] = [];
  for (const [failure, said] of [
    [new Failure('offline', true), own.failures.offline],
    [new Failure('invalid_request', false), agentText.invalidName]
  ] as const) {
    phone.save = async edit => {
      sent.push(edit);
      throw failure;
    };
    buttonOf(agentText.save)!.onPress();
    await settled();
    expect(written()).toEqual(['小满', '养了一盆薄荷', '短一点']);
    expect([...texts(), ...page.all(Problem).map(({ props }) => props.error && failed(props.error))]).toContain(said);
  }
  phone.save = async edit => agentIs({ ...edit, version: 4 });
  buttonOf(agentText.save)!.onPress();
  await settled();
  expect(sent[0]).toEqual({ name: '小满', description: '养了一盆薄荷', style: '短一点', voice: undefined, version: 3 });
  expect(texts()).toContain(agentText.saved);
  expect(buttonOf(agentText.save)!.disabled).toBe(true);
});
test('611.8 · 别处刚改过时不盖掉别处的，写的还在；只是声音换了不算；上次其实存好了就说存好了', async () => {
  phone.call = async () => ({ available: { speech: false } });
  const changed = (agent: object) => {
    phone.save = async () => {
      agentIs(agent);
      throw new Failure('changed', false);
    };
    buttonOf(agentText.save)!.onPress();
    return settled();
  };
  agentIs({});
  page = show(Momo);
  await settled();
  page.all(Field)[0]!.props.onChangeText('小满');
  await changed({ name: '团子', version: 4 });
  expect(texts()).toContain(own.agent.changed);
  expect([written()[0], buttonOf(agentText.save)!.disabled]).toEqual(['小满', true]);
  buttonOf(own.agent.restart)!.onPress();
  await settled();
  expect([written()[0], texts().includes(own.agent.changed)]).toEqual(['团子', false]);
  // The reason why it was not saved is gone with what was not saved.
  expect(reasons()).toEqual([]);

  // Only the voice was changed elsewhere, which is in nobody's way.
  page.all(Field)[0]!.props.onChangeText('小满');
  const sent: object[] = [];
  phone.save = async edit => {
    sent.push(edit);
    if (sent.length > 1) return agentIs({ ...edit, version: 6 });
    agentIs({ name: '团子', voice: 'minimax/b', version: 5 });
    throw new Failure('changed', false);
  };
  buttonOf(agentText.save)!.onPress();
  await settled();
  expect(sent.at(-1)).toEqual({ name: '小满', description: '', style: '', voice: 'minimax/b', version: 5 });
  expect([reasons(), texts().includes(agentText.saved)]).toEqual([[], true]);

  page.all(Field)[2]!.props.onChangeText('短一点 ');
  await changed({ name: '小满', style: '短一点', voice: 'minimax/b', version: 7 });
  expect(texts()).toContain(agentText.saved);
});
// What the server has, and whether its answers arrive.
function profile() {
  const mine = { agent: { name: 'Momo', description: '', style: '', version: 3 }, answers: true };
  phone.call = async () => ({ available: { speech: false } });
  phone.reload = async () => agentIs(mine.agent);
  phone.save = async edit => {
    const { version } = edit as typeof mine.agent;
    if (version !== mine.agent.version) throw new Failure('changed', false);
    mine.agent = { ...mine.agent, ...edit, version: version + 1 };
    if (!mine.answers) throw new Failure('offline', true);
    agentIs(mine.agent);
  };
  agentIs(mine.agent);
  return mine;
}
const press = (label: string) => {
  buttonOf(label)!.onPress();
  return settled();
};
test.each([['没有重新读过'], ['回到 App 时重新读过']])(
  '611.8 · 存好了但答复丢了，再写一点再存：那是自己存的，不说别处改过，两次写的都存好（%s）',
  async how => {
    const server = profile();
    page = show(Momo);
    await settled();
    server.answers = false;
    page.all(Field)[0]!.props.onChangeText('小满');
    await press(agentText.save);
    page.all(Field)[2]!.props.onChangeText('短一点');
    await press(agentText.save);
    expect(reasons()).toEqual([own.failures.offline]);
    if (how !== '没有重新读过') for (const listener of phone.front) listener('active');
    await settled();
    page.all(Field)[1]!.props.onChangeText('养了一盆薄荷');
    expect([texts().includes(own.agent.changed), buttonOf(agentText.save)!.disabled]).toEqual([false, false]);
    server.answers = true;
    await press(agentText.save);
    expect(server.agent).toMatchObject({ name: '小满', description: '养了一盆薄荷', style: '短一点' });
    expect([reasons(), texts().includes(agentText.saved)]).toEqual([[], true]);
    // Somebody else's is still not written over, also when the page heard of it only while it was being saved.
    page.all(Field)[0]!.props.onChangeText('小满满');
    server.agent = { ...server.agent, name: '团子', version: 9 };
    await press(agentText.save);
    expect([server.agent.name, texts().includes(own.agent.changed)]).toEqual(['团子', true]);
  }
);
test('611.8 · 保存时登录失效了：同一个人重新登录，再打开这一页，写的都还在，接着能存', async () => {
  const server = profile();
  const { save } = phone;
  page = show(Momo);
  await settled();
  page.all(Field)[1]!.props.onChangeText('养了一盆薄荷');
  phone.save = async () => {
    throw new Failure('signed_out', false);
  };
  await press(agentText.save);
  phone.state = { ...phone.state, expired: true };
  page.close();
  agentIs(server.agent);
  phone.save = save;
  page = show(Momo);
  await settled();
  expect(written()).toEqual(['Momo', '养了一盆薄荷', '']);
  await press(agentText.save);
  expect(server.agent.description).toBe('养了一盆薄荷');
  // Going back gives up what is not saved, as on every other page.
  page.all(Field)[0]!.props.onChangeText('小满');
  page.close();
  page = show(Momo);
  await settled();
  expect(written()[0]).toBe('Momo');
});
test('611.8 · Momo 自己的两个声音和名字一起保存；外面的声音另有一页；没开朗读就都没有', async () => {
  const available: { speech: boolean; speechReceiver?: string; speechService?: string } = { speech: true };
  phone.call = async () => ({ available });
  agentIs({});
  page = show(Momo);
  await settled();
  const [choice] = page.all(Choices);
  expect([choice!.props.label, choice!.props.value]).toEqual([agentText.voice, 'Serena']);
  choice!.props.onChange('Vivian');
  let sent: object | undefined;
  phone.save = async edit => void (sent = edit);
  buttonOf(agentText.save)!.onPress();
  await settled();
  expect(sent).toMatchObject({ name: 'Momo', voice: 'Vivian' });
  page.close();
  Object.assign(available, { speechReceiver: 'https://api.minimax.test/v1', speechService: 'minimax' });
  page = show(Momo);
  await settled();
  expect(page.all(Choices)).toEqual([]);
  expect(texts()).toContain('MiniMax');
  buttonOf(agentText.changeVoice)!.onPress();
  expect(phone.pushed).toEqual(['/settings/voice']);
});

// Two services, one of which reads now.
const voicesOf = (ids: string[], language = 'zh', speaker?: string) =>
  ids.map(id => ({ id, name: id.split('/')[1], language, ...(speaker && { speaker }) }));
const offered = {
  selected: 'minimax/a',
  groups: [
    {
      service: 'minimax',
      receiver: 'https://api.minimax.test/v1/t2a',
      voices: [...voicesOf(['minimax/a', 'minimax/b'], 'zh', 'woman'), ...voicesOf(['minimax/c'], 'pt')]
    },
    { service: 'aliyun', receiver: 'https://dashscope.test/api', voices: voicesOf(['aliyun/d'], 'zh', 'man') }
  ]
};
const voicePage = async (speech: boolean) => {
  // Like the server (MOMO-US-411): a voice of another service reads on only with the address that gets the text from then
  // on, and otherwise reading aloud goes off.
  const mine = { speech, voice: 'minimax/a', name: '小满', version: 3, groups: offered.groups };
  const receiver = () => mine.groups.find(({ service }) => mine.voice.startsWith(service))!.receiver;
  const tell = () => agentIs({ name: mine.name, voice: mine.voice, version: mine.version });
  phone.reload = async () => tell();
  phone.call = async (_, path) =>
    path === '/voices'
      ? { selected: mine.voice, groups: mine.groups }
      : { speech: mine.speech, available: { speechReceiver: receiver() } };
  const sent: object[] = [];
  phone.save = async edit => {
    const { voice, version, speechReceiver } = edit as { voice: string; version: number; speechReceiver?: string };
    sent.push(edit);
    if (version !== mine.version) throw new Failure('changed', false);
    if (!mine.groups.some(({ voices }) => voices.some(({ id }) => id === voice)))
      throw new Failure('invalid_request', false);
    const before = receiver();
    Object.assign(mine, { voice, version: version + 1 });
    if (receiver() !== before && speechReceiver !== receiver()) mine.speech = false;
    tell();
  };
  tell();
  page = show(VoicePage);
  await settled();
  return { mine, sent };
};
// Picks a voice and gives what is asked then.
const picked = (id: string) => {
  rows()
    .find(row => row.id === id)!
    .onPress();
  return asked();
};
const asked = () => {
  const [title, message, [no, yes]] = phone.asked.at(-1)!;
  return { title, message, no: no!.text, yes: yes!.text, agree: () => (yes!.onPress!(), settled()) };
};
const rows = () => {
  const { data, renderItem } = page.all(FlatList)[0]!.props;
  return (data as { id: string }[]).map(item => {
    const row = show(() => renderItem({ item }));
    return { id: item.id, ...row.all(Pressable)[0]!.props };
  });
};
const choices = (label: string) => page.all(Choices).find(({ props }) => props.label === label)?.props;
test('611.8 · 换声音的一页：正在用的有标记，能换供应商、按语言和男女筛选，搜索查全部语言', async () => {
  await voicePage(false);
  const { voices: text } = agentText;
  expect(rows().map(({ id, accessibilityState }) => [id, accessibilityState.checked])).toEqual([
    ['minimax/a', true],
    ['minimax/b', false]
  ]);
  expect(rows()[0].accessibilityLabel).toBe('a · 使用中');
  expect(texts()).toContain(own.agent.sample);
  choices(text.language).onChange('other');
  expect(rows().map(({ accessibilityLabel }) => accessibilityLabel)).toEqual(['c · 葡萄牙语']);
  page.all(Field)[0]!.props.onChangeText('葡萄牙');
  expect(rows().map(({ id }) => id)).toEqual(['minimax/c']);
  page.all(Field)[0]!.props.onChangeText('MINIMAX/');
  expect(rows()).toHaveLength(3);
  choices(text.speaker).onChange('man');
  expect([rows(), texts().includes(text.empty)]).toEqual([[], true]);
  page.all(Field)[0]!.props.onChangeText('');
  choices(text.services).onChange('aliyun');
  expect(rows().map(({ id }) => id)).toEqual(['aliyun/d']);
});
test('411.5 · 手机上换声音：换之前写明文字发给谁、哪个地址，朗读开着要点同意，只把看过的地址带上', async () => {
  const { voices: text } = agentText;
  const { sent, mine } = await voicePage(true);
  // The same service gets the same text as before, so there is nothing to agree to.
  const near = picked('minimax/b');
  expect([near.title, near.message, near.yes]).toEqual(['已选 b · MiniMax', undefined, text.use]);
  choices(text.services).onChange('aliyun');
  const far = picked('aliyun/d');
  expect(far.message).toMatch(/^自动朗读开着。.*改发给阿里云百炼（dashscope\.test）/);
  expect([far.no, far.yes]).toEqual([text.cancel, text.agree]);
  expect(sent).toEqual([]);
  await far.agree();
  const saved = { name: '小满', description: '', style: '', version: 3 };
  expect(sent).toEqual([{ ...saved, voice: 'aliyun/d', speechReceiver: 'https://dashscope.test/api' }]);
  expect([mine.speech, rows()[0].accessibilityState.checked, texts().includes(own.agent.silent)]).toEqual([
    true,
    true,
    false
  ]);
  page.close();

  // Reading aloud is off: nothing is agreed to here, so no address goes along.
  const off = await voicePage(false);
  choices(text.services).onChange('aliyun');
  const ask = picked('aliyun/d');
  expect([ask.message, ask.yes]).toEqual([text.receiver('阿里云百炼', 'dashscope.test'), text.use]);
  await ask.agree();
  expect(off.sent).toEqual([{ ...saved, voice: 'aliyun/d' }]);
});
test('411.5 · 手机上看着音色时，在别处打开了朗读：回到 App 重新读，没来得及就再问一次，不会悄悄关掉朗读', async () => {
  const { voices: text } = agentText;
  const { mine, sent } = await voicePage(false);
  choices(text.services).onChange('aliyun');
  const old = picked('aliyun/d');
  mine.speech = true;
  await old.agree();
  expect(sent).toEqual([]);
  expect(asked().message).toMatch(/^自动朗读开着。/);
  await asked().agree();
  expect([sent.length, mine.speech, mine.voice]).toEqual([1, true, 'aliyun/d']);
  page.close();

  const back = await voicePage(false);
  back.mine.speech = true;
  for (const listener of phone.front) listener('active');
  await settled();
  choices(text.services).onChange('aliyun');
  expect(picked('aliyun/d').message).toMatch(/^自动朗读开着。/);
});
test('411.5 · 换音色时那家的地址已经变了，朗读因此关掉：页面说出来', async () => {
  const { mine } = await voicePage(true);
  choices(agentText.voices.services).onChange('aliyun');
  const ask = picked('aliyun/d');
  mine.groups = mine.groups.map(group => ({ ...group, receiver: `${group.receiver}/v2` }));
  await ask.agree();
  expect([mine.voice, mine.speech, texts().includes(own.agent.silent)]).toEqual(['aliyun/d', false, true]);
  expect(own.agent.silent).toContain(own.speech.label);
  expect(appCopy.en.agent.silent).toContain(appCopy.en.speech.label);
});
test('611.8 · 声音没换成：说明原因，原来的还是原来的。等的时候写着正在更换，各行变淡', async () => {
  const { mine } = await voicePage(false);
  const { save } = phone;
  const { saving } = agentText.voices;
  const look = () => rows().map(({ style, disabled }) => [style.flat().some(s => s?.opacity), disabled]);
  const answer = Promise.withResolvers<void>();
  phone.save = () => answer.promise;
  const ask = picked('minimax/b');
  expect([texts().includes(saving), look()]).toEqual([
    false,
    [
      [false, true],
      [false, false]
    ]
  ]);
  await ask.agree();
  expect([texts().includes(saving), look()]).toEqual([
    true,
    [
      [true, true],
      [true, true]
    ]
  ]);
  expect(phone.spoken).toEqual([saving]);
  answer.reject(new Failure('offline', true));
  await settled();
  expect([texts().includes(saving), texts().includes(own.failures.offline)]).toEqual([false, true]);
  expect(rows().map(({ accessibilityState }) => accessibilityState.checked)).toEqual([true, false]);

  // It was saved, and only the answer got lost. Another one can be picked at once.
  phone.save = async edit => {
    await save(edit);
    agentIs({ name: '小满', voice: 'minimax/a' });
    throw new Failure('offline', true);
  };
  await picked('minimax/b').agree();
  phone.save = save;
  await picked('minimax/b').agree();
  expect([mine.voice, texts().includes(own.failures.changed), rows()[1].accessibilityState.checked]).toEqual([
    'minimax/b',
    false,
    true
  ]);
});
test('611.8 · 选的音色已经没有了，或者那家暂时读不到：说现在用不了，不让人更新 App，列表重新读', async () => {
  const { mine } = await voicePage(false);
  const ask = picked('minimax/b');
  const [minimax, aliyun] = offered.groups;
  mine.groups = [{ ...minimax!, voices: minimax!.voices.filter(({ id }) => id !== 'minimax/b') }, aliyun!];
  await ask.agree();
  expect(texts()).toContain(own.agent.gone);
  expect(texts()).not.toContain(own.failures.refused);
  expect(rows().map(({ id }) => id)).toEqual(['minimax/a']);
});

test('613.6 · 设备与登录：每一种没做成都说自己的原因，已经停掉的再停算做成，列表都重新读', async () => {
  const { errors } = devicesText;
  const login = { id: 'login-1', client: 'device', name: '客厅', current: false, last_used: new Date().toISOString() };
  const device = { id: 'login-1', recall: false, remember: false, outdated: true };
  const state = { devices: [device], memory: true, address: 'wss://momo.test/xiaozhi', receiver: 'https://asr.test' };
  let refusal = '';
  let reads = 0;
  phone.call = async (method, path) => {
    if (method === 'GET') return ((reads += 1), path === '/sessions' ? [login] : state);
    throw new Failure(refusal, false);
  };
  page = show(DevicesPage);
  await settled();
  const row = () => show(() => Login(page.all(Login)[0]!.props));
  const press = (shown: typeof page, label: string) =>
    shown
      .all(Button)
      .find(({ props }) => props.label === label)!
      .props.onPress();
  const refused = async (code: string, ask: () => void) => {
    const before = reads;
    refusal = code;
    ask();
    await settled();
    expect(reads).toBe(before + 2);
    return texts().filter(said => Object.values(errors).includes(said));
  };
  const recall = () => row().all(Toggle)[0]!.props.onChange(true);
  expect(await refused('changed', recall)).toEqual([errors.memory]);
  expect(await refused('not_found', recall)).toEqual([errors.unavailable]);
  expect(await refused('changed', () => press(row(), devicesText.agree))).toEqual([errors.receiver]);
  const rename = () => {
    const open = row();
    press(open, devicesText.rename);
    press(open, devicesText.save);
  };
  expect(await refused('not_found', rename)).toEqual([errors.unavailable]);
  const stop = () => {
    const open = row();
    press(open, devicesText.unlink);
    press(open, devicesText.confirmUnlink);
  };
  expect(await refused('not_found', stop)).toEqual([]);
  expect(await refused('offline', stop)).toEqual([errors.unavailable]);
  const link = () =>
    show(() => Link(page.all(Link)[0]!.props))
      .all(Button)[0]!
      .props.onPress();
  expect(await refused('not_found', link)).toEqual([errors.code]);
  expect(await refused('changed', link)).toEqual([errors.receiver]);
  expect(await refused('too_many', link)).toEqual([errors.limited]);
});

test('503 · App 里的说明旧了，同意不了时说明要更新 App，不让人来回转', async () => {
  phone.state = { account: { agreed: false, conversations: [] } };
  phone.call = async () => {
    throw new Failure('notice_changed', false);
  };
  const { default: Conversations } = await import('../app/index.tsx');
  page = show(Conversations);
  const { agree } = accessCopy['zh-CN'];
  page
    .all(Button)
    .find(({ props }) => props.label === agree.submit)!
    .props.onPress();
  const said = '说明刚刚更新过。请更新 App，看过新的说明并同意。';
  await vi.waitFor(() => expect(page.all(Problem).map(({ props }) => failed(props.error))).toEqual([said]));
});

test.each([
  ['zh', '2025/12/30 21:40', /^删掉 12\/30 21:40 开始的会话、里面的消息，还有从里面记下的事？/],
  [
    'en',
    'Dec 30, 2025, 09:40 PM',
    /^Delete the conversation started on Dec 30, 09:40\sPM, its messages and anything remembered from them\?/
  ]
])('001.13 · 手机上删除会话前，写明是哪天几点开始的那一段，不是今年的带年份（%s）', async (language, old, question) => {
  vi.setSystemTime(new Date(2026, 11, 31, 12));
  const [mine, other] = [2026, 2025].map(year => ({
    id: String(year),
    created_at: new Date(year, 11, 30, 21, 40).toISOString()
  }));
  Object.assign(phone, { language, state: { account: { agreed: true, conversations: [mine, other] } } });
  const called: string[] = [];
  phone.call = async (method, path) => void called.push(`${method} ${path}`);
  vi.resetModules();
  const { FlatList, Pressable } = await import('react-native');
  const { default: Conversations } = await import('../app/index.tsx');
  page = show(Conversations);
  const [list] = page.all(FlatList);
  const row = (item: unknown) => {
    const shown = show(() => list!.props.renderItem({ item }));
    return shown.all(Pressable).find(({ props }) => props.accessibilityLabel)!.props;
  };
  expect(row(other).accessibilityLabel.replace(/\s/g, ' ')).toContain(` · ${old}`);
  row(mine).onPress();
  const [[, text, buttons]] = phone.asked as [(typeof phone.asked)[number]];
  expect(text).toMatch(question);
  expect(called).toEqual([]);
  buttons.at(-1)!.onPress!();
  await vi.waitFor(() => expect(called).toEqual(['DELETE /conversations/2026']));
});

// What D-31 wants people told before they join. Accounts from before this line see it when they agree again.
test.each([
  ['zh', 'Momo 不能代替心理咨询或治疗。正在经历危机的话，请先不要参加。'],
  [
    'en',
    'Momo is not a substitute for counseling or treatment. If you are going through a crisis, please don’t join for now.'
  ]
])(
  '404.5、503 · 注册时和再次同意说明时，都看得到 Momo 不能代替治疗、正在经历危机的先不参加（%s）',
  async (language, line) => {
    Object.assign(phone, {
      language,
      state: { signup: { open: true }, account: { agreed: false, conversations: [] } }
    });
    // The language of the phone is read once, when the app starts.
    vi.resetModules();
    const { default: Signup } = await import('../app/signup.tsx');
    const { default: Conversations } = await import('../app/index.tsx');
    const { Words } = await import('../src/ui.tsx');
    page = show(Signup);
    expect(page.all(Words).map(({ props }) => props.children)).toContain(line);
    page.close();
    page = show(Conversations);
    expect(page.all(Words).map(({ props }) => props.children)).toContain(line);
  }
);

test('404.5、503 · 注册时说明旁边写着工作人员现在能不能看聊天，跟着调试开关变', async () => {
  const { default: Signup } = await import('../app/signup.tsx');
  const { Words } = await import('../src/ui.tsx');
  const { noticeFor } = await import('../src/text.ts');
  const now = (staff?: boolean) => {
    phone.state = { signup: { open: true, anyone: true }, staff };
    page = show(Signup);
    const shown = page.all(Words).map(({ props }) => props.children);
    page.close();
    return [true, false].filter(either => shown.includes(noticeFor(either)));
  };
  expect([now(true), now(false), now()]).toEqual([[true], [false], []]);
});

test.each([
  ['zh', '用浏览器打开 Momo 的网页'],
  ['en', 'Open Momo in the browser']
])(
  '502.4 · 用临时口令登录 App 时，写出网页的地址，按钮只打开这个地址，不带口令；别的错误没有这个按钮（%s）',
  async (language, label) => {
    Object.assign(phone, { language, state: { signup: { open: false } } });
    vi.resetModules();
    const { default: Login } = await import('../app/login.tsx');
    const { Button, Field, Problem, Words } = await import('../src/ui.tsx');
    const { ui } = await import('../src/text.ts');
    const { Failure } = await import('../src/client.ts');
    page = show(Login);
    const buttons = (name: string) => page.all(Button).filter(({ props }) => props.label === name);
    const address = () => page.all(Words).filter(({ props }) => String(props.children).includes('://'));
    const typed = ['xiaoyu', 'Temporary-9?&#'];
    typed.forEach((text, i) => page.all(Field)[i]!.props.onChangeText(text));
    const refused = async (code: string) => {
      phone.signIn = async () => {
        throw new Failure(code, false);
      };
      buttons(ui('login'))[0]!.props.onPress();
      await vi.waitFor(() => expect(page.all(Problem).map(({ props }) => props.error?.code)).toContain(code));
    };
    await refused('wrong_password');
    expect([buttons(label), address()]).toEqual([[], []]);
    await refused('new_password_needed');
    expect(address().map(({ props }) => props.children)).toEqual(['https://momo.test']);
    expect(buttons(label)).toHaveLength(1);
    expect(phone.opened).toEqual([]);
    buttons(label)[0]!.props.onPress();
    expect(phone.opened).toEqual(['https://momo.test']);
  }
);

test.each([
  ['zh', '有 2 项记忆等你确认'],
  ['en', '2 memories wait for your confirmation']
])(
  '113.6 · 聊天页写明有几项记忆等确认，点了去「记忆与数据」。到前台和来了回复才问，不按时间问（%s）',
  async (language, line) => {
    phone.language = language;
    vi.resetModules();
    const { default: Chat } = await import('../app/chat/[id].tsx');
    const { Pressable } = await import('react-native');
    const { Words } = await import('../src/ui.tsx');
    const { mine, reply } = server();
    const candidates = [
      { id: 'a', kind: 'event', state: 'proposed', proposal: { title: '体检' } },
      // A kind this app does not know yet waits all the same.
      { id: 'b', kind: 'later', state: 'proposed' },
      { id: 'c', kind: 'habit', state: 'confirmed' },
      // Nobody is asked about a plan whose day is over.
      { id: 'd', kind: 'event', state: 'proposed', expired: true, proposal: { title: '读书会' } }
    ];
    mine.memory = () => ({ enabled: true, candidates });
    page = show(Chat);
    const said = () => page.all(Words).map(({ props }) => String(props.children));
    await vi.waitFor(() => expect(said()).toContain(line));
    expect(said().join()).not.toContain('体检');
    const button = page.all(Pressable).find(({ props }) => props.children.props?.children === line)!;
    expect(button.props.accessibilityRole).toBe('button');
    button.props.onPress();
    expect(phone.pushed).toEqual([{ pathname: '/settings/memory', params: { waiting: 'first' } }]);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(mine.looked).toBe(1);
    // Nothing waits any more: known as soon as the app is back in front.
    mine.memory = () => ({ enabled: true, candidates: candidates.slice(2) });
    for (const listener of phone.front) listener('active');
    await vi.waitFor(() => expect(said()).not.toContain(line));
    mine.memory = () => ({ enabled: true, candidates });
    reply('在。');
    await vi.waitFor(() => expect(said()).toContain(line));
    expect(mine.looked).toBe(3);
  }
);

test('113.6 · 从聊天页点进来，等确认的排在最前面；从设置进来还在开关后面', async () => {
  const proposal = { title: '体检', date: '2027-01-08' };
  phone.call = async () => ({
    enabled: true,
    facts: [],
    notes: [],
    candidates: [{ id: 'a', kind: 'event', state: 'proposed', revision: 0, source_no: 1, proposal }]
  });
  const headings = async () => {
    page = show(Memory);
    const said = () => page.all(Words).map(({ props }) => [props.children].flat().join(''));
    await vi.waitFor(() => expect(said()).toContain('待确认的记忆变化 · 1'));
    return said();
  };
  const plain = await headings();
  expect(plain.indexOf('待确认的记忆变化 · 1')).toBeGreaterThan(plain.findIndex(text => text.includes('帮我记住')));
  page.close();
  phone.params = { waiting: 'first' };
  const first = await headings();
  expect(first[0]).toBe('待确认的记忆变化 · 1');
  expect(first.filter(text => text.startsWith('待确认的记忆变化'))).toHaveLength(1);
});

test('103.1 · 手机上删除以前写明什么会留下：忘一项时是「智能体设置」里的字，全部删除时是账号名和处理记录', () => {
  const said = (key: 'name' | 'all') => {
    const plan = { key, facts: 1, files: 0, turns: [1], extras: [], fragments: [], revision: '', cutoff: 1, items: [] };
    const nothing = () => {};
    page = show(() =>
      Deletion({ plan, busy: false, deleting: false, preview: nothing, cancel: nothing, confirm: nothing })
    );
    return page.all(Words).map(({ props }) => [props.children].flat().join(''));
  };
  const agent = '你在「智能体设置」里写的字不会跟着删。那里也写了的话，Momo 还会照着用，要自己去改。';
  const account = expect.stringMatching(/无法撤销。账号名会留下，自己起的不能再拿来注册。有过危机处理、投诉/);
  const one = said('name');
  expect(one).toContain(agent);
  expect(one).not.toContainEqual(account);
  page.close();
  const all = said('all');
  expect(all).toContainEqual(account);
  expect(all).not.toContain(agent);
});

// The emergency contact (MOMO-US-404), in the language of the phone. Its name and number are invented.
const inLanguage = async (language: string) => {
  phone.language = language;
  vi.resetModules();
  const ui = await import('../src/ui.tsx');
  const { default: Contact } = await import('../app/settings/contact.tsx');
  const { default: Conversations } = await import('../app/index.tsx');
  const { default: Settings } = await import('../app/settings/index.tsx');
  const { Failure } = await import('../src/client.ts');
  return {
    ...{ Contact, Conversations, Settings, Failure },
    said: () => page.all(ui.Words).map(({ props }) => [props.children].flat().join('')),
    button: (label: string) => page.all(ui.Button).find(({ props }) => props.label === label)?.props,
    fields: () => page.all(ui.Field).map(({ props }) => props),
    told: () => page.all(ui.Toggle)[0]!.props
  };
};
const contactIs = { name: '小林', phone: '+86 138 0000 0000', changed_at: null, check: false };
const languages = [
  ['zh', contactCopy['zh-CN'], '上次更换：2027/1/5'],
  ['en', contactCopy.en, 'Last replaced: Jan 5, 2027']
] as const;
test.each(languages)(
  '404.7 · 手机设置里能看到并更换紧急联系人：说过征得同意才能存，存好了写明，并写上次更换的日子（%s）',
  async (language, text, changed) => {
    const { Contact, Settings, said, button, fields, told } = await inLanguage(language);
    phone.call = async () => ({ available: {} });
    // Whoever gave none at signup, and everybody on an older server.
    phone.state = { account: { user: 'local:xiaoyu' } };
    page = show(Settings);
    expect(button(text.title)).toBeUndefined();
    page.close();
    for (const contact of ['given', 'check', 'later']) {
      phone.state = { account: { user: 'local:xiaoyu', contact } };
      page = show(Settings);
      button(text.title)!.onPress();
      page.close();
    }
    expect(phone.pushed).toEqual(Array(3).fill('/settings/contact'));

    let kept: object = contactIs;
    const asked: string[] = [];
    phone.call = async (method, path) => (asked.push(`${method} ${path}`), kept);
    const sent: object[] = [];
    phone.saveContact = async contact => {
      sent.push(contact);
      kept = { ...contact, changed_at: '2027-01-05T02:00:00Z', check: false };
    };
    page = show(Contact);
    expect(said()).toContain(text.hint);
    await settled();
    expect(fields().map(({ label, value }) => [label, value])).toEqual([
      [text.name, '小林'],
      [text.phone, '+86 138 0000 0000']
    ]);
    expect(said()).toContain(text.rule);
    expect(said()).not.toContain(text.check);
    expect(said().join()).not.toContain(changed.slice(0, 5));
    expect(button(text.save)!.disabled).toBe(true);
    expect(told().label).toBe(text.told);
    fields()[0]!.onChangeText(' 小陈 ');
    fields()[1]!.onChangeText('139-1111-2222');
    expect(button(text.save)!.disabled).toBe(true);
    expect(waysBack()).toEqual(open);
    told().onChange(true);
    expect(button(text.save)!.disabled).toBe(false);
    button(text.save)!.onPress();
    expect(button(text.saving)!.busy).toBe(true);
    // Gone now, nobody would tell them if it was not saved.
    expect(waysBack()).toEqual(shut);
    expect([...fields().map(({ editable }) => editable), told().disabled]).toEqual([false, false, true]);
    await settled();
    expect(waysBack()).toEqual(open);
    expect(sent).toEqual([{ name: '小陈', phone: '139-1111-2222' }]);
    expect(said()).toContain(text.saved);
    expect(said()).toContain(changed);
    // When it opened, before it was replaced and for the day.
    expect(asked).toEqual(['GET /contact', 'GET /contact', 'GET /contact']);
    // The next one has to be told too.
    expect(told().value).toBe(false);
    fields()[0]!.onChangeText('');
    told().onChange(true);
    expect(button(text.save)!.disabled).toBe(true);
    expect(said()).not.toContain(text.saved);
  }
);
test.each(languages)(
  '404.7 · 恢复备份以后，手机的会话列表提醒核对紧急联系人，打开看得到说明，存好以后都不再说（%s）',
  async (language, text) => {
    const { Contact, Conversations, said, button, told } = await inLanguage(language);
    const { reminder } = text;
    const account = { agreed: true, conversations: [] };
    for (const contact of [undefined, 'given', 'later']) {
      phone.state = { account: { ...account, contact } };
      page = show(Conversations);
      expect(said()).not.toContain(reminder.text);
      page.close();
    }
    phone.state = { account: { ...account, contact: 'check' } };
    page = show(Conversations);
    expect(said()).toContain(reminder.text);
    button(reminder.open)!.onPress();
    expect(phone.pushed).toEqual(['/settings/contact']);
    // Nobody has looked yet, so it is still there on the way back.
    expect(said()).toContain(reminder.text);
    button(reminder.later)!.onPress();
    expect(said()).not.toContain(reminder.text);
    page.close();

    let check = true;
    phone.call = async () => ({ ...contactIs, check });
    phone.saveContact = async () => void (check = false);
    page = show(Contact);
    await settled();
    expect(said()).toContain(text.check);
    told().onChange(true);
    button(text.save)!.onPress();
    await settled();
    expect(said()).not.toContain(text.check);
  }
);
test('404.7 · 提醒核对紧急联系人时点了「以后再说」：App 一直开着，过 8 小时再回来又提醒，没到就不提醒', async () => {
  const { Conversations, said, button } = await inLanguage('zh');
  const { text, later } = contactCopy['zh-CN'].reminder;
  phone.state = { account: { agreed: true, conversations: [], contact: 'check' } };
  page = show(Conversations);
  button(later)!.onPress();
  const back = async (hours: number) => {
    for (const listener of phone.front) listener('background');
    await vi.advanceTimersByTimeAsync(hours * 3_600_000);
    for (const listener of phone.front) listener('active');
    await settled();
    return said().includes(text);
  };
  expect(await back(7)).toBe(false);
  expect(await back(1)).toBe(true);
  // Put off once more, it waits as long again.
  button(later)!.onPress();
  expect([said().includes(text), await back(7), await back(1)]).toEqual([false, false, true]);
});
// The contact as the server keeps it, and the page that is open about it.
async function named(first: object = contactIs) {
  const at = await inLanguage('zh');
  const mine = { contact: first, on: true, sent: [] as object[] };
  phone.call = async () => {
    if (!mine.on) throw new at.Failure('offline', true);
    return mine.contact;
  };
  phone.saveContact = async contact => {
    mine.sent.push(contact);
    mine.contact = { ...contact, changed_at: '2027-01-05T02:00:00Z', check: false };
  };
  const again = async () => {
    page = show(at.Contact);
    await settled();
  };
  await again();
  const text = contactCopy['zh-CN'];
  return {
    ...at,
    mine,
    text,
    again,
    shown: () => at.fields().map(({ value }) => value),
    front: async () => {
      for (const listener of phone.front) listener('active');
      await settled();
    },
    save: async () => {
      at.told().onChange(true);
      at.button(text.save)!.onPress();
      await settled();
    }
  };
}
const replaced = { name: '小陈', phone: '139 1111 2222', changed_at: '2027-01-04T02:00:00Z', check: false };
test('404.7 · 手机上开着紧急联系人时，在网页上换了人：回到 App 看到新的那位，写了一半的不会和他混在一起', async () => {
  const { mine, text, shown, said, button, fields, told, front, save } = await named();
  told().onChange(true);
  mine.contact = replaced;
  await front();
  expect(shown()).toEqual(['小陈', '139 1111 2222']);
  // What they said was about somebody else.
  expect(told().value).toBe(false);
  // Only the number is being corrected when the whole person is replaced.
  fields()[1]!.onChangeText('139 1111 0000');
  told().onChange(true);
  mine.contact = contactIs;
  await front();
  expect(shown()).toEqual(['小陈', '139 1111 0000']);
  expect(said()).toContain(own.agent.changed);
  expect(button(text.save)!.disabled).toBe(true);
  button(own.agent.restart)!.onPress();
  await settled();
  expect([shown(), told().value]).toEqual([['小林', '+86 138 0000 0000'], false]);
  expect(said()).not.toContain(own.agent.changed);
  await save();
  expect(mine.sent).toEqual([{ name: '小林', phone: '+86 138 0000 0000' }]);
});
test('404.7 · 手机上点保存时，紧急联系人刚在网页上换过：不盖掉，先让人看到新的那位', async () => {
  const { mine, text, shown, said, button, fields, told, save } = await named();
  // Nothing typed, only confirmed.
  mine.contact = replaced;
  await save();
  expect([mine.sent, shown(), told().value]).toEqual([[], ['小陈', '139 1111 2222'], false]);
  expect(said()).toContain(own.failures.changed);
  fields()[1]!.onChangeText('139 1111 0000');
  mine.contact = contactIs;
  await save();
  expect([mine.sent, shown()]).toEqual([[], ['小陈', '139 1111 0000']]);
  expect(said()).toContain(own.agent.changed);
  expect(button(text.save)!.disabled).toBe(true);
});
test('404.7 · 换联系人的答复丢了：再打开 App 也不当成别人改的，接着改还能存', async () => {
  const { Failure, mine, text, said, fields, front, save } = await named();
  const { saveContact } = phone;
  phone.saveContact = async contact => {
    await saveContact(contact);
    throw new Failure('offline', true);
  };
  fields()[0]!.onChangeText('小陈');
  await save();
  expect(said()).toContain(text.errors.unavailable);
  phone.saveContact = saveContact;
  fields()[1]!.onChangeText('139 1111 2222');
  await front();
  expect(said()).not.toContain(own.agent.changed);
  await save();
  expect(mine.contact).toMatchObject({ name: '小陈', phone: '139 1111 2222' });
  expect(said()).toContain(text.saved);
});
test('404.7 · 刚换过的紧急联系人，不会被晚到的旧答复变回去', async () => {
  const { mine, text, shown, said, fields, front, save } = await named();
  const { call } = phone;
  const late = Promise.withResolvers<object>();
  phone.call = () => late.promise;
  await front();
  phone.call = call;
  const old = mine.contact;
  fields()[0]!.onChangeText('小陈');
  await save();
  late.resolve(old);
  await settled();
  expect(shown()[0]).toBe('小陈');
  expect(said()).toContain(text.saved);
});
test('404.7 · 存好以后马上断网：不写以前的更换日期，也不再说可能是以前的联系人', async () => {
  const before = { ...contactIs, changed_at: '2026-12-01T02:00:00Z', check: true };
  const { mine, text, said, fields, save } = await named(before);
  phone.saveContact = async () => void (mine.on = false);
  expect(said()).toEqual(expect.arrayContaining([text.check, '上次更换：2026/12/1']));
  await save();
  const after = () => said().join();
  expect(after()).toContain(text.saved);
  expect(after()).not.toContain('上次更换');
  fields()[1]!.onChangeText('139 1111 2222');
  expect(after()).not.toContain('上次更换');
  expect(said()).not.toContain(text.check);
});
test('404.7 · 换联系人时登录失效了：同一个人重新登录，再打开这一页，写的都还在；自己返回就没有了', async () => {
  const { mine, text, again, shown, said, fields, save } = await named();
  fields()[0]!.onChangeText('小陈');
  phone.state = { expired: true };
  page.close();
  phone.state = {};
  await again();
  expect(shown()).toEqual(['小陈', '+86 138 0000 0000']);
  await save();
  expect(mine.sent).toEqual([{ name: '小陈', phone: '+86 138 0000 0000' }]);
  expect(said()).toContain(text.saved);
  fields()[0]!.onChangeText('小周');
  page.close();
  await again();
  expect(shown()[0]).toBe('小陈');
});
test.each(languages)(
  '404.7 · 手机上换紧急联系人没成：写错了、不确定、读不到各说各的，写的字都还在（%s）',
  async (language, text) => {
    const { Contact, Failure, said, button, fields, told } = await inLanguage(language);
    const { errors } = text;
    const problems = () => said().filter(line => Object.values(errors).includes(line));
    phone.call = async () => {
      throw new Failure('offline', true);
    };
    page = show(Contact);
    await settled();
    expect([problems(), fields()]).toEqual([[errors.missed], []]);
    phone.call = async () => contactIs;
    button(appCopy[language === 'zh' ? 'zh-CN' : 'en'].retry)!.onPress();
    await settled();
    expect([problems(), fields()[0]!.value]).toEqual([[], '小林']);
    fields()[1]!.onChangeText('12');
    told().onChange(true);
    for (const [code, line] of [
      ['invalid_request', errors.invalid],
      ['too_long', errors.invalid],
      ['offline', errors.unavailable],
      ['busy', errors.unavailable]
    ] as const) {
      phone.saveContact = async () => {
        throw new Failure(code, code === 'busy');
      };
      button(text.save)!.onPress();
      await settled();
      expect([problems(), fields()[1]!.value, told().value]).toEqual([[line], '12', true]);
    }
  }
);
test.each([
  ['zh', 'zh-CN'],
  ['en', 'en']
] as const)(
  '404.7 · 服务器的手机接口里没有紧急联系人时写明去哪里看，按钮只打开网页；没有口令的账号不叫他去网页（%s）',
  async (language, key) => {
    const { Contact, Failure, said, button, fields } = await inLanguage(language);
    const { contact, openPage } = appCopy[key];
    phone.state = { account: { user: 'local:xiaoyu', contact: 'check' } };
    phone.call = async () => {
      throw new Failure('not_found', false);
    };
    page = show(Contact);
    await settled();
    expect(said()).toEqual(expect.arrayContaining([contact.absent, contact.page, 'https://momo.test']));
    expect(fields()).toEqual([]);
    button(openPage)!.onPress();
    expect(phone.opened).toEqual(['https://momo.test']);
    page.close();
    phone.password = false;
    page = show(Contact);
    await settled();
    expect(said()).toEqual(expect.arrayContaining([contact.absent, contact.noPage]));
    expect(said()).not.toContain(contact.page);
    expect(button(openPage)).toBeUndefined();
  }
);

// What is under a reply of the chat. Each time as the list draws it anew, after it had let go of the line.
function underReply(at = 0) {
  const [list] = page.all(FlatList);
  const { type: Exchange, props } = list!.props.renderItem({ item: list!.props.data[at] });
  const line = show(() => Exchange(props));
  const shown = show(() => Feedback(line.all(Feedback)[0]!.props));
  shown.all(Pressable)[0]!.props.onPress();
  return {
    texts: () => shown.all(Words).map(({ props }) => [props.children].flat().join('')),
    choices: () => shown.all(Pressable).slice(1),
    consent: () => shown.all(Toggle)[0]?.props,
    reasons: () => shown.all(Problem).flatMap(({ props }) => (props.error ? failed(props.error) : [])),
    press: (label: string) =>
      shown
        .all(Button)
        .find(({ props }) => props.label === label)!
        .props.onPress()
  };
}
// What was said about the first reply, as the server keeps it. The web page changes it with `write`.
function rating(first: object) {
  const [line] = phone.replies as { feedback?: object }[];
  const write = (feedback?: object) =>
    void (line!.feedback = feedback && {
      ...{ id: 'abcdef12-0000', category: 'wrong_memory', appeal: false, note: null, improve: false },
      ...feedback
    });
  write(first);
  const turns = phone.call;
  const sent: unknown[] = [];
  phone.call = async (method, path, body) => {
    if (!path.endsWith('/feedback')) return structuredClone(await turns(method, path, body));
    sent.push(body ?? method);
    // What does not go along is deleted.
    write(body as object | undefined);
    return structuredClone(line!.feedback);
  };
  return { sent, write, kept: () => line!.feedback };
}
test('012.3 · 在网页上写的说明，手机上看得到。改选类别不会弄丢它和同意，能在手机上取消同意，滑走再回来还是新的', async () => {
  const { reply } = server();
  const text = feedbackCopy['zh-CN'];
  reply('在。');
  const note = '上次我说的是周四。';
  const { sent } = rating({ note, improve: true });
  page = show(Chat);
  await settled();
  expect(underReply().texts()).toContain(note);
  expect(underReply().consent()).toMatchObject({ label: text.improve, hint: text.improveHint, value: true });
  underReply().choices()[1]!.props.onPress();
  await settled();
  expect(sent).toEqual([{ category: 'inappropriate', note, improve: true }]);
  expect(underReply().texts()).toContain('已记下：不合适。可以改选，也可以撤回。');
  underReply().consent()!.onChange(false);
  await settled();
  expect(sent.at(-1)).toEqual({ category: 'inappropriate', note, improve: false });
  expect(underReply().consent()!.value).toBe(false);
  underReply().press(text.withdraw);
  await settled();
  expect(sent.at(-1)).toBe('DELETE');
  expect(underReply().consent()).toBeUndefined();
  expect(underReply().texts()).not.toContain(note);
  // Without a note there is nothing to agree to, and nothing is sent along.
  underReply().choices()[0]!.props.onPress();
  await settled();
  expect(sent.at(-1)).toEqual({ category: 'wrong_memory' });
  expect(underReply().consent()).toBeUndefined();
});
test('012.3 · 手机上开着会话时，在网页上写了、改了或者撤回了说明：改选类别照现在的来，不恢复也不删掉，没看过的说明不算同意', async () => {
  const { reply } = server();
  reply('在。');
  const note = '上次我说的是周四。';
  const { sent, write, kept } = rating({ note, improve: true });
  page = show(Chat);
  await settled();
  const choose = async (at: number) => {
    underReply().choices()[at]!.props.onPress();
    await settled();
    return sent.at(-1);
  };
  // The consent is taken back there, then all of it.
  write({ note });
  expect(await choose(1)).toEqual({ category: 'inappropriate', note, improve: false });
  write();
  expect(await choose(2)).toEqual({ category: 'too_forward' });
  // Written there after this page was read.
  write({ note, improve: true });
  expect(await choose(3)).toEqual({ category: 'wrong_tone', note, improve: true });
  // Opened, it shows what is there now. Nothing is sent for that.
  const before = sent.length;
  write({ note: '其实是周五。' });
  underReply();
  await settled();
  expect(underReply().texts()).toContain('其实是周五。');
  const open = underReply();
  await settled();
  // Other words than the ones they see: those are shown first. Taking back goes for any.
  write({ note: '改成周六。' });
  open.consent()!.onChange(true);
  await settled();
  expect([sent.length, kept()]).toEqual([before, expect.objectContaining({ note: '改成周六。', improve: false })]);
  expect(open.reasons()).toEqual([own.failures.changed]);
  expect(underReply().texts()).toContain('改成周六。');
  write({ note: '改成周日。', improve: true });
  underReply().consent()!.onChange(false);
  await settled();
  expect(sent.at(-1)).toEqual({ category: 'wrong_memory', note: '改成周日。', improve: false });
  // Without an answer about what is there, nothing is sent.
  const { call } = phone;
  phone.call = async (method, path, body) => {
    if (path.includes('/turns')) throw new Failure('offline', true);
    return call(method, path, body);
  };
  const count = sent.length;
  const lost = underReply();
  lost.choices()[0]!.props.onPress();
  await settled();
  expect([sent.length, lost.reasons()]).toEqual([count, [own.failures.offline]]);
});
test('012.5 · 手机上能对危机文案、安全提示和检查故障提示申诉；自述未成年的停用要去「投诉与退出」，这里没有', () => {
  const offered = (kind: 'normal' | 'safe' | 'crisis' | 'fault' | 'minor') => {
    const reply = { reply_id: 'r', client_message_id: 'r', input: '在吗', reply: '在。', kind };
    page = show(() => Feedback({ reply: reply as never, changed() {}, read: async () => undefined }));
    page.all(Pressable)[0]?.props.onPress();
    return page.all(Pressable).slice(1).length;
  };
  expect((['normal', 'safe', 'crisis', 'fault', 'minor'] as const).map(offered)).toEqual([4, 1, 1, 1, 0]);
});
test('012.5 · 手机上对安全提示申诉后，编号和网页、值班后台写的一样，都是大写', async () => {
  const { mine, reply } = server();
  reply('请先到安全的地方。');
  const feedback = { id: 'abcdef12-0000', category: 'inappropriate', appeal: true, note: null, improve: false };
  Object.assign(mine.replies[0]!, { kind: 'safe', feedback });
  page = show(Chat);
  await settled();
  expect(underReply().texts().join()).toContain('编号 ABCDEF12。');
});

// A page about the memory whose answers the test gives.
const remembering = async (answer: (method: string, path: string) => unknown) => {
  const memory = { enabled: true, facts: [], notes: [], candidates: [] };
  phone.call = async (method, path) => (path === '/memory' && method === 'GET' ? memory : answer(method, path));
  page = show(Memory);
  await settled();
};
test.each(['offline', 'busy'])(
  '103.7 · 手机上改记忆或删除没有明确答复（%s）：说没能确认结果，可能已经成功；被拒绝的照常说',
  async code => {
    const plan = { key: 'name', facts: 1, files: 0, turns: [1], extras: [], fragments: [], revision: 'r', cutoff: 1 };
    let refusal = new Failure(code, true);
    await remembering((_, path) => {
      if (path === '/deletions/preview') return { ...plan, items: [] };
      throw refusal;
    });
    const {
      unconfirmed,
      failures: { changed }
    } = appCopy['zh-CN'];
    expect(unconfirmed).toContain('没能确认结果，可能已经成功');
    const allow = () => page.all(Toggle)[0]!.props.onChange(false);
    allow();
    await settled();
    expect(reasons()).toEqual([unconfirmed]);
    refusal = new Failure('changed', false);
    allow();
    await settled();
    expect(reasons()).toEqual([changed]);
    // Nothing was asked for but to look, so the plain sentence is right.
    buttonOf(appCopy['zh-CN'].deleteAll)!.onPress();
    await settled();
    const confirm = () => page.all(Deletion)[0]!.props.confirm(plan);
    refusal = new Failure(code, true);
    confirm();
    await settled();
    expect(reasons()).toEqual([unconfirmed]);
    // What is on the page stays, so that it can be tried again.
    expect(page.all(Deletion)).toHaveLength(1);
    refusal = new Failure('changed', false);
    confirm();
    await settled();
    expect(reasons()).toEqual([changed]);
    // Deleting everything goes another way, and says the same.
    for (const [why, said] of [
      [new Failure(code, true), unconfirmed],
      [refusal, changed]
    ] as const) {
      refusal = why;
      page.all(Deletion)[0]!.props.confirm({ ...plan, key: 'all' });
      await settled();
      expect(reasons()).toEqual([said]);
    }
  }
);
test('103.1 · 手机上等导出时断了一下接着等；数据有变化就说导出取消了；90 秒还没有才说没完成', async () => {
  const { createExport, exportCancelled, errors } = memoryCopy['zh-CN'];
  const answers: (() => unknown)[] = [
    () => {
      throw new Failure('offline', true);
    },
    () => ({ status: 202 }),
    () => {
      throw new Failure('not_found', false);
    }
  ];
  phone.request = async () => answers.shift()!();
  await remembering(() => ({ id: 'e' }));
  buttonOf(createExport)!.onPress();
  await settled();
  expect([reasons(), buttonOf(createExport)!.busy]).toEqual([[], true]);
  await vi.advanceTimersByTimeAsync(2000);
  expect([reasons(), buttonOf(createExport)!.busy]).toEqual([[exportCancelled], false]);
  phone.request = async () => {
    throw new Failure('busy', true);
  };
  buttonOf(createExport)!.onPress();
  await vi.advanceTimersByTimeAsync(89_000);
  expect(reasons()).toEqual([]);
  await vi.advanceTimersByTimeAsync(2000);
  expect(reasons()).toEqual([errors.exportFailed]);
});

test('505 · 手机上投诉写到一半离开这一页：再回来字和选的类别都在，提交以后就没有了', async () => {
  phone.call = async method => (method === 'GET' ? [] : { id: 'a-1', due_at: '2027-01-08T02:00:00Z', days: 7 });
  const chosen = () => page.all(Choices).map(({ props }) => props.value);
  page = show(Help);
  await settled();
  page.all(Choices)[1]!.props.onChange('privacy');
  page.all(Field)[0]!.props.onChangeText('我看到了别人的聊天');
  page.close();
  page = show(Help);
  await settled();
  expect([written(), chosen()]).toEqual([['我看到了别人的聊天'], ['complaint', 'privacy']]);
  page.close();
  // Stopped meanwhile: the words stay, and what they are about is chosen anew.
  phone.state = { account: { stopped: 'minor' } };
  page = show(Help);
  await settled();
  expect([written(), chosen()]).toEqual([['我看到了别人的聊天'], ['appeal', 'age']]);
  page.close();
  phone.state = {};
  page = show(Help);
  await settled();
  buttonOf(protection.panel.submit)!.onPress();
  await settled();
  expect(texts().join()).toContain('a-1');
  page.close();
  page = show(Help);
  await settled();
  expect([written(), chosen()]).toEqual([[''], ['complaint', 'content']]);
});

test('505 · 手机上投诉正在提交时离不开这一页，免得回来以为没交，又交一次', async () => {
  let answer: PromiseWithResolvers<object>;
  phone.call = async method => (method === 'GET' ? [] : (answer = Promise.withResolvers<object>()).promise);
  page = show(Help);
  await settled();
  page.all(Field)[0]!.props.onChangeText('我看到了别人的聊天');
  expect(waysBack()).toEqual(open);
  const submit = () => buttonOf(protection.panel.submit)!.onPress();
  submit();
  expect(waysBack()).toEqual(shut);
  answer!.reject(new Failure('offline', true));
  await settled();
  expect([waysBack(), written()]).toEqual([open, ['我看到了别人的聊天']]);
  submit();
  answer!.resolve({ id: 'a-1', due_at: '2027-01-08T02:00:00Z', days: 7 });
  await settled();
  expect([waysBack(), written()]).toEqual([open, ['']]);
});

test('613.6 · 停用一次登录、解绑一台设备以前，写明几秒内就用不了，想再用要做什么', () => {
  const login = { id: 'a', client: 'ios' as const, name: '旧手机', current: false, last_used: '2027-01-01T00:00:00Z' };
  const device = { id: 'a', recall: false, remember: false, outdated: false };
  for (const [linked, press, said] of [
    [undefined, devicesText.stop, devicesText.stopText],
    [device, devicesText.unlink, devicesText.unlinkText]
  ] as const) {
    page = show(() =>
      Login({ login, device: linked, memory: true, receiver: '', busy: false, run: async () => true } as never)
    );
    expect(texts()).not.toContain(said);
    buttonOf(press)!.onPress();
    expect(texts()).toContain(said);
    page.close();
  }
});
