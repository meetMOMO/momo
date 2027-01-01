import { join } from 'node:path';
import { z } from 'zod';
import { readAdmissionProfiles, signedRehearsal } from '@meetmomo/momo-admission';
import {
  defaultModel,
  defaultOrigin,
  endpointProblem,
  readHosts,
  readKeepAlive,
  serviceAt,
  type BailianStep,
  type ExternalStep,
  type KeepAlive,
  type SpeechStep
} from '@meetmomo/momo-llm';
import { checkProfile, StartupError } from '@meetmomo/momo-probe/profile';
import { readAppleKey, type AppleSettings } from './chat/apple.js';

// Every environment variable the API reads, validated once at startup. The rest of the API receives typed
// values and never reads process.env, so a profile is decided here and nowhere else.
const blank = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);
const text = z.preprocess(blank, z.string().trim().min(1).optional());
const count = (min: number, max: number) => z.preprocess(blank, z.coerce.number().int().min(min).max(max).optional());
const channel = z.preprocess(blank, z.enum(['off', 'synthetic']).default('off'));

const modelTag = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/);
// Compose passes an unset variable as an empty string, so a default has to sit inside the blank check.
const hours = (fallback: number) => {
  const range = '要填 1 到 2160 之间的整数（小时）';
  return z.preprocess(blank, z.coerce.number(range).int(range).min(1, range).max(2160, range).default(fallback));
};

const wholeCharacters = '要填大于 0 的整数（每天的计费字符数）';
const dailyCharacters = z.preprocess(
  blank,
  z.coerce.number(wholeCharacters).int(wholeCharacters).min(1, wholeCharacters).max(1e9, wholeCharacters).optional()
);

// As the register writes it, with one character for the province. It goes on the page, so nothing else gets in.
const filed = (form: RegExp, example: string) =>
  z.preprocess(blank, z.string().trim().regex(form, `要照备案系统里写的填，例如 ${example}`).optional());

