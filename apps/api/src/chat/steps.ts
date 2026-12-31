import { noteStep, type Outcome, type StepFault, type WatchedStep } from '@meetmomo/momo-database';
import { errorCode, logger } from '@meetmomo/momo-probe/log';
import type { Engine } from './engine.js';

// What a call said about the service behind it, for whoever is on duty (MOMO-US-412). Our own models are `own`.
const faults: Partial<Record<Outcome, StepFault>> = {
  cancelled: 'unreachable',
  unknown: 'indeterminate',
  failed: 'error'
};
// Nobody waits for it, and a chat does not fail because of it.
export function noteCall(
  { db, hosted }: Engine,
  step: WatchedStep,
  service: string,
  outcome: Outcome,
  signal: AbortSignal
) {
  if (!hosted) return;
  const late = signal.aborted && (signal.reason as Error | undefined)?.name === 'TimeoutError';
  // Somebody hung up or withdrew, or the service refused these very words. Neither means that it is broken.
  if ((signal.aborted && !late) || outcome === 'blocked') return;
  const fault = outcome === 'success' ? undefined : late ? 'timeout' : faults[outcome];
  void noteStep(db, step, service, fault).catch(error =>
    logger.warn('step_not_noted', { step, error: errorCode((error as Error)?.cause ?? error) })
  );
}
