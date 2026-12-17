// Structured operational log: one JSON object per line, for the API, the worker and their packages.
// Fields carry identifiers, counts, durations and codes only. Never pass input, replies, prompts, facts or
// error messages: a database or provider message can quote the values it rejected.
export type Field = string | number | boolean | null | undefined | { readonly [key: string]: Field };
export type Fields = { readonly [key: string]: Field };
export type Level = 'info' | 'warn' | 'error';

let sink: (level: Level, line: string) => void = (level, line) =>
  (level === 'info' ? process.stdout : process.stderr).write(line + '\n');

export function log(level: Level, event: string, fields: Fields = {}) {
  sink(level, JSON.stringify({ ts: new Date().toISOString(), level, event, ...fields }));
}
export const logger = {
  info: (event: string, fields?: Fields) => log('info', event, fields),
  warn: (event: string, fields?: Fields) => log('warn', event, fields),
  error: (event: string, fields?: Fields) => log('error', event, fields)
};

// A stable, content-free description of an error: its class and, for PostgreSQL or Node, its code.
export function errorCode(error: unknown): string {
  if (!(error instanceof Error)) return typeof error;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && /^[A-Z0-9_]{1,32}$/i.test(code) ? `${error.name}:${code}` : error.name;
}

// Tests capture lines instead of writing to the process streams. Returns a function that restores the sink.
export function captureLog(capture: (level: Level, line: string) => void) {
  const previous = sink;
  sink = capture;
  return () => {
    sink = previous;
  };
}
