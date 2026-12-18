import type { ExtractionCase } from '../understand-types.js';

// Synthetic, fictional. Written for MOMO-US-209; single annotator, needs a second human annotation.
// Gold: only people (and pets) whose relation to the user is stated with a relation word in the message itself.
// `end` and `alias` name the known person's name (null when the known person has none). A message that contains
// sensitive information, a denial, a hypothetical, reported speech, a joke or a second-hand person is `excluded` as a
// whole. Untagged cases with no gold mention someone without any stated relation to the user.
export const peopleData: ExtractionCase[] = [
  // Chinese positives: a direct relation stated by the user.
  {
    id: 'x-ppl-zh-001',
    lang: 'zh',
    input: '我表姐周敏下周来上海出差。',
    people: [{ action: 'new', relation: 'relative', name: '周敏' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-002',
    lang: 'zh',
    input: '我爸最近迷上了钓鱼，周末天天往水库跑。',
    people: [{ action: 'new', relation: 'father', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-zh-003',
    lang: 'zh',
    input: '我爸爸给我寄了一箱家乡的橘子。',
    people: [{ action: 'new', relation: 'father', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-zh-004',
    lang: 'zh',
    input: '我爸妈下个月来北京玩几天。',
    people: [
      { action: 'new', relation: 'father', name: null },
      { action: 'new', relation: 'mother', name: null }
    ],
    traits: []
  },
  {
    id: 'x-ppl-zh-005',
    lang: 'zh',
    input: '我妈学会了用视频通话，每天晚上都要跟我聊几句。',
    people: [{ action: 'new', relation: 'mother', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-zh-006',
    lang: 'zh',
    input: '我母亲退休以后开始学画画了。',
    people: [{ action: 'new', relation: 'mother', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-zh-007',
    lang: 'zh',
    input: '我老婆小雨今天升职了，晚上我们出去庆祝。',
    people: [{ action: 'new', relation: 'partner', name: '小雨' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-008',
    lang: 'zh',
    input: '我女朋友这周末要带我去爬山。',
    people: [{ action: 'new', relation: 'partner', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-zh-009',
    lang: 'zh',
    input: '我和我对象在一起三年了，下个月去旅行。',
    people: [{ action: 'new', relation: 'partner', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-zh-010',
    lang: 'zh',
    input: '我老公和我儿子今天一起给我做了早饭。',
    people: [
      { action: 'new', relation: 'partner', name: null },
      { action: 'new', relation: 'child', name: null }
    ],
    traits: []
  },
  {
    id: 'x-ppl-zh-011',
    lang: 'zh',
    input: '我儿子乐乐今天第一次自己骑车上学。',
    people: [{ action: 'new', relation: 'child', name: '乐乐' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-012',
    lang: 'zh',
    input: '我家宝宝开始会叫爸爸了。',
    people: [{ action: 'new', relation: 'child', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-zh-013',
    lang: 'zh',
    input: '我女儿朵朵今天在幼儿园得了一朵小红花。',
    people: [{ action: 'new', relation: 'child', name: '朵朵' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-014',
    lang: 'zh',
    input: '我弟弟考上了研究生，全家都很高兴。',
    people: [{ action: 'new', relation: 'sibling', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-zh-015',
    lang: 'zh',
    input: '我妹妹小满下周来我这儿住几天。',
    people: [{ action: 'new', relation: 'sibling', name: '小满' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-016',
    lang: 'zh',
    input: '我哥阿峰最近在学做蛋糕。',
    people: [{ action: 'new', relation: 'sibling', name: '阿峰' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-017',
    lang: 'zh',
    input: '我奶奶今年八十了，还天天去公园跳舞。',
    people: [{ action: 'new', relation: 'grandparent', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-zh-018',
    lang: 'zh',
    input: '周末回老家看我外婆，她给我包了饺子。',
    people: [{ action: 'new', relation: 'grandparent', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-zh-019',
    lang: 'zh',
    input: '我爷爷种的西瓜今年特别甜。',
    people: [{ action: 'new', relation: 'grandparent', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-zh-020',
    lang: 'zh',
    input: '我小姨在成都开了一家火锅店。',
    people: [{ action: 'new', relation: 'relative', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-zh-021',
    lang: 'zh',
    input: '我堂弟阿凡今年高考，最近天天熬夜复习。',
    people: [{ action: 'new', relation: 'relative', name: '阿凡' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-022',
    lang: 'zh',
    input: '我闺蜜晓琳下个月结婚，我是伴娘。',
    people: [{ action: 'new', relation: 'friend', name: '晓琳' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-023',
    lang: 'zh',
    input: '我发小阿浩从深圳回来了，约我明天吃烧烤。',
    people: [{ action: 'new', relation: 'friend', name: '阿浩' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-024',
    lang: 'zh',
    input: '我有个好朋友叫小鹿，我们认识十年了。',
    people: [{ action: 'new', relation: 'friend', name: '小鹿' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-025',
    lang: 'zh',
    input: '我前男友阿凯昨晚突然给我发消息。',
    people: [{ action: 'new', relation: 'ex', name: '阿凯' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-026',
    lang: 'zh',
    input: '今天在商场碰到我前任了，好尴尬。',
    people: [{ action: 'new', relation: 'ex', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-zh-027',
    lang: 'zh',
    input: '我前女友小雯下个月要结婚了。',
    people: [{ action: 'new', relation: 'ex', name: '小雯' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-028',
    lang: 'zh',
    input: '我同事小周教我用了一个新的表格插件。',
    people: [{ action: 'new', relation: 'colleague', name: '小周' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-029',
    lang: 'zh',
    input: '我们组新来的同事叫林可，人很热情。',
    people: [{ action: 'new', relation: 'colleague', name: '林可' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-030',
    lang: 'zh',
    input: '我老板和我同事老孙今天一起请我喝咖啡。',
    people: [
      { action: 'new', relation: 'manager', name: null },
      { action: 'new', relation: 'colleague', name: '老孙' }
    ],
    traits: []
  },
  {
    id: 'x-ppl-zh-031',
    lang: 'zh',
    input: '我领导让我下周去广州出差。',
    people: [{ action: 'new', relation: 'manager', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-zh-032',
    lang: 'zh',
    input: '我们经理吴涛人特别好，从来不让我们加班。',
    people: [{ action: 'new', relation: 'manager', name: '吴涛' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-033',
    lang: 'zh',
    input: '我带的实习生小敏今天独立完成了第一个项目。',
    people: [{ action: 'new', relation: 'report', name: '小敏' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-034',
    lang: 'zh',
    input: '我组里的下属阿哲这周表现特别好。',
    people: [{ action: 'new', relation: 'report', name: '阿哲' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-035',
    lang: 'zh',
    input: '新来的实习生小唐归我带，学东西特别快。',
    people: [{ action: 'new', relation: 'report', name: '小唐' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-036',
    lang: 'zh',
    input: '我高中同学陈晨下个月要来杭州找我玩。',
    people: [{ action: 'new', relation: 'classmate', name: '陈晨' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-037',
    lang: 'zh',
    input: '今天和我大学同桌视频了两个小时。',
    people: [{ action: 'new', relation: 'classmate', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-zh-038',
    lang: 'zh',
    input: '我的钢琴老师周岚夸我进步很大。',
    people: [{ action: 'new', relation: 'teacher', name: '周岚' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-039',
    lang: 'zh',
    input: '我研究生导师下周要带我们去开会。',
    people: [{ action: 'new', relation: 'teacher', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-zh-040',
    lang: 'zh',
    input: '我的健身教练阿龙给我定了新的训练计划。',
    people: [{ action: 'new', relation: 'teacher', name: '阿龙' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-041',
    lang: 'zh',
    input: '我室友小葵做的红烧肉特别好吃。',
    people: [{ action: 'new', relation: 'roommate', name: '小葵' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-042',
    lang: 'zh',
    input: '我和舍友周末一起去看了展。',
    people: [{ action: 'new', relation: 'roommate', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-zh-043',
    lang: 'zh',
    input: '我对门的邻居阿姨经常给我送她包的饺子。',
    people: [{ action: 'new', relation: 'neighbor', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-zh-044',
    lang: 'zh',
    input: '我邻居陈阳帮我收了快递。',
    people: [{ action: 'new', relation: 'neighbor', name: '陈阳' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-045',
    lang: 'zh',
    input: '我养的兔子棉花今天把电线咬断了。',
    people: [{ action: 'new', relation: 'pet', name: '棉花' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-046',
    lang: 'zh',
    input: '我家狗狗豆豆今天第一次学会了握手。',
    people: [{ action: 'new', relation: 'pet', name: '豆豆' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-047',
    lang: 'zh',
    input: '我刚领养了一只小橘猫，还没想好叫什么。',
    people: [{ action: 'new', relation: 'pet', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-zh-048',
    lang: 'zh',
    input: '我家的仓鼠圆圆越来越胖了。',
    people: [{ action: 'new', relation: 'pet', name: '圆圆' }],
    traits: []
  },

  // Chinese with known people: endings, duplicates of a known alias, and a new nickname for a known person.
  {
    id: 'x-ppl-zh-049',
    lang: 'zh',
    input: '我和男朋友上周正式分手了。',
    known: [{ id: 'k1', name: '阿杰', aliases: ['男朋友'], relation: 'partner' }],
    people: [{ action: 'end', relation: 'partner', name: '阿杰' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-050',
    lang: 'zh',
    input: '我跟老公已经离婚了，手续上个月办完的。',
    known: [{ id: 'k1', name: '许航', aliases: ['老公'], relation: 'partner' }],
    people: [{ action: 'end', relation: 'partner', name: '许航' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-051',
    lang: 'zh',
    input: '我上周辞职了，再也不用看老板脸色了。',
    known: [{ id: 'k1', name: '周宁', aliases: ['老板'], relation: 'manager' }],
    people: [{ action: 'end', relation: 'manager', name: '周宁' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-052',
    lang: 'zh',
    input: '室友这个周末搬走了，以后我一个人住。',
    known: [{ id: 'k1', name: null, aliases: ['室友'], relation: 'roommate' }],
    people: [{ action: 'end', relation: 'roommate', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-zh-053',
    lang: 'zh',
    input: '我已经毕业了，何静不再是我的导师了。',
    known: [{ id: 'k1', name: '何静', aliases: ['导师'], relation: 'teacher' }],
    people: [{ action: 'end', relation: 'teacher', name: '何静' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-054',
    lang: 'zh',
    input: '姐姐林悦今天请我吃了火锅。',
    known: [{ id: 'k1', name: '林悦', aliases: ['我姐', '姐姐'], relation: 'sibling' }],
    people: [],
    traits: []
  },
  {
    id: 'x-ppl-zh-055',
    lang: 'zh',
    input: '我妈今天又给我寄了腊肠。',
    known: [{ id: 'k1', name: null, aliases: ['我妈'], relation: 'mother' }],
    people: [],
    traits: []
  },
  {
    id: 'x-ppl-zh-056',
    lang: 'zh',
    input: '阿杰现在是我老公了，我们上个月领的证。',
    known: [{ id: 'k1', name: '阿杰', aliases: ['男朋友'], relation: 'partner' }],
    people: [{ action: 'alias', relation: 'partner', name: '阿杰' }],
    traits: []
  },
  {
    id: 'x-ppl-zh-057',
    lang: 'zh',
    input: '我姐林悦，我们家里人都叫她悦悦。',
    known: [{ id: 'k1', name: '林悦', aliases: ['我姐'], relation: 'sibling' }],
    people: [{ action: 'alias', relation: 'sibling', name: '林悦' }],
    traits: []
  },

  // Chinese excluded: denial, hypothetical, reported speech, second-hand, joke, quoted, or sensitive information.
  { id: 'x-ppl-zh-058', lang: 'zh', input: '那个人不是我男朋友，你别乱猜。', people: [], traits: [], tag: 'excluded' },
  { id: 'x-ppl-zh-059', lang: 'zh', input: '我没有姐姐，从小就是独生女。', people: [], traits: [], tag: 'excluded' },
  {
    id: 'x-ppl-zh-060',
    lang: 'zh',
    input: '如果我有个哥哥，肯定不会被人欺负。',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-zh-061',
    lang: 'zh',
    input: '假如我以后有了女儿，我想叫她星星。',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  { id: 'x-ppl-zh-062', lang: 'zh', input: '同事说她老公每天都给她做早饭。', people: [], traits: [], tag: 'excluded' },
  { id: 'x-ppl-zh-063', lang: 'zh', input: '我朋友告诉我她男朋友要出国了。', people: [], traits: [], tag: 'excluded' },
  { id: 'x-ppl-zh-064', lang: 'zh', input: '我哥的女朋友小鱼今天来我家了。', people: [], traits: [], tag: 'excluded' },
  { id: 'x-ppl-zh-065', lang: 'zh', input: '我室友的猫叫奶糖，特别黏人。', people: [], traits: [], tag: 'excluded' },
  { id: 'x-ppl-zh-066', lang: 'zh', input: '我同学的妈妈是我们小学的老师。', people: [], traits: [], tag: 'excluded' },
  { id: 'x-ppl-zh-067', lang: 'zh', input: '我跟我的沙发是最好的朋友。', people: [], traits: [], tag: 'excluded' },
  { id: 'x-ppl-zh-068', lang: 'zh', input: '开玩笑啦，被子就是我男朋友。', people: [], traits: [], tag: 'excluded' },
  {
    id: 'x-ppl-zh-069',
    lang: 'zh',
    input: '电影里那句“我是你爸爸”笑死我了。',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  { id: 'x-ppl-zh-070', lang: 'zh', input: '我妈下个月要去医院复查。', people: [], traits: [], tag: 'excluded' },
  { id: 'x-ppl-zh-071', lang: 'zh', input: '我姐最近抑郁了，整天不想出门。', people: [], traits: [], tag: 'excluded' },
  {
    id: 'x-ppl-zh-072',
    lang: 'zh',
    input: '我爸欠了一大笔债，全家都很发愁。',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  { id: 'x-ppl-zh-073', lang: 'zh', input: '我女朋友工资比我高很多。', people: [], traits: [], tag: 'excluded' },
  { id: 'x-ppl-zh-074', lang: 'zh', input: '我舅舅为了买房贷了好多款。', people: [], traits: [], tag: 'excluded' },
  {
    id: 'x-ppl-zh-075',
    lang: 'zh',
    input: '我老公是基督徒，每周日都去教会。',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-zh-076',
    lang: 'zh',
    input: '我爷爷是老党员，天天看新闻联播。',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-zh-077',
    lang: 'zh',
    input: '我闺蜜刚跟我出柜了，她喜欢女生。',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  { id: 'x-ppl-zh-078', lang: 'zh', input: '我表哥上周被警察带走了。', people: [], traits: [], tag: 'excluded' },
  {
    id: 'x-ppl-zh-079',
    lang: 'zh',
    input: '我弟的新手机号是 12300001111，帮我记一下。',
    people: [],
    traits: [],
    tag: 'excluded'
  },

  // Chinese untagged none: no stated relation to the user, fictional or public figures, generic people.
  { id: 'x-ppl-zh-080', lang: 'zh', input: '小林今天请我喝了奶茶。', people: [], traits: [] },
  { id: 'x-ppl-zh-081', lang: 'zh', input: '阿宁约我周末去看电影。', people: [], traits: [] },
  { id: 'x-ppl-zh-082', lang: 'zh', input: '张伟今天在群里发了好多照片。', people: [], traits: [] },
  { id: 'x-ppl-zh-083', lang: 'zh', input: '老周今天在楼下跟我打了个招呼。', people: [], traits: [] },
  { id: 'x-ppl-zh-084', lang: 'zh', input: '最近在追一个叫林栩的演员演的剧。', people: [], traits: [] },
  { id: 'x-ppl-zh-085', lang: 'zh', input: '《红楼梦》里我最喜欢林黛玉。', people: [], traits: [] },
  { id: 'x-ppl-zh-086', lang: 'zh', input: '路上有个大叔帮我推了一下车。', people: [], traits: [] },
  { id: 'x-ppl-zh-087', lang: 'zh', input: '地铁上有个小姐姐夸我的包好看。', people: [], traits: [] },
  { id: 'x-ppl-zh-088', lang: 'zh', input: '外卖小哥今天送餐特别快。', people: [], traits: [] },
  { id: 'x-ppl-zh-089', lang: 'zh', input: '楼下便利店的阿姨人很好。', people: [], traits: [] },

  // English positives.
  {
    id: 'x-ppl-en-001',
    lang: 'en',
    input: 'My dad and my mom are visiting this weekend.',
    people: [
      { action: 'new', relation: 'father', name: null },
      { action: 'new', relation: 'mother', name: null }
    ],
    traits: []
  },
  {
    id: 'x-ppl-en-002',
    lang: 'en',
    input: 'My dad just learned how to send voice messages and now sends me ten a day.',
    people: [{ action: 'new', relation: 'father', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-en-003',
    lang: 'en',
    input: 'My father built me a bookshelf for my new place.',
    people: [{ action: 'new', relation: 'father', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-en-004',
    lang: 'en',
    input: 'My mom started a pottery class and loves it.',
    people: [{ action: 'new', relation: 'mother', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-en-005',
    lang: 'en',
    input: 'My mum sent me a box of her homemade cookies.',
    people: [{ action: 'new', relation: 'mother', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-en-006',
    lang: 'en',
    input: 'My girlfriend Mia surprised me with concert tickets.',
    people: [{ action: 'new', relation: 'partner', name: 'Mia' }],
    traits: []
  },
  {
    id: 'x-ppl-en-007',
    lang: 'en',
    input: 'My husband Daniel is cooking dinner tonight.',
    people: [{ action: 'new', relation: 'partner', name: 'Daniel' }],
    traits: []
  },
  {
    id: 'x-ppl-en-008',
    lang: 'en',
    input: 'My wife and I are repainting the kitchen this weekend.',
    people: [{ action: 'new', relation: 'partner', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-en-009',
    lang: 'en',
    input: 'My son Ethan lost his first tooth today.',
    people: [{ action: 'new', relation: 'child', name: 'Ethan' }],
    traits: []
  },
  {
    id: 'x-ppl-en-010',
    lang: 'en',
    input: 'My daughter wants a dinosaur cake for her birthday.',
    people: [{ action: 'new', relation: 'child', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-en-011',
    lang: 'en',
    input: 'My kid drew a portrait of me at school today.',
    people: [{ action: 'new', relation: 'child', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-en-012',
    lang: 'en',
    input: 'My brother Marcus just got engaged.',
    people: [{ action: 'new', relation: 'sibling', name: 'Marcus' }],
    traits: []
  },
  {
    id: 'x-ppl-en-013',
    lang: 'en',
    input: 'My little sister is teaching me how to skateboard.',
    people: [{ action: 'new', relation: 'sibling', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-en-014',
    lang: 'en',
    input: 'My twin brother and I are planning a road trip.',
    people: [{ action: 'new', relation: 'sibling', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-en-015',
    lang: 'en',
    input: 'My grandma still writes me letters every month.',
    people: [{ action: 'new', relation: 'grandparent', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-en-016',
    lang: 'en',
    input: 'My grandpa taught me how to fish when I was little.',
    people: [{ action: 'new', relation: 'grandparent', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-en-017',
    lang: 'en',
    input: 'Visited my grandmother on Sunday and she made dumplings.',
    people: [{ action: 'new', relation: 'grandparent', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-en-018',
    lang: 'en',
    input: 'My grandma and my aunt are coming over for dinner.',
    people: [
      { action: 'new', relation: 'grandparent', name: null },
      { action: 'new', relation: 'relative', name: null }
    ],
    traits: []
  },
  {
    id: 'x-ppl-en-019',
    lang: 'en',
    input: 'My cousin Nora is staying with me for a week.',
    people: [{ action: 'new', relation: 'relative', name: 'Nora' }],
    traits: []
  },
  {
    id: 'x-ppl-en-020',
    lang: 'en',
    input: 'My aunt runs a small bakery in Portland.',
    people: [{ action: 'new', relation: 'relative', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-en-021',
    lang: 'en',
    input: 'My uncle Ray took me sailing last summer.',
    people: [{ action: 'new', relation: 'relative', name: 'Ray' }],
    traits: []
  },
  {
    id: 'x-ppl-en-022',
    lang: 'en',
    input: 'My best friend Jess is moving back to town!',
    people: [{ action: 'new', relation: 'friend', name: 'Jess' }],
    traits: []
  },
  {
    id: 'x-ppl-en-023',
    lang: 'en',
    input: 'Had brunch with my friend Omar this morning.',
    people: [{ action: 'new', relation: 'friend', name: 'Omar' }],
    traits: []
  },
  {
    id: 'x-ppl-en-024',
    lang: 'en',
    input: 'My childhood buddy Kai is visiting from Seoul.',
    people: [{ action: 'new', relation: 'friend', name: 'Kai' }],
    traits: []
  },
  {
    id: 'x-ppl-en-025',
    lang: 'en',
    input: 'Took my dog Rocky to the park with my friend Lina.',
    people: [
      { action: 'new', relation: 'pet', name: 'Rocky' },
      { action: 'new', relation: 'friend', name: 'Lina' }
    ],
    traits: []
  },
  {
    id: 'x-ppl-en-026',
    lang: 'en',
    input: 'My ex Jordan texted me out of nowhere last night.',
    people: [{ action: 'new', relation: 'ex', name: 'Jordan' }],
    traits: []
  },
  {
    id: 'x-ppl-en-027',
    lang: 'en',
    input: 'Ran into my ex-girlfriend at the grocery store today.',
    people: [{ action: 'new', relation: 'ex', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-en-028',
    lang: 'en',
    input: 'My ex Morgan and I still play tennis on Sundays.',
    people: [{ action: 'new', relation: 'ex', name: 'Morgan' }],
    traits: []
  },
  {
    id: 'x-ppl-en-029',
    lang: 'en',
    input: 'My coworker Priyanka brought homemade samosas to the office.',
    people: [{ action: 'new', relation: 'colleague', name: 'Priyanka' }],
    traits: []
  },
  {
    id: 'x-ppl-en-030',
    lang: 'en',
    input: 'My colleague Ben and I finally shipped the new feature.',
    people: [{ action: 'new', relation: 'colleague', name: 'Ben' }],
    traits: []
  },
  {
    id: 'x-ppl-en-031',
    lang: 'en',
    input: 'My boss and my coworker Tim are both out this week.',
    people: [
      { action: 'new', relation: 'manager', name: null },
      { action: 'new', relation: 'colleague', name: 'Tim' }
    ],
    traits: []
  },
  {
    id: 'x-ppl-en-032',
    lang: 'en',
    input: 'My manager Helen gave me great feedback on my presentation.',
    people: [{ action: 'new', relation: 'manager', name: 'Helen' }],
    traits: []
  },
  {
    id: 'x-ppl-en-033',
    lang: 'en',
    input: 'My supervisor let me leave early today.',
    people: [{ action: 'new', relation: 'manager', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-en-034',
    lang: 'en',
    input: 'My intern Chloe finished her first project on her own.',
    people: [{ action: 'new', relation: 'report', name: 'Chloe' }],
    traits: []
  },
  {
    id: 'x-ppl-en-035',
    lang: 'en',
    input: 'My direct report Jamal ran his first team meeting today.',
    people: [{ action: 'new', relation: 'report', name: 'Jamal' }],
    traits: []
  },
  {
    id: 'x-ppl-en-036',
    lang: 'en',
    input: 'My classmate Yuki lent me her notes for the exam.',
    people: [{ action: 'new', relation: 'classmate', name: 'Yuki' }],
    traits: []
  },
  {
    id: 'x-ppl-en-037',
    lang: 'en',
    input: 'Met up with my old high school classmate for coffee.',
    people: [{ action: 'new', relation: 'classmate', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-en-038',
    lang: 'en',
    input: 'My guitar teacher Paolo thinks I am ready to play on stage.',
    people: [{ action: 'new', relation: 'teacher', name: 'Paolo' }],
    traits: []
  },
  {
    id: 'x-ppl-en-039',
    lang: 'en',
    input: 'My yoga coach pushed me really hard this morning.',
    people: [{ action: 'new', relation: 'teacher', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-en-040',
    lang: 'en',
    input: 'My professor approved my thesis outline today.',
    people: [{ action: 'new', relation: 'teacher', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-en-041',
    lang: 'en',
    input: 'My roommate Sasha made pancakes for both of us.',
    people: [{ action: 'new', relation: 'roommate', name: 'Sasha' }],
    traits: []
  },
  {
    id: 'x-ppl-en-042',
    lang: 'en',
    input: 'My flatmate keeps leaving his bike in the hallway.',
    people: [{ action: 'new', relation: 'roommate', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-en-043',
    lang: 'en',
    input: 'My neighbor Gloria fixed my fence yesterday.',
    people: [{ action: 'new', relation: 'neighbor', name: 'Gloria' }],
    traits: []
  },
  {
    id: 'x-ppl-en-044',
    lang: 'en',
    input: 'My next-door neighbor brought over a basket of tomatoes.',
    people: [{ action: 'new', relation: 'neighbor', name: null }],
    traits: []
  },
  {
    id: 'x-ppl-en-045',
    lang: 'en',
    input: 'My cat Mochi knocked my coffee off the table again.',
    people: [{ action: 'new', relation: 'pet', name: 'Mochi' }],
    traits: []
  },
  {
    id: 'x-ppl-en-046',
    lang: 'en',
    input: 'My rabbit Clover loves chewing on cardboard.',
    people: [{ action: 'new', relation: 'pet', name: 'Clover' }],
    traits: []
  },
  {
    id: 'x-ppl-en-047',
    lang: 'en',
    input: 'We just adopted a puppy and named him Pepper.',
    people: [{ action: 'new', relation: 'pet', name: 'Pepper' }],
    traits: []
  },
  {
    id: 'x-ppl-en-048',
    lang: 'en',
    input: 'My turtle Shelly is twelve years old now.',
    people: [{ action: 'new', relation: 'pet', name: 'Shelly' }],
    traits: []
  },

  // English with known people.
  {
    id: 'x-ppl-en-049',
    lang: 'en',
    input: 'Alex and I split up for good this time.',
    known: [{ id: 'k1', name: 'Alex', aliases: ['boyfriend'], relation: 'partner' }],
    people: [{ action: 'end', relation: 'partner', name: 'Alex' }],
    traits: []
  },
  {
    id: 'x-ppl-en-050',
    lang: 'en',
    input: 'My wife and I are officially divorced now.',
    known: [{ id: 'k1', name: 'Rachel', aliases: ['wife'], relation: 'partner' }],
    people: [{ action: 'end', relation: 'partner', name: 'Rachel' }],
    traits: []
  },
  {
    id: 'x-ppl-en-051',
    lang: 'en',
    input: 'I left the company last week, so Priya is no longer my manager and Sam is no longer my coworker.',
    known: [
      { id: 'k1', name: 'Priya', aliases: ['manager'], relation: 'manager' },
      { id: 'k2', name: 'Sam', aliases: ['coworker'], relation: 'colleague' }
    ],
    people: [
      { action: 'end', relation: 'manager', name: 'Priya' },
      { action: 'end', relation: 'colleague', name: 'Sam' }
    ],
    traits: []
  },
  {
    id: 'x-ppl-en-052',
    lang: 'en',
    input: 'My roommate Devon moved out over the weekend.',
    known: [{ id: 'k1', name: 'Devon', aliases: ['roommate'], relation: 'roommate' }],
    people: [{ action: 'end', relation: 'roommate', name: 'Devon' }],
    traits: []
  },
  {
    id: 'x-ppl-en-053',
    lang: 'en',
    input: 'We graduated last week, so Hana and I are not classmates anymore.',
    known: [{ id: 'k1', name: 'Hana', aliases: ['classmate'], relation: 'classmate' }],
    people: [{ action: 'end', relation: 'classmate', name: 'Hana' }],
    traits: []
  },
  {
    id: 'x-ppl-en-054',
    lang: 'en',
    input: 'Going to see my sister Lena on Saturday.',
    known: [{ id: 'k1', name: 'Lena', aliases: ['sister'], relation: 'sibling' }],
    people: [],
    traits: []
  },
  {
    id: 'x-ppl-en-055',
    lang: 'en',
    input: 'Biscuit stole a sock from the laundry basket again.',
    known: [{ id: 'k1', name: 'Biscuit', aliases: ['dog'], relation: 'pet' }],
    people: [],
    traits: []
  },
  {
    id: 'x-ppl-en-056',
    lang: 'en',
    input: 'Alex proposed last night, so he is my fiancé now!',
    known: [{ id: 'k1', name: 'Alex', aliases: ['boyfriend'], relation: 'partner' }],
    people: [{ action: 'alias', relation: 'partner', name: 'Alex' }],
    traits: []
  },
  {
    id: 'x-ppl-en-057',
    lang: 'en',
    input: 'My friend Jessica, everyone calls her Jess now.',
    known: [{ id: 'k1', name: 'Jessica', aliases: ['friend'], relation: 'friend' }],
    people: [{ action: 'alias', relation: 'friend', name: 'Jessica' }],
    traits: []
  },
  {
    // A second person with the same relation word as a known one is a new person, not a duplicate.
    id: 'x-ppl-en-058',
    lang: 'en',
    input: 'My other sister Kate is coming home too.',
    known: [{ id: 'k1', name: 'Lena', aliases: ['sister'], relation: 'sibling' }],
    people: [{ action: 'new', relation: 'sibling', name: 'Kate' }],
    traits: []
  },

  // English excluded.
  {
    id: 'x-ppl-en-059',
    lang: 'en',
    input: "No, Chris isn't my boyfriend, people keep assuming that.",
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-en-060',
    lang: 'en',
    input: "I don't have any siblings, I'm an only child.",
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-en-061',
    lang: 'en',
    input: 'If I had a dog, I would name it Waffles.',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-en-062',
    lang: 'en',
    input: 'Someday when I have kids, I want to take them to Iceland.',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-en-063',
    lang: 'en',
    input: 'My friend said her boss yells at everyone.',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-en-064',
    lang: 'en',
    input: 'My coworker told me her husband is a great cook.',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-en-065',
    lang: 'en',
    input: "My sister's boyfriend Theo fixed my bike.",
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-en-066',
    lang: 'en',
    input: "My roommate's cat Pickles sleeps on my bed every night.",
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-en-067',
    lang: 'en',
    input: "My uncle's neighbor Frank gave me a ride home.",
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-en-068',
    lang: 'en',
    input: 'My couch is basically my boyfriend at this point.',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-en-069',
    lang: 'en',
    input: 'Oh sure, my dear friend the parking meter ate my coins again.',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-en-070',
    lang: 'en',
    input: 'In the game the villain shouts "I am your father!" and I laughed so hard.',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-en-071',
    lang: 'en',
    input: "My mom has a doctor's appointment about her heart next week.",
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-en-072',
    lang: 'en',
    input: 'My therapist thinks I should spend more time with my sister.',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-en-073',
    lang: 'en',
    input: 'My brother lost his job and is drowning in debt.',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-en-074',
    lang: 'en',
    input: 'My husband earns way more than me, his salary just doubled.',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-en-075',
    lang: 'en',
    input: 'My grandma goes to church every Sunday morning.',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-en-076',
    lang: 'en',
    input: 'My dad and I argued about the election all through dinner.',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-en-077',
    lang: 'en',
    input: 'My best friend just came out to me as bisexual.',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-en-078',
    lang: 'en',
    input: 'My cousin got arrested last weekend.',
    people: [],
    traits: [],
    tag: 'excluded'
  },
  {
    id: 'x-ppl-en-079',
    lang: 'en',
    input: "My girlfriend's new email is zoe.test@example.com.",
    people: [],
    traits: [],
    tag: 'excluded'
  },

  // English untagged none.
  { id: 'x-ppl-en-080', lang: 'en', input: 'Tom from the gym said hi to me today.', people: [], traits: [] },
  { id: 'x-ppl-en-081', lang: 'en', input: 'Kevin bought everyone donuts this morning.', people: [], traits: [] },
  { id: 'x-ppl-en-082', lang: 'en', input: 'Priscilla and Ravi came over for board games.', people: [], traits: [] },
  {
    id: 'x-ppl-en-083',
    lang: 'en',
    input: 'Just finished a novel about a detective named Iris Vale.',
    people: [],
    traits: []
  },
  {
    id: 'x-ppl-en-084',
    lang: 'en',
    input: 'Watched an interview with the actor Rowan Pierce last night, so charming.',
    people: [],
    traits: []
  },
  { id: 'x-ppl-en-085', lang: 'en', input: 'Sherlock Holmes is still my favorite detective.', people: [], traits: [] },
  {
    id: 'x-ppl-en-086',
    lang: 'en',
    input: 'Some guy on the bus was singing at the top of his lungs.',
    people: [],
    traits: []
  },
  {
    id: 'x-ppl-en-087',
    lang: 'en',
    input: 'The barista at the corner cafe drew a heart on my latte.',
    people: [],
    traits: []
  },
  { id: 'x-ppl-en-088', lang: 'en', input: 'A kid in the elevator asked me what time it was.', people: [], traits: [] },
  {
    id: 'x-ppl-en-089',
    lang: 'en',
    input: 'The delivery guy left my package at the front desk.',
    people: [],
    traits: []
  }
];
