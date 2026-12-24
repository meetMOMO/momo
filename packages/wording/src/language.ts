export type UiLanguage = 'zh-CN' | 'en';

// The fields of a copy table that read differently on a server. Anything not listed keeps the developer wording.
export type Changes<T> = {
  [K in keyof T]?: T[K] extends string
    ? string
    : T[K] extends readonly unknown[] | ((...args: never[]) => unknown)
      ? T[K]
      : Changes<T[K]>;
};
export type Wording<T> = { table: T; server: Changes<T> };

export function onServer<T>({ table, server }: Wording<T>): T {
  const result = { ...table } as Record<string, unknown>;
  for (const [key, value] of Object.entries(server))
    result[key] =
      typeof value === 'object' && !Array.isArray(value)
        ? onServer({ table: result[key], server: value as Changes<unknown> })
        : value;
  return result as T;
}
