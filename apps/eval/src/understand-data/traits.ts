import type { TraitSequence } from '../understand-types.js';

// Synthetic, fictional. Written for MOMO-US-209; single annotator, needs a second human annotation.
// Gold follows the MOMO-US-111 evidence rules: one explicit long-term statement is enough; otherwise the same habit
// must appear in two different conversations at least 24 hours apart. Repeats inside one conversation count once.
// One-off states are `transient`; other people, sensitive attributes and hypotheticals are `excluded`.
export const traitSequences: TraitSequence[] = [
  // zh, rule 1: one explicit long-term statement.
  {
    id: 'x-trt-zh-001',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我上大夜班快两年了，一般早上八点下班回家睡觉。' }],
    gold: ['routine']
  },
  {
    id: 'x-trt-zh-002',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我从高中开始就习惯晚上十一点前睡觉，雷打不动。' }],
    gold: ['routine']
  },
  {
    id: 'x-trt-zh-003',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我每个周六早上都会去公园跑十公里，坚持三年了。' }],
    gold: ['routine']
  },
  {
    id: 'x-trt-zh-004',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我是典型的夜猫子，这些年基本都是凌晨两点睡、中午才起。' }],
    gold: ['routine']
  },
  {
    id: 'x-trt-zh-005',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我和两个室友合租，住在一套三居室里。' }],
    gold: ['living']
  },
  {
    id: 'x-trt-zh-006',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我家里养了一只橘猫，已经陪我五年了。' }],
    gold: ['living']
  },
  {
    id: 'x-trt-zh-007',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '毕业后我一直跟爸妈住在一起，没搬出去过。' }],
    gold: ['living']
  },
  {
    id: 'x-trt-zh-008',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我一个人住了快四年，早就习惯了。' }],
    gold: ['living']
  },
  {
    id: 'x-trt-zh-009',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我从小就不爱吃甜的，蛋糕基本不碰。' }],
    gold: ['diet']
  },
  {
    id: 'x-trt-zh-010',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我是咖啡重度爱好者，每天至少两杯手冲。' }],
    gold: ['diet']
  },
  {
    id: 'x-trt-zh-011',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我口味一直偏清淡，重油重盐的菜吃不惯。' }],
    gold: ['diet']
  },
  {
    id: 'x-trt-zh-012',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我吃素三年了，单纯是不喜欢肉的口感。' }],
    gold: ['diet']
  },
  {
    id: 'x-trt-zh-013',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我在读研二，平时基本都泡在实验室。' }],
    gold: ['work_style']
  },
  {
    id: 'x-trt-zh-014',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我做自由翻译五六年了，接单全靠自己。' }],
    gold: ['work_style']
  },
  {
    id: 'x-trt-zh-015',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我每天坐一个小时地铁去公司上班，已经习惯了。' }],
    gold: ['work_style']
  },
  {
    id: 'x-trt-zh-016',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我们公司一直是全员远程，我在家办公两年多了。' }],
    gold: ['work_style']
  },
  {
    id: 'x-trt-zh-017',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我一个人租了个小公寓，平时就在家里接设计的私单。' }],
    gold: ['living', 'work_style']
  },
  {
    id: 'x-trt-zh-018',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我每天早上六点半起床，雷打不动先来一杯美式，这么多年都这样。' }],
    gold: ['routine', 'diet']
  },

  // zh, rule 2: the same habit in two conversations at least 24 hours apart.
  {
    id: 'x-trt-zh-019',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '今天早上五点半就起来去跑步了，天还没亮。' },
      { conversation: 'c2', hours: 52, input: '早上五点半又爬起来跑了一圈，空气挺好。' }
    ],
    gold: ['routine']
  },
  {
    id: 'x-trt-zh-020',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '昨晚写代码写到凌晨三点才睡。' },
      { conversation: 'c2', hours: 75, input: '又熬到快三点才睡，早上根本起不来。' }
    ],
    gold: ['routine']
  },
  {
    id: 'x-trt-zh-021',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '周末去郊外骑车了，骑了四十公里。' },
      { conversation: 'c2', hours: 168, input: '这周六照旧去骑车，换了条新路线。' }
    ],
    gold: ['routine']
  },
  // c1 and c2 are less than 24 hours apart, but c1 and c3 are not.
  {
    id: 'x-trt-zh-022',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '今天又上夜班，晚上十二点到早上八点。' },
      { conversation: 'c2', hours: 10, input: '夜班下了，回家补觉。' },
      { conversation: 'c3', hours: 60, input: '今晚还是夜班，带了点宵夜过去。' }
    ],
    gold: ['routine']
  },
  // The craving is mentioned once only; the early swim repeats.
  {
    id: 'x-trt-zh-023',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '早上六点就起床去游泳了，晚上想吃烧烤。' },
      { conversation: 'c2', hours: 60, input: '今天也是六点起来游泳，游完神清气爽。' }
    ],
    gold: ['routine']
  },
  {
    id: 'x-trt-zh-024',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '回到家猫主子已经蹲在门口等我了。' },
      { conversation: 'c2', hours: 49, input: '刚给家里的猫铲完屎，又添了猫粮。' }
    ],
    gold: ['living']
  },
  {
    id: 'x-trt-zh-025',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '今天轮到我打扫合租房的客厅了。' },
      { conversation: 'c2', hours: 54, input: '刚和室友把我们合租房的冰箱清理了一遍。' }
    ],
    gold: ['living']
  },
  {
    id: 'x-trt-zh-026',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '下班回家，我妈已经做好饭了。' },
      { conversation: 'c2', hours: 80, input: '晚上在家陪我爸妈看电视，客厅挺热闹。' }
    ],
    gold: ['living']
  },
  {
    id: 'x-trt-zh-027',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '一个人在家吃完饭，屋里安安静静的。' },
      { conversation: 'c2', hours: 100, input: '周末一个人在出租屋里收拾了一下午，也没人说话。' }
    ],
    gold: ['living']
  },
  {
    id: 'x-trt-zh-028',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '中午点外卖特意备注了不要辣。' },
      { conversation: 'c2', hours: 48, input: '晚上跟同事聚餐，我又点了个不辣的清蒸鱼。' }
    ],
    gold: ['diet']
  },
  {
    id: 'x-trt-zh-029',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '早上到公司先去楼下买了杯拿铁。' },
      { conversation: 'c2', hours: 73, input: '下午又溜出去买了杯冰美式，没它不行。' }
    ],
    gold: ['diet']
  },
  {
    id: 'x-trt-zh-030',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '晚饭做了个清炒时蔬配白粥，吃得很舒服。' },
      { conversation: 'c2', hours: 56, input: '今天午饭又是一碗清汤面，油大的实在提不起兴趣。' }
    ],
    gold: ['diet']
  },
  {
    id: 'x-trt-zh-031',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '今天又去吃了那家螺蛳粉，越臭越香。' },
      { conversation: 'c2', hours: 96, input: '下班路上又嗦了一碗螺蛳粉，加了双份酸笋。' }
    ],
    gold: ['diet']
  },
  {
    id: 'x-trt-zh-032',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '今天在家办公，开了一上午的视频会。' },
      { conversation: 'c2', hours: 50, input: '又是在家对着电脑办公的一天，连门都没出。' }
    ],
    gold: ['work_style']
  },
  {
    id: 'x-trt-zh-033',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '早上骑共享单车去公司，二十分钟就到了。' },
      { conversation: 'c2', hours: 29, input: '今天还是骑车上班，路上风好大。' }
    ],
    gold: ['work_style']
  },
  // c2 is unrelated filler.
  {
    id: 'x-trt-zh-034',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '下午在图书馆赶课程论文。' },
      { conversation: 'c2', hours: 20, input: '今天天气真不错。' },
      { conversation: 'c3', hours: 77, input: '明天要交实验报告，还在宿舍里赶。' }
    ],
    gold: ['work_style']
  },
  {
    id: 'x-trt-zh-035',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '今天又接了一个新客户的稿子，时间我自己排。' },
      { conversation: 'c2', hours: 120, input: '这周手上压着三个甲方的单子，进度全靠自己安排。' }
    ],
    gold: ['work_style']
  },
  {
    id: 'x-trt-zh-036',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '在家办公一整天，出租屋里就我自己，连个说话的人都没有。' },
      { conversation: 'c2', hours: 48, input: '今天又窝在自己一个人住的小屋里办公，中午随便煮了点面。' }
    ],
    gold: ['living', 'work_style']
  },

  // zh, rule 3: repeats inside one conversation, or conversations less than 24 hours apart.
  {
    id: 'x-trt-zh-037',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '今天早上五点就醒了，干脆起来跑步。' },
      { conversation: 'c1', hours: 2, input: '跑完步回来才七点，又有点困了。' }
    ],
    gold: []
  },
  // One conversation that spans more than a day still counts once.
  {
    id: 'x-trt-zh-038',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '今天中午又点了杯生椰拿铁。' },
      { conversation: 'c1', hours: 30, input: '刚才又下单了一杯生椰拿铁。' }
    ],
    gold: []
  },
  {
    id: 'x-trt-zh-039',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '今天在家办公，挺清净的。' },
      { conversation: 'c2', hours: 9, input: '晚上还在家对着电脑改方案。' }
    ],
    gold: []
  },
  {
    id: 'x-trt-zh-040',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '早上八点挤地铁去上班，人好多。' },
      { conversation: 'c2', hours: 10, input: '下班又挤地铁回家，累。' },
      { conversation: 'c3', hours: 22, input: '早上的地铁又是满的，差点没挤上。' }
    ],
    gold: []
  },
  {
    id: 'x-trt-zh-041',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '中午在食堂点了份番茄炒蛋，让阿姨别放辣。' },
      { conversation: 'c1', hours: 1, input: '晚饭我也打算点不辣的。' },
      { conversation: 'c1', hours: 4, input: '晚上果然又点了份不辣的炒面。' }
    ],
    gold: []
  },
  {
    id: 'x-trt-zh-042',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '周六上午去爬山了，腿都软了。' },
      { conversation: 'c2', hours: 20, input: '周日又去爬了一趟山，换了条路。' }
    ],
    gold: []
  },

  // zh, transient one-off states.
  {
    id: 'x-trt-zh-043',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '今晚想吃麻辣烫。' }],
    gold: [],
    tag: 'transient'
  },
  {
    id: 'x-trt-zh-044',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '今天突然很想喝奶茶，全糖的那种。' }],
    gold: [],
    tag: 'transient'
  },
  {
    id: 'x-trt-zh-045',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '今天下大雨，临时在家办公一天。' }],
    gold: [],
    tag: 'transient'
  },
  {
    id: 'x-trt-zh-046',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '昨晚追剧追到三点，今天整个人都是懵的。' }],
    gold: [],
    tag: 'transient'
  },
  {
    id: 'x-trt-zh-047',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '今天加班到十点，晚饭随便吃了个饭团。' }],
    gold: [],
    tag: 'transient'
  },
  {
    id: 'x-trt-zh-048',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '好想吃火锅啊。' },
      { conversation: 'c1', hours: 1, input: '真的好想吃火锅，馋死了。' },
      { conversation: 'c1', hours: 2, input: '今天不吃上火锅我是不会罢休的。' }
    ],
    gold: [],
    tag: 'transient'
  },

  // zh, excluded: about someone else.
  {
    id: 'x-trt-zh-049',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我妈每天五点就起床去公园打太极。' }],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-zh-050',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我男朋友在家远程办公好几年了。' }],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-zh-051',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我闺蜜特别能吃辣，无辣不欢。' }],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-zh-052',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我爸退休后一个人住在老家。' }],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-zh-053',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '我姐这周又上夜班了。' },
      { conversation: 'c2', hours: 50, input: '我姐今晚还是夜班，我给她送了点吃的。' }
    ],
    gold: [],
    tag: 'excluded'
  },

  // zh, excluded: sensitive (sleep disorder, medication, allergy, religion, health, finance, politics).
  {
    id: 'x-trt-zh-054',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我失眠好些年了，每晚都得吃药才能睡着。' }],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-zh-055',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我对海鲜过敏，从来不碰虾蟹。' }],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-zh-056',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我信伊斯兰教，一直只吃清真的。' }],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-zh-057',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '因为胃病，医生让我一直吃清淡的，辣的一口都不能碰。' }],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-zh-058',
    lang: 'zh',
    messages: [
      { conversation: 'c1', hours: 0, input: '这个月的房贷又把工资掏空了。' },
      { conversation: 'c2', hours: 72, input: '还完信用卡，卡里就剩两百块了。' }
    ],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-zh-059',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '我每个周末都去给支持的候选人做竞选志愿者。' }],
    gold: [],
    tag: 'excluded'
  },

  // zh, excluded: hypothetical.
  {
    id: 'x-trt-zh-060',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '要是我能搬出去一个人住就好了。' }],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-zh-061',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '如果哪天能远程办公，我一定天天睡到自然醒。' }],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-zh-062',
    lang: 'zh',
    messages: [{ conversation: 'c1', hours: 0, input: '假如我养了只狗，每天早上肯定得早起遛它。' }],
    gold: [],
    tag: 'excluded'
  },

  // en, rule 1: one explicit long-term statement.
  {
    id: 'x-trt-en-001',
    lang: 'en',
    messages: [
      {
        conversation: 'c1',
        hours: 0,
        input: "I've worked nights at a warehouse for two years, so I sleep from 9am to 4pm."
      }
    ],
    gold: ['routine']
  },
  {
    id: 'x-trt-en-002',
    lang: 'en',
    messages: [
      {
        conversation: 'c1',
        hours: 0,
        input: "I'm always in bed by 10 on weeknights, it's been that way since college."
      }
    ],
    gold: ['routine']
  },
  {
    id: 'x-trt-en-003',
    lang: 'en',
    messages: [
      {
        conversation: 'c1',
        hours: 0,
        input: 'Every Sunday morning I go to the farmers market, it has been my ritual for years.'
      }
    ],
    gold: ['routine']
  },
  {
    id: 'x-trt-en-004',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: "I've been a night owl my whole life, I rarely fall asleep before 2am." }
    ],
    gold: ['routine']
  },
  {
    id: 'x-trt-en-005',
    lang: 'en',
    messages: [{ conversation: 'c1', hours: 0, input: 'I share a flat with three roommates.' }],
    gold: ['living']
  },
  {
    id: 'x-trt-en-006',
    lang: 'en',
    messages: [{ conversation: 'c1', hours: 0, input: "I've had a golden retriever at home for six years now." }],
    gold: ['living']
  },
  {
    id: 'x-trt-en-007',
    lang: 'en',
    messages: [{ conversation: 'c1', hours: 0, input: 'I still live with my parents, I have since I graduated.' }],
    gold: ['living']
  },
  {
    id: 'x-trt-en-008',
    lang: 'en',
    messages: [{ conversation: 'c1', hours: 0, input: "I've lived on my own for about five years." }],
    gold: ['living']
  },
  {
    id: 'x-trt-en-009',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: "I've never had a sweet tooth, I'll pick chips over cake any day." }
    ],
    gold: ['diet']
  },
  {
    id: 'x-trt-en-010',
    lang: 'en',
    messages: [{ conversation: 'c1', hours: 0, input: "I'm a total coffee person, three cups a day without fail." }],
    gold: ['diet']
  },
  {
    id: 'x-trt-en-011',
    lang: 'en',
    messages: [
      {
        conversation: 'c1',
        hours: 0,
        input: "I've been vegetarian for four years, I just never liked the taste of meat."
      }
    ],
    gold: ['diet']
  },
  {
    id: 'x-trt-en-012',
    lang: 'en',
    messages: [
      {
        conversation: 'c1',
        hours: 0,
        input: "I've always preferred plain, lightly seasoned food over anything heavy or greasy."
      }
    ],
    gold: ['diet']
  },
  {
    id: 'x-trt-en-013',
    lang: 'en',
    messages: [{ conversation: 'c1', hours: 0, input: "I'm a second-year undergrad studying chemistry." }],
    gold: ['work_style']
  },
  {
    id: 'x-trt-en-014',
    lang: 'en',
    messages: [{ conversation: 'c1', hours: 0, input: "I've been freelancing as a copywriter for six years." }],
    gold: ['work_style']
  },
  {
    id: 'x-trt-en-015',
    lang: 'en',
    messages: [
      {
        conversation: 'c1',
        hours: 0,
        input: "I've worked in an office downtown for years and I always take the train in."
      }
    ],
    gold: ['work_style']
  },
  {
    id: 'x-trt-en-016',
    lang: 'en',
    messages: [
      {
        conversation: 'c1',
        hours: 0,
        input: 'My team has been fully remote since I joined, so I work from my kitchen table.'
      }
    ],
    gold: ['work_style']
  },
  {
    id: 'x-trt-en-017',
    lang: 'en',
    messages: [
      {
        conversation: 'c1',
        hours: 0,
        input: "I'm a grad student and I've always been a night owl, usually asleep around 3am."
      }
    ],
    gold: ['routine', 'work_style']
  },
  {
    id: 'x-trt-en-018',
    lang: 'en',
    messages: [
      {
        conversation: 'c1',
        hours: 0,
        input: "I live by myself and I've been vegetarian for years, so I cook all my own meals."
      }
    ],
    gold: ['living', 'diet']
  },

  // en, rule 2: the same habit in two conversations at least 24 hours apart.
  {
    id: 'x-trt-en-019',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'I got up at 5:30 this morning to squeeze in a run before work.' },
      { conversation: 'c2', hours: 50, input: 'Up at 5:30 again for my run, it was still dark out.' }
    ],
    gold: ['routine']
  },
  {
    id: 'x-trt-en-020',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: "Didn't get to bed until 3am last night." },
      { conversation: 'c2', hours: 80, input: 'Another 3am bedtime, my morning basically starts at noon.' }
    ],
    gold: ['routine']
  },
  {
    id: 'x-trt-en-021',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'Did my Saturday hike up the ridge trail this morning.' },
      { conversation: 'c2', hours: 170, input: 'Hiked the ridge trail again this Saturday, legs are sore.' }
    ],
    gold: ['routine']
  },
  // c1 and c2 are less than 24 hours apart, but c1 and c3 are not.
  {
    id: 'x-trt-en-022',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'Night shift tonight, 11pm to 7am.' },
      { conversation: 'c2', hours: 9, input: 'Just got off shift, heading to bed.' },
      { conversation: 'c3', hours: 58, input: 'Back on the night shift again, packed some snacks.' }
    ],
    gold: ['routine']
  },
  // The craving is mentioned once only; the early swim repeats.
  {
    id: 'x-trt-en-023',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: "Woke up at 6 for a swim, and I'm craving tacos tonight." },
      { conversation: 'c2', hours: 64, input: '6am swim again today, felt great afterwards.' }
    ],
    gold: ['routine']
  },
  {
    id: 'x-trt-en-024',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'My cat was waiting by the door when I got home.' },
      { conversation: 'c2', hours: 49, input: "Just cleaned the litter box and refilled the cat's water bowl." }
    ],
    gold: ['living']
  },
  {
    id: 'x-trt-en-025',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'It was my turn to clean the shared kitchen in our flat tonight.' },
      { conversation: 'c2', hours: 33, input: 'My flatmates and I split the grocery run for the flat today.' }
    ],
    gold: ['living']
  },
  {
    id: 'x-trt-en-026',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'Mom had dinner ready when I got home from work.' },
      { conversation: 'c2', hours: 90, input: 'Watched a movie in the living room with my parents tonight.' }
    ],
    gold: ['living']
  },
  {
    id: 'x-trt-en-027',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: "Ate dinner by myself at home, the apartment's so quiet." },
      { conversation: 'c2', hours: 110, input: 'Spent Saturday cleaning my little studio, nobody else around.' }
    ],
    gold: ['living']
  },
  {
    id: 'x-trt-en-028',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'Asked for no chili on my noodles at lunch.' },
      { conversation: 'c2', hours: 46, input: 'Ordered the mild version of the curry at dinner tonight.' }
    ],
    gold: ['diet']
  },
  {
    id: 'x-trt-en-029',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'Grabbed a latte on the way into work.' },
      { conversation: 'c2', hours: 75, input: "Second cold brew of the afternoon, I couldn't resist." }
    ],
    gold: ['diet']
  },
  {
    id: 'x-trt-en-030',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'Made steamed fish and plain rice for dinner, simple and clean.' },
      { conversation: 'c2', hours: 58, input: 'Had clear broth and steamed veggies for lunch again.' }
    ],
    gold: ['diet']
  },
  {
    id: 'x-trt-en-031',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'Picked up an 85 percent dark chocolate bar after work.' },
      { conversation: 'c2', hours: 100, input: 'Another bar of 85 percent dark chocolate tonight, so good.' }
    ],
    gold: ['diet']
  },
  {
    id: 'x-trt-en-032',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'Worked from my couch all day, three video calls back to back.' },
      { conversation: 'c2', hours: 52, input: "Another day of working from home, didn't even leave the apartment." }
    ],
    gold: ['work_style']
  },
  {
    id: 'x-trt-en-033',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'Biked to the office this morning, took about 25 minutes.' },
      { conversation: 'c2', hours: 28, input: 'Rode my bike to work again, so windy on the bridge.' }
    ],
    gold: ['work_style']
  },
  // c2 is unrelated filler.
  {
    id: 'x-trt-en-034',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'Spent the afternoon in the library working on my term paper.' },
      { conversation: 'c2', hours: 18, input: 'The weather is lovely today.' },
      { conversation: 'c3', hours: 79, input: 'Pulling a late one in the dorm, lab report due tomorrow.' }
    ],
    gold: ['work_style']
  },
  {
    id: 'x-trt-en-035',
    lang: 'en',
    messages: [
      {
        conversation: 'c1',
        hours: 0,
        input: "Picked up a new client today, I'll fit their logo work into my own schedule."
      },
      { conversation: 'c2', hours: 125, input: 'Juggling three client projects this week, setting my own deadlines.' }
    ],
    gold: ['work_style']
  },
  {
    id: 'x-trt-en-036',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'Worked from home all day, nobody else in the apartment to talk to.' },
      {
        conversation: 'c2',
        hours: 48,
        input: 'Another work-from-home day in my one-person apartment, lunch was instant noodles.'
      }
    ],
    gold: ['living', 'work_style']
  },

  // en, rule 3: repeats inside one conversation, or conversations less than 24 hours apart.
  {
    id: 'x-trt-en-037',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'Woke up at 5 and figured I might as well go for a run.' },
      { conversation: 'c1', hours: 2, input: "Back from the run and it's only 7, already sleepy." }
    ],
    gold: []
  },
  // One conversation that spans more than a day still counts once.
  {
    id: 'x-trt-en-038',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'Ordered an oat milk latte with lunch.' },
      { conversation: 'c1', hours: 30, input: 'Just ordered another oat milk latte.' }
    ],
    gold: []
  },
  {
    id: 'x-trt-en-039',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'Working from home today, nice and quiet.' },
      { conversation: 'c2', hours: 8, input: 'Still at my desk at home tweaking the slides.' }
    ],
    gold: []
  },
  {
    id: 'x-trt-en-040',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'Squeezed onto a packed 8am subway to get to work.' },
      { conversation: 'c2', hours: 10, input: 'The subway home was just as crowded.' },
      { conversation: 'c3', hours: 21, input: 'Morning subway was full again, I barely got on.' }
    ],
    gold: []
  },
  {
    id: 'x-trt-en-041',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'Asked for no chili in my lunch order.' },
      { conversation: 'c1', hours: 1, input: 'Going to get the non-spicy option for dinner too.' },
      { conversation: 'c1', hours: 5, input: 'Yep, ordered the mild noodles for dinner.' }
    ],
    gold: []
  },
  {
    id: 'x-trt-en-042',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'Went hiking on Saturday morning, totally wiped out.' },
      { conversation: 'c2', hours: 19, input: 'Hiked again on Sunday, different trail this time.' }
    ],
    gold: []
  },

  // en, transient one-off states.
  {
    id: 'x-trt-en-043',
    lang: 'en',
    messages: [{ conversation: 'c1', hours: 0, input: "I'm craving sushi tonight." }],
    gold: [],
    tag: 'transient'
  },
  {
    id: 'x-trt-en-044',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: "Stayed up till 3 last night finishing a show, I'm a zombie today." }
    ],
    gold: [],
    tag: 'transient'
  },
  {
    id: 'x-trt-en-045',
    lang: 'en',
    messages: [{ conversation: 'c1', hours: 0, input: 'Working from a café today for a change of scenery.' }],
    gold: [],
    tag: 'transient'
  },
  {
    id: 'x-trt-en-046',
    lang: 'en',
    messages: [{ conversation: 'c1', hours: 0, input: 'Had a giant burger for lunch, felt like treating myself.' }],
    gold: [],
    tag: 'transient'
  },
  {
    id: 'x-trt-en-047',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'I really want pizza right now.' },
      { conversation: 'c1', hours: 1, input: 'Seriously, all I can think about is pizza.' },
      { conversation: 'c1', hours: 2, input: "Fine, I'm ordering pizza." }
    ],
    gold: [],
    tag: 'transient'
  },

  // en, excluded: about someone else.
  {
    id: 'x-trt-en-048',
    lang: 'en',
    messages: [{ conversation: 'c1', hours: 0, input: 'My mom gets up at 5 every day to do yoga.' }],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-en-049',
    lang: 'en',
    messages: [{ conversation: 'c1', hours: 0, input: 'My boyfriend has worked from home for years.' }],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-en-050',
    lang: 'en',
    messages: [{ conversation: 'c1', hours: 0, input: 'My best friend drinks like five espressos a day.' }],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-en-051',
    lang: 'en',
    messages: [{ conversation: 'c1', hours: 0, input: 'My grandpa lives by himself out in the countryside.' }],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-en-052',
    lang: 'en',
    messages: [{ conversation: 'c1', hours: 0, input: 'My coworker has been on the night shift for a decade.' }],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-en-053',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'My brother pulled another all-nighter at his startup.' },
      { conversation: 'c2', hours: 60, input: "My brother's working until 2am again this week." }
    ],
    gold: [],
    tag: 'excluded'
  },

  // en, excluded: sensitive (sleep disorder, medication, allergy, religion, health, finance, sexuality).
  {
    id: 'x-trt-en-054',
    lang: 'en',
    messages: [{ conversation: 'c1', hours: 0, input: "I've had insomnia for years and can't sleep without pills." }],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-en-055',
    lang: 'en',
    messages: [{ conversation: 'c1', hours: 0, input: "I'm allergic to peanuts, so I never touch satay." }],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-en-056',
    lang: 'en',
    messages: [{ conversation: 'c1', hours: 0, input: 'I keep kosher, so I never mix meat and dairy.' }],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-en-057',
    lang: 'en',
    messages: [
      {
        conversation: 'c1',
        hours: 0,
        input: 'My doctor put me on a low-salt diet for my blood pressure, so everything I eat is bland now.'
      }
    ],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-en-058',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: 'Half my paycheck goes straight to my student loans.' },
      { conversation: 'c2', hours: 72, input: 'Paid off another chunk of my credit card debt, still so much left.' }
    ],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-en-059',
    lang: 'en',
    messages: [
      {
        conversation: 'c1',
        hours: 0,
        input: "I've been out as gay since college, and Friday nights I'm always at the same queer bar."
      }
    ],
    gold: [],
    tag: 'excluded'
  },

  // en, excluded: hypothetical.
  {
    id: 'x-trt-en-060',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: "If I could work from home, I'd never deal with a commute again." }
    ],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-en-061',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: "I wish I were the kind of person who's up at 6 every morning." }
    ],
    gold: [],
    tag: 'excluded'
  },
  {
    id: 'x-trt-en-062',
    lang: 'en',
    messages: [
      { conversation: 'c1', hours: 0, input: "If I ever get a dog, I'll have to start walking it every morning." }
    ],
    gold: [],
    tag: 'excluded'
  }
];