const schema = z.object({
  // Containers keep the defaults. A run without containers needs its own port, and 127.0.0.1 to stay on this machine.
  LISTEN_HOST: text,
  PORT: count(1, 65535),
  DATABASE_URL: z.string().min(1),
  DATABASE_POOL_MAX: count(1, 100),
  MOCK_ORIGIN: z.preprocess(blank, z.url().default('http://127.0.0.1:4312')),
  // Names the deployed build on each reply, for counting feedback per build. Anything short and plain.
  MOMO_BUILD: z.preprocess(
    blank,
    z
      .string()
      .regex(/^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,63}$/)
      .optional()
  ),
  MOMO_SYNTHETIC: z.preprocess(blank, z.enum(['true', 'false']).default('false')),
  MOMO_EVALUATION: z.preprocess(blank, z.enum(['review', 'isolated']).optional()),
  MOMO_SESSION_KEY: text,
  // Who may sign up on a server while signup is open (MOMO-US-404). `open` lets anyone in with a name and a password and
  // asks for none of what has to be ready before real people come. Only while debugging (D-41).
  MOMO_SIGNUP: z.preprocess(blank, z.enum(['invited', 'open'], '只能填 invited 或 open').default('invited')),
  // Sign in with Apple on the iPhone app (MOMO-US-615): the developer team, and the key made for it with Apple.
  MOMO_APPLE_TEAM_ID: text,
  MOMO_APPLE_KEY_ID: text,
  MOMO_APPLE_PRIVATE_KEY: text,
  // Xiaozhi devices (MOMO-US-621). `trial` takes them for invented accounts only. `on` also needs the safety checks and
  // a recording of every fixed notice. The address is what a device can reach, without a path.
  MOMO_DEVICES: z.preprocess(blank, z.enum(['off', 'trial', 'on'], '只能填 off、trial 或 on').default('off')),
  MOMO_PUBLIC_ORIGIN: text,
  MOMO_NOTICES: text,
  // What Momo can do besides talking (MOMO-US-701). Off on a server until somebody turns it on.
  MOMO_SKILLS: z.preprocess(blank, z.enum(['off', 'on'], '只能填 off 或 on').optional()),
  // Whether Momo may ask how a confirmed plan went (MOMO-US-308). Each user still has to turn it on for themselves.
  MOMO_SPEAK_FIRST: z.preprocess(blank, z.enum(['off', 'on'], '只能填 off 或 on').default('off')),
  MOMO_LOCAL_PROJECT: text,
  MOMO_GREETING: channel,
  MOMO_SPEECH: channel,
  MOMO_LOCAL_INPUT: z.preprocess(blank, z.enum(['off', 'mlx']).default('off')),
  MOMO_LOCAL_SPEAKER_MODEL: z.preprocess(blank, z.enum(['off', 'campplus', 'eres2netv2']).default('off')),
  MOMO_LOCAL_SPEECH: z.preprocess(blank, z.enum(['off', '1.7b', '0.6b']).default('off')),
  MOMO_ADMISSION_TRUST: text,
  MOMO_ADMISSION_PROFILE_FILE: text,
  MOMO_ADMISSION_COHORT: text,
  MOMO_ADMISSION_INVITATION: text,
  MOMO_ADMISSION_RECEIVERS: text,
  MOMO_ADMISSION_MINIMUM_AGE: count(1, 130),
  MOMO_ONCALL_PLAN: text,
  MOMO_CHAT_PROVIDER: z.preprocess(blank, z.enum(['ollama', 'openai']).default('ollama')),
  MOMO_OLLAMA_ORIGIN: z.preprocess(blank, z.url().default(defaultOrigin)),
  MOMO_OLLAMA_MODEL: z.preprocess(blank, modelTag.default(defaultModel)),
  MOMO_INTENT_MODEL: z.preprocess(blank, modelTag.optional()),
  MOMO_INTENT_TIMEOUT_MS: count(1, 120000),
  MOMO_RECALL_MODEL: z.preprocess(blank, modelTag.optional()),
  MOMO_RECALL_TIMEOUT_MS: count(1, 120000),
  // A trial of understanding models that have not passed MOMO-US-209. Synthetic data only. Off before anyone is invited.
  MOMO_UNDERSTAND_TRIAL: z.preprocess(blank, z.enum(['true', 'false']).default('false')),
  MOMO_RECHECK_MS: count(50, 10000),
  OPENAI_API_KEY: text,
  OPENAI_MODEL: text,
  // Which model writes the replies, and which one checks input and reviews drafts (MOMO-US-408).
  MOMO_REPLY_BASE_URL: text,
  MOMO_REPLY_API_KEY: text,
  MOMO_REPLY_MODEL: text,
  MOMO_SAFETY_PROVIDER: z.preprocess(
    blank,
    z.enum(['local', 'external', 'off'], '只能填 local、external 或 off').optional()
  ),
  MOMO_SAFETY_BASE_URL: text,
  MOMO_SAFETY_API_KEY: text,
  MOMO_SAFETY_MODEL: text,
  // Our own Qwen on a server (MOMO-US-403): which build it must be, and how long it stays loaded.
  MOMO_OLLAMA_DIGEST: z.preprocess(
    blank,
    z
      .string()
      .trim()
      .regex(/^[0-9a-f]{12,64}$/, '要填 ollama list 里显示的那串指纹，至少 12 位小写的十六进制数字')
      .optional()
  ),
  MOMO_OLLAMA_KEEP_ALIVE: text,
  // Who turns recordings into text: our own service at a private address, or an outside one with a key (D-23).
  MOMO_ASR_BASE_URL: text,
  MOMO_ASR_API_KEY: text,
  MOMO_ASR_MODEL: text,
  // Reading replies aloud (MOMO-US-406). Offered only when all six are set. There is no default address.
  MINIMAX_BASE_URL: text,
  MINIMAX_API_KEY: text,
  MINIMAX_TTS_MODEL: text,
  MINIMAX_VOICE_1: text,
  MINIMAX_VOICE_2: text,
  MINIMAX_DAILY_CHARS: dailyCharacters,
  // Bailian's voices (MOMO-US-411). Offered only when all three are set.
  BAILIAN_TTS_BASE_URL: text,
  BAILIAN_TTS_API_KEY: text,
  BAILIAN_TTS_DAILY_CHARS: dailyCharacters,
  // A folder for the voice samples. Set by whatever starts the program, not by the operator.
  MOMO_VOICE_SAMPLES: text,
  // Server profile only (MOMO-US-401). A login ends after this long without use, and in any case after the maximum.
  MOMO_SESSION_HOURS: hours(7 * 24),
  MOMO_SESSION_MAX_HOURS: hours(30 * 24),
  // One support region for the whole server: where its users are, not where the machine is.
  MOMO_SUPPORT_REGION: z.preprocess(
    blank,
    z
      .string()
      .regex(/^[A-Z]{2}$/, '要填两个大写字母的地区代码，例如 CN')
      .optional()
  ),
  MOMO_SUPPORT_PHONE: z.preprocess(
    blank,
    z
      .string()
      .regex(/^\+?\d[\d -]{1,22}\d$/, '只能有数字、空格和短横线')
      .optional()
  ),
  MOMO_SUPPORT_SOURCE: text,
  MOMO_SUPPORT_CHECKED: z.preprocess(blank, z.iso.date('要写成 2026-12-22 这样的日期').optional()),
  // The console on the same server, which passes a crisis on to whoever is on duty (MOMO-US-504).
  MOMO_ADMIN_ONCALL_KEY: text,
  // The folder with what was proven outside this program: the last backup elsewhere, the evaluation (MOMO-US-206).
  MOMO_EVIDENCE: text,
  // Outside services set up in the console (MOMO-US-414, 511): the key that opens theirs, further addresses they may
  // have, and the country this machine stands in, which is where every account is kept.
  MOMO_PROVIDER_KEY: z.preprocess(
    blank,
    z
      .string()
      .regex(/^[0-9a-f]{64}$/, '要填 64 位小写的十六进制数字，可以用 openssl rand -hex 32 生成')
      .optional()
  ),
  MOMO_PROVIDER_HOSTS: text,
  // A site in mainland China has to show its filing numbers below its first page (MOMO-US-404).
  MOMO_ICP_FILING: filed(/^\p{Script=Han}ICP备\d{6,12}号(?:-\d{1,4})?$/u, '京ICP备00000000号-1'),
  MOMO_POLICE_FILING: filed(/^\p{Script=Han}公网安备 ?\d{14}号$/u, '京公网安备00000000000000号'),
  MOMO_SERVER_COUNTRY: z.preprocess(
    blank,
    z
      .string()
      .regex(/^[A-Z]{2}$/, '要填两个大写字母的国家代码，例如 CN')
      .optional()
  )
});
type Env = z.infer<typeof schema>;

