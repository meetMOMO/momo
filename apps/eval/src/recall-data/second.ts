import type { RecallCase } from '../recall.js';

// MOMO-US-118, written on 2026-12-24 by a separate Claude agent that was told what the feature is for and saw none of its
// code. Everything is made up. Kept apart: a number
// measured here is only worth something while nothing has been adjusted to these sentences.
export const second: readonly RecallCase[] = [
  {
    kind: 'event',
    text: '取定制西装',
    date: '2027-01-14',
    same: '西装是哪天去取来着',
    reworded: ['我找裁缝做的那身正装什么时候能拿啊'],
    chat: '今天食堂的土豆丝咸死了'
  },
  {
    kind: 'event',
    text: '陪我妈去看越剧',
    date: '2027-01-23',
    same: '越剧那天要不要提前吃晚饭',
    reworded: ['和老太太听戏是几号来着'],
    chat: '你说猫为什么喜欢钻纸箱'
  },
  {
    kind: 'event',
    text: '水管师傅上门',
    date: '2027-01-08',
    same: '师傅上门之前我要不要先关总阀',
    reworded: ['厨房漏水那事，修理工哪天过来'],
    chat: '头发剪短了两厘米，没一个人发现'
  },
  {
    kind: 'event',
    text: '社区包饺子活动',
    date: '2027-02-04',
    same: '包饺子活动要自己带围裙吗',
    reworded: ['居委会组织大伙儿擀皮儿那次是哪天'],
    chat: '地铁上有人外放短视频，好吵'
  },
  {
    kind: 'event',
    text: '还图书馆的书',
    date: '2027-01-19',
    same: '图书馆那几本我还没看完呢，能续吗',
    reworded: ['借来的那几册小说，截止到哪天啊'],
    chat: '外面打雷了吓我一跳'
  },
  {
    kind: 'event',
    text: '姥姥八十大寿',
    date: '2027-02-20',
    same: '八十大寿送什么好，买金子太贵了',
    reworded: ['给外婆过生日我穿红的行不行'],
    chat: '键盘上的空格键粘住了，好烦'
  },
  {
    kind: 'event',
    text: '退租交钥匙',
    date: '2027-02-28',
    same: '退租那天房东要是挑毛病怎么办',
    reworded: ['我哪天得从现在这屋搬走来着'],
    chat: '你觉得橘子和橙子哪个好剥'
  },
  {
    kind: 'event',
    text: 'Piano recital',
    date: '2027-02-12',
    same: 'what should I wear to the recital',
    reworded: ['when do I have to play in front of everyone again?'],
    chat: 'is it weird to put ketchup on eggs'
  },
  {
    kind: 'event',
    text: 'Pick up the rental van',
    date: '2027-01-29',
    same: 'does the rental place open before nine?',
    reworded: ['what day do we collect the truck for moving house'],
    chat: 'my toast landed butter side down, classic'
  },
  {
    kind: 'event',
    text: 'Garden club plant swap',
    date: '2027-03-13',
    same: 'how many seedlings can I take to the plant swap?',
    reworded: ["When's that thing where we all trade cuttings?"],
    chat: 'The bus was twenty minutes late and then two came at once.'
  },
  {
    kind: 'person',
    text: '阿澈，健身房教练',
    same: '阿澈今天又让我多做了两组',
    reworded: ['带我撸铁的那个人叫啥来着'],
    chat: '快递显示派送中显示了一整天'
  },
  {
    kind: 'person',
    text: '贺姐，楼下花店老板',
    same: '贺姐今天送了我一枝向日葵',
    reworded: ['卖我玫瑰的那位大姐怎么称呼'],
    chat: '手机电量一到百分之二十我就着急'
  },
  {
    kind: 'person',
    text: '裴小满，小学同桌',
    same: '昨天梦到裴小满了，我俩还在抢橡皮',
    reworded: ['小时候坐我旁边那个女生不知道现在在哪'],
    chat: '中午想吃点辣的，又怕上火'
  },
  {
    kind: 'person',
    text: '佳禾，我表妹',
    same: '佳禾下周来我家住几天',
    reworded: ['我舅家那个小姑娘最近在忙什么'],
    chat: '这部剧第三集开始就烂了'
  },
  {
    kind: 'person',
    text: '老阎，钓友',
    same: '老阎说他昨天一条都没钓着',
    reworded: ['常跟我一块儿去水库甩竿的那位，他多大岁数了'],
    chat: '给我讲个冷笑话吧'
  },
  {
    kind: 'person',
    text: '闵老师，我儿子的班主任',
    same: '闵老师刚在群里发了通知',
    reworded: ['我家娃学校里管他们班的是谁啊'],
    chat: '刚下了场小雪，路上滑得很'
  },
  {
    kind: 'person',
    text: 'Fergus, my flatmate',
    same: 'Fergus ate my leftovers again',
    reworded: ["what's the name of the guy I live with?"],
    chat: 'tell me a fun fact about octopuses'
  },
  {
    kind: 'person',
    text: 'Marisol, my Spanish tutor',
    same: 'Marisol gave me so much homework this week',
    reworded: ["who's teaching me to hablar again lol"],
    chat: 'my laptop fan sounds like a helicopter'
  },
  {
    kind: 'note',
    text: '我睡觉一定要开着小夜灯',
    same: '小夜灯坏了今晚怎么办',
    reworded: ['为什么屋里太黑我就躺不踏实啊'],
    chat: '公园里的鸽子胖得飞不动'
  },
  {
    kind: 'note',
    text: '我把老相机放在衣柜顶上的鞋盒里',
    same: '老相机里好像还有一卷没冲的胶卷',
    reworded: ['拍胶片那个家伙我搁哪儿了'],
    chat: '老板今天居然夸我了，有点慌'
  },
  {
    kind: 'note',
    text: '我每个月最后一个周日给家里大扫除',
    same: '大扫除好累，能不能请人来做',
    reworded: ['我一般啥时候擦玻璃拖地啊'],
    chat: '为啥打哈欠会传染'
  },
  {
    kind: 'note',
    text: '我最受不了别人吃饭吧唧嘴',
    same: '隔壁桌吧唧嘴吧唧得我想换位子',
    reworded: ['有没有人跟我一样，听见旁边嚼东西出声就火大'],
    chat: '今天电梯坏了爬了十四楼'
  },
  {
    kind: 'note',
    text: '我高中的时候是校排球队的二传',
    same: '好想再打一次排球',
    reworded: ['我年轻那会儿搞过什么体育项目你知道吗'],
    chat: '泡面加个蛋就觉得日子过得还行'
  },
  {
    kind: 'note',
    text: '我家的扫地机器人叫阿旺',
    same: '阿旺又卡在沙发底下了',
    reworded: ['吸尘的那个小玩意儿我给它起了啥名'],
    chat: '帮我想个朋友圈文案，配一张晚霞的图'
  },
  {
    kind: 'note',
    text: '我喝豆浆要加盐不加糖',
    same: '早饭买豆浆，老板又问我甜的咸的',
    reworded: ['早点铺那杯白白的东西我习惯什么口味来着'],
    chat: '这件毛衣洗完缩水缩得能给娃娃穿'
  },
  {
    kind: 'note',
    text: '我的愿望是去冰岛看一次极光',
    same: '冰岛冬天得零下多少度啊',
    reworded: ['天上那种绿油油的光带，我这辈子能亲眼见着吗'],
    chat: '隔壁装修从早上钻到现在'
  },
  {
    kind: 'note',
    text: '我周末在老街学修钟表',
    same: '钟表里面那个小齿轮太难装了',
    reworded: ['我休息那两天在琢磨啥手艺来着'],
    chat: '今天啥也没干，瘫了一天'
  },
  {
    kind: 'note',
    text: "I can't stand the smell of lavender",
    same: 'someone gave me lavender soap for my birthday, what do I do with it',
    reworded: ['which scent makes me feel ill again?'],
    chat: 'Monday should be illegal'
  },
  {
    kind: 'note',
    text: 'I grew up on a sheep farm in Wales',
    same: 'Do you think sheep recognise each other?',
    reworded: ['where did I spend my childhood?'],
    chat: 'What can I cook with half a cabbage and some rice?'
  },
  {
    kind: 'note',
    text: 'I always watch the credits until the very end',
    same: 'the credits went on for eleven minutes last night',
    reworded: ['why do i stay in my cinema seat after everyone else has gone?'],
    chat: "I've had the same pen for six years, which feels like an achievement"
  }
];
