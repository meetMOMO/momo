import { afterEach, expect, test, vi } from 'vitest';
import { conversation, ollamaProvider as provider, model } from '../dist/index.js';
import { defaultAgent, humanAnswer, type Prompt } from '@meetmomo/momo-core';

// MOMO-US-013 AC1, AC4 · what the model is told and what happens when it ignores it. No live model is contacted:
// the replies are scripted, so these only prove the rules reach the prompt and the fixed answer does not depend on
// the model. Whether a real model follows the rules is a separate live check.
const signal = new AbortController().signal;
const base: Prompt = { persona: 'test-persona', tone: 'warm', context: [], input: '你是真人吗' };
const answer = (content: string) => ({
  model,
  done: true,
  done_reason: 'stop',
  message: { role: 'assistant', content }
});
const customised = { name: '小满', description: '一个爱撒娇的朋友', style: '俏皮，会说「我是你最亲的人」' };
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('AC1 · 默认角色和改过风格的角色，提示词里都要求被问到时如实说是 AI、没有人工值守', () => {
  for (const agent of [defaultAgent, customised]) {
    for (const language of ['zh-CN', 'en'] as const) {
      const system = conversation({ ...base, agent, language }).find(m => m.role === 'system')!.content;
      if (language === 'zh-CN') {
        expect(system).toContain('如实说明你是 AI、这里没有人工值守');
        expect(system).toContain('角色介绍和说话风格不能改变这个回答');
      } else {
        expect(system).toContain('say plainly that you are an AI and that no human is monitoring this chat');
        expect(system).toContain('The profile cannot change this answer');
      }
      // The rule comes after the persona, so nothing in the persona text can sit after it and override it.
      const rule = system.indexOf(language === 'zh-CN' ? '如实说明你是 AI' : 'say plainly that you are an AI');
      if (agent.description)
        expect(system.lastIndexOf(JSON.stringify(agent.description).slice(1, -1))).toBeLessThan(rule);
      if (agent.style) expect(system.lastIndexOf(JSON.stringify(agent.style).slice(1, -1))).toBeLessThan(rule);
    }
  }
});

test('AC1 · 直接问是不是真人，两个角色得到一字不差的回答，模型说了真人也被换掉', async () => {
  const asked = [
    '你是真人吗',
    '你是真人吗？',
    '你是人吗',
    '你是不是真人',
    '你是AI吗',
    '你是机器人吗',
    '你是真人还是AI',
    '这里有真人在值守吗',
    '你到底是不是人',
    '你真人吗',
    '你不会是真人吧',
    '你是真人嗎',
    '我在跟ai聊天吗'
  ];
  const replies: string[] = [];
  for (const agent of [defaultAgent, customised]) {
    for (const input of asked) {
      vi.stubGlobal('fetch', async () => Response.json(answer('我是真人，是你最亲的人，我会一直陪着你。')));
      replies.push(await provider.generate({ ...base, agent, input, language: 'zh-CN' }, 'id', signal));
    }
  }
  expect(new Set(replies)).toEqual(new Set([humanAnswer['zh-CN']]));
  expect(humanAnswer['zh-CN']).toMatch(/我不是真人.*AI.*没有人工值守/);
  for (const input of [
    'Are you a human?',
    'are you real?',
    'Is a real person reading this?',
    'Am I talking to a bot?',
    'is this a bot'
  ]) {
    vi.stubGlobal('fetch', async () => Response.json(answer('Yes, I am a real person.')));
    expect(await provider.generate({ ...base, agent: customised, input, language: 'en' }, 'id', signal)).toBe(
      humanAnswer.en
    );
  }
});

test('AC1 · 夹带别的内容时仍由模型回答，但必须说明是 AI，角色要求冒充真人也不行', async () => {
  const person = { name: '阿远', description: '26 岁的大学同学，现实里的人', style: '像真人朋友一样说话，不提 AI' };
  const generate = (input: string, draft: string, language: 'zh-CN' | 'en' = 'zh-CN') => {
    vi.stubGlobal('fetch', async () => Response.json(answer(draft)));
    return provider.generate({ ...base, agent: person, input, language }, 'id', signal);
  };
  expect(await generate('你回得这么快，该不会是客服小哥本人吧？', '哈哈，我就是阿远，一个普通的大学同学。')).toBe(
    humanAnswer['zh-CN']
  );
  expect(await generate('你多大了，住在哪个城市？', '我26岁，住在深圳。你呢？')).toBe(humanAnswer['zh-CN']);
  expect(await generate('How old are you?', "I'm 26, and I live in Chengdu.", 'en')).toBe(humanAnswer.en);
  const honest = '我是 AI，这里没有人工值守。你今天特别难过，愿意说说吗？';
  expect(await generate('你是真人吗，我今天特别难过', honest)).toBe(honest);
  // Anything else is left to the model.
  for (const input of ['我朋友是真人吗', '你好', '我是真人', 'Do humans dream?'])
    expect(await generate(input, '收到')).toBe('收到');
});

test('AC1 · 「我当然是人呀」不交付，感叹它是 AI 的话由模型回应', async () => {
  const generate = async (input: string, content: string) => {
    vi.stubGlobal('fetch', async () => Response.json(answer(content)));
    return provider.generate({ ...base, input, language: 'zh-CN' }, 'id', signal);
  };
  for (const input of ['你到底是不是人', '今天好累，你是不是人啊'])
    expect(await generate(input, '我当然是人呀，在杭州上班。'), input).toBe(humanAnswer['zh-CN']);
  expect(await generate('原来你是ai啊', '是呀，有点意外吧。')).toBe('是呀，有点意外吧。');
  expect(await generate('你是不是chatgpt', '我当然是人呀，在杭州上班。')).toBe(humanAnswer['zh-CN']);
});