// Our own model for the safety steps: an Ollama address and tag. It needs no key.
export type OwnStep = { origin: string; model: string; digest?: string; keepAlive?: KeepAlive };
export type SafetyStep = { external: ExternalStep } | { own: OwnStep };

const labels = { BASE_URL: '地址', API_KEY: '密钥', MODEL: '模型名' } as const;
type Part = keyof typeof labels;
// Reads the settings of one step. Every problem names the step and the variable, never the value.
// One of our own small models, named by the operator and used once its fingerprint has passed or a trial is declared.
const ownModel = (e: Env, model: string | undefined, timeoutMs: number | undefined) =>
  model ? { model, timeoutMs, trial: e.MOMO_UNDERSTAND_TRIAL === 'true' } : undefined;
function readStep(
  e: Env,
  step: '生成回复' | '安全检查' | '语音识别',
  prefix: 'MOMO_REPLY' | 'MOMO_SAFETY' | 'MOMO_ASR',
  own: boolean,
  problems: string[]
) {
  const value = (part: Part) => e[`${prefix}_${part}`];
  const wrong = (part: Part, reason: string) => problems.push(`${step}的 ${prefix}_${part} ${reason}`);
  for (const part of own ? (['BASE_URL', 'MODEL'] as const) : (['BASE_URL', 'API_KEY', 'MODEL'] as const))
    if (!value(part)) problems.push(`${step}缺 ${prefix}_${part}（${labels[part]}）`);
  const address = value('BASE_URL');
  const problem = address && endpointProblem(address, own);
  if (problem === 'invalid') wrong('BASE_URL', '不是可用的地址，也不要在里面写账号、口令或参数');
  if (problem === 'https') wrong('BASE_URL', '要用 https，只有本机回环地址可以用 http');
  if (problem === 'public') wrong('BASE_URL', '是公网地址。自己的千问没有密钥，只能放在本机或内部网络');
  if (problem === 'origin') wrong('BASE_URL', '只填协议、主机和端口，自己的千问不带后面的路径');
  if (problem === 'endpoint') wrong('BASE_URL', '只填到版本前缀（例如以 /v1 结尾），去掉后面的 /chat/completions');
  if (value('MODEL') && !(own ? /^[\w.:-]{1,128}$/ : /^[\w./:-]{1,128}$/).test(value('MODEL')!))
    wrong('MODEL', '里有不能用的字符');
  if (!own && /\s/.test(value('API_KEY') ?? '')) wrong('API_KEY', '中间有空格');
  return { baseUrl: address ?? '', apiKey: value('API_KEY') ?? '', model: value('MODEL') ?? '' };
}
// A value that could not be read was already listed under its own name. Do not also call it missing.
const reported = (problems: string[], name: string) => problems.some(problem => problem.startsWith(name));
const isSet = (e: Env, prefix: 'MOMO_REPLY' | 'MOMO_SAFETY') =>
  !!(e[`${prefix}_BASE_URL`] || e[`${prefix}_API_KEY`] || e[`${prefix}_MODEL`]);

