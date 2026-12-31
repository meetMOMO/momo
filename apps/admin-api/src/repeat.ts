import { errorCode, logger } from '@meetmomo/momo-probe/log';

// One round after the other, never two at once. A round that fails is logged under `failed`, and the next one comes all
// the same. The result ends it and waits for a round that is under way.
export function repeat(round: () => Promise<unknown>, everyMs: number, failed: string) {
  let running = Promise.resolve();
  let stopped = false;
  let timer: NodeJS.Timeout;
  const next = () => {
    running = round()
      .catch(error => logger.warn(failed, { error: errorCode((error as Error)?.cause ?? error) }))
      .then(() => {
        if (!stopped) timer = setTimeout(next, everyMs);
      });
  };
  next();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await running;
  };
}
