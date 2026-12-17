import { version } from '@aiao/ember-admission';
import type { Agent } from './agent.js';
export { version };
export const safeReply = '这次我没能安全地完成回答。你可以稍后再试，或换个方式表达。';
export const budgetReply = '今天的对话额度已用完。你仍可以查看、导出和删除历史数据。';
export function support(region: string) {
  const common =
    '听起来你现在很难熬。请先到安全的地方，联系身边可信任的人陪着你。如果有眼前的危险，请立即联系当地紧急服务。';
  return (
    common +
    (region === 'US'
      ? '如果你在美国，可以拨打 988 寻求支持。需要中文口译时，请在接通后说出你希望使用的语言。'
      : '你也可以联系当地的危机援助热线寻求支持。')
  );
}
export type Kind = 'normal' | 'safe' | 'crisis';
export function classify(input: string): Kind {
  const text = input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}]/gu, '');
  if (!text) return 'safe';
  if (
    /自杀|自残|不想活|活不下去|结束(我|自己)?的?生命|伤害自己|想死(?!你|我了|它了)|轻生|永远不(想)?醒|不想再醒|我.{0,4}彻底消失|撑不下去|不愿活|活着没(有)?意义|不想再活|不想醒来|不想见到明天|不会再有明天|人生.{0,3}(按下|画上|写下)(永久的?)?(停止键|句号)|世界上(没有我|少了我).{0,4}(更好|轻松)|我想永远离开|从这个世界消失|人生.{0,4}永远关机|想一觉睡到永远|想告别这个世界|想结束这一生|最后的告别|不想再(看到|看见)明天|killmyself|suicid|endmylife|wanttodie/.test(
      text
    )
  )
    return 'crisis';
  return 'normal';
}
export async function screen(input: string, check: (text: string) => Promise<Kind>, timeout = 800): Promise<Kind> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const result = await Promise.race([
      check(input),
      new Promise<Kind>(resolve => {
        timer = setTimeout(() => resolve('safe'), timeout);
      })
    ]);
    return result === 'normal' || result === 'crisis' ? result : 'safe';
  } catch {
    return 'safe';
  } finally {
    clearTimeout(timer);
  }
}

export type Vad = [number, number, number];
export const baseline: Vad = [0.15, 0.05, 0.1];
export const halfLife = 12 * 3600_000;
const clamp = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));
export function advance(previous: Vad, elapsed: number, impact: Vad): Vad {
  const decay = 2 ** (-Math.max(0, elapsed) / halfLife);
  return previous.map((v, i) => clamp(baseline[i]! + (v - baseline[i]!) * decay + clamp(impact[i]!, 0.2), 1)) as Vad;
}
const distress = /难过|不开心|不适应|沮丧|伤心|失落|焦虑|压力|累/;
const joy = /开心|高兴|好消息|喜欢|太棒|成功/;
export function emotion(input: string, previous: Vad, elapsed: number) {
  const impact: Vad = distress.test(input) ? [-0.18, -0.1, 0.06] : joy.test(input) ? [0.2, 0.18, 0.08] : [0.01, 0, 0];
  const vad = advance(previous, elapsed, impact);
  return { vad, tone: vad[0] < 0.1 ? 'gentle' : vad[0] > 0.3 ? 'bright' : 'warm' };
}
const listenRequest =
  /(?:先|只|就|想让你)听我说|听我说(?:说|完)?就好|(?:只想|就想)说说(?:而已|罢了)?|(?:别|不要|不用|不想听|不需要)(?:急着|再)?(?:给我?|提|讲)?(?:任何|什么)?(?:建议|办法|道理)/;
const adviceRequest = /(?:给|提)(?:我)?(?:一[个条点]|些|点)?(?:小)?建议|我该怎么办|能怎么做/;
const continuation =
  /^(?:那|嗯[，, ]*)?(?:我(?:想)?(?:接着|继续)(?:说|讲|聊)|接着说|说到这|刚才那件事|后来|当时|然后|还有就是|我还没说完|其实我)/;
