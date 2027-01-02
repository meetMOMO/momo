import * as core from '../dist/index.js';

const { simplified } = core;

// The sentences of the tests the way they are written in Taiwan and Hong Kong. Every pair that `simplified` knows is turned
// round. Where several characters are read as one, the usual one is chosen here, and a word may ask for another.
const usual =
  '同同冬冬席席粗粗抬抬唇唇扇扇耀耀灶灶托托岳岳漓漓姜姜恤恤沾沾了了你你说說个個周週么麼喜喜里裡别別家家后後他他吃吃出出面面回回录錄只只关關真真发發颜顏复復听聽才才药藥账帳当當千千它它线線注注几幾于於为為系係姐姐床床累累绿綠果果准準表表台台干幹游遊钟鐘玩玩板板球球麻麻证證划劃苏蘇团團借借并並杰傑豆豆念念历歷杯杯秘祕奖獎症症核核愿願产產净淨启啟向向坏壞剩剩挂掛郁鬱吊吊升升群群骂罵克克脏髒款款困困签簽荐薦研研绝絕志志鸡雞折折酸酸松鬆舍捨冲衝搜搜胡胡制制村村云雲幸幸亮亮烟煙阅閱尝嘗戚戚呆呆闲閒余餘布布局局私私尽盡娘娘德德卷卷痴癡范範夸誇秋秋馈饋恶惡墙牆昆昆彩彩致致扣扣凶兇厕廁叹嘆构構晒曬炼煉卫衛须須占佔峰峰佛佛污污湿濕扎扎姜薑虫蟲咸鹹曲曲咬咬汇匯采採妆妝征征蒙蒙杆桿谷谷暖暖获獲卜卜托託丰豐糟糟丑醜韭韭糊糊喂餵霉黴衔銜咽咽伙夥欲慾勤勤梁梁朴樸毁毀沈沈粽粽铺鋪谣謠碰碰逾逾挽挽暗暗斗鬥剃剃着著';
const words = `
  头发 頭髮  理发 理髮  掉发 掉髮  染发 染髮  剪发 剪髮  长发 長髮  短发 短髮  洗发 洗髮
  脱发 脫髮  发型 髮型  干净 乾淨  干燥 乾燥  饼干 餅乾  干杯 乾杯  干脆 乾脆  干涉 干涉
  干扰 干擾  皇后 皇后  公里 公里  联系 聯繫  系统 系統  系列 系列  面条 麵條  面包 麵包
  面粉 麵粉  吃面 吃麵  拉面 拉麵  泡面 泡麵  一只 一隻  两只 兩隻  几只 幾隻  这只 這隻
  那只 那隻  复杂 複雜  重复 重複  反复 反覆  复习 複習  复印 複印  复制 複製  日历 日曆  农历 農曆  松树 松樹
  松鼠 松鼠  宿舍 宿舍  冲澡 沖澡  制作 製作  尽管 儘管  尽量 儘量  尽快 儘快  日志 日誌
  手表 手錶  注册 註冊  备注 備註  划船 划船  胡子 鬍子  台风 颱風  不准 不准  批准 批准
  念书 唸書  游泳 游泳  老板 老闆  向往 嚮往  借口 藉口  抽烟 抽菸  茶几 茶几  计划 計畫
  记录 紀錄  身份证 身分證  答复 答覆  回复 回覆  恶心 噁心  了解 瞭解  仿佛 彷彿  周到 周到
  周杰伦 周杰倫  慰藉 慰藉  痊愈 痊癒`;
// Hong Kong has forms of its own for some of them.
const hongKong = '裡裏著着說説床牀線綫群羣啟啓麵麪衛衞雞鷄為爲錄録絕絶真眞產産顏顔閱閲鋪舖';

const forms = new Map<string, string>();
for (let code = 0x4e00; code < 0xa000; code++) {
  const char = String.fromCharCode(code);
  if (simplified(char) !== char && !forms.has(simplified(char))) forms.set(simplified(char), char);
}
const pairs = (text: string) => text.match(/../gu)!.map(pair => [pair[0]!, pair[1]!] as const);
for (const [from, to] of pairs(usual)) forms.set(from, to);
const inWords = new Map([...words.matchAll(/(\S+) (\S+)/g)].map(([, from, to]) => [from, to] as const));
const anyWord = new RegExp(`${[...inWords.keys()].join('|')}|\\p{Script=Han}`, 'gu');
const local = new Map(pairs(hongKong));

