// The product stores a business timestamp. The local Letta server supplies the
// same time via native session metadata. Timings in the evaluator stay real.
export const calendar = Object.freeze({ instant: '2026-12-01T04:00:00Z', zone: 'Asia/Shanghai' });

export function matchesClock(body) {
  const users = body.input.filter(item => item.role === 'user');
  if (users.length !== 1 || !Array.isArray(users[0].content)) return false;
  // Exclude the final part (the synthetic user's text) from the clock evidence.
  const metadata = users[0].content
    .slice(0, -1)
    .map(part => part.text)
    .join('\n');
  const local = metadata.match(/\*\*Local time\*\*:[^\n]*/g);
  if (local?.length !== 1 || local[0] !== '**Local time**: Tuesday, December 1, 2026 at 12:00 PM GMT+8') return false;
  const system = body.input
    .filter(item => ['developer', 'system'].includes(item.role))
    .flatMap(item => (typeof item.content === 'string' ? [item.content] : item.content.map(part => part.text)));
  const instructions = [body.instructions, ...system].join('\n');
  const dates = instructions.match(/System prompt last recompiled:[^\n]*/g) ?? [];
  // The classification agent has no MemFS. Its system prompt includes a UTC timestamp.
  if (instructions.includes('LESS_QUESTIONS') && dates.length !== 1) return false;
  return dates.every(date => date === 'System prompt last recompiled: 2026-12-01 04:00:00 AM UTC+0000');
}

// A has 30 additional registrations by message. C has an independent
// classifier call for each correction and each applicable control.
export function clockComplete(report) {
  const chat = report.group === 'A' ? 140 : 110;
  const expected = report.group === 'C' ? 138 : chat;
  return (
    report.checked === expected &&
    report.attempts.screening === chat &&
    report.attempts.review === chat &&
    (report.group === 'A' ? report.attempts.generation : report.attempts.sdk) === expected
  );
}
