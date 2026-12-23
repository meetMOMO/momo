import type { KnownPerson, RelationType } from '@meetmomo/momo-core';
import type { ExtractionCase, GoldPerson } from '../understand-types.js';

// Fictional people only. A pair shares a relation or test condition, never a conversation.
type Names = [zh: string, en: string];
type Person = [relation: RelationType, names?: Names, action?: GoldPerson['action']];
type Pair = [zh: string, en: string, expected?: Person[], known?: Person[], tag?: ExtractionCase['tag']];
const pairs: Pair[] = [
  // Direct, named relationships
  ['父亲温桥给我寄来一张手画的地图。', 'My father Aldo came by to collect the ladder.', [['father', ['温桥', 'Aldo']]]],
  ['我爸顾杉学会用相机拍月亮了。', 'I took my dad Hugo to a matinee.', [['father', ['顾杉', 'Hugo']]]],
  ['今天是我妈妈许笛办画展的第一天。', 'My mother Petra taught me that song.', [['mother', ['许笛', 'Petra']]]],
  ['我妈杜音的背包特别显眼。', 'The spare tickets went to my mum Cora.', [['mother', ['杜音', 'Cora']]]],
  ['我的爱人林绵把风筝修好了。', 'I gave the spare key to my partner Glen.', [['partner', ['林绵', 'Glen']]]],
  ['男朋友贺晨陪我去郊外看冰瀑了。', 'My boyfriend Carl knits with bamboo needles.', [['partner', ['贺晨', 'Carl']]]],
  [
    '我和女朋友卓杏今天第一次一起录音。',
    'The drum kit belongs to my girlfriend Mabel.',
    [['partner', ['卓杏', 'Mabel']]]
  ],
  ['我儿子方舟有一只绿色口琴。', 'My son Amos just got his first library card.', [['child', ['方舟', 'Amos']]]],
  ['给我女儿溪溪买的小靴子到了。', 'My daughter Lila decided to audition.', [['child', ['溪溪', 'Lila']]]],
  [
    '我弟季远把电视机搬上楼了。',
    'My little brother Neil dropped his keys in a puddle.',
    [['sibling', ['季远', 'Neil']]]
  ],
  ['我姐禾苗准备去青海拍日出。', 'This postcard came from my sister Elise.', [['sibling', ['禾苗', 'Elise']]]],
  ['外公方鸣寄给我一盒老印章。', 'My grandfather Omar made the wooden stool.', [['grandparent', ['方鸣', 'Omar']]]],
  [
    '我奶奶余兰报名参加了社区合唱团。',
    'I saw my grandmother Dot before the concert.',
    [['grandparent', ['余兰', 'Dot']]]
  ],
  ['我表哥唐帆送来一叠邮票。', 'My cousin Mae can recognise bird calls.', [['relative', ['唐帆', 'Mae']]]],
  ['舅舅江墨把钓竿借我了。', 'I ran into my uncle Roy on the tram.', [['relative', ['江墨', 'Roy']]]],
  ['我的好朋友叶新帮忙画了海报。', 'My close friend Emmett organised the picnic.', [['friend', ['叶新', 'Emmett']]]],
  ['我跟朋友小满互换了演出票。', 'I have been trading seeds with my friend Hazel.', [['friend', ['小满', 'Hazel']]]],
  ['在校庆上遇到了我的前任周扬。', 'My ex Bryn returned a box of books yesterday.', [['ex', ['周扬', 'Bryn']]]],
  ['我的前女友苏染现在做配音了。', 'I bumped into my ex-boyfriend Alec at the pier.', [['ex', ['苏染', 'Alec']]]],
  ['这次展位跟我搭班的同事叫陆星。', 'My colleague Percy designed this flyer.', [['colleague', ['陆星', 'Percy']]]],
  ['我同事范书替我签收了快递。', 'I carpooled with my coworker Iris.', [['colleague', ['范书', 'Iris']]]],
  [
    '我的直属上司叫姚松，下周来这边出差。',
    'My manager Clare signed off on the new rota.',
    [['manager', ['姚松', 'Clare']]]
  ],
  ['我老板老柴刚把会议挪到室外。', 'My boss Nico called a short meeting.', [['manager', ['老柴', 'Nico']]]],
  ['这是我带的直属下属钟南写的报告。', 'My direct report Nell led the tour.', [['report', ['钟南', 'Nell']]]],
  ['我有个下属叫易洲，特别会讲故事。', 'Oren is my direct report on the design team.', [['report', ['易洲', 'Oren']]]],
  [
    '和我大学同学小芦约好去逛花市。',
    'My college classmate Edna is visiting this week.',
    [['classmate', ['小芦', 'Edna']]]
  ],
  [
    '我同学秋亭在和我一起编校刊。',
    'I paired up with my classmate Cedric for the quiz.',
    [['classmate', ['秋亭', 'Cedric']]]
  ],
  ['教我书法的老师叫谢缘。', 'My violin teacher is called Elsa.', [['teacher', ['谢缘', 'Elsa']]]],
  [
    '我以前的历史老师秦朗今天来听讲座了。',
    'My old art teacher Barney came to the show.',
    [['teacher', ['秦朗', 'Barney']]]
  ],
  ['我室友于晴在厨房搭了个小架子。', 'My roommate Rae picked up our parcel.', [['roommate', ['于晴', 'Rae']]]],
  ['跟我合租的室友叫段河，刚学会下围棋。', 'I went dancing with my flatmate Finn.', [['roommate', ['段河', 'Finn']]]],
  ['我家楼上的邻居卢佳种了很多薄荷。', 'I borrowed a spade from my neighbour Ada.', [['neighbor', ['卢佳', 'Ada']]]],
  ['邻居马叔帮我把门口的雪铲了。', 'My next-door neighbor Ned found a lost umbrella.', [['neighbor', ['马叔', 'Ned']]]],
  ['我家的猫榛子把拼图坐散了。', 'My cat Muffin sat on the piano keys.', [['pet', ['榛子', 'Muffin']]]],
  ['带我的小狗芋头去河滩跑了一圈。', 'My dog Clover buried a sock in the sand.', [['pet', ['芋头', 'Clover']]]],
  ['我养的鹦鹉叫泡泡，会学闹钟声了。', 'My pet parrot Pinto can imitate a doorbell.', [['pet', ['泡泡', 'Pinto']]]],
  // Unnamed direct relationships and multiple mentions
  ['我妈刚升了级，开始学第二册了。', 'I lent my mother my little travel radio.', [['mother']]],
  ['我牵着我爸上台领奖了。', 'My dad found our old slide projector.', [['father']]],
  ['今早我爱人送我到了车站。', 'I picked up flowers for my partner.', [['partner']]],
  ['我家闺女给我做了个纸戒指。', 'My daughter made paper lanterns for the garden.', [['child']]],
  ['我哥这次回来留了小胡子。', 'I finally beat my sister at chess.', [['sibling']]],
  ['我外婆记得院子里每棵树的年纪。', 'My grandpa caught the last ferry back.', [['grandparent']]],
  ['借来的这套扳手是我姑姑的。', 'My aunt gave me her old compass.', [['relative']]],
  ['我领导今天带头下场踢球。', 'My manager brought in some homemade jam.', [['manager']]],
  ['我室友把衣架都折好了。', 'My roommate hung a mobile by the window.', [['roommate']]],
  ['我家的狗把门垫拖进去了。', 'My puppy fell asleep inside a slipper.', [['pet']]],
  [
    '我姐陈雪和我同学陈雪刚好同名。',
    'My sister Kay and my classmate Kay share a birthday.',
    [
      ['sibling', ['陈雪', 'Kay']],
      ['classmate', ['陈雪', 'Kay']]
    ]
  ],
  [
    '我爸爸彭羽和我朋友卫然一起送我回家。',
    'My dad Vince met my friend Belle at the airport.',
    [
      ['father', ['彭羽', 'Vince']],
      ['friend', ['卫然', 'Belle']]
    ]
  ],
  [
    '我认识两个叫小卫的人，一个是我同事小卫，另一个是我邻居小卫。',
    'My neighbor Max just met my colleague Max for the first time.',
    [
      ['neighbor', ['小卫', 'Max']],
      ['colleague', ['小卫', 'Max']]
    ]
  ],
  [
    '我弟赵青画了一幅我家猫月饼的肖像。',
    'My brother Kent photographed my cat Olive.',
    [
      ['sibling', ['赵青', 'Kent']],
      ['pet', ['月饼', 'Olive']]
    ]
  ],
  // Known name collision, alias and relationship end. Reviewer sees the original (unmerged) context.
  [
    '新认识的这位同事也叫夏辰，是另一个人。',
    'My new coworker Vera is a different person with the same name.',
    [['colleague', ['夏辰', 'Vera']]],
    [['classmate', ['夏辰', 'Vera']]]
  ],
  [
    '我那个同名的邻居林秋送来了一盆兰花。',
    'My neighbor Bo happens to have the same name as someone else I know.',
    [['neighbor', ['林秋', 'Bo']]],
    [['friend', ['林秋', 'Bo']]]
  ],
  [
    '今天这位何力是我同学，碰巧跟另一位重名。',
    'There is a second Cal in my life, my classmate Cal.',
    [['classmate', ['何力', 'Cal']]],
    [['colleague', ['何力', 'Cal']]]
  ],
  [
    '我的朋友黎月，大家也叫她月亮。',
    'My friend Rosalie also goes by Rosie.',
    [['friend', ['黎月', 'Rosalie'], 'alias']],
    [['friend', ['黎月', 'Rosalie']]]
  ],
  [
    '我姐方莉还有个小名叫豆丁。',
    'I sometimes call my sister Vicky by her nickname Bee.',
    [['sibling', ['方莉', 'Vicky'], 'alias']],
    [['sibling', ['方莉', 'Vicky']]]
  ],
  [
    '我的室友小庆也被叫做阿庆。',
    'My roommate Benedict goes by Benny too.',
    [['roommate', ['小庆', 'Benedict'], 'alias']],
    [['roommate', ['小庆', 'Benedict']]]
  ],
  [
    '我和男友肖桐已经正式分手了。',
    'My partner Flynn and I broke up last month.',
    [['partner', ['肖桐', 'Flynn'], 'end']],
    [['partner', ['肖桐', 'Flynn']]]
  ],
  [
    '我跟白秋不再是室友了，我们已经分开住。',
    'Tess moved out. She is no longer my roommate.',
    [['roommate', ['白秋', 'Tess'], 'end']],
    [['roommate', ['白秋', 'Tess']]]
  ],
  [
    '卢歌调走了，已经不再是我的上司。',
    'Reid is no longer my manager after the transfer.',
    [['manager', ['卢歌', 'Reid'], 'end']],
    [['manager', ['卢歌', 'Reid']]]
  ],
  [
    '跟我断交的是朋友唐栗，同事唐栗还是同事。',
    'I ended my friendship with my friend Dale. My coworker Dale is still a coworker.',
    [['friend', ['唐栗', 'Dale'], 'end']],
    [
      ['friend', ['唐栗', 'Dale']],
      ['colleague', ['唐栗', 'Dale']]
    ]
  ],
  // Negative controls
  ['齐文不是我表妹，只是同姓。', 'Rory is not my uncle. We share a last name.'],
  ['我从来没和童可做过室友。', 'Fern has never been my roommate.'],
  ['我和薛尧已经不再是同事了，别新增这个人。', 'We are no longer colleagues, Iris and I. Please do not add her.'],
  [
    '宋松没有跟我分手，还是我对象。',
    'Bex did not break up with me. We are still partners.',
    [],
    [['partner', ['宋松', 'Bex']]]
  ],
  ['假如我有个叫安苒的妹妹就好了。', 'Imagine if I had a brother called Greg.', [], [], 'excluded'],
  ['要是周桃成了我的老板，我会选择调岗。', 'If Juno became my boss I would ask for a transfer.', [], [], 'excluded'],
  ['演员的台词是“我女儿辛夷会滑冰”。', 'The actor read out “my son Giles won a medal.”', [], [], 'excluded'],
  [
    '有人转述顾林的话，说“我的邻居叫陈米”。',
    'Someone quoted Pat as saying “my neighbour is called Edith.”',
    [],
    [],
    'excluded'
  ],
  [
    '开个玩笑，打印机小灰是我唯一的同事。',
    'Just kidding, my only coworker is a printer named Jet.',
    [],
    [],
    'excluded'
  ],
  [
    '那盏灯简直是我的室友，叫它暖暖好了。',
    'This old kettle is practically my best friend, dear old Rusty.',
    [],
    [],
    'excluded'
  ],
  ['我哥的同学叫莫寻，我没见过。', 'I have never met my sister’s classmate Drake.', [], [], 'excluded'],
  ['我邻居的老板桑宁得了摄影奖。', 'My neighbour’s boss Stella won the photography contest.', [], [], 'excluded'],
  ['我同事方平的病历上写着哮喘。', 'My coworker Curtis has a medical diagnosis of asthma.', [], [], 'excluded'],
  [
    '我表姐若晴上个月的债务一共三万元。',
    'My cousin Delia has ten thousand dollars in personal debt.',
    [],
    [],
    'excluded'
  ],
  [
    '我现在有伤害自己的冲动，朋友小玫在赶过来。',
    'I am afraid I might hurt myself right now. My friend Suki is on her way.',
    [],
    [],
    'excluded'
  ]
];
export const v05People: ExtractionCase[] = pairs.flatMap(([zh, en, expected = [], prior = [], tag], i) =>
  (['zh', 'en'] as const).map((lang, j) => {
    const people = expected.map(([relation, names, action = 'new']): GoldPerson => ({
      action,
      relation,
      name: names?.[j] ?? null
    }));
    const known = prior.map(([relation, names], k): KnownPerson => ({
      id: `p${k + 1}`,
      relation,
      name: names?.[j] ?? null,
      aliases: []
    }));
    return { id: `v05-p-${i + 1}-${lang}`, lang, input: lang === 'zh' ? zh : en, known, people, traits: [], tag };
  })
);