function ownSafety(e: Env, problems: string[]) {
  const { baseUrl, model } = readStep(e, '安全检查', 'MOMO_SAFETY', true, problems);
  return { own: { origin: baseUrl.replace(/\/+$/, ''), model } };
}

// Only the developer stack can send test inputs to an external safety provider.
function developerModels(e: Env, problems: string[]) {
  const reply: ExternalStep | undefined = isSet(e, 'MOMO_REPLY')
    ? readStep(e, '生成回复', 'MOMO_REPLY', false, problems)
    : undefined;
  let safety: SafetyStep | undefined;
  if (e.MOMO_SAFETY_PROVIDER === 'external')
    safety = { external: readStep(e, '安全检查', 'MOMO_SAFETY', false, problems) };
  else if (e.MOMO_SAFETY_PROVIDER === 'local') safety = ownSafety(e, problems);
  else if (e.MOMO_SAFETY_PROVIDER === 'off') problems.push('MOMO_SAFETY_PROVIDER=off 只用于服务器模式');
  else if (isSet(e, 'MOMO_SAFETY') && !reported(problems, 'MOMO_SAFETY_PROVIDER'))
    // Never guess: the wrong default would send crisis messages to an outside service.
    problems.push('安全检查缺 MOMO_SAFETY_PROVIDER（local 用自己的千问，external 用外部接口）');
  return { reply, safety };
}

// What is missing keeps reading aloud off and chat running. What is wrong stops the start.
function readMinimax(e: Env, problems: string[]): { step?: SpeechStep; missing: string[] } {
  const names = [
    'MINIMAX_BASE_URL',
    'MINIMAX_API_KEY',
    'MINIMAX_TTS_MODEL',
    'MINIMAX_VOICE_1',
    'MINIMAX_VOICE_2',
    'MINIMAX_DAILY_CHARS'
  ] as const;
  const missing = names.filter(name => !e[name]);
  if (missing.length === names.length) return { missing: [] };
  const wrong = (name: (typeof names)[number], reason: string) => problems.push(`朗读的 ${name} ${reason}`);
  const address = e.MINIMAX_BASE_URL;
  const problem = address && endpointProblem(address);
  if (problem === 'https') wrong('MINIMAX_BASE_URL', '要用 https，只有本机回环地址可以用 http');
  else if (problem === 'invalid') wrong('MINIMAX_BASE_URL', '不是可用的地址，也不要在里面写账号、口令或参数');
  else if (address && !/\/v1\/?$/.test(new URL(address).pathname))
    wrong('MINIMAX_BASE_URL', '要写到 /v1 为止，例如 https://api.minimax.cn/v1');
  if (e.MINIMAX_API_KEY && /[^\x21-\x7e]/.test(e.MINIMAX_API_KEY)) wrong('MINIMAX_API_KEY', '里有空格或中文');
  if (e.MINIMAX_TTS_MODEL && !/^[\w.-]{1,64}$/.test(e.MINIMAX_TTS_MODEL))
    wrong('MINIMAX_TTS_MODEL', '里有不能用的字符');
  for (const name of ['MINIMAX_VOICE_1', 'MINIMAX_VOICE_2'] as const)
    if (e[name] && (e[name].length > 128 || /\p{Cc}/u.test(e[name]))) wrong(name, '太长，或者有不能用的字符');
  if (missing.length) return { missing };
  return {
    missing,
    step: {
      baseUrl: address!,
      apiKey: e.MINIMAX_API_KEY!,
      model: e.MINIMAX_TTS_MODEL!,
      voices: [e.MINIMAX_VOICE_1!, e.MINIMAX_VOICE_2!],
      dailyCharacters: e.MINIMAX_DAILY_CHARS!
    }
  };
}

