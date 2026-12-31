// Replaces every quotation, marks included. A pattern like /“[^”]*”/g does the same, but looks for the end again from
// each opening mark, so a message full of marks that nothing closes takes the square of its length. Here a mark without
// an end is looked for once.
export type Marks = {
  // Finds one opening mark at a time.
  opening: RegExp;
  // For each of them what ends the quotation, or a line break that it may not cross.
  closing: Record<string, RegExp>;
};
export function replaceQuotes(text: string, { opening, closing }: Marks, replace: (quote: string) => string) {
  // Up to where a mark is known to have no end.
  const unclosed: Record<string, number> = {};
  let done = '';
  let from = 0;
  for (const { 0: mark, index } of text.matchAll(opening)) {
    if (index < from || index < (unclosed[mark] ?? 0)) continue;
    const ends = new RegExp(closing[mark]!, 'gi');
    ends.lastIndex = index + 1;
    const end = ends.exec(text);
    if (!end || /[\n\r\u2028\u2029]/.test(end[0])) {
      unclosed[mark] = end ? end.index : text.length;
      continue;
    }
    done += text.slice(from, index) + replace(text.slice(index, end.index + 1));
    from = end.index + 1;
  }
  return done + text.slice(from);
}
