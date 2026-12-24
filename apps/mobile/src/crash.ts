import type { CrashReport } from '@meetmomo/momo-contract/api';

// What may be told about a crash (MOMO-US-614): the kind of error and where in the program, never its message, which can
// quote what the user wrote.
export function crashReport(
  error: unknown,
  about: Pick<CrashReport, 'app' | 'system' | 'phone'>,
  now = new Date()
): CrashReport {
  const { name = '', message = '', stack = '' } = error instanceof Error ? error : {};
  // The message comes first and can have lines of its own.
  const start = message ? stack.indexOf(message) : -1;
  const lines = (start < 0 ? stack : stack.slice(start + message.length)).split('\n');
  const frames = lines.flatMap(line => {
    const found = /^\s*at (?:(.*?) \()?(?:address at )?(?:.*\/)?([\w.-]{1,60}):(\d{1,9}):(\d{1,9})\)?$/.exec(line);
    if (!found) return [];
    const place = (found[1] ?? '').replace(/[^\w$.<>-]/g, '').slice(0, 80) || '<anonymous>';
    return [`${place} ${found[2]}:${found[3]}:${found[4]}`];
  });
  const plain = (text: string, limit: number) => text.replace(/[^\w ,.()-]/g, '').slice(0, limit) || 'unknown';
  return {
    app: about.app,
    at: now.toISOString(),
    system: plain(about.system, 40).replace(/[,()]/g, ''),
    phone: plain(about.phone, 64),
    error: /^[A-Za-z]{1,40}$/.test(name) ? name : 'Error',
    frames: frames.slice(0, 30)
  };
}