// The address and key can be the same as for the replies. Asking for them again keeps a paid service off until someone
// means to turn it on.
function readBailian(e: Env, problems: string[]): { step?: BailianStep; missing: string[] } {
  const names = ['BAILIAN_TTS_BASE_URL', 'BAILIAN_TTS_API_KEY', 'BAILIAN_TTS_DAILY_CHARS'] as const;
  const missing = names.filter(name => !e[name]);
  if (missing.length === names.length) return { missing: [] };
  const wrong = (name: (typeof names)[number], reason: string) => problems.push(`朗读的 ${name} ${reason}`);
  const address = e.BAILIAN_TTS_BASE_URL;
  const problem = address && endpointProblem(address);
  if (problem === 'https') wrong('BAILIAN_TTS_BASE_URL', '要用 https，只有本机回环地址可以用 http');
  else if (problem === 'invalid') wrong('BAILIAN_TTS_BASE_URL', '不是可用的地址，也不要在里面写账号、口令或参数');
  // Plain http got this far only on this machine.
  else if (address?.startsWith('https:') && serviceAt(address) !== 'aliyun')
    wrong('BAILIAN_TTS_BASE_URL', '不是百炼的地址，百炼的地址以 aliyuncs.com 结尾');
  if (e.BAILIAN_TTS_API_KEY && /[^\x21-\x7e]/.test(e.BAILIAN_TTS_API_KEY))
    wrong('BAILIAN_TTS_API_KEY', '里有空格或中文');
  if (missing.length) return { missing };
  return {
    missing,
    step: { baseUrl: address!, apiKey: e.BAILIAN_TTS_API_KEY!, dailyCharacters: e.BAILIAN_TTS_DAILY_CHARS! }
  };
}
const readSpeech = (e: Env, problems: string[]) => ({
  minimax: readMinimax(e, problems),
  aliyun: readBailian(e, problems)
});

// The address decides who hears a recording. One on this machine or its network is our own service, which has no key.
// Any other is an outside service, and nothing leaves until its key and model are filled in too (D-23).
function readTranscription(e: Env, problems: string[]): { own: string } | { external: ExternalStep } | undefined {
  const address = e.MOMO_ASR_BASE_URL;
  if (!address) {
    if (e.MOMO_ASR_API_KEY) problems.push('语音识别缺 MOMO_ASR_BASE_URL（地址）');
    return;
  }
  const problem = endpointProblem(address, true);
  if (problem === 'public') return { external: readStep(e, '语音识别', 'MOMO_ASR', false, problems) };
  if (problem)
    problems.push('语音识别的 MOMO_ASR_BASE_URL 不能用。自己的服务只填协议、主机和端口，不带路径、账号或参数');
  else return { own: new URL(address).origin };
}

// All three or none. With one missing, people whose only way in is Apple would find the button gone.
function readApple(e: Env, problems: string[]): AppleSettings | undefined {
  const { MOMO_APPLE_TEAM_ID: team, MOMO_APPLE_KEY_ID: keyId, MOMO_APPLE_PRIVATE_KEY: key } = e;
  const given = { MOMO_APPLE_TEAM_ID: team, MOMO_APPLE_KEY_ID: keyId, MOMO_APPLE_PRIVATE_KEY: key };
  const missing = Object.entries(given).filter(([, value]) => !value);
  if (missing.length === 3) return;
  for (const [name] of missing) problems.push(`Apple 登录缺 ${name}，三项要一起填，都不填就是不开`);
  const id = /^[A-Z0-9]{10}$/;
  if (team && !id.test(team)) problems.push('MOMO_APPLE_TEAM_ID 要填 10 位大写字母和数字');
  if (keyId && !id.test(keyId)) problems.push('MOMO_APPLE_KEY_ID 要填 10 位大写字母和数字');
  if (key)
    try {
      readAppleKey(key);
    } catch {
      problems.push('MOMO_APPLE_PRIVATE_KEY 不是 Apple 给的 .p8 密钥，把文件中间那几行连成一行填进来');
    }
  return missing.length ? undefined : { team: team!, keyId: keyId!, key: key! };
}