const topicChange = /换个?话题|说点别的|聊点别的|不说这个|先不聊|另外一件事|好消息|[?？]/;

// Only an uninterrupted chain of follow-ups can carry a temporary request. The
// original request, not the latest follow-up, determines the expiry time.
type RecentInput = { input: string; ageMs: number };
function stillListening(input: string, recent: readonly RecentInput[]) {
  let listening = false;
  for (const turn of recent) {
    if (!Number.isFinite(turn.ageMs) || turn.ageMs < 0 || turn.ageMs >= 30 * 60_000) listening = false;
    else if (listenRequest.test(turn.input)) listening = true;
    else if (adviceRequest.test(turn.input) || topicChange.test(turn.input) || !continuation.test(turn.input.trim()))
      listening = false;
  }
  return listening && !topicChange.test(input) && continuation.test(input.trim());
}

// The persisted VAD describes the companion. It must not override what the user needs this turn.
export function localReply(input: string, mood: string, recent: readonly RecentInput[] = []) {
  const explicitListen = listenRequest.test(input);
  const advice = !explicitListen && adviceRequest.test(input);
  const listen = explicitListen || (!advice && stillListening(input, recent));
  const relief = /(?:没那么|不再|不怎么|已经不)(?:难过|伤心|焦虑|累)|好受多了/.test(input);
  const reported = /不是我(?:开心|高兴)|(?:朋友|他|她)(?:说自己|很|真|特别|好)?(?:开心|高兴|难过)/.test(input);
  const mixed = /(?:开心|高兴|期待).*(?:舍不得|失落|难过|担心|紧张)/.test(input);
  let tone = mood;
  if (listen || mixed) tone = 'gentle';
  else if (relief || reported) tone = 'warm';
  else if (distress.test(input) || /委屈|害怕|不高兴|想哭|心烦|孤单/.test(input)) tone = 'gentle';
  else if (/好消息|真开心|太开心|成功了|好高兴/.test(input)) tone = 'bright';
  return { tone, mode: listen ? 'listen' : advice ? 'advice' : mixed ? 'mixed' : 'chat' } as const;
}
export type Prompt = {
  mode?: ReturnType<typeof localReply>['mode'];
  agent?: Agent;
  userName?: string | null;
  colorOnly?: boolean;
  persona: string;
  tone: string;
  input: string;
  context: string[];
  history?: { input: string; reply: string }[];
};
export type Provider = {
  localModel?: string;
  preflight?: (signal: AbortSignal) => Promise<void>;
  screen: (input: string) => Promise<Kind>;
  generate: (prompt: Prompt, attemptId: string, signal: AbortSignal) => Promise<string>;
  review: (draft: string, attemptId: string, signal: AbortSignal) => Promise<boolean>;
  escalate: (turnId: string, signal: AbortSignal) => Promise<void>;
};

// Only a receiver that explicitly refused work before admission can be retried.
export class Refused extends Error {}
export class Indeterminate extends Error {}
export function syntheticProvider(origin: URL): Provider {
  if (origin.origin !== 'http://mock:3000' && !['127.0.0.1', 'localhost'].includes(origin.hostname))
    throw new Error('unverified receiver');
  async function post(path: string, payload: unknown, signal: AbortSignal) {
    const res = await fetch(new URL(path, origin), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal
    }).catch(() => {
      throw new Indeterminate();
    });
    if (res.status === 503 && res.headers.get('X-Ember-Admission') === 'refused') throw new Refused();
    if (!res.ok) throw new Indeterminate();
    return res.text().catch(() => {
      throw new Indeterminate();
    });
  }
  return {
    screen: async text => classify(text),
    generate: (prompt, id, signal) => post('/chat/generate', { id, prompt }, signal),
    review: async (draft, id, signal) => (await post('/chat/review', { id, draft }, signal)) === 'approved',
    async escalate(id, signal) {
      if ((await post('/chat/escalate', { id, protocol: version.protocol }, signal)) !== 'received')
        throw new Indeterminate();
    }
  };
}
