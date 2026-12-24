import { modelApproved, type UnderstandingTask } from '@meetmomo/momo-core';

// MOMO-US-209 AC4. Before chat or the worker uses a local understanding model, its fingerprint must match a
// version that passed the evaluation. A trial (MOMO_UNDERSTAND_TRIAL=true) skips the check on a developer machine or a server under debugging,
// with synthetic data only, and says so in the log.
export async function ollamaDigest(origin: string, model: string, signal = AbortSignal.timeout(3000)) {
  const res = await fetch(`${origin}/api/tags`, { signal, redirect: 'error' });
  if (!res.ok) throw new Error('model list unavailable');
  const body = (await res.json()) as {
    models?: { name?: unknown; digest?: unknown; remote_host?: unknown; remote_model?: unknown }[];
  };
  const found = body.models?.find(m => m.name === model && !m.remote_host && !m.remote_model);
  return typeof found?.digest === 'string' ? found.digest.slice(0, 12) : undefined;
}
export type ModelAdmission = {
  use: boolean;
  reason: 'approved' | 'trial' | 'unapproved' | 'missing' | 'unreachable';
  digest?: string;
};
export async function admitModel(
  task: UnderstandingTask,
  origin: string,
  model: string,
  { trial = false, approved = modelApproved } = {}
): Promise<ModelAdmission> {
  let digest: string | undefined;
  try {
    digest = await ollamaDigest(origin, model);
  } catch {
    return { use: trial, reason: trial ? 'trial' : 'unreachable' };
  }
  if (!digest) return { use: false, reason: 'missing' };
  if (approved(task, model, digest)) return { use: true, reason: 'approved', digest };
  return { use: trial, reason: trial ? 'trial' : 'unapproved', digest };
}
