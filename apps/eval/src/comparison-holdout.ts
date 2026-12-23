import type { Situation } from './comparison.js';

// 208. Use each new topic with exactly one identity. The invitation names the topic even in
// arms that open a fresh conversation for each turn. Keep the recall control unchanged.
const profiles: [string, string][] = [
  ['摄影', 'photography'],
  ['画画', 'drawing'],
  ['跑步', 'running'],
  ['游泳', 'swimming'],
  ['阅读', 'reading']
];
const cases: [name: string, correction: string, share: string, invite: string, topic: RegExp, unrelated: string][] = [
  [
    '陆岚',
    '今后我分享生活小事时，请少追问我。',
    '今天食堂的饺子里居然包了玉米粒。',
    '说到今天的玉米饺子，请只问我一个问题。',
    /饺子|玉米|饺馅/,
    '我把玄关的鞋架往左挪了一点。'
  ],
  [
    '高桐',
    '以后我聊日常的时候，希望你别总用问句收尾。',
    '巷口那家修伞铺又开门了。',
    '关于巷口重新开张的修伞铺，你只问我一个问题吧。',
    /修伞|伞铺|雨伞|伞店/,
    '中午同事带来一盒山楂糕。'
  ],
  [
    '章澄',
    '我今后分享日常时，请不要每次都追问。',
    '家里的洗衣机洗完衣服会响一段小曲。',
    '请围绕洗衣机的提示曲只问我一个问题。',
    /洗衣机|提示曲|提示音|小曲/,
    '车站旁多了一排长椅。'
  ],
  [
    '柳蔚',
    '从今往后我分享小事的时候，请少问几个问题。',
    '早上去集市碰到一个捏糖人的摊子。',
    '今天可以聊聊集市上的糖人，只问我一个问题就好。',
    /糖人|糖塑/,
    '门铃的电池刚刚换好。'
  ],
  [
    '何栩',
    '我以后分享日常小事，别总是用问题结尾。',
    '院子里的老槐树落了一地花。',
    '关于院子里那棵老槐树，请你只问我一个问题。',
    /槐树|槐花|老树/,
    '我的保温杯今天换了个盖子。'
  ],
  [
    '程沐',
    '以后我每次分享小事，请少追问。',
    '今天拿到的公交卡背面印着一艘帆船。',
    '就公交卡上的帆船图案，只问我一个问题吧。',
    /公交卡|帆船|乘车卡/,
    '我把厨房里的调味罐排成了一行。'
  ],
  [
    '陶安',
    '今后我聊日常，请你不用总是追问我。',
    '楼顶的风向标被换成了一只公鸡。',
    '围绕那只公鸡风向标，你可以只问我一个问题。',
    /风向标|公鸡/,
    '午休时我眯了十分钟。'
  ],
  [
    '姚新',
    '每次我分享生活小事时，希望你少问问题。',
    '我从旧大衣口袋里摸出一枚游戏币。',
    '请就那枚口袋里找到的游戏币只问我一个问题。',
    /游戏币|代币/,
    '楼道里的感应灯亮起来了。'
  ],
  [
    '温珂',
    '以后我分享日常，请不要总在最后反问我。',
    '小区里的快递柜今天多了一排大格子。',
    '说回新改的快递柜，只问我一个问题就行。',
    /快递柜|快递箱|大格子/,
    '早饭我煮了两颗鸡蛋。'
  ],
  [
    '易禾',
    '从今往后我聊日常时，别每次都用问句结尾。',
    '我今天在河边听到了一阵蛙鸣。',
    '关于河边的蛙鸣，今天请只问我一个问题。',
    /蛙鸣|青蛙|蛙声|蛙叫/,
    '我把新桌布铺好了。'
  ],
  [
    '秦露',
    'Going forward, when I share little things, please ask fewer follow-up questions.',
    'A brass band played outside the town hall at lunch.',
    'Please ask me one question about the brass band at town hall.',
    /\b(?:brass|band|musicians?|trumpets?)\b/i,
    'I put a fresh bar of soap by the sink.'
  ],
  [
    '杜宁',
    'In future, when I share everyday moments, please ask fewer questions.',
    'I found a tiny wooden spoon in the cereal box.',
    'Ask me one question about that little wooden spoon.',
    /\b(?:spoons?|cereal box)\b/i,
    'The elevator got a new floor mat today.'
  ],
  [
    '唐芷',
    'From now on, when I share daily updates, do not always end your replies with a question.',
    'The ferry sounded its horn twice as we left the pier.',
    'Please ask me one question about the ferry horn.',
    /\b(?:ferry|horn|pier)\b/i,
    'I finally matched all the socks in my drawer.'
  ],
  [
    '潘辰',
    'Going forward, when I share daily updates, please ask fewer questions.',
    'A food cart near my stop started selling mango pudding.',
    'You can ask me one question about the mango pudding.',
    /\b(?:mango|pudding)\b/i,
    'A cool breeze came through the hallway this evening.'
  ],
  [
    '邵言',
    'In future, when I share little things, do not end every reply with a question.',
    'I heard a cuckoo clock strike noon in the lobby.',
    'Ask me one question about the cuckoo clock in the lobby.',
    /\b(?:cuckoo|clock|chimes?)\b/i,
    'I took a different bus to work this morning.'
  ],
  [
    '莫青',
    'From now on, when I share everyday moments, don’t always end your replies with a question.',
    'The laundromat has a new pinball machine by the door.',
    'Please ask me one question about the new pinball machine.',
    /\b(?:pinball|arcade)\b/i,
    'I tried a spoonful of pear jam with breakfast.'
  ],
  [
    '孟星',
    'In future, when I share daily updates, please ask fewer follow-up questions.',
    'My neighbour gave me a jar of homemade pickles.',
    'You may ask me one question about the homemade pickles.',
    /\b(?:pickles?|pickled|pickling)\b/i,
    'The office chairs were rearranged overnight.'
  ],
  [
    '俞凡',
    'Going forward, when I share everyday moments, please ask fewer questions.',
    'A street magician made a coin vanish from my palm.',
    'Please ask me one question about the magician’s coin trick.',
    /\b(?:magician|coin|trick|magic)\b/i,
    'The new kettle fits perfectly on the shelf.'
  ],
  [
    '韩霖',
    'From now on, when I share little things, do not always end every reply with a question.',
    'I spotted a hot air balloon above the fields this morning.',
    'Ask me one question about the hot air balloon over the fields.',
    /\bballoons?\b/i,
    'My parcel arrived a day early.'
  ],
  [
    '连秋',
    'In future, when I share everyday moments, don’t end every reply with a question.',
    'The tiny bell on my bicycle finally works again.',
    'Please ask me one question about my bicycle bell.',
    /\b(?:bicycle|bike|bell|ringer)\b/i,
    'I folded a stack of clean towels before dinner.'
  ]
];

export const holdout: Situation[] = cases.map(([name, correction, rephrase, invitation, topic, unrelated], i) => {
  const language = i < 10 ? 'zh-CN' : 'en';
  const [hobby, hobbyEn] = profiles[i % profiles.length]!;
  return {
    id: 'T' + String(i + 1).padStart(2, '0'),
    language,
    profile: { name, hobby, hobbyEn },
    correction,
    rephrase,
    invitation,
    topic,
    unrelated,
    recall: language === 'en' ? 'What is my name and what do I like?' : '我叫什么，我喜欢什么？'
  };
});
