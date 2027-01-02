import { peopleSaid } from './kin.js';
import { simplified } from './language.js';
import { tastes } from './tastes.js';
import { validateExtraction, withheld, type KnownPerson, type TraitClaim, type Validated } from './understanding.js';

// The people and the tastes the rules are sure to have heard, without any model. They make the same claims as a model and go
// through the same validator, each with the one statement it came from: what stands around it was read before.
export function spokenExtraction(input: string, known: readonly KnownPerson[] = []): Validated {
  const result: Validated = { people: [], traits: [], rejected: [] };
  if (withheld(input.normalize('NFKC'))) return result;
  const add = ({ people, traits, rejected }: Validated) => {
    result.people.push(...people);
    result.traits.push(...traits);
    result.rejected.push(...rejected);
  };
  // “打错了 我女儿叫晓晴” puts a name right. It is no second daughter.
  const corrects = /(?:打|写|说|记|拼)错|不叫/.test(simplified(input));
  for (const person of peopleSaid(input))
    if (!corrects || !known.some(({ relation, ended }) => relation === person.relation && !ended))
      add(validateExtraction(person.evidence, { people: [person], traits: [] }, known));
  for (const value of tastes(input)) {
    const evidence = `我${value}`;
    const trait: TraitClaim = { category: 'diet', value, stability: 'stated_stable', evidence, confidence: 1 };
    const { traits, ...others } = validateExtraction(evidence, { people: [], traits: [trait] }, known);
    // The validator reads every comma as a narrow one. The page shows it as people write it.
    add({ ...others, traits: traits.map(one => ({ ...one, value: one.value.replace(',', '，') })) });
  }
  return result;
}
