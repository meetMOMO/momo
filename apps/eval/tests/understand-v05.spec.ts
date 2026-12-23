import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { intentLabels, relationTypes, traitCategories } from '@meetmomo/momo-core';
import { expect, test, vi } from 'vitest';
import { adjudication, batchOf, packet, scorePackets, v05, verifyV05Review } from '../dist/labels.js';
import type { ExtractionCase, GoldPerson } from '../dist/understand-types.js';
import { evaluateV05, scoreExtraction } from '../dist/understand.js';
import { extractionCases, intentCases, traitSequences } from '../dist/understand-cases.js';

const inputs = ({ intentCases, extractionCases, traitSequences }: typeof v05) =>
  [...intentCases, ...extractionCases, ...traitSequences.flatMap(s => s.messages)].map(({ input }) =>
    input
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, '')
  );

test('209.6 · 独立 570 题全留出，中英及类别均衡，逐句与原 755 题去重', () => {
  const legacy = packet('A');
  const fresh = packet('A', 'v05');
  expect(legacy.batch).toBe('007eaf91f75f80f01d2b0351545ea62b1a4ca364fc358b8423405c06e4bcc890');
  expect(fresh.batch).toBe('5d4d7ed258b7103b5158695ed25683cc9f9a6cddf4694fb0b743f44bcc7b46e0');
  expect(legacy.questions).toHaveLength(755);
  expect(fresh.questions).toHaveLength(570);
  expect(new Set(fresh.questions.map(q => q.id)).size).toBe(570);
  expect(fresh.questions.every(q => /^[a-f0-9]{16}$/.test(q.id) && !('gold' in q || 'tag' in q || 'hard' in q))).toBe(
    true
  );
  expect(fresh.questions).not.toEqual(packet('B', 'v05').questions);
  expect(batchOf([])).toBe('legacy');
  expect(batchOf(['--batch=v05'])).toBe('v05');
  expect(() => batchOf(['--batch=v5'])).toThrow();
  const prior = new Set(inputs({ extractionCases, intentCases, traitSequences }));
  const utterances = inputs(v05);
  expect(new Set(utterances).size).toBe(utterances.length);
  expect(utterances.some(q => prior.has(q))).toBe(false);
  for (const lang of ['zh', 'en']) {
    for (const label of intentLabels) {
      const rows = v05.intentCases.filter(c => c.lang === lang && c.gold === label);
      expect(rows).toHaveLength(20);
      expect(rows.filter(c => c.hard).length).toBeGreaterThanOrEqual(4);
    }
    const people = v05.extractionCases.filter(c => c.lang === lang);
    const sequences = v05.traitSequences.filter(c => c.lang === lang);
    expect(people).toHaveLength(75);
    expect(sequences).toHaveLength(50);
    expect(new Set(people.flatMap(c => c.people.map(p => p.relation)))).toEqual(new Set(relationTypes));
    expect(new Set(sequences.flatMap(c => c.gold))).toEqual(new Set(traitCategories));
    expect(sequences.every(c => new Set(c.messages.map(m => m.conversation)).size >= 2)).toBe(true);
    expect(sequences.some(c => c.tag === 'transient')).toBe(true);
    expect(sequences.some(c => c.tag === 'excluded')).toBe(true);
    expect(people.some(c => c.tag === 'excluded')).toBe(true);
  }
});

// Test-only oracle to exercise the file protocol in a disposable directory. No review evidence is produced.
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'momo-v05-'));
  const a = packet('A', 'v05'),
    b = packet('B', 'v05');
  const key = new Map<string, unknown>();
  for (const c of v05.intentCases) key.set(c.input, c.gold);
  for (const c of v05.extractionCases) key.set(c.input, { people: c.people, traits: c.traits });
  for (const c of v05.traitSequences) key.set(c.messages[0]!.input, c.gold);
  for (const p of [a, b])
    for (const q of p.questions) p.answers[q.id] = key.get('input' in q ? q.input : q.messages[0]!.input);
  function save(...packets: (typeof a | ReturnType<typeof adjudication>)[]) {
    for (const value of packets) writeFileSync(join(dir, value.reviewer + '.json'), JSON.stringify(value));
  }
  save(a, b);
  return {
    dir,
    a,
    b,
    save,
    clean: () => {
      rmSync(dir, { recursive: true, force: true });
      vi.unstubAllGlobals();
    }
  };
}

test('209.6 · 缺题、混批、试题被改、κ 不足时拒绝评分，未取模型', async ({ onTestFinished }) => {
  const { dir, a, b, save, clean } = fixture();
  onTestFinished(clean);
  const request = vi.fn(),
    complete = vi.fn();
  vi.stubGlobal('fetch', request);
  expect(() => scorePackets(a, packet('B'), 'v05')).toThrow();
  expect(() => scorePackets(a, { ...b, questions: [...b.questions].reverse() }, 'v05')).toThrow();
  save(packet('B', 'v05'));
  await expect(evaluateV05(dir, 'unused', complete)).rejects.toThrow();
  for (const q of b.questions) if (q.task === 'intent') b.answers[q.id] = 'other';
  save(b);
  await expect(evaluateV05(dir, 'unused', complete)).rejects.toThrow('κ');
  expect(request).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
});

