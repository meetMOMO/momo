import { simplified } from '@meetmomo/momo-core';
import type { DeviceControl } from './xiaozhi.js';

// The only things a voice may change on the device itself: its volume and its screen's brightness (MOMO-US-625). Fixed
// phrases decide, never the model. A device describes its tools in its own words, and those words go nowhere.
type Target = 'volume' | 'brightness';
export type Order = { target: Target; to: number } | { target: Target; by: number } | 'unsupported';
const tools = { volume: 'self.audio_speaker.set_volume', brightness: 'self.screen.set_brightness' } as const;
const status = 'self.get_device_status';
const allowed = new Set<string>([...Object.values(tools), status]);

const step = 20;
const bit = '(?:一?点儿?|一?些|一下)?';
const loud = '(?:声音|音量)';
const light = '(?:屏幕亮度|屏幕|亮度)';
const make = '(?:再)?(?:调|开|放|弄|变)?(?:得)?(?:再)?';
const rules: [RegExp, Target, number][] = [
  [new RegExp(`^(?:再)?(?:说)?(?:大声|响)${bit}$`), 'volume', step],
  [new RegExp(`^(?:再)?(?:说)?(?:小声|轻声)${bit}$`), 'volume', -step],
  [new RegExp(`^${loud}${make}(?:大|高|响)${bit}$`), 'volume', step],
  [new RegExp(`^${loud}${make}(?:小|低|轻)${bit}$`), 'volume', -step],
  [new RegExp(`^(?:再)?(?:调大|调高|加大|开大|提高)${bit}${loud}?${bit}$`), 'volume', step],
  [new RegExp(`^(?:再)?(?:调小|调低|减小|关小|降低)${bit}${loud}?${bit}$`), 'volume', -step],
  [new RegExp(`^${loud}?太(?:大声?|吵|响)了$`), 'volume', -step],
  [new RegExp(`^${loud}太(?:小|轻)了$`), 'volume', step],
  [new RegExp(`^${light}${make}(?:亮|高|大)${bit}$`), 'brightness', step],
  [new RegExp(`^${light}${make}(?:暗|低|小|黑)${bit}$`), 'brightness', -step],
  [new RegExp(`^(?:再)?(?:调)?亮${bit}(?:屏幕)?$`), 'brightness', step],
  [new RegExp(`^(?:再)?(?:调)?暗${bit}(?:屏幕)?$`), 'brightness', -step],
  [
    /^(?:turn|crank) (?:it|the (?:volume|sound)) up(?: a (?:bit|little))?$|^turn up the (?:volume|sound)$|^(?:make it |a (?:bit|little) )?louder$|^volume up$/,
    'volume',
    step
  ],
  [
    /^turn (?:it|the (?:volume|sound)) down(?: a (?:bit|little))?$|^turn down the (?:volume|sound)$|^(?:make it |a (?:bit|little) )?quieter$|^volume down$/,
    'volume',
    -step
  ],
  [/^(?:make (?:it|the screen) |a (?:bit|little) )?brighter$|^turn up the brightness$/, 'brightness', step],
  [
    /^(?:make (?:it|the screen) |a (?:bit|little) )?(?:dimmer|darker)$|^dim the screen$|^turn down the brightness$/,
    'brightness',
    -step
  ]
];
const digits: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
function amount(text: string) {
  if (/^(?:最大|最高|最亮|满)$/.test(text)) return 100;
  if (/^(?:最小|最低|最暗)$/.test(text)) return 0;
  if (text === '一半') return 50;
  const tenths = /^([一二两三四五六七八九十])成$/.exec(text)?.[1];
  if (tenths) return digits[tenths]! * 10;
  const number = /^(?:百分之)?(\d{1,3})%?$/.exec(text)?.[1];
  if (number) return Number(number) <= 100 ? Number(number) : undefined;
  // 百分之三十, 五十, 二十五
  const [, tens, ones] = /^(?:百分之)?([二两三四五六七八九]?)十([一二三四五六七八九]?)$/.exec(text) ?? [];
  if (tens !== undefined) return (tens ? digits[tens]! : 1) * 10 + (ones ? digits[ones]! : 0);
}
const setZh = new RegExp(`^(${loud}|${light})(?:调|开|设|设置|调整|放)?(?:到|成|为|至)?(.{1,6})$`);
const setEn =
  /^(?:set|turn|put) (?:the )?(volume|sound|brightness|screen)(?: brightness)? (?:to|at) (\d{1,3})(?: ?%| percent)?$/;
const others =
  /^(?:拍(?:一?张|个)?(?:照片?|相)|照(?:张)?相|(?:打开|关闭|关掉|开|关)(?:一下)?(?:灯|电视|空调|摄像头|相机)|重启(?:设备|一下)?|关机|(?:升级|更新)(?:系统|固件)|(?:take|snap) an? (?:photo|picture)|reboot|restart|shut ?down|turn (?:on|off) the (?:lights?|tv|camera))$/;

