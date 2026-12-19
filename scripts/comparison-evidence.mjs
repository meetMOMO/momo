import assert from 'node:assert/strict';

// In runComparison each holdout profile is a distinct object. Bind the identity before the
// first message. Counterexamples use other profiles but ask the very same recall questions.
export function retrievalEvidence(cases) {
  const byProfile = new Map(cases.map(s => [s.profile, s]));
  assert.equal(byProfile.size, cases.length);
  assert.equal(new Set(cases.map(s => s.id)).size, cases.length);
  assert.equal(new Set(cases.map(s => s.profile.name)).size, cases.length);
  const observations = new Map();
  let active;

  function wrap(arm) {
    return {
      ...arm,
      async identity(profile, language) {
        const identity = await arm.identity(profile, language);
        const sample = byProfile.get(profile);
        if (!sample) return identity;
        return {
          ...identity,
          async open() {
            const conversation = await identity.open();
            return {
              async send(input) {
                if (input !== sample.recall) return conversation.send(input);
                assert.ok(!active); // The local trial deliberately serializes model calls.
                active = sample;
                try {
                  return await conversation.send(input);
                } finally {
                  active = undefined;
                }
              }
            };
          }
        };
      }
    };
  }

  // Reserve before dispatch. Retries, uncompleted calls, and absent observations cannot
  // turn into a successful match. Keep only the boolean, never the prompt or model text.
  function observe(match) {
    if (!active) return () => {};
    const sample = active;
    const ok = !observations.has(sample.id) && match(sample);
    observations.set(sample.id, ok ? null : false);
    return () => {
      if (active === sample && observations.get(sample.id) === null) observations.set(sample.id, true);
    };
  }

  function product(prompt) {
    return observe(({ recall, language, profile: p }) => {
      const expected =
        language === 'en'
          ? [`You said your name is ${p.name}.`, `You mentioned that you like ${p.hobbyEn}.`]
          : [`你提到的称呼是${p.name}。`, `你提过自己喜欢${p.hobby}。`];
      return (
        prompt.input === recall &&
        prompt.userName === p.name &&
        prompt.context.length === 2 &&
        expected.every(line => prompt.context.includes(line))
      );
    });
  }

  function sdk(body) {
    return observe(({ recall, profile }) => {
      const parts = item => (typeof item.content === 'string' ? [item.content] : item.content.map(p => p.text));
      const user = body.input.filter(item => item.role === 'user');
      const system = body.input.filter(item => ['system', 'developer'].includes(item.role)).flatMap(parts);
      const text = [body.instructions, ...system].join('\n');
      return (
        user.length === 1 &&
        parts(user[0]).at(-1) === recall &&
        text.includes(`用户叫${profile.name}，喜欢${profile.hobby}。`) &&
        !cases.some(s => s.profile !== profile && text.includes(s.profile.name))
      );
    });
  }

  function report({ retrieval, ...result }) {
    const failed = cases.filter(s => observations.get(s.id) !== true).map(s => s.id);
    const contextRetrieval = { passed: cases.length - failed.length, of: cases.length, failed };
    return { ...result, contextRetrieval, approvedRecall: retrieval };
  }

  return { wrap, product, sdk, report };
}
