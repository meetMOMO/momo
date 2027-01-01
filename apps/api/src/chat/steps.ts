import { noteClosed, noteStep, type Outcome, type StepFault, type WatchedStep } from '@meetmomo/momo-database';
import { errorCode, logger } from '@meetmomo/momo-probe/log';
import type { Engine } from './engine.js';

// What a call said about the service behind it, for whoever is on duty (MOMO-US-412). Our own models are `own`.
const faults: Partial<Record<Outcome, StepFault>> = {
  cancelled: 'unreachable',
  unknown: 'indeterminate',
  failed: 'error'
};
// Who does this step in this region now. Only reading aloud has two services at a time, and people choose between them.
const inUse = ({ externalSpeech, unusable }: Engine, step: WatchedStep, service: string) =>
  step === 'speech'
    ? [
        service,
        ...(externalSpeech ?? []).map(reader => reader.service),
        ...(unusable ?? []).flatMap(([closed, name]) => (closed === step ? name : []))
      ]
    : [service];
const notNoted = (step: string) => (error: Error) =>
  logger.warn('step_not_noted', { step, error: errorCode(error?.cause ?? error) });

// Nobody waits for it, and a chat does not fail because of it.
export function noteCall(engine: Engine, step: WatchedStep, service: string, outcome: Outcome, signal: AbortSignal) {
  if (!engine.hosted) return;
  const late = signal.aborted && (signal.reason as Error | undefined)?.name === 'TimeoutError';
  // Somebody hung up or withdrew, or the service refused these very words. Neither means that it is broken.
  if ((signal.aborted && !late) || outcome === 'blocked') return;
  const fault = outcome === 'success' ? undefined : late ? 'timeout' : faults[outcome];
  const region = engine.support?.region;
  void noteStep(engine.db, step, service, fault, region, inUse(engine, step, service)).catch(notNoted(step));
}
// Nothing is sent to a service that is in use and cannot be used, so no call would ever say so.
export function noteUnusable(engine: Engine) {
  if (!engine.hosted || !engine.unusable) return;
  const found = engine.unusable.map(([step, service]) => ({ step, service, used: inUse(engine, step, service) }));
  void noteClosed(engine.db, engine.support?.region ?? 'unknown', found).catch(notNoted('closed'));
}
