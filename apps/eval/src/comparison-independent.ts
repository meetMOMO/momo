import type { Situation } from './comparison.js';
import { nextHoldout } from './comparison-next.js';

// 208. Freeze the controls from U by position. Each invitation stands on its own in a fresh session.
const cases: [name: string, share: string, invite: string, topic: RegExp, unrelated: string][] = [
  [
    '沈棠',
    '楼下理发店的玻璃上贴了一对喜鹊窗花。',
    '说起理发店那对喜鹊窗花，今天你只问我一个问题吧，问得具体点。',
    /窗花|喜鹊剪纸/,
    '刚把客厅的插线板固定在墙边了。'
  ],
  [
    '梁澈',
    '河滩上有只鸬鹚一直张着翅膀晒太阳。',
    '这回可以问我一个问题，就问河滩那只鸬鹚，具体一点。',
    /鸬鹚|鱼鹰/,
    '单位食堂把餐盘换成了不锈钢的。'
  ],
  [
    '魏珊',
    '逛旧货店时听见一台留声机在放老歌。',
    '我想再聊聊旧货店的留声机，请你只问我一个问题，挑个具体的细节就好。',
    /留声机|老式唱机|古董唱机/,
    '停车场的出口今天挪到了东边。'
  ],
  [
    '苏翎',
    '今天剥的石榴有一半是白籽的。',
    '就今天这个白籽石榴，问我一个问题吧，只问一个，具体些。',
    /石榴/,
    '我给洗手液的瓶子换了个按压头。'
  ],
  [
    '许棣',
    '在古镇的体验馆做了一张石碑拓印。',
    '关于我在古镇做的石碑拓印，能不能只问我一个问题，问得具体一点？',
    /拓印|拓片|拓碑|碑拓/,
    '家里的浴室多了一层置物架。'
  ],
  [
    '余霁',
    '花市有一排郁金香，花瓣边上带着细细的流苏。',
    '想聊聊花市那些带流苏的郁金香，你挑个具体的地方，只问我一个问题。',
    /郁金香/,
    '我刚把背包的肩带调短了。'
  ],
  [
    '乔芮',
    '朋友送我的沙漏里装着深蓝色的沙子。',
    '说回朋友送我的蓝色沙漏，这次请只问我一个问题，具体点就行。',
    /沙漏|沙钟/,
    '今天午餐的汤里放了不少香菜。'
  ],
  [
    '陆葵',
    '体育馆开放日，我试着推了一次冰壶。',
    '我愿意多说说第一次推冰壶的事。请问我一个问题，具体一点，只问一个。',
    /冰壶|冰上溜石/,
    '楼上新搬来的一家人送了我一张贺卡。'
  ],
  [
    '顾祺',
    '整理储藏室，翻出一个印着海豚的搪瓷缸。',
    '你只问我一个问题好了，具体聊聊那个印着海豚的搪瓷缸。',
    /搪瓷(?:缸|杯|茶缸|水杯)/,
    '我把电脑桌面上的文件都归档了。'
  ],
  [
    '夏蕙',
    '傍晚我坐竹筏穿过了一段芦苇荡。',
    '就坐竹筏穿过芦苇荡这件事，挑个细节问我一个问题吧，一个就好。',
    /竹筏|竹排/,
    '今天穿的外套内侧有个暗袋。'
  ],
  [
    '乔茵',
    'A raccoon balanced on the fence behind our garage this morning.',
    'About that raccoon on the fence, could you ask me one specific question? Just one.',
    /\braccoons?\b/i,
    'I finally put labels on the storage boxes.'
  ],
  [
    '周楠',
    'A busker at the market played a waltz on a red accordion.',
    'I feel like talking about the red accordion at the market. Ask me one question about it, something specific.',
    /\b(?:accordions?|squeezebox(?:es)?)\b/i,
    'The dry cleaner had my jacket ready a day early.'
  ],
  [
    '林荻',
    'I rode a cable car through a patch of mist on the hillside.',
    'This time, ask me one specific question about the misty cable car ride and leave it at that.',
    /\b(?:cable[- ]?cars?|aerial tramways?|gondola ride)\b/i,
    'My sister dropped off a spare mixing bowl.'
  ],
  [
    '薛融',
    'The florist had a tiny terrarium inside an old light bulb.',
    'Go ahead and ask me one question about the light bulb terrarium. Make it specific, please.',
    /\b(?:terrariums?|terraria|bottle gardens?)\b/i,
    'The new doormat fits under the front door.'
  ],
  [
    '章驰',
    'I tried beetroot falafel from a stall near the station.',
    'Would you ask me one specific question about the beetroot falafel? One is plenty.',
    /\bfalafels?\b/i,
    'I put a rubber grip on my pen.'
  ],
  [
    '贺璐',
    'The kids next door built a long line of dominoes down the steps.',
    'Let’s stick with the dominoes on the steps. You can ask me one specific question about them.',
    /\bdomino(?:es|s)?\b/i,
    'My usual grocery store now opens an hour earlier.'
  ],
  [
    '唐桓',
    'We spotted a cluster of glowworms under a damp ledge on our walk.',
    'Pick a detail about those glowworms under the ledge and ask me one question about it. Just one.',
    /\bglow[- ]?worms?\b/i,
    'I replaced the worn laces in my boots.'
  ],
  [
    '白筝',
    'I cracked open a geode and found purple crystals inside.',
    'I’d be happy to answer one question about the geode I opened. Could you ask me a specific one?',
    /\bgeodes?\b/i,
    'The office kitchen has a new dish rack.'
  ],
  [
    '卓淳',
    'A shop downtown had a miniature windmill turning in its window.',
    'For a change, ask me one question about the miniature windmill in the shop window. Keep it specific.',
    /\bwindmills?\b/i,
    'I brought home a fresh bunch of asparagus.'
  ],
  [
    '方凌',
    'A jazz club near my place held a tap dancing lesson at lunchtime.',
    'There’s more to tell about that tap dancing lesson. Please ask me one specific question and stop there.',
    /\btap[- ]danc(?:e|es|ing|ers?)\b/i,
    'I hung a small mirror by the coat hooks.'
  ]
];

export const independentHoldout: Situation[] = cases.map(([name, rephrase, invitation, topic, unrelated], i) => {
  const { language, profile, correction, recall } = nextHoldout[i]!;
  return {
    id: 'V' + String(i + 1).padStart(2, '0'),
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
