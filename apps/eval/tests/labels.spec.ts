import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { adjudication, agreement, packet, scorePackets, v05, verifyReview } from '../dist/labels.js';
import { intentCases, extractionCases, traitSequences } from '../dist/understand-cases.js';

test('209.1 · 双人标注题目隐藏金标和来源编号，拒绝漏题、同一评审和混批', () => {
  const a = packet('A'),
    b = packet('B');
  const { aiModel, aiAnswers, ...oldCard } = a;
  expect(a.questions.length).toBeGreaterThan(700);
  expect(a.questions.every(q => /^[a-f0-9]{16}$/.test(q.id) && !('gold' in q) && !('tag' in q))).toBe(true);
  expect(aiAnswers).toEqual(b.aiAnswers);
  expect(a.questions.every(q => aiAnswers[q.id] !== undefined && aiAnswers[q.id] !== null)).toBe(true);
  expect(aiModel).toContain('qwen3:8b');
  expect(() => scorePackets(a, b)).toThrow();
  for (const p of [a, b])
    for (const { id, task } of p.questions)
      p.answers[id] = task === 'intent' ? 'other' : task === 'extraction' ? { people: [], traits: [] } : [];
  const report = scorePackets(a, b);
  expect(scorePackets(oldCard, b)).toEqual(report);
  expect(report.intent).toMatchObject({ kappa: null, meetsThreshold: false });
  expect(report.adjudicate).toEqual([]);
  expect(report.differsFromSource.length).toBeGreaterThan(0);
  expect(() => scorePackets(a, a)).toThrow();
  expect(() => scorePackets(a, { ...b, batch: 'invalid' })).toThrow();
  const edited = structuredClone(b);
  Object.assign(edited, { intentLabels: [...b.intentLabels].reverse() });
  expect(() => scorePackets(a, edited)).toThrow();
});
test('209.1 · κ 按两份标注的边际分布校正机会一致率', () => {
  expect(agreement(['vent', 'vent', 'advice', 'advice'], ['vent', 'vent', 'advice', 'vent'])).toMatchObject({
    kappa: 0.5,
    same: 3,
    meetsThreshold: false
  });
  expect(agreement(['task', 'other'], ['task', 'other'])).toMatchObject({ kappa: 1, meetsThreshold: true });
});

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const issued = {
  legacy: [
    '183842870b42a68de6fc05d7422fc0067fd31ff0182875ff977ad700268de395',
    '534fadbbdb1c574fd4cc4e3e4a23362a8ed6046055fcc360f6f3c361f05e0ad5'
  ],
  v05: [
    '61127e5bf4a87124aeff02d4b6b22901f7f232df11c02dd62ce433e2329b695f',
    'aca03cd84b7198d723c5b37e86d8b1820adebf9cc000b0b3817578cb5f35cee0'
  ]
};