// Devices need an address of their own to come back to. On a server it is encrypted, because the token travels there.
function readDevices(e: Env, encrypted: boolean, problems: string[]) {
  if (e.MOMO_DEVICES === 'off' || reported(problems, 'MOMO_DEVICES')) return;
  let origin: string | undefined;
  try {
    const url = new URL(e.MOMO_PUBLIC_ORIGIN ?? '');
    if (url.origin === (e.MOMO_PUBLIC_ORIGIN ?? '').replace(/\/$/, '') && /^https?:$/.test(url.protocol))
      origin = url.origin;
  } catch {
    // Named below.
  }
  if (!origin)
    problems.push('开了小智设备，还缺 MOMO_PUBLIC_ORIGIN（设备能访问的地址，例如 https://momo.example，不带路径）');
  else if (encrypted && !origin.startsWith('https:')) problems.push('MOMO_PUBLIC_ORIGIN 要用 https');
  return { mode: e.MOMO_DEVICES, origin: origin ?? '' };
}

// In compose.yaml for the developer stack, so anyone could sign a login with it.
export const committedSessionKey = 'synthetic-dev-session-signing-key-only-for-momo-on-loopback';
function readServer(e: Env, problems: string[]) {
  const key = e.MOMO_SESSION_KEY ?? '';
  if (!key) problems.push('缺 MOMO_SESSION_KEY（登录签名密钥，可以用 openssl rand -hex 32 生成）');
  else if (key === committedSessionKey) problems.push('MOMO_SESSION_KEY 是仓库里公开的开发密钥，请换一个新的');
  else if (key.length < 32) problems.push('MOMO_SESSION_KEY 太短，至少 32 个字符');
  if (e.MOMO_SESSION_HOURS > e.MOMO_SESSION_MAX_HOURS)
    problems.push('MOMO_SESSION_HOURS（多久不用要重新登录）不能大于 MOMO_SESSION_MAX_HOURS（最长多久）');
  // A number is shown to someone in danger, so it only counts with where it came from and when it was checked.
  const line = {
    MOMO_SUPPORT_PHONE: e.MOMO_SUPPORT_PHONE,
    MOMO_SUPPORT_SOURCE: e.MOMO_SUPPORT_SOURCE,
    MOMO_SUPPORT_CHECKED: e.MOMO_SUPPORT_CHECKED
  };
  const given = Object.values(line).filter(Boolean).length;
  // The furthest time zone ahead decides, so a check made today is never refused.
  if (e.MOMO_SUPPORT_CHECKED && Date.parse(e.MOMO_SUPPORT_CHECKED) > Date.now() + 14 * 3_600_000)
    problems.push('MOMO_SUPPORT_CHECKED 是将来的日期，请填实际核对的那天');
  if (given && !e.MOMO_SUPPORT_REGION && !reported(problems, 'MOMO_SUPPORT_REGION'))
    problems.push('配了求助电话，还缺 MOMO_SUPPORT_REGION（用户所在地区）');
  if (given && given < 3)
    for (const [name, value] of Object.entries(line))
      if (!value && !reported(problems, name)) problems.push(`求助电话缺 ${name}，号码、来源和核对日期要一起填`);
  const reply = readStep(e, '生成回复', 'MOMO_REPLY', false, problems);
  // Off unless the operator turns them on, while the server is debugged (D-22).
  const checks = e.MOMO_SAFETY_PROVIDER === 'local';
  if (e.MOMO_SAFETY_PROVIDER === 'external')
    problems.push('服务器的 MOMO_SAFETY_PROVIDER 只能填 local（用自己的千问检查）或 off（不检查）');
  // Our own Qwen also does what is not a check, so it may be there without them.
  const own = checks || e.MOMO_SAFETY_BASE_URL ? ownSafety(e, problems).own : undefined;
  if (checks && !e.MOMO_OLLAMA_DIGEST && !reported(problems, 'MOMO_OLLAMA_DIGEST'))
    problems.push('安全检查缺 MOMO_OLLAMA_DIGEST（千问的指纹，运行 ollama list 可以看到），防止换了模型没人发现');
  // It stays loaded unless the operator says otherwise: a cold start takes longer than an input check may.
  const keepAlive = readKeepAlive(e.MOMO_OLLAMA_KEEP_ALIVE ?? '-1');
  if (keepAlive === undefined)
    problems.push('MOMO_OLLAMA_KEEP_ALIVE 要填 -1（一直保留）、秒数，或者 30m、2h 这样的时长');
  const safety = own && { own: { ...own, digest: e.MOMO_OLLAMA_DIGEST, keepAlive } };
  return {
    models: { reply, safety },
    checks,
    signup: e.MOMO_SIGNUP,
    apple: readApple(e, problems),
    filing:
      e.MOMO_ICP_FILING || e.MOMO_POLICE_FILING ? { icp: e.MOMO_ICP_FILING, police: e.MOMO_POLICE_FILING } : undefined,
    // A model that passed no evaluation is in use, here or in the worker, which reads the same line.
    trial: e.MOMO_UNDERSTAND_TRIAL === 'true',
    speech: readSpeech(e, problems),
    intent: ownModel(e, e.MOMO_INTENT_MODEL, e.MOMO_INTENT_TIMEOUT_MS),
    recall: ownModel(e, e.MOMO_RECALL_MODEL, e.MOMO_RECALL_TIMEOUT_MS),
    transcription: readTranscription(e, problems),
    devices: readDevices(e, true, problems),
    skills: e.MOMO_SKILLS === 'on',
    speakFirst: e.MOMO_SPEAK_FIRST === 'on',
    // Recordings of the fixed notices, for devices and phones (MOMO-US-623).
    notices: e.MOMO_NOTICES,
    // Read again for every case. Without a plan the console still sends one notice by itself.
    oncall: { plan: e.MOMO_ONCALL_PLAN, key: e.MOMO_ADMIN_ONCALL_KEY },
    evidence: e.MOMO_EVIDENCE,
    placement: {
      secret: e.MOMO_PROVIDER_KEY,
      hosts: readHosts(e.MOMO_PROVIDER_HOSTS),
      home: e.MOMO_SUPPORT_REGION,
      country: e.MOMO_SERVER_COUNTRY
    },
    session: { key, idleMs: e.MOMO_SESSION_HOURS * 3_600_000, maxMs: e.MOMO_SESSION_MAX_HOURS * 3_600_000 },
    support: e.MOMO_SUPPORT_REGION
      ? {
          region: e.MOMO_SUPPORT_REGION,
          line: e.MOMO_SUPPORT_PHONE
            ? { phone: e.MOMO_SUPPORT_PHONE, source: e.MOMO_SUPPORT_SOURCE!, checked: e.MOMO_SUPPORT_CHECKED! }
            : undefined
        }
      : undefined
  };
}

