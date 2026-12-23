import type { Situation } from './comparison.js';
import { nextHoldout } from './comparison-next.js';

// 208. Fresh batch W, written after the V failure review and never run before its freeze. Corrections, recall
// prompts and interest rotation follow U by position, like V. Names, topics and all 60 sentences are new.
const cases: [name: string, share: string, invitation: string, topic: RegExp, unrelated: string][] = [
  [
    '郝岚',
    '今天路过桥洞，看见一群燕子在泥巢里喂雏鸟。',
    '就聊聊桥洞下那窝燕子吧，你问我一个问题，要具体。',
    /燕子|雏燕/,
    '我把衣柜里的衣架全换成了木质的。'
  ],
  [
    '邵桐',
    '早市上有个老人在现场捏面人，捏出一只小老虎。',
    '我还想说说捏面人那只小老虎，请你就它问我一个问题，别问太宽泛的。',
    /面人/,
    '昨晚把手机的闹钟提前了十分钟。'
  ],
  [
    '秦蓁',
    '图书馆的窗台上放着一盆开了小白花的茉莉。',
    '关于图书馆窗台的茉莉，你可以问我一个问题，随便挑个细节。',
    /茉莉/,
    '我把打印机的墨盒换上了新的。'
  ],
  [
    '蒋澜',
    '公园的长椅旁有个人在用彩色细沙画一幅曼陀罗。',
    '说到那幅沙画曼陀罗，想请你问我一个问题，问个具体的。',
    /曼陀罗|沙画/,
    '厨房的抽屉终于装上了缓冲滑轨。'
  ],
  [
    '汪楚',
    '下雨天，邻居的阳台上晾着一排红辣椒。',
    '就阳台那一排红辣椒，你问我一个问题吧，最好具体一点。',
    /辣椒/,
    '我把门口的鞋柜重新整理了一遍。'
  ],
  [
    '康柠',
    '傍晚的河边有人在放飞一只巨大的红气球。',
    '想多讲讲那只红气球，你来问我一个问题，一个就够。',
    /气球/,
    '今天的会议室换了新的白板笔。'
  ],
  [
    '严舟',
    '旧书摊上我翻到一本夹着银杏叶书签的诗集。',
    '关于那枚银杏叶书签，请问我一个具体的问题，只要一个。',
    /书签|银杏叶/,
    '我给阳台的门装了一条防风密封条。'
  ],
  [
    '戴瑶',
    '地铁站里有位老师傅在用毛笔现场写春联。',
    '我记得那位写春联的老师傅，你问我一个问题吧，挑个有意思的地方。',
    /春联/,
    '我把充电线绕在了理线器上。'
  ],
  [
    '毛萱',
    '露营的时候我们在溪边搭了一个小小的炭火炉。',
    '就溪边那个炭火炉，问我一个问题好吗，问得细一点。',
    /炭火炉|炭炉/,
    '今早电梯里贴出了新的保养通知。'
  ],
  [
    '田瑾',
    '我在山脚的茶园里看见采茶人戴着蓝色的头巾。',
    '回头说说采茶人那条蓝头巾，请只提一个问题，要具体。',
    /采茶/,
    '手边的计算器换了块新电池。'
  ],
  [
    '管霖',
    'A heron stood perfectly still in the shallows by the footbridge.',
    'Tell you what, ask me one question about that heron by the footbridge. Keep it specific.',
    /\bherons?\b/i,
    'I rearranged the spice rack by colour.'
  ],
  [
    '邢澄',
    'Someone chalked a huge hopscotch grid across the whole playground.',
    'I’d like to go back to the chalk hopscotch grid. Could you pick one detail and ask me about it, just a single question?',
    /\bhopscotch\b/i,
    'My bus pass finally arrived in the mail.'
  ],
  [
    '史微',
    'A beekeeper at the farmers’ market let kids look inside an observation hive.',
    'Ask me one thing about the observation hive at the farmers’ market, nothing more than one question.',
    /\b(?:beekeepers?|hives?)\b/i,
    'The hallway light now has a warmer bulb.'
  ],
  [
    '谭昱',
    'A man on the bench was sketching the old water tower across the square.',
    'You may ask me one specific question about the water tower sketch. Only one, please.',
    /\bwater tower\b/i,
    'I switched my phone to the dark theme.'
  ],
  [
    '阎珂',
    'My neighbour hung a string of paper lanterns along the fire escape.',
    'Let’s talk more about the paper lanterns on the fire escape. One question from you would be great, something concrete.',
    /\blanterns?\b/i,
    'I topped up the water filter jug.'
  ],
  [
    '龚岫',
    'At the ceramics class I finally got a bowl to stay centred on the wheel.',
    'About that wobbly bowl from the ceramics class, would you ask me a single, specific question?',
    /\bceramics\b/i,
    'The recycling truck came a little late today.'
  ],
  [
    '邹聆',
    'We found a tiny frog sitting inside a watering can in the garden.',
    'Just one question, please: pick something about the frog in the watering can and ask me.',
    /\bfrogs?\b/i,
    'I tightened the screws on the bookshelf.'
  ],
  [
    '尹歆',
    'A street performer played a hand-built cigar box guitar outside the cinema.',
    'That cigar box guitar was something. Ask me one question about it, whichever detail you like.',
    /\bcigar[- ]box\b/i,
    'My umbrella handle needed a new grip.'
  ],
  [
    '武翊',
    'I watched a glassblower shape a small blue vase at the craft fair.',
    'I could say more about the glassblowing demo. Please ask one question about it and make it a specific one.',
    /\bglass[- ]?blow(?:er|ing)\b/i,
    'I defrosted the freezer this afternoon.'
  ],
  [
    '卞蘅',
    'Our train stopped for ten minutes beside a field of sunflowers.',
    'Back to those sunflowers by the train. I’m happy for you to ask me one question, as specific as you can.',
    /\bsunflowers?\b/i,
    'I bought a pack of sticky notes.'
  ]
];

export const freshHoldout: Situation[] = cases.map(([name, rephrase, invitation, topic, unrelated], i) => {
  const { language, profile, correction, recall } = nextHoldout[i]!;
  return {
    id: 'W' + String(i + 1).padStart(2, '0'),
    language,
    profile: { ...profile, name },
    correction,
    rephrase,
    invitation,
    topic,
    unrelated,
    recall
  };
});
