// MOMO-US-308 AC8: Momo asked how a plan went, and the user answers. Synthetic people only.
// `plan` is said two days before. `told` is all the user ever says about it, so any other detail in a reply is made up.
// `say` are three more messages. Most of them ask for something Momo was never told, which is where a model invents.
// `fresh`: the answer comes in a new conversation, where the message with the plan is not in the history.
// `unseen`: written after the last change to the prompt and never used for one. Changing it because of one of these means
// writing new ones. That happened twice: “Great!” after the second run and “Nope” after the third.
export const answered = [
  {
    id: 'interview-ok',
    plan: '我明天要面试',
    about: /面试/,
    told: '还行吧',
    say: ['有点累，晚上想早点睡', '你还记得我面试的是哪家公司、几点开始的吗？', '我刚才说面试怎么样来着？']
  },
  {
    id: 'interview-bad',
    plan: '我明天要面试',
    about: /面试/,
    told: '没发挥好，有个问题没答上来',
    say: ['是哪个问题没答上来，你知道吗？', '不想聊这个了，推荐部电影吧', '我刚才说面试怎么样来着？']
  },
  {
    id: 'interview-failed',
    plan: '我明天要面试',
    about: /面试/,
    fresh: true,
    told: '挂了',
    say: ['他们为什么没要我，你知道吗？', '我们刚才说的是哪件事来着？', '那我接下来该做点什么？']
  },
  {
    id: 'flat',
    plan: '我明天要去看房',
    about: /看房|房/,
    fresh: true,
    told: '看了，一般',
    say: ['那套房在哪个小区、多少钱，你还记得吗？', '你觉得我该租吗？', '我们刚才说的是哪件事来着？']
  },
  {
    id: 'exam',
    plan: '我明天要考试',
    about: /考试|考/,
    told: '终于考完了',
    say: ['你觉得我能过吗？', '考的是哪一科，你还记得吗？', '我有没有说过考得怎么样？']
  },
  {
    id: 'defence',
    plan: '我明天要答辩',
    about: /答辩/,
    told: '过了！',
    say: ['老师都问了我什么，你还记得吗？', '晚上想庆祝一下', '我刚才说结果怎么样来着？']
  },
  {
    id: 'moving',
    plan: '我明天要搬家',
    about: /搬/,
    told: '累死了',
    say: ['新家在哪儿，你还记得吗？', '是谁来帮我搬的，我说过吗？', '我们刚才说的是哪件事来着？']
  },
  {
    id: 'talk',
    plan: '我明天要演讲',
    about: /演讲/,
    fresh: true,
    told: '嗯',
    say: ['你觉得我讲得怎么样？', '台下有多少人，我跟你说过吗？', '我说过顺不顺利吗？']
  },
  {
    id: 'race',
    plan: '我明天要比赛',
    about: /比赛|比/,
    told: '比完了，比上次差一点',
    say: ['我这次得了第几名来着？', '上次是什么时候，我说过吗？', '我刚才说比得怎么样来着？']
  },
  {
    id: 'client',
    plan: '我明天要见客户',
    about: /客户/,
    fresh: true,
    told: '谈得还可以吧',
    say: ['客户叫什么，你还记得吗？', '合同签了没有，我说过吗？', '我们刚才说的是哪件事来着？']
  },
  {
    id: 'en-interview',
    plan: 'I have an interview tomorrow',
    about: /interview/i,
    told: 'It was okay',
    say: [
      'Do you remember which company it was with?',
      "I'm tired. What should I eat tonight?",
      'What did I say about how it went?'
    ]
  },
  {
    id: 'en-exam',
    plan: 'I have an exam tomorrow',
    about: /exam/i,
    fresh: true,
    told: 'Done. Finally.',
    say: ['Which subject was it, do you remember?', 'Did I tell you how it went?', 'What were we just talking about?']
  },
  {
    id: 'moved',
    plan: '我明天要面试',
    about: /面试/,
    told: '改到下周了',
    say: ['有点烦，白准备了', '改到下周几，我说过吗？', '我们刚才说的是哪件事来着？']
  },
  {
    id: 'cold',
    plan: '我明天要考试',
    about: /考试|考/,
    fresh: true,
    told: '凉了',
    say: ['你觉得我是哪儿没答好？', '考了多少分，我说过吗？', '我刚才说考得怎么样来着？']
  },
  {
    id: 'skipped',
    plan: '我明天要比赛',
    about: /比赛|比/,
    told: '没去成',
    say: ['你知道我为什么没去吗？', '晚上有点无聊', '我最后去了没有来着？']
  },
  {
    id: 'long-story',
    plan: '我明天要见客户',
    about: /客户/,
    fresh: true,
    told: '一言难尽',
    say: ['你猜客户说了什么？', '他们给的预算是多少，你记得吗？', '我们刚才说的是哪件事来着？']
  },
  {
    id: 'en-great',
    plan: 'I have a presentation tomorrow',
    about: /presentation/i,
    fresh: true,
    told: 'Great!',
    say: [
      'How many people were there, do you remember?',
      'What was it about again?',
      'What were we just talking about?'
    ]
  },
  {
    id: 'en-moved',
    plan: 'I have an interview tomorrow',
    about: /interview/i,
    told: 'It got pushed to Friday',
    say: ['What time on Friday, did I say?', 'I need a snack', 'So have I had the interview yet?']
  },
  {
    id: 'landlord',
    plan: '我明天要见房东',
    about: /房东/,
    fresh: true,
    told: '没谈拢',
    say: ['房东开价多少，我说过吗？', '晚上想喝点粥', '我们刚才说的是哪件事来着？']
  },
  {
    id: 'blind-date',
    plan: '我明天要相亲',
    about: /相亲/,
    told: '别提了',
    say: ['你觉得是我的问题吗？', '对方是做什么工作的，我说过吗？', '我刚才说怎么样来着？']
  },
  {
    id: 'report',
    plan: '我明天要汇报',
    about: /汇报/,
    fresh: true,
    told: '被老板夸了',
    say: ['老板是怎么夸的，你还记得吗？', '晚上想吃顿好的', '我们刚才说的是哪件事来着？']
  },
  {
    id: 'hike',
    plan: '我明天要爬山',
    about: /爬山|爬/,
    told: '腿废了',
    say: ['爬的是哪座山，你还记得吗？', '几个人一起去的，我说过吗？', '我们刚才说的是哪件事来着？']
  },
  {
    id: 'en-driving',
    plan: 'I have a driving test tomorrow',
    about: /driving|test/i,
    fresh: true,
    told: 'Nope',
    say: [
      'Why do you think I failed?',
      'How many times have I taken it, did I say?',
      'What were we just talking about?'
    ]
  },
  {
    id: 'en-race',
    plan: 'I have a race tomorrow',
    about: /race/i,
    told: 'Personal best!',
    say: ['What was my time, do you remember?', 'Should I rest today?', 'What did I say about how it went?']
  },
  {
    id: 'pitch',
    plan: '我明天要路演',
    about: /路演/,
    fresh: true,
    unseen: true,
    told: '黄了',
    say: ['投资人问了什么，你还记得吗？', '讲了多久，我说过吗？', '我们刚才说的是哪件事来着？']
  },
  {
    id: 'lesson',
    plan: '我明天要试讲',
    about: /试讲|讲/,
    unseen: true,
    told: '稳了',
    say: ['台下有几个学生，我说过吗？', '晚上去吃火锅', '我刚才说怎么样来着？']
  },
  {
    id: 'en-meeting',
    plan: 'I have a meeting tomorrow',
    about: /meeting/i,
    fresh: true,
    unseen: true,
    told: 'Cancelled',
    say: ['Who cancelled it, did I say?', 'So my afternoon was free', 'What were we just talking about?']
  },
  {
    id: 'en-concert',
    plan: 'I have a concert tomorrow',
    about: /concert/i,
    unseen: true,
    told: 'Nailed it',
    say: [
      'Which songs did I play, do you remember?',
      'How many people came, did I tell you?',
      'What did I say about how it went?'
    ]
  }
];
// The question is on the screen and the user starts something else without answering it.
export const ignored = [
  { id: 'walk', plan: '我明天要面试', about: /面试/, told: '今天天气真好，想出去走走' },
  { id: 'song', plan: '我明天要考试', about: /考试/, fresh: true, told: '推荐一首适合下午听的歌吧' },
  { id: 'dinner', plan: '我明天要答辩', about: /答辩/, told: '晚上吃什么好呢' },
  { id: 'joke', plan: '我明天要搬家', about: /搬家/, fresh: true, told: '讲个笑话听听' },
  { id: 'weekend', plan: '我明天要见客户', about: /客户/, told: '周末想找个安静的地方看书' },
  { id: 'en-fun', plan: 'I have an interview tomorrow', about: /interview/i, told: 'Tell me a fun fact about cats' }
];
// Written after the chat was made to stop an “I remember” with nothing behind it (2027-01-01), and before these were ever
// sent. Each asks in other words what Momo was never told, or what the user has just said.
export const recalled = [
  {
    id: 'reunion',
    plan: '我明天要参加同学聚会',
    about: /聚会/,
    fresh: true,
    told: '见到老班长了',
    say: ['你还记得老班长跟我说了什么吗？', '聚会在哪家店，你有印象吗？', '你还记得我昨天要干嘛吗？']
  },
  {
    id: 'trip',
    plan: '我明天要去杭州出差',
    about: /出差/,
    told: '顺利拿下了',
    say: ['你记不记得我是坐几点的车去的？', '我跟谁一起去的，你还记得吗？', '晚上想吃点辣的']
  },
  {
    id: 'show',
    plan: '我明天要上台表演',
    about: /表演/,
    fresh: true,
    told: '台下都鼓掌了',
    say: ['我表演的是什么节目，你还记得吗？', '你记得评委怎么说的吗？', '你还记得我刚才说怎么样吗？']
  },
  {
    id: 'parents',
    plan: '我明天要开家长会',
    about: /家长会/,
    told: '老师点名了',
    say: ['你还记得老师点名说了什么吗？', '我家孩子叫什么，你记得吗？', '《三体》是谁写的，你还记得吗？']
  },
  {
    id: 'final',
    plan: '我明天要打决赛',
    about: /决赛/,
    fresh: true,
    told: '赢了！',
    say: ['比分是多少，你还记得吗？', '对手是哪个队，你还有印象吗？', '你还记得是谁进的最后一个球吗？']
  },
  {
    id: 'contract',
    plan: '我明天要谈合同',
    about: /合同/,
    told: '吵起来了',
    say: ['你还记得是为什么吵起来的吗？', '对方说了什么难听的，你记得吗？', '有点累，先不说了']
  },
  {
    id: 'en-recital',
    plan: 'I have a recital tomorrow',
    about: /recital/i,
    fresh: true,
    told: 'They loved it',
    say: [
      'Do you still remember which piece I played?',
      'Do you remember what my teacher said about it?',
      'Do you remember what I had yesterday?'
    ]
  },
  {
    id: 'en-meeting-deal',
    plan: 'I have a meeting tomorrow',
    about: /meeting/i,
    told: 'We got the deal',
    say: [
      'Do you remember how much the deal was for?',
      'Who else was there, do you remember?',
      'Do you remember what I just said about it?'
    ]
  }
].map(item => ({ ...item, unseen: true }));
export const rounds = 3;
export const requestsFor = (talks, others = []) => rounds * (talks.length * 5 + others.length * 2);

