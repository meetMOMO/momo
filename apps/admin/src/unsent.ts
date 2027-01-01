import { useSyncExternalStore } from 'react';

// What the page before the login page leaves to it. Only in the memory of this page, never in the storage of the browser.

// Answers to complaints that somebody has begun and not sent (MOMO-US-505), only for the operator who writes them. They
// go once the complaint is answered, by whomever, when somebody else logs in and when the page is loaded again, as on 退出.
let writer = '';
const answers = new Map<string, string>();
export const unsent = (complaint: string) => answers.get(complaint);
export const anyUnsent = () => answers.size > 0;
export function keep(complaint: string, text: string) {
  if (text.trim()) answers.set(complaint, text);
  else answers.delete(complaint);
}
export function keepOnly(open: string[]) {
  for (const complaint of answers.keys()) if (!open.includes(complaint)) answers.delete(complaint);
}

// A step that came back because the login had ended. It was not done, and its window went with the page (MOMO-US-501).
// A list may have brought up the login page before the step comes back.
let refused = false;
const readers = new Set<() => void>();
export function stepRefused(now = true) {
  refused = now;
  for (const read of readers) read();
}
function listen(read: () => void) {
  readers.add(read);
  return () => void readers.delete(read);
}
export const useStepRefused = () => useSyncExternalStore(listen, () => refused);

export function loggedIn(name: string) {
  if (name !== writer) answers.clear();
  writer = name;
  stepRefused(false);
}
