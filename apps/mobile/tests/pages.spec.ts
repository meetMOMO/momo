import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Failure } from '../src/client.ts';
import { show } from './page.ts';

// What single pages do by themselves (MOMO-US-509, 611, 612). The phone and the server are stand-ins.
const phone = vi.hoisted(() => ({
  spoken: [] as string[],
  back: [] as (() => boolean)[],
  call: (async () => ({})) as (method: string, path: string) => Promise<unknown>,
  open: (async () => ({})) as () => Promise<unknown>,
  request: (async () => ({})) as () => Promise<unknown>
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
    AccessibilityInfo: { announceForAccessibility: (text: string) => void phone.spoken.push(text) },
    AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
    BackHandler: {
      addEventListener: (_: string, listener: () => boolean) => {
        phone.back.push(listener);
        return { remove: () => void phone.back.splice(phone.back.indexOf(listener), 1) };
      }
    },
    Linking: {},
    StyleSheet: { create: (styles: object) => styles },
    useColorScheme: () => 'light'
  };
});
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useIsFocused: () => true,
  useLocalSearchParams: () => ({ id: 'c' }),
  useRouter: () => ({ back() {}, push() {}, dismissTo() {} })
}));
vi.mock('expo-router/react-navigation', () => ({ useHeaderHeight: () => 0 }));
vi.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'zh' }] }));
vi.mock('../src/app.ts', () => ({
  client: {
    call: (method: string, path: string) => phone.call(method, path),
    open: () => phone.open(),
    request: () => phone.request()
  },
  drafts: { read: async () => undefined, write: async () => {} },
  useApp: () => ({}),
  active: async () => {},
  dial() {},
  visited() {},
  reloadAccount: async () => {}
}));
const { Stack } = await import('expo-router');
const { default: Chat } = await import('../app/chat/[id].tsx');
const { default: Recover } = await import('../app/recover.tsx');
const { CodeCard } = await import('../src/recovery.tsx');
const { Button, Field } = await import('../src/ui.tsx');

let page: ReturnType<typeof show>;
beforeEach(() => {
  Object.assign(phone, { spoken: [], back: [] });
  vi.useFakeTimers();
});
afterEach(() => {
  page.close();
  vi.useRealTimers();
});
const options = () => Object.assign({}, ...page.all(Stack.Screen).map(({ props }) => props.options));

// A server that is there or not, and whose news arrive as they do in the app.
function server() {
  const mine = { on: true, calls: 'works' as 'works' | 'fails', asked: 0, replies: [] as object[], news: () => {} };
  const reach = () => {
    if (!mine.on) throw new Failure('offline', true);
  };
  phone.request = async () => {
    reach();
    const body = new ReadableStream({
      start(controller) {
        mine.news = () => controller.enqueue(new TextEncoder().encode('event: change\ndata: {"revision":1}\n\n'));
        mine.news();
      }
    });
    return { body };
  };
  phone.call = async (_, path) => {
    if (path === '/channels') mine.asked++;
    reach();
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

test('509.2 · 用恢复码设了新口令，新恢复码还没保存时，返回按钮、滑动和安卓的返回键都不会关掉它', async () => {
  phone.open = async () => ({ code: 'ABCD-EFGH' });
  page = show(Recover);
  expect(options()).toEqual({});
  const [user, code, next, again] = page.all(Field).map(({ props }) => props.onChangeText);
  user('xiaoyu');
  code('OLD1-OLD2');
  next('secret-two');
  again('secret-two');
  page.all(Button)[0]!.props.onPress();
  await vi.waitFor(() => expect(page.all(CodeCard)[0]?.props.code).toBe('ABCD-EFGH'));
  expect(options()).toMatchObject({ headerBackVisible: false, gestureEnabled: false });
  // The card itself, as Android asks it.
  const card = show(() => CodeCard(page.all(CodeCard)[0]!.props));
  expect(phone.back.map(back => back())).toEqual([true]);
  card.close();
  expect(phone.back).toEqual([]);
});
