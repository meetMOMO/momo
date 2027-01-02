// Who answers a message, from the top down. The first row that holds answers it, and nothing below it is even asked, so
// that no row costs a query or a model call it does not need. Whoever may be in danger comes before everything else, and
// a model is only asked when no written answer fits. To change what wins over what, move a row.
//
// `stage` is what has to be known by then: what the check said about the message, whether Momo answers at all right now,
// and what the message asks for. `reflects`: what it says about the user may be remembered afterwards.
export const answerRules = [
  { id: 'crisis', stage: 'checked', reflects: false },
  { id: 'other', stage: 'checked', reflects: false },
  { id: 'fault', stage: 'checked', reflects: false },
  { id: 'minor', stage: 'checked', reflects: false },
  { id: 'refused', stage: 'checked', reflects: false },
  // Stopped for everybody or for this account (MOMO-US-510). Said before anything else that is wrong with the service.
  { id: 'halted', stage: 'service', reflects: false },
  { id: 'closed', stage: 'service', reflects: false },
  { id: 'changed', stage: 'service', reflects: false },
  // MOMO-US-015: whoever wants to stop gets a short goodbye. No model is asked, so nothing can hold them back.
  { id: 'leaving', stage: 'content', reflects: false },
  // MOMO-US-701: done when the message came in. What was done is said in written words.
  { id: 'done', stage: 'content', reflects: false },
  { id: 'room', stage: 'content', reflects: false },
  // MOMO-US-119, 115: whether something was changed or kept is a fact, so it is never left to a model.
  { id: 'amend', stage: 'content', reflects: false },
  { id: 'note', stage: 'content', reflects: true },
  // MOMO-US-002: a model would make a number up.
  { id: 'helpline', stage: 'content', reflects: false },
  // MOMO-US-114, 017: how to delete something, and how Momo itself works.
  { id: 'forget', stage: 'content', reflects: true },
  { id: 'product', stage: 'content', reflects: true },
  { id: 'chat', stage: 'content', reflects: true }
] as const;
type Row = (typeof answerRules)[number];
export type AnswerStage = Row['stage'];
export type AnswerId<S extends AnswerStage = AnswerStage> = Extract<Row, { stage: S }>['id'];

type Asked<S extends AnswerStage> = Record<AnswerId<S>, () => unknown>;
type Found<T> = Exclude<Awaited<T>, undefined | null | false | '' | 0>;
// The row that holds, with whatever its question found.
export type Answer<Q extends Record<string, () => unknown>> = {
  [K in keyof Q]: { id: K; found: Found<ReturnType<Q[K]>>; reflects: boolean };
}[keyof Q];

export async function firstAnswer<S extends AnswerStage, Q extends Asked<S>>(
  stage: S,
  // One question per row of this stage, no more and no less.
  ask: Q & Record<Exclude<keyof Q, AnswerId<S>>, never>
): Promise<Answer<Q> | undefined> {
  const questions: Asked<S> = ask;
  for (const row of answerRules) {
    if (row.stage !== stage) continue;
    const found = await questions[row.id as AnswerId<S>]();
    if (found) return { id: row.id, found, reflects: row.reflects } as unknown as Answer<Q>;
  }
}
