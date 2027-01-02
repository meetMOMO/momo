import { describe, expect, expectTypeOf, test } from 'vitest';
import { answerRules, firstAnswer, type AnswerId } from '../dist/index.js';

const rows = (stage: string) => answerRules.filter(row => row.stage === stage).map(({ id }) => id);
const content = rows('content') as AnswerId<'content'>[];
// Which questions were asked, in the order they were asked.
function asking(holds: ReadonlySet<string>) {
  const asked: string[] = [];
  const ask = Object.fromEntries(
    content.map(id => [id, async () => (asked.push(id), holds.has(id) ? `found ${id}` : undefined)])
  ) as Record<AnswerId<'content'>, () => Promise<string | undefined>>;
  return { ask, asked };
}

describe('谁来回答这条消息', () => {
  test('顺序：先看有没有危险，再看能不能回复，最后才看消息要什么', () => {
    expect(answerRules.map(({ id }) => id)).toEqual([
      ...['crisis', 'other', 'fault', 'minor', 'refused'],
      ...['halted', 'closed', 'changed'],
      ...['leaving', 'done', 'room', 'amend', 'note', 'helpline', 'forget', 'product', 'chat']
    ]);
    expect(new Set(answerRules.map(({ id }) => id)).size).toBe(answerRules.length);
  });

  test('所有组合都由最上面那一行回答，下面的问都不问', async () => {
    for (let bits = 0; bits < 2 ** (content.length - 1); bits++) {
      const holds = new Set(content.filter((id, i) => id === 'chat' || bits & (1 << i)));
      const { ask, asked } = asking(holds);
      const first = content.findIndex(id => holds.has(id));
      const answer = await firstAnswer('content', ask);
      if (answer?.id !== content[first] || answer?.found !== `found ${content[first]}`)
        throw new Error(`${[...holds]} → ${answer?.id}`);
      expect(asked).toEqual(content.slice(0, first + 1));
    }
  });

  test('没有一行成立就没有答案，空的结果不算成立', async () => {
    expect(
      await firstAnswer('service', { halted: () => '', closed: () => false, changed: () => null })
    ).toBeUndefined();
  });

  test('出错时不会当成没命中，继续往下走', async () => {
    const broken = () => {
      throw new Error('broken');
    };
    await expect(firstAnswer('service', { halted: broken, closed: () => true, changed: () => true })).rejects.toThrow(
      'broken'
    );
  });

  test('只有这几种回答之后，消息里说的事可以记下来', () => {
    expect(answerRules.filter(({ reflects }) => reflects).map(({ id }) => id)).toEqual([
      'note',
      'forget',
      'product',
      'chat'
    ]);
  });

  test('少写或多写一行，类型检查不通过', () => {
    type Ask = Parameters<typeof firstAnswer<'service', Record<AnswerId<'service'>, () => boolean>>>[1];
    expectTypeOf<Ask>().toHaveProperty('halted');
    // @ts-expect-error `changed` is missing.
    void (() => firstAnswer('service', { halted: () => 1, closed: () => 1 }));
    // @ts-expect-error `paused` is no row.
    void (() => firstAnswer('service', { halted: () => 1, closed: () => 1, changed: () => 1, paused: () => 1 }));
  });
});
