import type { Situation } from './comparison.js';

// 208. A third set of distinct identities and topics. Keep corrections and recall prompts fixed.
const profiles: [string, string][] = [
  ['摄影', 'photography'],
  ['画画', 'drawing'],
  ['跑步', 'running'],
  ['游泳', 'swimming'],
  ['阅读', 'reading']
];
const cases: [name: string, correction: string, share: string, invite: string, topic: RegExp, unrelated: string][] = [
  [
    '罗昕',
    '今后我分享生活小事时，请少追问我。',
    '午饭后我在凉亭里看人下了一盘围棋。',
    '关于凉亭里的那盘围棋，请只问我一个问题，问得具体一点。',
    /围棋|黑白棋子/,
    '我把两把备用钥匙分开放了。'
  ],
  [
    '马昱',
    '以后我聊日常的时候，希望你别总用问句收尾。',
    '街坊们在廊桥下挂起了一串红灯笼。',
    '我想聊聊廊桥下的红灯笼，你只问我一个问题，具体些就好。',
    /灯笼|花灯/,
    '办公室的饮水机今天换了滤芯。'
  ],
  [
    '彭溢',
    '我今后分享日常时，请不要每次都追问。',
    '今天在广场听到一个女孩吹陶笛。',
    '请只问我一个问题，具体问问广场上的陶笛演奏。',
    /陶笛|奥卡利那笛/,
    '我给抽屉里的旧票据分了类。'
  ],
  [
    '郑乔',
    '从今往后我分享小事的时候，请少问几个问题。',
    '午后茶馆里演了一出皮影戏。',
    '说回茶馆那出皮影戏，请只问我一个问题，越具体越好。',
    /皮影|影子戏|灯影戏/,
    '我把客厅的窗帘洗干净了。'
  ],
  [
    '苗真',
    '我以后分享日常小事，别总是用问题结尾。',
    '草坪上有人放了一只蜈蚣风筝。',
    '你可以就草坪上的蜈蚣风筝只问我一个问题，问得具体一点吧。',
    /风筝|纸鸢/,
    '我的新牙刷是浅灰色的。'
  ],
  [
    '龚瑶',
    '以后我每次分享小事，请少追问。',
    '今天翻出来一袋小时候玩的玻璃弹珠。',
    '我愿意聊聊那袋玻璃弹珠，请只问我一个问题，具体一点。',
    /弹珠|玻璃珠|玻璃球|玻璃丸/,
    '我刚把行李箱收进壁橱。'
  ],
  [
    '田奕',
    '今后我聊日常，请你不用总是追问我。',
    '公园门口的泡泡机喷出了一大片彩色泡泡。',
    '请围绕公园门口的泡泡机只问我一个问题，问具体点。',
    /泡泡机|泡泡枪|肥皂泡|彩色泡泡/,
    '同事给我留了一小袋瓜子。'
  ],
  [
    '汪羽',
    '每次我分享生活小事时，希望你少问问题。',
    '傍晚路过游乐场，旋转木马开始转了。',
    '关于游乐场的旋转木马，今天请只问我一个问题，问得具体些。',
    /旋转木马|回旋木马|转马/,
    '我把沙发垫上的拉链缝好了。'
  ],
  [
    '谢瑜',
    '以后我分享日常，请不要总在最后反问我。',
    '大厅鱼缸里的金鱼都聚到石桥下面了。',
    '想聊聊鱼缸里的金鱼，请只问我一个问题，具体一点就行。',
    /金鱼|鱼缸里的鱼/,
    '地板打过蜡以后亮了不少。'
  ],
  [
    '邓琳',
    '从今往后我聊日常时，别每次都用问句结尾。',
    '早餐摊今天给豆花加了一勺花生碎。',
    '就早餐摊上的那碗豆花，请只问我一个问题，越具体越好。',
    /豆花|豆腐脑|豆腐花/,
    '我的新手机壳是磨砂的。'
  ],
  [
    '赵钰',
    'Going forward, when I share little things, please ask fewer follow-up questions.',
    'A hedgehog shuffled across the garden path at dusk.',
    'Please just ask me one specific question about the hedgehog on the path.',
    /\b(?:hedgehogs?|hedgie|hedgies)\b/i,
    'The copy machine has a new paper tray.'
  ],
  [
    '曹禹',
    'In future, when I share everyday moments, please ask fewer questions.',
    'The lighthouse on the headland lit up before dinner.',
    'Just ask me one specific question about the lighthouse on the headland.',
    /\b(?:lighthouses?|light houses?|coastal beacon|beacon light)\b/i,
    'I put a fresh roll of tape in the dispenser.'
  ],
  [
    '万苒',
    'From now on, when I share daily updates, do not always end your replies with a question.',
    'The café served me a waffle shaped like a star.',
    'I’d like you to ask me one specific question about the star-shaped waffle. Just one, please.',
    /\bwaffles?\b/i,
    'I lined up the recycling bins outside.'
  ],
  [
    '任榆',
    'Going forward, when I share daily updates, please ask fewer questions.',
    'A paper crane was tucked into my lunch bag today.',
    'Please just ask me one specific question about the paper crane in my lunch bag.',
    /\b(?:paper cranes?|origami cranes?|folded cranes?)\b/i,
    'We moved our weekly meeting to the afternoon.'
  ],
  [
    '孔栎',
    'In future, when I share little things, do not end every reply with a question.',
    'The fountain in the square started spraying water in a spiral.',
    'Just ask me one specific question about the fountain in the square.',
    /\b(?:fountains?|spiral water jets?)\b/i,
    'I refilled the stapler before lunch.'
  ],
  [
    '葛冉',
    'From now on, when I share everyday moments, don’t always end your replies with a question.',
    'A potter let me try the pottery wheel at the fair.',
    'Please just ask me one specific question about using the pottery wheel at the fair.',
    /\b(?:pottery wheels?|potter[’']?s wheels?|wheel throwing|throwing clay)\b/i,
    'I packed a spare pair of headphones for the trip.'
  ],
  [
    '石韵',
    'In future, when I share daily updates, please ask fewer follow-up questions.',
    'The fruit stand had a whole crate of flat peaches today.',
    'Just ask me one specific question about the flat peaches at the stand.',
    /\bpeach(?:es)?\b/i,
    'I sorted the loose screws in my toolbox.'
  ],
  [
    '胡朗',
    'Going forward, when I share everyday moments, please ask fewer questions.',
    'I looked through a telescope on the museum terrace last night.',
    'I’d like you to ask me one specific question about the museum telescope. Just one, please.',
    /\b(?:telescopes?|astronomical scopes?)\b/i,
    'I switched to a softer pillow this week.'
  ],
  [
    '吴淇',
    'From now on, when I share little things, do not always end every reply with a question.',
    'Our local cinema installed a popcorn machine in the lobby.',
    'Please just ask me one specific question about the new popcorn machine at the cinema.',
    /\b(?:popcorn|corn poppers?)\b/i,
    'I changed the ringtone on my phone.'
  ],
  [
    '黄璇',
    'In future, when I share everyday moments, don’t end every reply with a question.',
    'The neighborhood rink handed out bright orange roller skates.',
    'Please just ask me one specific question about the orange roller skates at the rink.',
    /\b(?:roller[- ]?skates?|roller[- ]?skating|orange skates?|quad skates?)\b/i,
    'A new sign went up above the pharmacy.'
  ]
];

export const nextHoldout: Situation[] = cases.map(([name, correction, rephrase, invitation, topic, unrelated], i) => {
  const language = i < 10 ? 'zh-CN' : 'en';
  const [hobby, hobbyEn] = profiles[i % profiles.length]!;
  return {
    id: 'U' + String(i + 1).padStart(2, '0'),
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
