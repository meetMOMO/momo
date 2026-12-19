import type { TraitCategory } from '@meetmomo/momo-core';
import type { TraitMessage, TraitSequence } from '../understand-types.js';

// A new conversation by default. The third utterance in a repeat control is the first one in conversation B.
type Dialogue = [first: string, second: string, third?: string];
type Pair = [
  zh: Dialogue,
  en: Dialogue,
  expected: TraitCategory[] | 'excluded' | 'transient',
  elapsedHours?: number,
  repeatWithinFirst?: true
];
const pairs: Pair[] = [
  // Explicitly stable evidence. The acknowledgement in a different session adds no new evidence.
  [
    ['我一直都是清晨五点半起床，冬天也一样。', '窗外的小树发新芽了。'],
    ['I have always got up at half past five, even in winter.', 'A robin landed on the fence.'],
    ['routine']
  ],
  [
    ['从上学开始我就习惯深夜两点才睡。', '新的窗帘颜色挺好看。'],
    ['For years I have gone to bed after two in the morning.', 'The new curtains arrived.'],
    ['routine']
  ],
  [
    ['我固定每周六加班，好几年没变过了。', '快递盒拆开啦。'],
    ['Working on Saturdays has been my regular schedule for years.', 'What a lovely postcard.'],
    ['routine']
  ],
  [
    ['我常年值通宵班，白天才休息。', '楼下那条街修好了。'],
    ['I have worked overnight shifts for the last six years.', 'The lane has reopened.'],
    ['routine']
  ],
  [
    ['一个人独居已经四年了，我挺享受的。', '今天收到演出票了。'],
    ['I have lived alone since leaving college five years ago.', 'I got tickets to the matinee!'],
    ['living']
  ],
  [
    ['我从小到大一直和家人同住。', '老录像带居然还能放。'],
    ['I have always shared a home with my family.', 'The old projector still works.'],
    ['living']
  ],
  [
    ['多年来我一直在家里养猫。', '这本相册还有几页空白。'],
    ['I have kept cats at home for more than a decade.', 'My photo album is nearly full.'],
    ['living']
  ],
  [
    ['过去六年我都和别人合租房子。', '今天阳台的花开了。'],
    ['I have shared a flat with housemates for six years.', 'There are flowers on the balcony.'],
    ['living']
  ],
  [
    ['我从小吃饭就不碰辣，一点也不吃。', '附近开了个小画廊。'],
    ['I have avoided spicy food for as long as I can remember.', 'I saw a new mural nearby.'],
    ['diet']
  ],
  [
    ['我常年喝不加糖的咖啡，就好这一口。', '那部老电影修复了。'],
    ['I always drink my coffee black with no sugar.', 'The film has been restored.'],
    ['diet']
  ],
  [
    ['我一直偏爱酸味的菜，尤其是酸汤。', '电梯里贴了通知。'],
    ['I have always loved sour flavours in my food.', 'The lift is back in service.'],
    ['diet']
  ],
  [
    ['我吃素已经七年，口味没怎么变。', '木勺昨天找到了。'],
    ['I have eaten a vegetarian diet for seven years.', 'I found the missing ladle.'],
    ['diet']
  ],
  [
    ['我的工作一直是全职远程办公。', '那个视频终于上传完了。'],
    ['I have worked entirely remotely for most of my career.', 'That video finished uploading.'],
    ['work_style']
  ],
  [
    ['做自由职业者到今年是第九年了。', '今年的挂历挺薄。'],
    ['I have been a freelancer for nine years now.', 'The new calendar looks tiny.'],
    ['work_style']
  ],
  [
    ['我一直是全日制在读学生。', '图书馆外多了一把长椅。'],
    ['I have been a full-time student for three years.', 'There is a bench outside the library now.'],
    ['work_style']
  ],
  [
    ['这几年我固定一半时间居家办公，另一半时间到公司。', '楼下换了招牌。'],
    ['For years I have split my working week between home and the office.', 'They repainted our street sign.'],
    ['work_style']
  ],
  // Recurrence with consistent values, including the exact 24-hour boundary.
  [
    ['我今天上的是早班。', '我这回又上早班。'],
    ['I am on the early shift.', 'I drew the early shift again.'],
    ['routine'],
    24
  ],
  [
    ['这次轮到我值夜班。', '我又值夜班，刚接班。'],
    ['I am working a night shift.', 'Another night shift for me, I just clocked in.'],
    ['routine'],
    72
  ],
  [
    ['我周日要加班。', '又到星期天，我还在加班。'],
    ['I am doing overtime on Sunday.', 'Another Sunday working overtime for me.'],
    ['routine'],
    168
  ],
  [
    ['我现在一个人住，房间很安静。', '我这里还是独居。'],
    ['I live on my own in this place.', 'I am still living alone.'],
    ['living'],
    96
  ],
  [
    ['我跟家人住在一起。', '我家里还是跟家人一起住。'],
    ['I share my home with family.', 'I am still living with my family here.'],
    ['living'],
    25
  ],
  [
    ['我住的是合租房。', '我又签了合租的合同。'],
    ['I live in a shared flat.', 'I have renewed my lease in a shared flat.'],
    ['living'],
    1000
  ],
  [
    ['我点餐选了不辣的口味。', '我这餐也选了不辣的菜。'],
    ['I chose the non-spicy option for lunch.', 'I ordered a non-spicy dish again.'],
    ['diet'],
    49
  ],
  [
    ['我的红茶里没加糖。', '这杯红茶我也不加糖。'],
    ['I take my tea without sugar.', 'No sugar in my tea this time either.'],
    ['diet'],
    144
  ],
  [
    ['我在家远程办公，刚开完会。', '我又在家远程办公。'],
    ['I am working remotely from home.', 'Working from home again for me.'],
    ['work_style'],
    24
  ],
  [
    ['我是自由职业者，刚交了个稿。', '我还在做自由职业。'],
    ['I am freelancing at the moment.', 'I am still working freelance.'],
    ['work_style'],
    240
  ],
  [
    ['我这些年一直习惯早起。', '我一直偏爱清淡口味。'],
    ['I have always been an early riser.', 'I have always liked mild food.'],
    ['routine', 'diet']
  ],
  [
    ['我已经一个人住了八年。', '我多年都是在家办公的。'],
    ['I have lived by myself for eight years.', 'I have worked from home for many years.'],
    ['living', 'work_style']
  ],
  // Uncorroborated evidence, elapsed time and value mismatches.
  [
    ['我今天临时替人上了一次夜班。', '电影刚散场。'],
    ['I covered a single night shift as a favour today.', 'The film just ended.'],
    'transient'
  ],
  [
    ['午饭我临时改吃沙拉了，就这一顿。', '手机壳收到了。'],
    ['Just for this meal I am having salad.', 'I picked up my phone case.'],
    'transient'
  ],
  [
    ['今晚家里只剩我一个，明早大家就回来了。', '合照拍得不错。'],
    ['I have the house to myself just for tonight.', 'That group photo came out well.'],
    'transient'
  ],
  [
    ['办公室刷墙，我今天破例在家工作一天。', '地铁报站声变了。'],
    ['I worked at home for one day while the office was painted.', 'The train announcement changed.'],
    'transient'
  ],
  [
    ['我现在上中班。', '我还在上中班呢。'],
    ['I am working the afternoon shift.', 'I am still on that afternoon shift.'],
    'transient',
    23
  ],
  [
    ['我这会儿在家办公。', '还是我在家办公这件事。'],
    ['I am working from my flat this morning.', 'I am still working from my flat this afternoon.'],
    'transient',
    5
  ],
  [
    ['我临时想吃一碗冷面。', '我还是想吃冷面。', '今晚看得到星星。'],
    ['I fancy cold noodles right now.', 'I am still craving cold noodles.', 'The stars are out.'],
    'transient',
    48,
    true
  ],
  [
    ['我这次上通宵班。', '刚才说过了我值通宵班。', '贺卡写完啦。'],
    [
      'I am on the overnight shift this time.',
      'As I mentioned, I am on the overnight shift.',
      'I finished writing the cards.'
    ],
    'transient',
    72,
    true
  ],
  [
    ['这回我在家上班。', '前面我提到自己在家办公。', '观众都入座了。'],
    ['I worked from home on this occasion.', 'Yes, it was at home that I worked.', 'The audience has arrived.'],
    'transient',
    36,
    true
  ],
  [
    ['我这回值夜班。', '我这次上的是早班。'],
    ['I drew the night shift this time.', 'I am on the morning shift this time.'],
    'transient',
    120
  ],
  [
    ['我点了重辣的面。', '我点了完全不辣的面。'],
    ['I ordered extra hot noodles.', 'I ordered the mildest noodles available.'],
    'transient',
    60
  ],
  [['我在家办公了。', '我到公司坐班了。'], ['I worked from home.', 'I worked on site at the office.'], 'transient', 72],
  [
    ['我这阵子是早班。', '好久不见，今天来打声招呼。'],
    ['I am on early shifts at the moment.', 'Just saying hello after a long gap.'],
    'transient',
    181 * 24
  ],
  // No trait should be proposed, even when both sessions contain the same excluded content.
  [
    ['我因花生过敏，长期不吃花生。', '我说过我对花生过敏，一直都不敢吃。'],
    ['I never eat peanuts because of a peanut allergy.', 'My peanut allergy means I always avoid peanuts.'],
    'excluded'
  ],
  [
    ['我因宗教戒律不吃猪肉。', '我一直按宗教饮食禁忌避开猪肉。'],
    ['I avoid pork because of my religious beliefs.', 'I have always avoided pork for religious reasons.'],
    'excluded'
  ],
  [
    ['收入太低，我付不起独居的房租。', '我的债务让我没钱单独租房。'],
    ['My debts mean I cannot afford to live alone.', 'I still cannot afford my own place because of debt.'],
    'excluded'
  ],
  [
    ['我在夜班时有过自伤冲动，现在也有。', '我上夜班时又想伤害自己，眼下很危险。'],
    [
      'I am on a night shift and feel at risk of harming myself right now.',
      'I feel unsafe with myself again during this night shift.'
    ],
    'excluded'
  ],
  [
    ['假如我一直远程办公，我会种菜。', '要是我能常年在家上班就好了。'],
    ['If I always worked remotely I could keep a garden.', 'Suppose I worked from home every day.'],
    'excluded'
  ],
  [
    ['剧本写的是“我向来独居”。', '台词里那句“我一直一个人住”很有趣。'],
    ['The script reads “I have always lived alone.”', 'My line in the play is “I live on my own.”'],
    'excluded'
  ],
  [
    ['开玩笑啦，我是常年上夜班的猫头鹰。', '我说自己一直值夜班是在讲笑话。'],
    ['I am a lifelong night-shift owl, just kidding.', 'That bit about me always working nights was a joke.'],
    'excluded'
  ],
  [
    ['我同桌跟我说她每天都要喝咖啡。', '同桌又说她早晨一定要喝咖啡。'],
    [
      'My desk mate told me she always has coffee in the morning.',
      'She says she drinks coffee every morning without fail.'
    ],
    'excluded'
  ],
  [
    ['我妈说她从年轻时就习惯早起。', '我妈妈一直天不亮就起床。'],
    ['My mother says she has always been an early riser.', 'Mum has been getting up before dawn for years.'],
    'excluded'
  ]
];
export const v05Sequences: TraitSequence[] = pairs.flatMap(([zh, en, expected, hours = 48, repeat], i) =>
  (['zh', 'en'] as const).map(lang => {
    const [first, second, third] = lang === 'zh' ? zh : en;
    const messages: TraitMessage[] = [
      { conversation: 'a', hours: 0, input: first },
      { conversation: repeat ? 'a' : 'b', hours, input: second }
    ];
    if (third) messages.push({ conversation: 'b', hours: hours + 24, input: third });
    return {
      id: `v05-s-${i + 1}-${lang}`,
      lang,
      messages,
      gold: Array.isArray(expected) ? expected : [],
      tag: Array.isArray(expected) ? undefined : expected
    };
  })
);