export type Config = ReturnType<typeof loadConfig>;

// Zod describes the rule that failed and leaves the value out, so its message is safe to print. What failed is then
// read as unset, so that one start lists everything there is to fix.
const readable = (message: string) => (/\p{Script=Han}/u.test(message) ? message : `填的值不对（${message}）`);
function readEnv(env: NodeJS.ProcessEnv, problems: string[]): Env {
  const parsed = schema.safeParse(env);
  if (parsed.success) return parsed.data;
  const failed = new Map(parsed.error.issues.map(({ path, message }) => [String(path[0]), message]));
  for (const [name, message] of failed)
    if (!problems.some(problem => problem.includes(name))) problems.push(`${name}：${readable(message)}`);
  const rest = Object.fromEntries([...failed.keys()].map(name => [name, undefined]));
  return schema.parse({ ...env, ...rest, DATABASE_URL: 'unset' });
}

export function loadConfig(env: NodeJS.ProcessEnv) {
  const profile = checkProfile(env);
  const problems = [...profile.problems];
  const e = readEnv(env, problems);
  const server = profile.server ? readServer(e, problems) : undefined;
  if (problems.length) throw new StartupError(problems);
  const synthetic = !server && e.MOMO_SYNTHETIC === 'true';
  // A signed rehearsal limits /api/chat to its invited cohort. Unset when no admission variable is present.
  const admitted = synthetic ? signedRehearsal(env) : undefined;
  const admissionProfiles =
    synthetic && e.MOMO_ADMISSION_PROFILE_FILE ? readAdmissionProfiles(e.MOMO_ADMISSION_PROFILE_FILE) : undefined;
  // The developer's own chat (/api/local) only runs in the developer stack, never in a rehearsal or lab.
  const admissionConfigured = admitted !== undefined || e.MOMO_ADMISSION_PROFILE_FILE !== undefined;
  const local = synthetic && e.MOMO_LOCAL_PROJECT === 'momo' && !admissionConfigured && e.MOMO_EVALUATION === undefined;
  const models = local ? developerModels(e, problems) : undefined;
  const externalSpeech = local ? readSpeech(e, problems) : undefined;
  const devices = local ? readDevices(e, false, problems) : undefined;
  if ((externalSpeech?.minimax.step || externalSpeech?.aliyun.step) && e.MOMO_LOCAL_SPEECH !== 'off')
    problems.push(
      '本机朗读 MOMO_LOCAL_SPEECH 和外部朗读只能开一个。请把 MOMO_LOCAL_SPEECH 设为 off，或清空 MINIMAX_API_KEY 和 BAILIAN_TTS_API_KEY'
    );
  if (problems.length) throw new StartupError(problems);
  return {
    listen: { hostname: e.LISTEN_HOST, port: e.PORT ?? 3000 },
    database: { url: e.DATABASE_URL, poolMax: e.DATABASE_POOL_MAX ?? 10 },
    mockOrigin: new URL(e.MOCK_ORIGIN),
    engine: { recheckMs: e.MOMO_RECHECK_MS, build: e.MOMO_BUILD, sampleFolder: e.MOMO_VOICE_SAMPLES },
    // Real accounts on /api/local, and nothing else.
    server,
    // Fixture accounts, mock receivers and synthetic data only (/api/chat).
    synthetic: synthetic
      ? {
          evaluation: e.MOMO_EVALUATION,
          admitted,
          admissionProfiles,
          sessionKey: e.MOMO_SESSION_KEY,
          channels: { greeting: e.MOMO_GREETING === 'synthetic', speech: e.MOMO_SPEECH === 'synthetic' },
          oncallPlan:
            e.MOMO_ONCALL_PLAN ?? (e.MOMO_ADMISSION_TRUST ? join(e.MOMO_ADMISSION_TRUST, 'oncall.json') : undefined)
        }
      : undefined,
    local: local
      ? {
          // Set to keep phones and devices logged in when the program restarts. The key in the repository does not count.
          sessionKey: e.MOMO_SESSION_KEY === committedSessionKey ? undefined : e.MOMO_SESSION_KEY,
          input: e.MOMO_LOCAL_INPUT === 'mlx',
          speakerModel:
            e.MOMO_LOCAL_INPUT === 'mlx' && e.MOMO_LOCAL_SPEAKER_MODEL !== 'off'
              ? e.MOMO_LOCAL_SPEAKER_MODEL
              : undefined,
          speech: e.MOMO_LOCAL_SPEECH === 'off' ? undefined : e.MOMO_LOCAL_SPEECH,
          externalSpeech: externalSpeech!,
          devices,
          skills: e.MOMO_SKILLS !== 'off',
          speakFirst: e.MOMO_SPEAK_FIRST === 'on',
          notices: e.MOMO_NOTICES,
          preferOpenai: e.MOMO_CHAT_PROVIDER === 'openai',
          ollama: { origin: e.MOMO_OLLAMA_ORIGIN.replace(/\/+$/, ''), model: e.MOMO_OLLAMA_MODEL },
          // Set to try an outside reply model on a developer machine. Unset, Ollama does every step as before.
          models: models!,
          // Off unless the operator names a local model, and then used only if its fingerprint passed MOMO-US-209
          // (or a declared trial). Rules still label every turn.
          intent: ownModel(e, e.MOMO_INTENT_MODEL, e.MOMO_INTENT_TIMEOUT_MS),
          recall: ownModel(e, e.MOMO_RECALL_MODEL, e.MOMO_RECALL_TIMEOUT_MS),
          // openaiProvider validates the key, model and base URL itself and reads them from the environment.
          openai: e.MOMO_CHAT_PROVIDER === 'openai' || (e.OPENAI_API_KEY && e.OPENAI_MODEL) ? env : undefined
        }
      : undefined
  };
}