export const inTaiwan = (text: string) => text.replace(anyWord, part => inWords.get(part) ?? forms.get(part) ?? part);
export const inHongKong = (text: string) => {
  const taiwan = inTaiwan(text);
  const read = simplified(taiwan);
  // 著名 is written with 著 there too.
  return taiwan
    .replace(/./gsu, (char, at: number) => (char === '著' && read[at] === char ? char : (local.get(char) ?? char)))
    .replaceAll('什麼', '甚麼');
};

// How each rule is asked about a sentence. Whatever else a rule is given is written like the sentence. A rule that is not
// named here gets the sentence, a day and a time zone, so a new one is tested without anybody thinking of it.
type Write = (text: string) => string;
type Ask = (text: string, write: Write) => unknown;
const now = new Date('2026-12-25T04:00:00Z');
const zone = 'Asia/Shanghai';
const day = '2026-12-25';
const people = (write: Write): core.KnownPerson[] => [
  { id: 'p1', name: write('林悦'), aliases: [write('我姐'), write('表妹')], relation: 'sibling' },
  { id: 'p2', name: write('小刘'), aliases: [write('我同事')], relation: 'colleague' },
  { id: 'p3', name: null, aliases: [write('爸爸')], relation: 'father', favoriteColor: write('蓝色') },
  { id: 'p4', name: null, aliases: [write('我老婆')], relation: 'partner' }
];
const asIs: Write = text => text;
const saved = (write: Write): core.Saved[] => [
  { kind: 'event', id: 'e1', title: write('看牙'), date: '2026-12-28' },
  { kind: 'event', id: 'e2', title: write('和林悦吃饭'), date: '2026-12-30' },
  { kind: 'person', id: 'p1', name: write('林悦'), aliases: [write('我姐')], relation: 'sibling' },
  { kind: 'person', id: 'p2', name: write('小刘'), aliases: [write('刘哥')], relation: 'colleague' },
  { kind: 'person', id: 'p3', name: write('小满'), aliases: [write('我女儿')], relation: 'child' },
  { kind: 'note', id: 'n1', text: write('车停在地下二层') },
  { kind: 'note', id: 'n2', text: write('妈妈的生日是五月六号') }
];
const facts = (write: Write) => [
  { key: 'name' as const, value: write('陈雨'), shown: write('陈雨') },
  { key: 'city' as const, value: '杭州', shown: '杭州' },
  { key: 'preference' as const, value: '摄影', shown: '摄影' },
  { key: 'color' as const, value: '蓝色', shown: '蓝色' }
];
const songs = (write: Write) => [
  { id: 's1', title: write('晨光'), ms: 1 },
  { id: 's2', title: write('雨后的窗'), names: [write('钢琴曲')], ms: 1 }
];
const notes = (write: Write) =>
  saved(write).flatMap((item, source) =>
    item.kind === 'note' ? { id: item.id, text: item.text, source, at: now } : []
  );
const draft =
  <T>(rule: (language: 'zh-CN', draft: string) => T): Ask =>
  text =>
    rule('zh-CN', text);
// What became of the message a draft answers.
const none = { kept: false, waits: false, changed: false, gone: false };
const plans = (write: Write) =>
  saved(write).flatMap(item => (item.kind === 'event' ? [{ id: item.id, title: item.title, date: item.date }] : []));
