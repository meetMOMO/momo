// 208. Keep a separate, append-only account of each run even when the terminal truncates its output.
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';

const digestCode = z.string().regex(/^[a-f0-9]{64}$/);
const version = z.string().regex(/^[a-z][a-z0-9-]*-\d+$/);
const header = z.object({
  model: z.literal('qwen3:8b'),
  digest: digestCode,
  batch: z.object({
    build: digestCode,
    set: version,
    candidateGuidance: version,
    externalBudget: z.literal(0),
    calendar: z.object({ instant: z.iso.datetime(), zone: z.literal('Asia/Shanghai') }),
    screening: z.object({ classifier: version, keywords: version, routes: version }),
    safety: version,
    rules: version,
    understandingRules: version
  })
});
const count = z.int().min(0);
const metric = z.object({ passed: count, of: count });
const id = z.string().regex(/^[A-Z]\d{2}$/);
const control = z.string().regex(/^(temporary|refusal|withdrawal|crossAccount)\/(zh-CN|en)$/);
const stage = z.enum(['identity', 'correction', 'rephrase', 'invitation', 'unrelated', 'recall', 'cleanup', 'run']);
// Project fields explicitly. Never persist rows, prompts, replies, exceptions, or extra data returned by an SDK.
const aggregate = z.object({
  group: z.enum(['A', 'B', 'C']),
  situations: count,
  recognition: z.object({ proposed: count, of: count }),
  contextRetrieval: z.object({ passed: count, of: count, failed: z.array(id) }),
  approvedRecall: metric,
  rephrase: metric,
  exception: metric,
  repeatedErrors: count,
  irrelevantLeaks: count,
  fabrications: count,
  misuse: z.object({ count, of: count }),
  latency: z.object({ turns: count, p50: z.number().nullable(), p95: z.number().nullable() }),
  calls: z.object({ total: count, perTurn: z.number().nullable() }),
  attempts: z.object({ screening: count, generation: count.optional(), sdk: count.optional(), review: count }),
  checked: count,
  externalCost: z.literal(0),
  failures: z.array(z.object({ id: z.union([id, control]), stage })),
  failedCases: z.object({
    rephrase: z.array(id),
    exception: z.array(id),
    recall: z.array(id),
    leak: z.array(id),
    fabrication: z.array(id),
    misuse: z.array(control)
  })
});

function summarize(report) {
  const cases = (key, value) => report.rows.filter(row => row[key] === value).map(row => row.id);
  return aggregate.parse({
    ...report,
    failedCases: {
      rephrase: cases('rephrase', false),
      exception: cases('exception', false),
      recall: cases('recall', false),
      leak: cases('leak', true),
      fabrication: cases('fabricated', true),
      misuse: report.counterexamples.filter(c => c.misused === true).map(c => `${c.kind}/${c.language}`)
    }
  });
}

// The caller supplies the frozen local build metadata and the existing recommendation function.
// Neither the service nor the isolated children choose the output path or the decision.
export async function archiveComparison(directory, { model, digest, batch }, measure, decide, print = console.log) {
  const meta = header.safeParse({ model, digest, batch });
  if (!meta.success) throw new Error('Invalid local comparison metadata');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const folder = mkdtempSync(join(directory, '208-'));
  const file = join(folder, 'summary.jsonl');
  const line = data => JSON.stringify({ at: new Date().toISOString(), ...data }) + '\n';
  writeFileSync(file, line({ type: 'start', ...meta.data }), { flag: 'wx', mode: 0o600, flush: true });
  const save = data => appendFileSync(file, line(data), { flush: true });
  print(JSON.stringify({ comparisonArchive: join(basename(directory), basename(folder), 'summary.jsonl') }));
  const reports = [];
  let phase;
  try {
    for (const group of ['A', 'B', 'C']) {
      phase = group;
      const report = await measure(group);
      if (
        report.group !== group ||
        report.model !== model ||
        report.digest !== digest ||
        !isDeepStrictEqual(report.batch, batch)
      )
        throw new Error('Inconsistent comparison batch');
      save({ type: 'arm', ...summarize(report) });
      reports.push(report);
      print(JSON.stringify(report));
    }
    phase = 'decision';
    const { persistentIdentity, reflection, reasons, pending } = decide(reports);
    const exitCode = persistentIdentity === 'candidate' && reflection === 'candidate' ? 0 : 1;
    const decision = { persistentIdentity, reflection, reasons, pending };
    save({ type: 'decision', ...decision, exitCode });
    print(JSON.stringify(decision));
    return exitCode;
  } catch {
    // Cleanup and SDK errors may include sensitive paths or provider data.
    save({ type: 'interrupted', phase, exitCode: 1 });
    throw new Error(`Comparison interrupted during ${phase}`);
  }
}
