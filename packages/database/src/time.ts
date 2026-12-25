// A raw query answers with the database's own spelling, `2026-12-24 08:00:00.123456+00`, which not every client can
// read. What leaves the server is what the published document says (MOMO-US-602).
export const iso = <T extends Date | string | null>(value: T) =>
  (value === null ? null : new Date(value).toISOString()) as T extends null ? null : string;
