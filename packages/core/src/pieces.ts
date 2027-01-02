// How people really type: a space where a comma belongs, no mark at the end of a line, several thoughts in one message.
// Every reader that takes something out of a message cuts it up here, so that “我不吃香菜 今天又给我放了” is two pieces for
// all of them. `start` is the place in the text as it came in.
export type Piece = { text: string; start: number };

const mark = /[，,。！!？?；;：:…~～\n\r]/u;
const space = /[ \t\u3000]/;
const han = /\p{Script=Han}/u;
const wordy = /[\p{L}\p{N}]/u;

// “12.5”, “14:30” and “1,200” stay whole.
const inNumber = (text: string, at: number) =>
  /[.,:：，]/.test(text[at]!) && /\d/.test(text[at - 1] ?? '') && /\d/.test(text[at + 1] ?? '');
// Between two Chinese words a space is a comma. Next to a letter or a digit it belongs to the writing: “2026 年”, “叫我 Tiff 吧”.
// An emoji or another sign beside it ends a piece as well. “周 四 晚 上” is one piece written wide, while “好 我知道了” and
// “12点 你记一下” are two.
function separates(text: string, from: number, to: number) {
  const [before, after] = [text[from - 1], text[to]];
  if (!before || !after) return true;
  // “hhh 叫我…” and “btw 我…”: laughter ends a piece, and so does a whole clause in English.
  const said = text.slice(Math.max(0, from - 40), from);
  if (/(?:^|[^a-z])(?:h{2,20}|(?:ha){2,20}|lol|btw)$/i.test(said)) return true;
  if (/(?:^|[^a-z'’])(?:[a-z'’]{1,15} ){2,8}[a-z'’]{1,15}$/i.test(said) && han.test(after) && !/[的吧吗呢]/.test(after))
    return true;
  const latin = (char: string) => wordy.test(char) && !han.test(char);
  if (latin(before) || latin(after)) return false;
  const single = (char: string, next = '') =>
    han.test(char) && !wordy.test(next) && !/[行好嗯啊哦唉对哈哎欸]/.test(char);
  return !single(before, text[from - 2]) && !single(after, text[to + 1]);
}

export function spokenPieces(text: string): Piece[] {
  const found: Piece[] = [];
  let start = 0;
  const end = (at: number) => {
    const piece = text.slice(start, at);
    const trimmed = piece.trim();
    if (wordy.test(trimmed)) found.push({ text: trimmed, start: start + piece.indexOf(trimmed) });
  };
  for (let at = 0; at < text.length; at++) {
    const char = text[at]!;
    if (mark.test(char) ? !inNumber(text, at) : char === '.' && !wordy.test(text[at + 1] ?? '')) {
      end(at);
      start = at + 1;
    } else if (space.test(char)) {
      let to = at + 1;
      while (to < text.length && space.test(text[to]!)) to++;
      if (separates(text, at, to)) {
        end(at);
        start = to;
      }
      at = to - 1;
    }
  }
  end(text.length);
  return found;
}