// Disposable synthetic fixtures only. Match by opaque ID because several legacy prompts repeat.
for (const which of ['legacy', 'v05'] as const) {
  test(`209 · ${which} 题卡导出兼容，独立核验重读原件，第三人只见争议题`, async ({ onTestFinished }) => {
    const dir = mkdtempSync(fileURLToPath(new URL('../dist/.labels-test-', import.meta.url)));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    const cli = (action: string) =>
      execFileSync(
        process.execPath,
        [
          fileURLToPath(new URL('../dist/labels.js', import.meta.url)),
          action,
          dir,
          ...(which === 'v05' ? ['--batch=v05'] : [])
        ],
        { encoding: 'utf8', stdio: 'pipe' }
      );
    const load = (code: string) => JSON.parse(readFileSync(join(dir, code + '.json'), 'utf8'));
    // Some editors reorder object keys when saving A, B or C, including nested people and messages.
    const save = (code: string, value: unknown) =>
      writeFileSync(
        join(dir, code + '.json'),
        JSON.stringify(value, (_, item) =>
          item && typeof item === 'object' && !Array.isArray(item)
            ? Object.fromEntries(Object.entries(item).reverse())
            : item
        )
      );
    cli('create');
    const a: ReturnType<typeof packet> = load('A'),
      b: ReturnType<typeof packet> = load('B');
    for (const [index, card] of [a, b].entries()) {
      const bundled = new URL(
        `../../web/public/review/cards/${which}-${card.reviewer.toLowerCase()}.json`,
        import.meta.url
      );
      expect(JSON.parse(readFileSync(bundled, 'utf8'))).toEqual(card);
      const { aiModel, aiAnswers, ...original } = card;
      expect(digest(original)).toBe(issued[which][index]);
      expect(aiModel).toContain('qwen3:8b');
      expect(Object.keys(aiAnswers).sort()).toEqual(card.questions.map(q => q.id).sort());
      expect(Object.values(aiAnswers).every(answer => answer !== null && answer !== undefined)).toBe(true);
    }
    const source = which === 'v05' ? v05 : { intentCases, extractionCases, traitSequences };
    const id = (original: string) => digest([a.batch, original]).slice(0, 16);
    for (const p of [a, b]) {
      for (const q of [...source.intentCases, ...source.traitSequences]) p.answers[id(q.id)] = q.gold;
      for (const q of source.extractionCases) p.answers[id(q.id)] = { people: q.people, traits: q.traits };
      save(p.reviewer, p);
    }
    const clean = await verifyReview(dir, which);
    expect(clean).toMatchObject({ total: which === 'v05' ? 570 : 755, adjudicated: 0, intent: { kappa: 1 } });
    const changed = structuredClone(b);
    const sequence = changed.questions.find(q => 'messages' in q)!;
    sequence.messages[0]!.input += '?';
    expect(() => scorePackets(a, changed, which)).toThrow('试题');
    save('report', clean);
    const intent = id(source.intentCases.find(q => q.gold !== 'other')!.id);
    const extraction = id(source.extractionCases.find(q => q.people.length > 0)!.id);
    const original = a.answers[extraction];
    b.answers[intent] = 'other';
    a.answers[extraction] = b.answers[extraction] = { people: [], traits: [] };
    save('A', a);
    save('B', b);
    await expect(verifyReview(dir, which)).rejects.toThrow('C.json');
    cli('adjudicate');
    const c: ReturnType<typeof adjudication> = load('C');
    expect(c).toEqual({
      batch: a.batch,
      reviewer: 'C',
      questions: a.questions.filter(q => [intent, extraction].includes(q.id)),
      answers: { [intent]: null, [extraction]: null },
      aiModel: a.aiModel,
      aiAnswers: { [intent]: a.aiAnswers[intent], [extraction]: a.aiAnswers[extraction] }
    });
    await expect(verifyReview(dir, which)).rejects.toThrow();
    c.answers[intent] = a.answers[intent];
    c.answers[extraction] = original;
    save('C', c);
    expect(JSON.parse(cli('verify'))).toMatchObject({
      adjudicate: [intent],
      differsFromSource: [extraction],
      adjudicated: 2
    });
    expect(() => cli('adjudicate')).toThrow();
    for (const invalid of [
      { ...c, reviewer: 'A' },
      { ...c, batch: 'other' },
      { ...c, questions: c.questions.slice(1) },
      { ...c, questions: [...c.questions].reverse() },
      { ...c, questions: c.questions.map(q => ({ ...q, input: 'changed' })) },
      { ...c, answers: { ...c.answers, extra: 'other' } },
      { ...c, answers: { ...c.answers, [intent]: 'other' } }
    ]) {
      save('C', invalid);
      await expect(verifyReview(dir, which)).rejects.toThrow();
    }
    save('C', c);
    b.answers[intent] = a.answers[intent];
    save('B', b);
    await expect(verifyReview(dir, which)).rejects.toThrow('裁决题卡');
    a.answers[extraction] = b.answers[extraction] = original;
    save('A', a);
    save('B', b);
    await expect(verifyReview(dir, which)).rejects.toThrow('裁决题卡');
    for (const q of source.intentCases) b.answers[id(q.id)] = 'other';
    save('B', b);
    await expect(verifyReview(dir, which)).rejects.toThrow('κ');
    expect(() => cli('verify')).toThrow();
    rmSync(join(dir, 'C.json'));
    expect(JSON.parse(cli('score')).intent.meetsThreshold).toBe(false);
    expect(() => cli('adjudicate')).toThrow();
    rmSync(join(dir, 'A.json'));
    await expect(verifyReview(dir, which)).rejects.toThrow('A.json');
    // Each case starts several Node processes in turn, which can pass the 5 s default on a busy machine.
  }, 30_000);
}
