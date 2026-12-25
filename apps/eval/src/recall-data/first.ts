import type { RecallCase } from '../recall.js';

// MOMO-US-118, written on 2026-12-24 by a separate Claude agent that was told what the feature is for and saw none of its
// code. Everything is made up. The prompt and the rules may be adjusted against this batch.
export const first: readonly RecallCase[] = [
  {
    kind: 'note',
    text: '我把备用钥匙放在鞋柜最上面那个盒子里',
    same: '备用钥匙我放哪了',
    reworded: ['开门的东西我藏哪儿了', '进不去家了，多配的那把在什么地方'],
    near: '我上次换门锁是哪一年'
  },
  {
    kind: 'note',
    text: '我对象最爱吃榴莲千层',
    same: '我对象爱吃什么来着',
    reworded: ['想给女朋友买个甜品，挑哪种好', '我家那位喜欢什么口味的蛋糕'],
    near: '我对象几点下班'
  },
  {
    kind: 'note',
    text: '表妹三月份要去成都读研',
    same: '表妹去哪读研啊',
    reworded: ['我姨家那丫头到哪个城市上学', '小姑娘开春以后往哪边深造'],
    near: '表妹的男朋友是做什么的'
  },
  {
    kind: 'note',
    text: '我的自行车是蓝色的捷安特',
    same: '我自行车什么牌子',
    reworded: ['我平时骑的那辆长什么样', '我那个两轮代步工具是哪家出的'],
    near: '我上次修自行车花了多少钱'
  },
  {
    kind: 'note',
    text: '老家的房子每年腊月二十要回去打扫',
    same: '老家房子什么时候打扫',
    reworded: ['春节前我几号得收拾屋子', '搞卫生是定在哪一天来着'],
    near: '老家的房子是哪年盖的'
  },
  {
    kind: 'note',
    text: '我爸不吃香菜',
    same: '我爸不吃什么',
    reworded: ['给老头子叫外卖有什么要避开的', '父亲有啥忌口'],
    near: '我爸一般几点睡觉'
  },
  {
    kind: 'note',
    text: '班主任的办公室在三号楼五层',
    same: '班主任办公室在几层',
    reworded: ['我该上哪儿找孩子的老师', '想见学校里带我家娃的那位得往哪走'],
    near: '班主任教哪一科'
  },
  {
    kind: 'note',
    text: '我跑完步习惯喝一杯冰美式',
    same: '我跑完步喝什么',
    reworded: ['运动之后我一般来点什么饮料', '锻炼结束我爱点哪种咖啡'],
    near: '我昨天跑了几公里'
  },
  {
    kind: 'note',
    text: '冬天的厚被子收在床底下的收纳箱里',
    same: '厚被子收哪了',
    reworded: ['降温了 晚上盖的搁哪儿了', '要换暖和点的铺盖，去哪翻'],
    near: '那床厚被子多少钱买的'
  },
  {
    kind: 'note',
    text: '我和老公是在大学话剧社认识的',
    same: '我和老公怎么认识的',
    reworded: ['我跟我先生当年哪儿碰见的', '我们两口子最早是通过什么活动走到一起的'],
    near: '我老公生日是哪天'
  },
  {
    kind: 'note',
    text: '阳台那盆茉莉要三天浇一次水',
    same: '茉莉多久浇一次',
    reworded: ['我养的花隔多长时间该喂一回', '外面那棵植物怎么照顾'],
    near: '那盆茉莉是谁送我的'
  },
  {
    kind: 'note',
    text: '我下个月要考日语N2',
    same: '我什么时候考日语',
    reworded: ['我最近在啃哪门外国话', '那个水平测试我报了几级'],
    near: '我日语老师姓什么'
  },
  {
    kind: 'note',
    text: '楼下理发店的小吴剪头发最合我心意',
    same: '理发店哪个师傅剪得好',
    reworded: ['我想修个刘海，找谁靠谱', '弄造型的话我一般认准哪位师傅'],
    near: '楼下理发店几点关门'
  },
  {
    kind: 'note',
    text: '奶奶家的电饭煲坏了，想给她换个新的',
    same: '奶奶家什么坏了',
    reworded: ['老太太厨房里缺哪样', '我打算孝敬长辈什么小家电来着'],
    near: '奶奶今年多大岁数了'
  },
  {
    kind: 'note',
    text: '我手机壁纸是去年在青海湖拍的',
    same: '我手机壁纸在哪拍的',
    reworded: ['我屏幕上那张照片是什么地方', '锁屏那个风景是哪儿'],
    near: '我这手机用了几年了'
  },
  {
    kind: 'note',
    text: '儿子的家长会定在这周五下午四点',
    same: '家长会几点',
    reworded: ['学校叫我什么时候过去', '老师约咱们大人见面是哪天'],
    near: '儿子这次数学考了多少分'
  },
  {
    kind: 'note',
    text: 'My sister Nora collects vintage teapots',
    same: 'what does Nora collect again',
    reworded: ['any gift ideas for my sibling?', "what's she into, the girl I grew up with"],
    near: "when does Nora's flight land"
  },
  {
    kind: 'note',
    text: 'The spare key is under the blue flowerpot',
    same: "where's the spare key",
    reworded: ["I'm locked out, how do I get in", 'where did I hide that thing for opening the front door'],
    near: 'who did I lend my drill to'
  },
  {
    kind: 'note',
    text: 'I park on level 4 of the Maple Street garage',
    same: 'what level do I park on',
    reworded: ["where'd I leave my car", 'Which floor is my vehicle on?'],
    near: 'how much does the garage cost per month'
  },
  {
    kind: 'note',
    text: "Book club meets every second Tuesday at Priya's place",
    same: 'when does book club meet',
    reworded: ['what night do I see my reading group', 'whose house do we discuss novels at'],
    near: 'who picked the last book for book club'
  },
  {
    kind: 'note',
    text: 'My favourite pizza topping is roasted garlic',
    same: "what's my favourite pizza topping",
    reworded: ['what do I like on a pie', 'how should you order for me at the Italian joint'],
    near: 'when did I last have pizza'
  },
  {
    kind: 'note',
    text: 'Dad retires at the end of June',
    same: 'when does dad retire',
    reworded: ['when is my old man done with work', 'What month does my father stop going into the office?'],
    near: 'what did dad get me for christmas'
  },
  {
    kind: 'note',
    text: 'I want to learn the ukulele this winter',
    same: 'what did I want to learn this winter',
    reworded: ['which instrument was I gonna pick up', 'what was my music goal for the cold months'],
    near: 'how much did my guitar cost'
  },
  {
    kind: 'note',
    text: 'The wifi router needs a restart every Sunday night',
    same: 'when should I restart the router',
    reworded: ["what's that weekly internet chore I have", 'how do I keep my connection from dropping at home'],
    near: 'what year did we buy the router'
  }
];