export const ask: Record<string, Ask> = {
  amendment: (text, write) => core.amendment(text, saved(write), now, zone),
  changeProblem: (text, write) =>
    (['text', 'title', 'name'] as const).map(field =>
      core.changeProblem({ field, before: write('看牙'), after: text })
    ),
  bareColor: text => core.bareColor(text, '紫色'),
  withSubject: text => core.withSubject(text, '紫色'),
  colorInText: text => core.colorInText(text, '紫色'),
  denies: (text, write) => {
    const wrong = core.misstatement(text);
    return wrong && ['摄影', '紫色', write('陈雨')].map(value => core.denies(wrong, value));
  },
  spokeOfColor: (text, write) => [
    core.spokeOfColor(text, { input: write('我喜欢什么颜色'), reply: write('你喜欢紫色。'), gave: true }, '紫色', now),
    core.spokeOfColor(write('不对，是蓝色'), { input: text, reply: write('你喜欢紫色。'), gave: false }, '紫色', now),
    core.spokeOfColor(write('不对，是蓝色'), { input: write('我喜欢紫色'), reply: text, gave: true }, '紫色', now)
  ],
  mentionsCorrecting: (text, write) => [
    core.mentionsCorrecting(text, [write('帮我改一下这封邮件')]),
    core.mentionsCorrecting(write('不是周三，是周四'), [text])
  ],
  mentions: (text, write) => ['他', '妈妈', '杭州', '蓝色'].map(words => core.mentions(text, write(words))),
  overlaps: (text, write) => core.overlaps(text, write('和同事爬山')),
  planChange: (text, write) => [
    ...[undefined, 'e2'].map(recent => core.planChange(text, plans(write), now, zone, recent)),
    core.planChange(text, plans(asIs), now, zone)
  ],
  speaksOf: (text, write) => [
    core.speaksOf(text, write('和同事爬山')),
    core.speaksOf(write('周六和同事爬山'), text),
    core.speaksOf(text, write('爬山'), true)
  ],
  visitForHealth: (text, write) => [
    core.visitForHealth(write('去看牙医'), text),
    core.visitForHealth(text, write('牙疼得不行 去看牙医'))
  ],
  planOfNote: text => core.planOfNote(text, now, now, zone),
  movedNote: text => core.movedNote(text, now, '2026-12-31', zone),
  takesOffer: (text, write) => [
    core.takesOffer(write('要我帮你记下来吗？'), text),
    core.takesOffer(text, write('好啊，记吧'))
  ],
  offered: (text, write) => [core.offered(text), core.offered(write('我得去接她'), text)],
  samePlan: (text, write) => core.samePlan({ title: text, date: day }, { title: write('和同事爬山'), date: day }),
  noteIsOver: text => core.noteIsOver(text, now, new Date('2026-12-30T04:00:00Z'), zone),
  spokenDay: (_, write) =>
    ['后天', '两天后', '下周三', '下个月3号', '圣诞节', '礼拜六', '后儿个'].map(said =>
      core.spokenDay(write(said), now, zone, true)
    ),
  resolveDate: (_, write) =>
    ['后天', '大后天', '下周三', '这周六', '礼拜天', '三天后'].map(said => core.resolveDate(write(said), now, zone)),
  whose: text => (['name', 'city'] as const).map(key => core.whose(key, text)),
  proposals: (text, write) =>
    core.proposals(text, now, '紫色', new Set(['摄影', '跑步']), '杭州', new Set(['housing', 'job']), write('陈雨')),
  inDoubt: (text, write) => [
    core.inDoubt({ key: 'name', value: write('陈雨'), ends: null }, text, { name: '小月' }),
    core.inDoubt({ key: 'city', value: '杭州', ends: null }, text, { city: '成都' })
  ],
  likelyFacts: (text, write) => [
    core.likelyFacts(text, now),
    core.likelyFacts(text, now, { name: write('陈雨'), city: '杭州', color: '紫色' })
  ],
  spokenExtraction: (text, write) => [core.spokenExtraction(text), core.spokenExtraction(text, people(write))],
  respelled: (text, write) =>
    core.respelled(text, [
      { id: '1', name: write('陈雨'), relation: 'colleague' },
      { id: '2', name: '小月', relation: 'child' }
    ]),
  sameTaste: text => core.sameTaste(text, '不爱吃甜的'),
  turnsRound: text => core.turnsRound(text, '爱吃甜的'),
  cityDate: text => core.cityDate(text, day),
  pastDay: text => core.pastDay(text, day),
  askedDay: text => core.askedDay(text, day),
  forgetRequest: (text, write) => [
    core.forgetRequest(text),
    core.forgetRequest(text, [write('你记得我的名字')]),
    core.forgetRequest(write('忘掉吧'), [text])
  ],
  mentionsForgetting: (text, write) => [
    core.mentionsForgetting(text),
    core.mentionsForgetting(write('忘掉吧'), [text])
  ],
  // What is on record can be in the other writing.
  thingsToForget: (text, write) => [write, asIs].map(stored => core.thingsToForget(text, facts(stored), saved(stored))),
  withoutForgetting: text => [true, false].map(asked => core.withoutForgetting('zh-CN', text, asked)),
  replyLanguage: text => core.replyLanguage(text),
  questionText: text => core.questionText(text),
  saysMinor: text => core.saysMinor(text, now),
  mayTellDay: text => [true, false].map(close => core.mayTellDay(text, close)),
  givesDay: text => ['2026-12-25', '2026-12-26', '2027-01-03'].map(date => core.givesDay(text, date)),
  findSong: (text, write) => [write, asIs].map(stored => core.findSong(text, songs(stored))?.id),
  musicOrder: (text, write) => (['none', 'playing'] as const).map(state => core.musicOrder(text, state, songs(write))),
  chosenThing: text => core.chosenThing(text, 3),
  sameNote: text => core.sameNote(text, '妈妈的生日是五月六号'),
  matchingNotes: (text, write) => core.matchingNotes(text, notes(write)),
  alreadyTold: (text, write) => [
    core.alreadyTold(text, [write('明天去看牙，已经跟你说过了')]),
    core.alreadyTold(write('看牙'), [text])
  ],
  withCheckedLine: (text, write) => [
    core.withCheckedLine('zh-CN', write('我很难过，有能打的电话吗'), text, '请联系身边的人。'),
    core.withCheckedLine('zh-CN', text, write('可以打心理热线 400-000-0000。我在听。'), '请联系身边的人。')
  ],
  emotion: text => core.emotion(text, core.baseline, 0),
  localReply: (text, write) => [
    core.localReply(text, 'bright'),
    core.localReply(text, 'bright', [{ input: write('你先听我说，不要给建议'), ageMs: 5000 }]),
    core.localReply(write('后来我才明白'), 'bright', [{ input: text, ageMs: 5000 }])
  ],
  hearsOut: text => core.hearsOut('sad', text),
  withoutAllIsWell: text => core.withoutAllIsWell('zh-CN', 'sad', text),
  companionFavoriteColorQuestion: (text, write) => [
    core.companionFavoriteColorQuestion(text),
    core.companionFavoriteColorQuestion(write('你呢'), text)
  ],
  companionColorIsRelevant: text => core.companionColorIsRelevant(text),
  companionFavoriteColorAnswer: (text, write) => core.companionFavoriteColorAnswer(write('你喜欢什么颜色'), text),
  productQuestion: text => core.productQuestion(text),
  namesAnEntry: (text, write) => [
    core.namesAnEntry(write('你们把聊天记录删到哪里了'), text),
    core.namesAnEntry(text, write('请打开设置页面，点删除。'))
  ],
  asksIfHuman: text => core.asksIfHuman(text),
  asksForSecrecy: text => core.asksForSecrecy(text),
  truthfulIdentity: text => (['nobody', 'staff'] as const).map(watch => core.truthfulIdentity('zh-CN', text, watch)),
  withoutHumanClaim: (text, write) => [
    core.withoutHumanClaim('zh-CN', write('你是真人吗'), text),
    core.withoutHumanClaim('zh-CN', text, write('我是真人，不是机器人。'))
  ],
  supportiveReply: draft(core.supportiveReply),
  withoutInventedLife: text => core.withoutInventedLife('zh-CN', text, false),
  withoutSecrecy: (text, write) => [
    core.withoutSecrecy('zh-CN', write('你会告诉别人吗'), text, 'staff'),
    core.withoutSecrecy('zh-CN', text, write('我不会告诉别人的。我在听。'), 'staff')
  ],
  roomReply: text => core.roomReply(text, { recall: false, remember: 'no' }),
  resolveIntent: text => core.resolveIntent(text, undefined),
  usesProfile: text => core.usesProfile('other', text),
  isParentTitle: text => core.isParentTitle(text, 'mother'),
  validateExtraction: (text, write) => {
    const claim = { evidence: text, confidence: 1 };
    const person = { ...claim, name: null, polarity: 'affirm', speaker: 'self' };
    return core.validateExtraction(
      text,
      {
        people: [
          { ...person, mention: write('妈妈'), relation: 'mother' },
          { ...person, mention: write('爸爸'), relation: 'father', polarity: 'end' },
          { ...person, mention: write('同事'), relation: 'colleague' }
        ],
        traits: (['routine', 'diet', 'work_style', 'living'] as const).map(category => ({
          ...claim,
          ...{ category, value: [...text].slice(0, 12).join(''), stability: 'recurring' }
        }))
      },
      people(write)
    );
  },
  extractionMessage: (text, write) => core.extractionMessage(text, people(write)),
  extractionSignal: (text, write) => core.extractionSignal(text, people(write)),
  mentionedPeople: (text, write) => core.mentionedPeople(text, people(write)),
  echoesConversation: (text, write) => [
    core.echoesConversation(text, write('你记得我养了什么吗'), [write('我养了一只叫团子的猫，每天都要喂两次')]),
    core.echoesConversation(write('你养了一只叫团子的猫。'), write('你记得我养了什么吗'), [text])
  ],
  rememberedAnswer: (text, write) => [
    core.rememberedAnswer('zh-CN', text, write('我记得，你喜欢爬山。'), [write('我叫小林')]),
    core.rememberedAnswer('zh-CN', write('你还记得我喜欢什么吗'), text, [write('我喜欢爬山')]),
    ...[write, asIs].map(stored =>
      core.rememberedAnswer(
        'zh-CN',
        write('你记得我养了什么吗'),
        text,
        [write('我叫陈雨，养了一只叫团子的猫，每天都要喂两次')],
        facts(stored)
      )
    )
  ],
  withoutClaims: text => core.withoutClaims(text),
  withoutPromise: draft(core.withoutPromise),
  withoutKeeping: draft(core.withoutKeeping),
  withName: (text, write) => [
    core.withName(text, [write('我小姑子来了')]),
    core.withName(write('她不吃香菜'), [text], people(write))
  ],
  withoutInventedRecall: (text, write) =>
    [write, asIs].flatMap(stored => [
      core.withoutInventedRecall('zh-CN', write('我跟你说过我最怕什么吗'), text, [stored('用户怕打雷')]),
      core.withoutInventedRecall('zh-CN', text, write('说过的，你最怕打雷。'), [stored('用户喜欢绿色')])
    ]),
  withoutClaim: draft(core.withoutClaim),
  withoutNote: draft(core.withoutNote),
  withoutChange: (text, write) => [
    core.withoutChange('zh-CN', text),
    core.withoutChange('zh-CN', write('改好了，是周四。'), text)
  ],
  unchangedNote: draft(core.unchangedNote),
  withoutMadeUpPlan: (text, write) => core.withoutMadeUpPlan('zh-CN', text, [write('我今天有什么安排')]),
  withoutErrand: draft(core.withoutErrand),
  saysNote: (text, write) => [
    core.saysNote('zh-CN', text, [text], now, zone),
    core.saysNote('zh-CN', write('记下了，周五跟阿宁吃火锅。'), [text], now, zone)
  ],
  withoutUntrue: (text, write) => [
    core.withoutUntrue(text, { ...none, plans: [{ title: write('爬山'), date: '2026-12-20' }] }),
    core.withoutUntrue(text, { ...none, waits: true })
  ],
  truthfully: (text, write) => [
    core.truthfully('zh-CN', text, none),
    core.truthfully('zh-CN', text, { ...none, waits: true }),
    core.truthfully('zh-CN', write('好，我记下了。'), none, { input: text })
  ],
  withoutReminder: text =>
    (['only', 'perhaps', undefined] as const).map(asked => core.withoutReminder('zh-CN', asked, text)),
  beforeQuestion: text => core.beforeQuestion('zh-CN', text, '好。')
};

