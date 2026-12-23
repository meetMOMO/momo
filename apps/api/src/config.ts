import { join } from 'node:path';
import { z } from 'zod';
import { readAdmissionProfiles, signedRehearsal } from '@meetmomo/momo-admission';
import { defaultModel, defaultOrigin } from '@meetmomo/momo-llm';

// Every environment variable the API reads, validated once at startup. The rest of the API receives typed
// values and never reads process.env, so a profile is decided here and nowhere else.
const blank = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);
const text = z.preprocess(blank, z.string().trim().min(1).optional());
const count = (min: number, max: number) => z.preprocess(blank, z.coerce.number().int().min(min).max(max).optional());
const channel = z.preprocess(blank, z.enum(['off', 'synthetic']).default('off'));

const schema = z.object({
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
  MOMO_OLLAMA_MODEL: z.preprocess(
    blank,
    z
      .string()
      .regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/)
      .default(defaultModel)
  ),
  MOMO_INTENT_MODEL: z.preprocess(
    blank,
    z
      .string()
      .regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/)
      .optional()
  ),
  MOMO_INTENT_TIMEOUT_MS: count(1, 120000),
  // A developer trial of an intent model that has not passed MOMO-US-209. Synthetic data only.
  MOMO_UNDERSTAND_TRIAL: z.preprocess(blank, z.enum(['true', 'false']).default('false')),
  MOMO_RECHECK_MS: count(50, 10000),
  OPENAI_API_KEY: text,
  OPENAI_MODEL: text
});

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig(env: NodeJS.ProcessEnv) {
  const e = schema.parse(env);
  const synthetic = e.MOMO_SYNTHETIC === 'true';
  // A signed rehearsal limits /api/chat to its invited cohort. Unset when no admission variable is present.
  const admitted = synthetic ? signedRehearsal(env) : undefined;
  const admissionProfiles =
    synthetic && e.MOMO_ADMISSION_PROFILE_FILE ? readAdmissionProfiles(e.MOMO_ADMISSION_PROFILE_FILE) : undefined;
  // The developer's own chat (/api/local) only runs in the developer stack, never in a rehearsal or lab.
  const admissionConfigured = admitted !== undefined || e.MOMO_ADMISSION_PROFILE_FILE !== undefined;
  const local = synthetic && e.MOMO_LOCAL_PROJECT === 'momo' && !admissionConfigured && e.MOMO_EVALUATION === undefined;
  return {
    database: { url: e.DATABASE_URL, poolMax: e.DATABASE_POOL_MAX ?? 10 },
    mockOrigin: new URL(e.MOCK_ORIGIN),
    engine: { recheckMs: e.MOMO_RECHECK_MS, build: e.MOMO_BUILD },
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
          input: e.MOMO_LOCAL_INPUT === 'mlx',
          speakerModel:
            e.MOMO_LOCAL_INPUT === 'mlx' && e.MOMO_LOCAL_SPEAKER_MODEL !== 'off'
              ? e.MOMO_LOCAL_SPEAKER_MODEL
              : undefined,
          speech: e.MOMO_LOCAL_SPEECH === 'off' ? undefined : e.MOMO_LOCAL_SPEECH,
          preferOpenai: e.MOMO_CHAT_PROVIDER === 'openai',
          ollama: { origin: e.MOMO_OLLAMA_ORIGIN.replace(/\/+$/, ''), model: e.MOMO_OLLAMA_MODEL },
          // Off unless the operator names a local model, and then used only if its fingerprint passed MOMO-US-209
          // (or a declared trial). Rules still label every turn.
          intent: e.MOMO_INTENT_MODEL
            ? {
                model: e.MOMO_INTENT_MODEL,
                timeoutMs: e.MOMO_INTENT_TIMEOUT_MS,
                trial: e.MOMO_UNDERSTAND_TRIAL === 'true'
              }
            : undefined,
          // openaiProvider validates the key, model and base URL itself and reads them from the environment.
          openai: e.MOMO_CHAT_PROVIDER === 'openai' || (e.OPENAI_API_KEY && e.OPENAI_MODEL) ? env : undefined
        }
      : undefined
  };
}
