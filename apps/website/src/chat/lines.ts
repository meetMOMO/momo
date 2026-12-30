import { inDistress, support as supportText } from '@meetmomo/momo-core';

// What MOMO answers on the website. These are written lines, not a model: a visitor has no account, and a model for
// everyone needs limits, a budget and the safety checks of the chat first. `answer` is the one place to replace then.
export type Tone = 'warm' | 'bright' | 'gentle';
export type Place = 'products' | 'wardrobe' | 'friends' | 'scenes' | 'shells' | 'custom';
export type Line = {
  text: string;
  tone?: Tone;
  // Where on the site this is about.
  go?: Place;
  // Somebody may be in danger. No joke comes after it.
  serious?: true;
};

export const places: Record<Place, { label: string; to: string }> = {
  products: { label: '精选产品', to: '/#products' },
  wardrobe: { label: 'MOMO 衣橱', to: '/#wardrobe' },
  friends: { label: '动物伙伴', to: '/#friends' },
  scenes: { label: '桌面场景', to: '/#scenes' },
  shells: { label: 'Apple Watch 表座与外壳', to: '/#shells' },
  custom: { label: '个人定制', to: '/custom' }
};

export const greeting: Line = { text: '哦，是你呀。', tone: 'warm' };
export const openers = ['你是谁？', '今天好累', '有什么衣服？', '能做成我家的猫吗？'];

// The words and the rule of the chat itself. The wider of its two rules: here a needless offer of help costs nothing, a
// joke at the wrong moment does.
export const support: Line = { text: supportText('', 'zh-CN'), tone: 'gentle', serious: true };

const topics: { about: RegExp; lines: Line[] }[] = [
  {
    about: /你是谁|你叫|叫什么|介绍.{0,3}(你|自己)|who are you|your name/i,
    lines: [
      { text: 'MOMO，纸箱质检员。你桌上要是有箱子，我先坐为敬。', tone: 'warm' },
      { text: '我是 MOMO。一只耳朵立着，一只折着，两只都在听你说话。', tone: 'warm' }
    ]
  },
  {
    about: /真人|机器人|人工智能|是不是.{0,3}(ai|假)|预设|台词|\bai\b/i,
    lines: [{ text: '我是 AI 角色，不是真人。这个网页上我先背台词，还没接上实时对话。', tone: 'warm' }]
  },
  {
    about: /定制|照片|我家|我的(猫|狗|宠物)|做成|custom/i,
    lines: [
      { text: '两张照片，正面一张，背面一张。花纹别拍糊了，我会检查。', tone: 'warm', go: 'custom' },
      { text: '可以。不过先说好，纸箱还是我的。', tone: 'warm', go: 'custom' }
    ]
  },
  {
    about: /难过|伤心|想哭|哭了|失恋|分手|孤单|孤独|焦虑|害怕|委屈|崩溃|sad|lonely/i,
    lines: [
      { text: '那你坐过来一点。不用说话也行，我本来就不爱说话。', tone: 'gentle' },
      { text: '嗯，我在。纸箱分你一半，今天只分今天的。', tone: 'gentle' }
    ]
  },
  {
    about: /累|困|加班|压力|烦|不想(上班|动|起)|周一|tired/i,
    lines: [
      { text: '今天的事做到这里也算数。喝口水，我帮你盯着门。', tone: 'gentle' },
      { text: '再睡五分钟？这方面我是专家，听我的，睡十分钟。', tone: 'gentle' }
    ]
  },
  {
    about: /开心|高兴|升职|好消息|成功|通过了|放假|哈哈|太棒|happy/i,
    lines: [
      { text: '这表情是在替你高兴。你仔细看，嘴角动了。', tone: 'bright' },
      { text: '不错嘛。小鱼干拿出来，庆祝一下，主要是我吃。', tone: 'bright' }
    ]
  },
  {
    about: /晚安|睡了|good ?night/i,
    lines: [{ text: '去睡吧。你关灯，我值班。', tone: 'gentle' }]
  },
  {
    about: /多少钱|价格|售价|贵|怎么买|购买|下单|发货|开售|price|buy/i,
    lines: [{ text: '还没开售，现在都是设计预览。先看看，看又不要钱。', tone: 'warm', go: 'products' }]
  },
  {
    about: /衣|穿|换装|造型|套装|帽|万圣|圣诞|春节|outfit/i,
    lines: [
      { text: '二十套。没有一套是我自己选的，但是都挺合身。', tone: 'warm', go: 'wardrobe' },
      { text: '小恐龙那套可以试。刚才那声是吼，才没有喵。', tone: 'bright', go: 'wardrobe' }
    ]
  },
  {
    about: /手表|watch|充电|表带|表座|外壳/i,
    lines: [{ text: '手表横过来放进外壳，屏幕就成了脸。脑子还是手表的。', tone: 'warm', go: 'shells' }]
  },
  {
    about: /朋友|伙伴|海苔|艾斯|小满|点点|边牧|橘猫|三花|狗|friend/i,
    lines: [{ text: '海苔负责试吃，艾斯负责网球，小满负责晒太阳。箱子归我。', tone: 'warm', go: 'friends' }]
  },
  {
    about: /桌|纸箱|箱子|猫爬架|摆件|场景|老鼠/i,
    lines: [{ text: '我喜欢的是纸箱。你也在，纯属巧合。', tone: 'warm', go: 'scenes' }]
  },
  {
    about: /产品|圆屏|方屏|屏幕|有什么|卖什么|看看|推荐|product/i,
    lines: [{ text: '圆屏一款，方屏一款，脸是同一张。你挑个顺眼的。', tone: 'warm', go: 'products' }]
  },
  {
    about: /鱼|吃|饿|罐头|零食|猫粮|fish/i,
    lines: [
      { text: '小鱼干，给我的？放那儿吧，我考虑一下。好，考虑完了。', tone: 'bright' },
      { text: '这条鱼是证物，我先保管。', tone: 'warm' }
    ]
  },
  {
    about: /丑|笨|胖|臭脸|懒|讨厌你|凶/i,
    lines: [
      { text: '这不是臭脸，这是我的脸。', tone: 'warm' },
      { text: '懒？我今天很忙，还有三个觉要睡。', tone: 'warm' }
    ]
  },
  {
    about: /喜欢|爱你|可爱|抱|摸|想你|love|cute/i,
    lines: [
      { text: '哼。那你就坐这儿吧。', tone: 'bright' },
      { text: '摸可以，别弄乱我的条纹。一边三道，我数过。', tone: 'bright' }
    ]
  },
  {
    about: /再见|拜拜|走了|bye/i,
    lines: [{ text: '走吧。我没在等你，就是回头看看你跟上了没。', tone: 'gentle' }]
  },
  {
    about: /你好|您好|哈喽|嗨|在吗|早|\bhi\b|hello|hey|喵/i,
    lines: [
      { text: '想我啦？直说就行。', tone: 'warm' },
      { text: '在。刚坐完一个纸箱，质量一般。', tone: 'warm' }
    ]
  }
];
const otherwise: Line[] = [
  { text: '这句我听懂了，但是没背过台词。换一句试试？', tone: 'warm' },
  { text: '嗯。我假装思考一下……思考完了，你说得对。', tone: 'warm' },
  { text: '这题超纲了。问我衣服、朋友或者手表，我会。', tone: 'warm' }
];

// `turn` picks the wording, so that asking twice does not get the same words twice.
export function answer(said: string, turn: number): Line {
  if (inDistress(said)) return support;
  const lines = topics.find(({ about }) => about.test(said))?.lines ?? otherwise;
  return lines[turn % lines.length]!;
}