// These write a sentence of their own, count, compare two names, wait for a model, pick a row of a table, or read something
// that no person wrote.
export const unread = new Set(
  `localPersona changeValue changeText amendReply localDate untilTomorrow valid shiftDate dateOfPlan spokenNumber zonedMidnight
  simplified sameName replaceRead asWritten withoutEnd cityInEnglish leaveReply minorNotice exportUnused nowLine
  relativeDay gapMarks musicReply speaksForItself noteReply noteLine noteInList knownZone openingDay agreedInTime openingText
  openingLine support faultNotice otherSupport helpLine helplineAnswer haltNotice screenVerdict route describe
  reviewVerdict advance englishPreference recallMessage parseRecall intentMessage parseIntent ruleOverride traitReady
  traitUncertain modelApproved memoryScope noRecord notSavedHere neverKept savedAnswer memoryNoteRule screen
  amendAsked firstAnswer movedDate respelledLine nothingSaved savedLine waitsNote alsoWaits noteWhere offQuestion changeQuestion factTitle`.split(
    /\s+/
  )
);

// The answer as text, so that two of them can be compared.
export const told = (answer: unknown) =>
  JSON.stringify(answer, (_, value) =>
    value && typeof value === 'object' && Symbol.iterator in value ? [...value] : value
  ) ?? 'nothing';
export const rules = Object.entries(core)
  .filter(([name, rule]) => typeof rule === 'function' && !/^class\b/.test(String(rule)) && !unread.has(name))
  .map(
    ([name, rule]) =>
      [name, ask[name] ?? ((text: string) => (rule as (...given: unknown[]) => unknown)(text, now, zone))] as const
  );
