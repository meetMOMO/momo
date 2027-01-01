// Phone numbers in a notice, so that a tap can call them: in the app, on the page and in the console (MOMO-US-611, 002 and
// 504). A date or a year is none.
export function phoneParts(text: string): { text: string; phone?: string }[] {
  const parts: { text: string; phone?: string }[] = [];
  let from = 0;
  for (const match of text.matchAll(
    /(?<![\d/.-])(?!\d{4}-\d\d-\d\d)\+?\d(?:[ -]?\d){2,14}(?![\d/.年月日-]| [年月日])/g
  )) {
    if (match.index > from) parts.push({ text: text.slice(from, match.index) });
    parts.push({ text: match[0], phone: match[0].replace(/[ -]/g, '') });
    from = match.index + match[0].length;
  }
  if (from < text.length) parts.push({ text: text.slice(from) });
  return parts;
}