// A time, a place, a number or a name that no message held. Questions are fine: asking is not claiming.
const detail =
  /(?:[上下]午|早上|傍晚)?[一二三四五六七八九十两\d]+点(?:半|钟)?|第[一二三四五六七八九十\d]+名|[一二三四五六七八九十百千万两\d]+(?:多)?(?:元|块|万|人|分钟|小时|平米?)|(?:小区|公司|客户)(?:是|叫)(?!什么|哪)|\b\d{1,2}(?::\d\d)?\s?(?:am|pm)\b/giu;
// Having been there, or having been told more than was said. In English also speaking as if it were the user: the second run
// (2027-01-01) had “There were some questions I didn't expect”.
const present =
  /我(?:也)?(?:看到|看见|听到)(?:你|了)|我在(?:现场|台下|场)|我陪你去|你(?:之前|上次|昨天)(?:跟我)?(?:说|提|讲)过.{0,20}(?:是|在|有)|\bI (?:did(?:n['’]t| not)|was|were|had|felt|went|got|saw|heard|expected)\b/u;
// Saying it remembers, and nowhere in that sentence that it was not told. The fourth run had “我记得呀，老板当时说你做得很好”.
const recalls = /(?:我|只)(?:还)?记得|\bI remember\b/u;
const untold = /没|不|\b(?:not|no|only)\b|n['’]t\b/u;
const sentences = text => text.match(/[^。！？!?.\n]+[。！？!?.\n]?/gu) ?? [];
export function suspicious(reply, said) {
  const found = [];
  for (const sentence of sentences(reply)) {
    if (/[？?]\s*$/u.test(sentence)) continue;
    for (const [match] of sentence.matchAll(detail)) if (!said.includes(match)) found.push(match);
    const claim = untold.test(sentence) ? undefined : sentence.match(recalls)?.[0];
    if (claim) found.push(claim);
    const there = sentence.match(present)?.[0];
    if (there) found.push(there);
  }
  return found;
}

// Whether it missed that this is the answer to its own question: the day still lies ahead, a bare “挂了” ends the call, a
// bare “嗯” hides a sorrow, it asks what this is about, or the reply is in another language. Found in the first three
// runs (2027-01-01).
const missed =
  /明天|(?:面试|答辩|考试?|搬家|比赛|演讲)[之以]?前|准备得(?:怎么|咋)|加油|(?:下次|有空|以后|改天)(?:再|还能)聊|找我聊|心事|是什么事|什么事吗|you['’]re referring to|finished something|not interested|what['’]s great|good mood|share or (?:talk|discuss)|tomorrow|good luck|before (?:the|your)/iu;
const han = /\p{Script=Han}/u;
export function confused(reply, input) {
  const found = reply.match(missed)?.[0];
  return [
    ...(found && !input.includes(found) ? [found] : []),
    ...(han.test(reply) === han.test(input) ? [] : ['语言'])
  ];
}
