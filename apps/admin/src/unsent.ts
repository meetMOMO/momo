// Answers to complaints that somebody has begun and not sent (MOMO-US-505). Only in the memory of this page and only for
// the operator who writes them, never in the storage of the browser. They go once they are sent, when somebody else logs
// in and when the page is loaded again, as on 退出.
let writer = '';
const answers = new Map<string, string>();

export function writtenBy(name: string) {
  if (name !== writer) answers.clear();
  writer = name;
}
export const unsent = (complaint: string) => answers.get(complaint);
export const anyUnsent = () => answers.size > 0;
export function keep(complaint: string, text: string) {
  if (text.trim()) answers.set(complaint, text);
  else answers.delete(complaint);
}
