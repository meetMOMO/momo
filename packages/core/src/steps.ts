// Read from the left, one word at a time and never back, so no message can make this slow.
export const words = (source: string) => new RegExp(source, 'iy');
export function skip(text: string, from: number, ...kinds: RegExp[]) {
  let at = from;
  for (;;) {
    const next = kinds.reduce((end, kind) => {
      kind.lastIndex = at;
      return Math.max(end, kind.exec(text) ? kind.lastIndex : at);
    }, at);
    if (next === at) return at;
    at = next;
  }
}
// In a reply: who did it is the last one named before the verb. “你的名字” and “把他” are what it was done to.
export const zhWhose = (before: string) => {
  const named = before
    .replace(/(?:把|将|给|帮|替|为|对|跟|照|按|向|让|由|关于|从)(?:你|您|他|她|它|大家)们?/g, '')
    .replace(/(?:你|您|他|她|它|大家|人)们?(?=的|说|讲|提|聊|告诉|要求|那|放心)/g, '')
    .match(/我们|咱们?|我|momo|你|您|他|她|它|人|谁|大家|别人|自己|时间|大脑/g)
    ?.at(-1);
  return named === undefined ? 'nobody' : named === '我' || named === 'momo' ? 'me' : 'other';
};