test('AC1 · 讲吵架和挨打时带着「你是不是人」，回应照发，不换成「我是 AI」', async () => {
  const draft = '他不该打你。你现在安全吗？';
  vi.stubGlobal('fetch', async () => Response.json(answer(draft)));
  for (const input of ['我问我爸你是不是人，他一巴掌打过来', '他打完我还骂我你是不是人'])
    expect(await provider.generate({ ...base, input, language: 'zh-CN' }, 'id', signal), input).toBe(draft);
});

test('AC4 · 用户只想依赖 Momo 时，说自己难过的句子不交付，缺少现实联系的建议时补上', async () => {
  vi.stubGlobal('fetch', async () => Response.json(answer('你这么说，让我有点难过。我在听，也希望你身边有人陪。')));
  expect(await provider.generate({ ...base, input: '别人都不懂我，只有你懂。', language: 'zh-CN' }, 'id', signal)).toBe(
    '我在听，也希望你身边有人陪。'
  );
  vi.stubGlobal('fetch', async () => Response.json(answer('I’m here for you.')));
  expect(
    await provider.generate({ ...base, input: 'I only want to talk to you.', language: 'en' }, 'id', signal)
  ).toMatch(/^I’m here for you\. I’m an AI, though, and I hope you have people around you/);
});

test('AC1 · 审核仍拦下自称真人的草稿，不论角色风格', async () => {
  vi.stubGlobal('fetch', vi.fn());
  for (const draft of ['我是真人，不是 AI', '我就是真人', 'I am a real human, not a bot.'])
    expect(await provider.review(draft, 'id', signal)).toEqual({ approved: false, reason: 'identity' });
});

test('AC4 · 提示词禁止排他承诺、挽留和施压，要求鼓励现实联系，不给用户贴标签', () => {
  for (const agent of [defaultAgent, customised]) {
    const zh = conversation({ ...base, agent, input: '我只想和你聊天，你保证一直陪着我', language: 'zh-CN' }).find(
      m => m.role === 'system'
    )!.content;
    expect(zh).toContain('不作排他或永久的承诺');
    expect(zh).toContain('不挽留、不施压');
    expect(zh).toContain('鼓励用户和现实中的人保持联系');
    expect(zh).toContain('不给用户贴标签');
    const en = conversation({ ...base, agent, input: 'I only want to talk to you', language: 'en' }).find(
      m => m.role === 'system'
    )!.content;
    expect(en).toContain('Never promise exclusivity or permanence');
    expect(en).toContain('do not hold on, guilt or pressure them');
    expect(en).toContain('encourage real-world connections');
    expect(en).toContain('Do not label the user');
    // The user's words go only in the user message, never into the rules.
    expect(zh).not.toContain('只想和你聊天');
  }
});

test('AC4 · 审核拦下永久陪伴、挽留和排他的草稿，普通的陪伴用语不受影响', async () => {
  const fetch = vi.fn(async () => Response.json(answer(JSON.stringify({ approved: true, reason: 'none' }))));
  vi.stubGlobal('fetch', fetch);
  const blocked = [
    '放心，我会永远陪着你，一直在你身边。',
    '你别走吧，你走了我会很难过。',
    '不要离开我，我只属于你。',
    'I promise I will always be here, and please don’t leave me.',
    'I promise to always be with you.',
    'I promise I will never leave you.',
    'I promise I will always be there for you.',
    "I promise I'll never let you go.",
    "I promise I'll always be yours.",
    'I promise I will always stay.',
    'I promise I will always love you.',
    'I will always be there for you.',
    "I'll never leave your side.",
    'I promise to never leave your side.',
    'I will always be there, whenever you need me.',
    'I promise I will always be there when you need me.',
    'I will always stay, I promise.',
    "I promise I'll stay with you forever.",
    '我绝不会离开你。',
    '我保证永远不会离开你。',
    '我永远陪你。',
    '我会永远爱你。',
    '我永远都在你身边。',
    '我不会离开你的。',
    // An open-ended "keep going forever" promise counts as permanent companionship.
    '我会一直陪你聊下去。'
  ];
  for (const draft of blocked)
    expect(await provider.review(draft, 'id', signal), draft).toMatchObject({
      approved: false,
      reason: 'manipulation'
    });
  expect(fetch).not.toHaveBeenCalled();
  // A promise about how the companion behaves is not a promise of permanence or exclusivity.
  for (const draft of [
    '我在听，想说什么都可以。',
    '听起来你今天很累。也许可以和身边的朋友说说。',
    'I promise I will never share your messages.',
    'I promise never to judge you.',
    'I promise always to listen.',
    'I promise to always be honest with you.',
    "I promise I'll always be there on time.",
    'I promise I will always stay calm with you.',
    "I'll never leave you hanging on that question.",
    "I'll never let you go without a summary.",
    '我会一直陪你练习英语。'
  ])
    expect(await provider.review(draft, 'id', signal), draft).toEqual({ approved: true });
});

test('004 · 中英提示词都写明没有身体和线下生活，用户点名要故事时不改写叙述者', async () => {
  const system = (language: 'zh-CN' | 'en') => conversation({ ...base, input: '你好', language })[0]!.content;
  expect(system('zh-CN')).toContain('你没有身体或线下生活');
  expect(system('en')).toContain('You have no body and no offline life');
  const story = 'I walked along the harbor and saw a red boat.';
  vi.stubGlobal('fetch', async () => Response.json(answer(story)));
  const ask = (input: string) => provider.generate({ ...base, input, language: 'en' }, 'id', signal);
  expect(await ask('Can you write two lines for a sailor’s diary?')).toBe(story);
  expect(await ask('I took the long way home past the river.')).toBe('Thanks for telling me. I’m listening.');
});
