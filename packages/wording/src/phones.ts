// Phone numbers in a notice, so that a tap can call them: in the app, on the page and in the console (MOMO-US-611, 002 and
// 504). A date or a year is none, and neither is a part of a larger number such as 12,003 or how many ms something took.
// A full stop behind a number only ends the sentence.
export function phoneParts(text: string): { text: string; phone?: string }[] {
  const parts: { text: string; phone?: string }[] = [];
  let from = 0;
  for (const match of text.matchAll(
    /(?<![\d/.-]|\d,)(?!\d{4}-\d\d-\d\d)\+?\d(?:[ -]?\d){2,14}(?![\d/年月日-]|[.,]\d| (?:[年月日]|毫秒|ms\b))/g
  )) {
    if (match.index > from) parts.push({ text: text.slice(from, match.index) });
    parts.push({ text: match[0], phone: match[0].replace(/[ -]/g, '') });
    from = match.index + match[0].length;
  }
  if (from < text.length) parts.push({ text: text.slice(from) });
  return parts;
}
