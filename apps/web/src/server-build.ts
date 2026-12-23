// `vite build --mode server` makes the page that goes with the server profile of the API (MOMO-US-401). That API has
// only the real chat, under /api/local. Whatever differs from the developer page branches on this one flag.
export const serverBuild = import.meta.env.MODE === 'server';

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
export const forBuild = <T>(wording: Wording<T>) => (serverBuild ? onServer(wording) : wording.table);
