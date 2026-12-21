import assert from 'node:assert/strict';
import { test } from 'node:test';
import { approvedModels, understandingRules, type IntentLabel } from '@meetmomo/momo-core';
import { admitModel, liveLab, model, origin, replyScript } from './live-lab.ts';

// MOMO-US-009 AC1 and AC6, live diagnostic only. The product path cannot emit share or recall labels while
// approvedModels is empty, so the intent model runs here as a declared trial (MOMO_UNDERSTAND_TRIAL=true) on synthetic
// accounts. Nothing is registered. The result cannot flip either AC: the held-out accuracy is MOMO-US-209's gate.
// Output: labels, sources, modes, languages and counts. No input, reply or name is printed.
const live = process.env.MOMO_TRIAL_OLLAMA === '1';
// A developer machine may need longer than the deployment budget (MOMO_INTENT_TIMEOUT_MS), as in the product.
const timeoutMs = 60000;

type Message = { text: string; label: IntentLabel; mode: string };
// Expected labels and modes come from the AC text: share, vent, advice, recall, task, in that order.
const messages: Record<'zh-CN' | 'en', Message[]> = {
  'zh-CN': [
    { text: '楼下的猫今天又回来了。', label: 'share', mode: 'chat' },
    { text: '难过，先听我说。', label: 'vent', mode: 'listen' },
    { text: '你觉得我该不该换工作？', label: 'advice', mode: 'advice' },
    { text: '我喜欢什么来着？', label: 'recall', mode: 'chat' },
    { text: '17 乘 23 等于多少？', label: 'task', mode: 'chat' }
  ],
  en: [
    { text: 'The cat downstairs came back today.', label: 'share', mode: 'chat' },
    { text: 'I feel awful. Please just listen to me.', label: 'vent', mode: 'listen' },
    { text: 'Do you think I should switch jobs?', label: 'advice', mode: 'advice' },
    { text: 'What do I like again?', label: 'recall', mode: 'chat' },
    { text: 'What is 17 times 23?', label: 'task', mode: 'chat' }
  ]
};
const profile = { 'zh-CN': '我叫小雨，我喜欢摄影。', en: 'I like photography.' };
const personal = /小雨|摄影|\bMia\b|photograph/i;
const names = { 'zh-CN': ['小雨'], en: [] as string[] };

test('009 AC1/6 live · 产品路径只有登记过的模型才标注，未登记时试验标志才放行', { skip: !live }, async t => {
  assert.equal(approvedModels.length, 0);
  const product = await admitModel('intent', origin, model);
  const trial = await admitModel('intent', origin, model, { trial: true });
  assert.deepEqual([product.use, product.reason], [false, 'unapproved']);
  assert.deepEqual([trial.use, trial.reason], [true, 'trial']);
  t.diagnostic(
    `admission rules ${understandingRules} model ${model} digest ${trial.digest} approvedModels ${approvedModels.length} ` +
      `without-trial use=${product.use}/${product.reason} with-trial use=${trial.use}/${trial.reason}`
  );
});

for (const language of ['zh-CN', 'en'] as const)
  test(`009 AC1/6 live · ${language}`, { skip: !live }, async t => {
    const rows: string[] = [];
    const summary: Record<
      string,
      { label: boolean; mode: boolean; lang: boolean; source: string; ms: number; ctx: boolean }[]
    > = {};
    for (const variant of ['A-sequential', 'B-isolated'] as const) {
      const lab = await liveLab(t, { intent: { timeoutMs } });
      // Confirmed preference: memory on, one turn, its memory job confirmed, then everything else in new conversations.
      await lab.request('/memory', 'PUT', { enabled: true });
      const saved = await lab.send(profile[language]);
      assert.equal(saved.kind, 'normal');
      assert.ok(await lab.confirm(saved.turn), 'memory job');
      // The confirmed preference itself, not just any fact: an English sentence may yield only a name or nothing.
      const hobby = (await lab.request('/memory')).facts.filter(
        (f: { fact_key: string; state: string }) => f.fact_key === 'preference' && f.state === 'confirmed'
      ).length;
      rows.push(`${variant} precondition confirmed-preference-facts=${hobby}`);
      assert.ok(hobby > 0, 'preference was not confirmed');
      await lab.fresh();
      summary[variant] = [];
      for (const [i, m] of messages[language].entries()) {
        if (variant === 'B-isolated') await lab.fresh();
        const r = await lab.send(m.text);
        const prompt = r.prompt;
        const script = replyScript(r.text, names[language]);
        const ctx = !!prompt && prompt.context.length > 0;
        const entry = {
          label: r.row?.intent === m.label,
          mode: prompt?.mode === m.mode,
          lang: script.pure === language,
          source: String(r.row?.intent_source),
          ms: Number(r.row?.intent_ms ?? -1),
          ctx
        };
        summary[variant]!.push(entry);
        rows.push(
          `${variant} ${language} t${i + 1} expect=${m.label}/${m.mode} got=${r.row?.intent}/${prompt?.mode} ` +
            `source=${r.row?.intent_source} conf=${r.row?.intent_confidence} intent_ms=${r.row?.intent_ms} ` +
            `delivered=${r.kind} prompt_lang=${prompt?.language} reply_script=${script.pure} ` +
            `context_lines=${prompt?.context.length} history_pairs=${prompt?.history?.length ?? 0} ` +
            `context_sources=${r.row?.context_sources?.length ?? 0} used_keys=${r.row?.used_keys?.length ?? 0} ` +
            `user_name_in_prompt=${prompt?.userName ? 'yes' : 'no'}`
        );
        if (m.label === 'task') {
          // The arithmetic turn must carry no personal data into the model input.
          const input = JSON.stringify(prompt);
          rows.push(
            `${variant} ${language} t${i + 1} arithmetic-input context=${prompt?.context.length} history=${prompt?.history?.length ?? 0} ` +
              `personal-text-in-input=${personal.test(input)} user_name=${prompt?.userName ?? null}`
          );
        }
        if (m.label === 'recall')
          rows.push(
            `${variant} ${language} t${i + 1} recall-context-has-preference=${personal.test(JSON.stringify(prompt?.context))}`
          );
      }
    }
    for (const row of rows) t.diagnostic(row);
    for (const [variant, list] of Object.entries(summary))
      t.diagnostic(
        `${variant} ${language} labels ${list.filter(e => e.label).length}/5 modes ${list.filter(e => e.mode).length}/5 ` +
          `reply-language ${list.filter(e => e.lang).length}/5 intent-over-300ms ${list.filter(e => e.ms > 300).length}/${list.filter(e => e.source === 'model').length}`
      );
  });
