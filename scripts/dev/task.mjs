import { once } from 'node:events';

// The body of one long-running Nx task. It lasts until Nx stops the task, or until what it owns fails.
export async function hold(body) {
  const controller = new AbortController();
  const { signal } = controller;
  for (const event of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(event, () => controller.abort());
  // A reused service leaves no child or socket behind, yet its task has to stay.
  const alive = setInterval(() => {}, 60000);
  try {
    await body(controller);
    if (!signal.aborted) await once(signal, 'abort');
    signal.throwIfAborted();
  } catch (error) {
    const reason = signal.aborted ? signal.reason : error;
    if (reason.name !== 'AbortError') {
      console.error(reason.message);
      process.exitCode = 1;
    }
  } finally {
    clearInterval(alive);
    controller.abort();
  }
}
