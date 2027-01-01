import { bailianSpeech } from './bailian.js';
import { chatCompletionsProvider } from './chat-completions.js';
import { endpointProblem, outsideOnly, serviceAt } from './endpoint.js';
import { minimaxSpeech } from './minimax.js';
import { modelLabel, type Failure, type Provider } from './provider.js';
import type { ExternalSpeech } from './speech.js';
import { chatTranscription, type ExternalTranscription } from './transcription.js';

// Services an operator sets up in the console instead of in the settings file (MOMO-US-511). What each one can do is
// written here: a service that speaks differently needs an adapter and a release first.
export const adapters = {
  chat: ['reply', 'hearing'],
  minimax: ['speech'],
  bailian: ['speech']
} as const;
export type Adapter = keyof typeof adapters;
export type ManagedStep = 'reply' | 'speech' | 'hearing';
export type Managed = {
  step: ManagedStep;
  adapter: Adapter;
  baseUrl: string;
  model?: string;
  // MiniMax only: read with these until the account picks a voice.
  voices?: readonly string[];
  daily?: number;
};

// Everybody's messages go to this address, so somebody who got into the console must not be able to name just any. More
// can be added in the settings file, by whoever can log in to the server. All of `aliyuncs.com` would be too much:
// anyone can rent a name there.
const known =
  /^(?:dashscope(?:-intl|-us)?\.aliyuncs\.com|[a-z0-9-]+\.[a-z0-9-]+\.maas\.aliyuncs\.com|api\.minimax\.(?:cn|io)|(?:eu\.|us\.)?api\.openai\.com)$/;
export const readHosts = (value?: string) =>
  (value ?? '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(host => host.toLowerCase());
export const knownHost = (address: string, more: readonly string[] = []) => {
  const { host, port } = new URL(address);
  return (!port && known.test(host)) || more.includes(host);
};

export type ManagedProblem =
  | 'adapter'
  | 'address'
  | 'address_https'
  | 'address_endpoint'
  | 'address_host'
  | 'address_v1'
  | 'address_bailian'
  | 'model'
  | 'voices'
  | 'daily';
export function managedProblem(
  { step, adapter, baseUrl, model, voices, daily }: Managed,
  hosts: readonly string[] = []
): ManagedProblem | undefined {
  if (!(adapters[adapter] as readonly string[] | undefined)?.includes(step)) return 'adapter';
  const problem = endpointProblem(baseUrl);
  if (problem) return problem === 'https' || problem === 'endpoint' ? `address_${problem}` : 'address';
  if (!knownHost(baseUrl, hosts)) return 'address_host';
  if (adapter === 'minimax' && !/\/v1\/?$/.test(new URL(baseUrl).pathname)) return 'address_v1';
  if (adapter === 'bailian' && baseUrl.startsWith('https:') && serviceAt(baseUrl) !== 'aliyun')
    return 'address_bailian';
  // Bailian's voices bring their own model.
  if (adapter !== 'bailian' && !/^[\w./:-]{1,128}$/.test(model ?? '')) return 'model';
  if (adapter === 'minimax' && !(voices?.length === 2 && voices.every(voice => /^[^\p{Cc}]{1,128}$/u.test(voice))))
    return 'voices';
  if (step === 'speech' && !(Number.isSafeInteger(daily) && daily! > 0 && daily! <= 1e9)) return 'daily';
}

// Who stands behind it, by the name the ledger uses, also for one that cannot be mounted.
export function serviceOf({ adapter, baseUrl }: Pick<Managed, 'adapter' | 'baseUrl'>): string {
  if (adapter === 'minimax') return 'minimax';
  return adapter === 'bailian' ? 'aliyun' : URL.canParse(baseUrl) ? serviceAt(baseUrl) : 'external';
}

export type Mounted = { reply?: Provider; speech?: ExternalSpeech; hearing?: ExternalTranscription };
export function mount(
  { step, adapter, baseUrl, model = '', voices, daily = 0 }: Managed,
  apiKey: string,
  failed?: (failure: Failure) => void
): Mounted {
  const service = { baseUrl, apiKey, send: outsideOnly, failed };
  if (step === 'reply') return { reply: chatCompletionsProvider({ ...service, model }) };
  if (step === 'hearing') return { hearing: chatTranscription({ ...service, model }) };
  return {
    speech:
      adapter === 'minimax'
        ? minimaxSpeech({ ...service, model, voices: [voices![0]!, voices![1]!], dailyCharacters: daily })
        : bailianSpeech({ ...service, dailyCharacters: daily })
  };
}

export type Tried = {
  ok: boolean;
  ms: number;
  // How the ledger names it, so that what a try costs is counted with the rest.
  version: string;
  input?: number;
  output?: number;
  characters?: number;
} & Failure;
// One fixed sentence, or a second of silence. Nothing from any user is in it, and it is never sent twice.
export async function tryOut(settings: Managed, apiKey: string, timeoutMs = 30_000): Promise<Tried> {
  const started = performance.now();
  let failure: Failure = {};
  const signal = AbortSignal.timeout(timeoutMs);
  const { reply, speech, hearing } = mount(settings, apiKey, found => (failure = found));
  const done = (ok: boolean, version: string, counted: Partial<Tried> = {}): Tried => ({
    ok,
    ms: Math.round(performance.now() - started),
    version,
    ...counted,
    ...(ok ? {} : failure.status || failure.code ? failure : { code: signal.aborted ? 'timeout' : 'answer' })
  });
  if (reply) {
    let counted: Partial<Tried> = {};
    const ok = await reply.sample!(signal, usage => (counted = usage)).then(
      () => true,
      () => false
    );
    return done(ok, `${modelLabel(reply)}/check`, counted);
  }
  if (speech) {
    const [voice] = speech.defaults;
    const { outcome, characters } = await speech.synthesize('你好，我是 Momo。', 'warm', voice, signal);
    return done(outcome === 'success', `${speech.config(voice)}/check`, { characters });
  }
  const { outcome, tokens } = await hearing!.transcribe(new Uint8Array(16_000 * 4), signal);
  return done(outcome === 'success', `${hearing!.config}/check`, tokens);
}
