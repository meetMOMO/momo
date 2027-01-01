import { simplified } from '../dist/index.js';

// The sentences of the tests the way they are written in Taiwan and Hong Kong. Every pair that `simplified` knows is turned
// round. Where several characters are read as one, the usual one is chosen here, and a word may ask for another.
const usual =
  '了了你你说說个個周週么麼喜喜里裡别別家家后後他他吃吃出出面面回回录錄只只关關真真发發颜顏复復听聽才才药藥账帳当當千千它它线線注注几幾于於为為系係姐姐床床累累绿綠果果准準表表台台干幹游遊钟鐘玩玩板板球球麻麻证證划劃苏蘇团團借借并並杰傑豆豆念念历歷杯杯秘祕奖獎症症核核愿願产產净淨启啟向向坏壞剩剩挂掛郁鬱吊吊升升群群骂罵克克脏髒款款困困签簽荐薦研研绝絕志志鸡雞折折酸酸松鬆舍捨冲衝搜搜胡胡制制村村云雲幸幸亮亮烟煙阅閱尝嘗戚戚呆呆闲閒余餘布布局局私私尽盡娘娘德德卷卷痴癡范範夸誇秋秋馈饋恶惡墙牆昆昆彩彩致致扣扣凶兇厕廁叹嘆构構晒曬炼煉卫衛须須占佔峰峰佛佛污污湿濕扎扎姜薑虫蟲咸鹹曲曲咬咬汇匯采採妆妝征征蒙蒙杆桿谷谷暖暖获獲卜卜托託丰豐糟糟丑醜韭韭糊糊喂餵霉黴衔銜咽咽伙夥欲慾勤勤梁梁朴樸毁毀沈沈粽粽铺鋪谣謠碰碰逾逾挽挽暗暗斗鬥剃剃着著';
const words = `
  头发 頭髮  理发 理髮  掉发 掉髮  染发 染髮  剪发 剪髮  长发 長髮  短发 短髮  洗发 洗髮
  脱发 脫髮  发型 髮型  干净 乾淨  干燥 乾燥  饼干 餅乾  干杯 乾杯  干脆 乾脆  干涉 干涉
  干扰 干擾  皇后 皇后  公里 公里  联系 聯繫  系统 系統  系列 系列  面条 麵條  面包 麵包
  面粉 麵粉  吃面 吃麵  拉面 拉麵  泡面 泡麵  一只 一隻  两只 兩隻  几只 幾隻  这只 這隻
  那只 那隻  复杂 複雜  重复 重複  复习 複習  复印 複印  日历 日曆  农历 農曆  松树 松樹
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
