// The list calls a conversation by when it was started. Here the nth one was started on the nth of December at noon UTC,
// which is the same day wherever a test runs. That year is over, so the list writes it too.
const day = (n: number) => String(n).padStart(2, '0');
export const startedAt = (n: number) => `2026-12-${day(n)}T12:00:00.000Z`;
export const started = (n: number) => new RegExp(`^2026/12/${n} `);
// The same one, with a message in it that was not sent.
export const startedWithDraft = (n: number) => new RegExp(`^2026/12/${n} .* 草稿$`);