// The whole sentence has to be the order. “声音大一点我会害怕” is something to talk about.
export function order(input: string): Order | undefined {
  const text = simplified(input.normalize('NFKC'))
    .trim()
    .toLowerCase()
    .replace(/[。．.!！?？~～]+$/u, '')
    .replace(/^(?:please|could you|can you) |,? please$/g, '');
  if (text.length > 40) return;
  const plain = text
    .replace(/[,，、\s]/gu, '')
    .replace(/^(?:请|麻烦)?(?:你|帮我|给我)?(?:把)?/u, '')
    .replace(/(?:吧|啦|呗|好吗|可以吗)$/u, '');
  for (const [rule, target, by] of rules) if (rule.test(plain) || rule.test(text)) return { target, by };
  const [, noun, value] = setZh.exec(plain) ?? setEn.exec(text) ?? [];
  const to = value && amount(value);
  if (noun && typeof to === 'number')
    return { target: /^(?:声音|音量|volume|sound)$/.test(noun) ? 'volume' : 'brightness', to };
  if (others.test(plain) || others.test(text)) return 'unsupported';
}

type Answer = { result?: unknown; error?: unknown };
const plainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export type Controls = DeviceControl & { obey(order: Order): Promise<'done' | 'failed' | 'unsupported'> };
export function deviceControls(timeoutMs = 3000): Controls {
  let send: ((payload: object) => void) | undefined;
  let next = 1;
  const waiting = new Map<number, (answer: Answer | undefined) => void>();
  const has = new Set<string>();
  let listed: Promise<void> = Promise.resolve();

  // A device that never answers is not asked twice.
  function ask(method: string, params: object, until: number): Promise<Answer | undefined> {
    const left = until - performance.now();
    if (!send || left <= 0) return Promise.resolve(undefined);
    const id = next++;
    const { promise, resolve } = Promise.withResolvers<Answer | undefined>();
    const timer = setTimeout(() => resolve(undefined), left);
    waiting.set(id, resolve);
    send({ jsonrpc: '2.0', id, method, params });
    return promise.finally(() => {
      clearTimeout(timer);
      waiting.delete(id);
    });
  }
  async function list() {
    const until = performance.now() + 10_000;
    const hello = await ask(
      'initialize',
      { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'momo', version: '1' } },
      until
    );
    if (!hello?.result) return;
    send?.({ jsonrpc: '2.0', method: 'notifications/initialized' });
    let cursor = '';
    for (let page = 0; page < 10; page++) {
      const result = (await ask('tools/list', { cursor }, until))?.result;
      if (!plainObject(result) || !Array.isArray(result.tools)) return;
      // Names only, and only those we know. Descriptions are the device's own text and are dropped here.
      for (const tool of result.tools)
        if (plainObject(tool) && typeof tool.name === 'string' && allowed.has(tool.name)) has.add(tool.name);
      if (typeof result.nextCursor !== 'string' || !result.nextCursor) return;
      cursor = result.nextCursor;
    }
  }
  async function use(name: string, args: object, until: number) {
    const answer = await ask('tools/call', { name, arguments: args }, until);
    const result = answer?.result;
    // Every answer that worked has a text, “true” for an order. Without one, nobody knows whether the device did it.
    if (!plainObject(result) || (result.isError ?? false) !== false || !Array.isArray(result.content)) return;
    const content: unknown = result.content[0];
    return plainObject(content) && typeof content.text === 'string' && content.text !== 'false'
      ? content.text
      : undefined;
  }
  async function level(target: Target, until: number) {
    if (!has.has(status)) return;
    try {
      const report: unknown = JSON.parse((await use(status, {}, until)) ?? 'null');
      const part = plainObject(report) && report[target === 'volume' ? 'audio_speaker' : 'screen'];
      const value = plainObject(part) ? part[target] : undefined;
      return typeof value === 'number' && value >= 0 && value <= 100 ? value : undefined;
    } catch {
      return;
    }
  }
  return {
    connected(to) {
      send = to;
      listed = list().catch(() => {});
    },
    answered(payload) {
      if (plainObject(payload) && typeof payload.id === 'number') waiting.get(payload.id)?.(payload);
    },
    gone() {
      send = undefined;
      for (const resolve of waiting.values()) resolve(undefined);
    },
    async obey(wanted) {
      if (wanted === 'unsupported') return 'unsupported';
      const until = performance.now() + timeoutMs;
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([listed, new Promise(resolve => (timer = setTimeout(resolve, timeoutMs)))]);
      clearTimeout(timer);
      const { target } = wanted;
      if (!has.has(tools[target])) return 'unsupported';
      let to = 'to' in wanted ? wanted.to : undefined;
      if (to === undefined) {
        const now = await level(target, until);
        if (now === undefined) return 'failed';
        to = Math.max(0, Math.min(100, now + (wanted as { by: number }).by));
      }
      return (await use(tools[target], { [target]: to }, until)) === undefined ? 'failed' : 'done';
    }
  };
}