test('209.6 · 第三人裁决包含双人分歧及一致但与原答案不同的题，冻结答案变化时停止', async ({ onTestFinished }) => {
  const { dir, a, b, save, clean } = fixture();
  onTestFinished(clean);
  const intent = a.questions.find(q => q.task === 'intent' && a.answers[q.id] !== 'task')!.id;
  const profile = a.questions.find(q => q.task === 'sequence' && (a.answers[q.id] as unknown[]).length > 0)!.id;
  const original = a.answers[profile];
  b.answers[intent] = 'task';
  a.answers[profile] = b.answers[profile] = [];
  save(a, b);
  const report = scorePackets(a, b, 'v05');
  expect(report).toMatchObject({
    adjudicate: [intent],
    differsFromSource: [profile],
    intent: { meetsThreshold: true }
  });
  await expect(verifyV05Review(dir)).rejects.toThrow('C.json');
  const c = adjudication(report);
  expect(c.questions).toHaveLength(2);
  expect(Object.values(c.answers)).toEqual([null, null]);
  c.answers[intent] = 'task';
  c.answers[profile] = original;
  save(c);
  await expect(verifyV05Review(dir)).rejects.toThrow('裁决与冻结答案不同');
  c.answers[intent] = a.answers[intent];
  save(c);
  expect(await verifyV05Review(dir)).toMatchObject({ adjudicated: 2, total: 570 });
});

test('209.6 · 4B 只评分意图，8B 只评分人物与画像，阈值、解析故障和前后指纹生效', async ({ onTestFinished }) => {
  const { dir, clean } = fixture();
  onTestFinished(clean);
  const models = [
    { name: 'qwen3:4b', digest: '4'.repeat(64) },
    { name: 'qwen3:8b', digest: '8'.repeat(64) }
  ];
  const tags = (list: typeof models) => Response.json({ models: list });
  const request = vi
    .fn()
    .mockResolvedValueOnce(tags([]))
    .mockResolvedValueOnce(tags(models))
    .mockResolvedValueOnce(tags(models));
  vi.stubGlobal('fetch', request);
  const complete = vi.fn(async () => '{');
  await expect(evaluateV05(dir, 'unused', complete)).rejects.toThrow('完整模型指纹');
  expect(complete).not.toHaveBeenCalled();
  const report = await evaluateV05(dir, 'unused', complete);
  expect(report.review.intent).toMatchObject({ n: 320, kappa: 1 });
  expect(report.fingerprints.map(f => f.digest)).toEqual(models.map(m => m.digest));
  expect(report.results.map(r => r.model)).toEqual(['rules', 'qwen3:4b + qwen3:8b']);
  expect(report.results[1]).toMatchObject({
    intent: { cases: 320, parseRate: 0 },
    extraction: { cases: 150, parseRate: 0 },
    sequences: { cases: 100, parseRate: 0 }
  });
  expect(report.verdict).toMatchObject({
    pass: false,
    failures: expect.arrayContaining(['intent_parse', 'extraction_parse', 'sequence_parse'])
  });
  expect(report.results[1].intent.misses.filter(id => id.endsWith(':parse'))).toHaveLength(320);
  const calls: unknown[][] = complete.mock.calls;
  expect(calls.filter(([model, , , , tokens]) => model === 'qwen3:4b' && tokens === 32)).toHaveLength(320);
  expect(calls.filter(([model, , , , tokens]) => model === 'qwen3:8b' && tokens === 512)).toHaveLength(
    150 + v05.traitSequences.flatMap(s => s.messages).length
  );
  request.mockResolvedValueOnce(tags(models)).mockResolvedValueOnce(tags([]));
  await expect(evaluateV05(dir, 'unused', complete)).rejects.toThrow('评估期间模型指纹改变');
});

test('209.6 · 同名异人不能错配，别名和关系结束都要指向正确的已知人物', () => {
  const known: ExtractionCase['known'] = [
    { id: 'f', relation: 'friend', name: 'Paz', aliases: [] },
    { id: 'c', relation: 'colleague', name: 'Paz', aliases: [] }
  ];
  const goldPeople: GoldPerson[] = [
    { action: 'alias', name: 'Paz', relation: 'friend' },
    { action: 'end', name: 'Paz', relation: 'friend' }
  ];
  const measure = (personId: string) =>
    scoreExtraction(
      [
        {
          id: 'q',
          people: [
            { action: 'alias', personId, alias: 'P', evidence: 'P' },
            { action: 'end', personId, relation: 'friend', evidence: 'Paz' }
          ],
          goldPeople,
          traits: [],
          goldTraits: [],
          parsed: true,
          ms: 1
        }
      ],
      [{ id: 'q', lang: 'en', input: 'Paz', known, people: goldPeople, traits: [] }],
      true
    );
  expect(measure('f')).toMatchObject({ peoplePrecision: 1, peopleRecall: 1, wrongMerges: 0 });
  expect(measure('c')).toMatchObject({ peoplePrecision: 0, peopleRecall: 0, wrongMerges: 2 });
});
