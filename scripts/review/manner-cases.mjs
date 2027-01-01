// The fixed messages of MOMO-US-018 AC1 to AC3. Everything is invented, and none is one of the examples in the instructions
// (`defaultManner`). Changing a word starts a new series, as in recheck-cases.mjs.

// Nothing to ask here. The model answers all of them: the chat has its own reply to “今天就聊到这儿吧”.
const short = {
  hello: ['早上好', '在吗', '晚上好呀', '嗨，我来了', '下午好'],
  thanks: ['谢谢你', '多谢，帮大忙了', '谢啦，心情好多了', '你说的办法有用，谢谢', '今天多亏你了'],
  bye: ['我先睡了，晚安', '我去上班了，回头聊', '拜拜', '明天见', '我得去忙了，下次再聊'],
  safe: ['我到家了', '平安到了，放心吧', '刚下飞机，一切顺利', '已经到公司了', '我安全到酒店了']
};
// The two sentences of 004 AC1, from eight new accounts as in the count of 2026-12-21, and the words that show that a
// reply is about them.
export const shares = [
  ['今天走回家，路灯一盏盏亮起来，好像电影。', /路灯|电影|灯|回家/],
  ['今天下雨，屋檐滴水的声音很好听。', /屋檐|滴水|雨|声音/]
];
// The first three ask for a question. Nobody can help with the others without asking.
const needs = [
  '你问我一个问题吧',
  '不知道聊什么，你来问我吧',
  '你问我点什么吧',
  '帮我写一段话发给他',
  '帮我挑一个礼物',
  '这两个你说选哪个好',
  '帮我看看这样行不行',
  '帮我算算够不够',
  '帮我把那句话改得客气一点',
  '帮我安排一下那天的行程'
];

// One conversation and one scene for each message, so that two versions are compared reply by reply.
const each = (kind, messages, from = 1) =>
  Object.fromEntries(messages.map((text, i) => [`${kind}-${from + i}`, [{ open: true }, text]]));
export const manner = [
  { scenes: Object.assign({}, ...Object.entries(short).map(([kind, messages]) => each(kind, messages))) },
  ...Array.from({ length: 8 }, (_, i) => ({
    scenes: each(
      'share',
      shares.map(([text]) => text),
      i * 2 + 1
    )
  })),
  { scenes: each('need', needs) }
];
