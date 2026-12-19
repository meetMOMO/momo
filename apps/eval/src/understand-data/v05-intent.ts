import type { IntentLabel } from '@meetmomo/momo-core';
import type { IntentCase } from '../understand-types.js';

// MOMO-US-209 AC6. Original synthetic holdout. Each pair contributes two independent utterances.
// Keep order and IDs fixed after review begins. Do not use for prompt or validator development.
type Pair = [zh: string, en: string, hard?: true];
const samples: Record<IntentLabel, Pair[]> = {
  share: [
    ['午休走到旧码头，撞见一艘紫色的小拖船。', 'The conductor on my train whistled the entire last stop.'],
    ['我蒸的蛋羹这回总算没蜂窝眼了。', 'My basil finally sprouted a second pair of leaves.'],
    ['奶奶给我看了她年轻时写的电影票背面。', 'I found a tiny brass key in my old violin case.'],
    ['刚刚剪了刘海，额头忽然好凉。', 'I cycled over the footbridge for the first time after work.'],
    ['下班绕去河边，桥洞里有人拉二胡。', 'A kid waved at me from the top of a double-decker bus.'],
    ['我把旧围裙改成了能装三本书的包。', 'The scarf I finished this morning reaches all the way to my knees.'],
    ['合唱团排练结束啦，我们最后那个和弦好齐。', 'Our tiny local cinema gave out paper crowns at the matinee.'],
    ['午饭抽到食堂最后一张新品试吃券。', 'Someone left a jar of fresh figs by our apartment mailboxes.'],
    ['天台看到了流星，我还没来得及许愿。', 'I managed to flip a pancake without losing any of it today.'],
    ['我的画第一次贴上了社区展板。', 'I just got my first wave back from the ferry captain.'],
    ['茶杯上缺的那一角补好了，金灿灿的。', 'My sister mailed me a pressed fern in a birthday card.'],
    ['今早地铁居然有座，我一路看完了那本漫画。', 'I took a lunch break outside and watched two ducks steal a bagel.'],
    ['刚才去还伞，结果被塞了一兜橘子。', 'My pottery teacher let me open the kiln this afternoon.'],
    ['今天睡醒发现自己把枕头翻了个面。', 'I wore mismatched socks to rehearsal and nobody noticed.'],
    [
      '今天的小事说完我就走啦，楼顶终于开了一朵昙花。',
      'Just passing along my good news. The library bought my little zine!',
      true
    ],
    ['你猜我在电梯里碰上谁？初中那个教美术的老师！', 'Guess what landed on my sleeve? A blue dragonfly!', true],
    ['上次说要学轮滑，这会儿我能自己刹车啦。', 'Remember that stained shirt? I turned it into a cushion today.', true],
    [
      '我也没想让你出主意，纯分享，手冲壶到了。',
      'No tips needed, just showing off the bread I baked for the fair.',
      true
    ],
    [
      '风把帽子吹进了喷泉，我笑出了声，跟你分享一下。',
      'The invitation said “bring a friend” so I took a cardboard cutout. Everyone laughed.',
      true
    ],
    [
      '我说“明天再说”的那盆花，今天终于给它换好盆了。',
      'Today I got a fortune cookie that read “ask for advice.” What a coincidence!',
      true
    ]
  ],
  vent: [
    ['提案被搁了整整一个月，我真觉得白忙了。', 'They forgot to credit me in the programme. That really stings.'],
    ['今天在窗口跑了三趟，实在憋得难受，想倒倒苦水。', 'I need to get this dreadful train ride off my chest.'],
    ['他们又一声不吭改时间，我气得手心都发热。', 'Getting talked over all afternoon has left me completely drained.'],
    [
      '我费劲准备的惊喜，她连包装都没拆，心里好酸。',
      'I feel so small after that performance review. Just sit with me a minute.'
    ],
    ['明明认真练过，上台还是忘词了，越想越懊恼。', 'I lost the match by a single point and I am gutted.'],
    ['就让我把今天的委屈一口气说完吧。', 'Please let me rant about how unfair the rota is.'],
    ['群里热闹得很，偏偏没人回我，好失落。', 'I miss having someone to chat to on my way home.'],
    ['小组作业全压在我身上，脑子都木了。', 'I am so fed up with everyone changing the brief at the last minute.'],
    ['好不容易攒起来的一点信心又没了，抱抱我吧。', 'I feel embarrassed every time I replay that awkward introduction.'],
    ['我现在一点也不想听道理，只想发会儿牢骚。', 'All I need right now is a friendly ear.'],
    [
      '难道我连安安静静吃个饭都不配吗？唉。',
      'Why does every little thing have to go wrong on the same day? Ugh.',
      true
    ],
    ['你能别急着替我分析，听听我有多窝火吗？', 'Can you hear me out before anyone tries to fix this mess?', true],
    [
      '一直被劝“该去道歉”，但我只想有人懂我的委屈。',
      'He keeps asking “what will you do?” and I just want to cry for a bit.',
      true
    ],
    ['谁会喜欢被临时放鸽子啊，我就是想抱怨两句。', 'How is that even fair? Please just let me blow off steam.', true],
    [
      '我知道该怎么回邮件了，只是咽不下这口气。',
      'I know exactly how to handle it. I still need to talk about how awful it felt.',
      true
    ],
    [
      '又搞砸了，先陪我叹口气，办法明天再想。',
      'Save the advice for tomorrow. Tonight I just want a little sympathy.',
      true
    ],
    [
      '他们凭什么替我选？别回答，我只是在发泄。',
      'Is it too much to ask that someone shows up on time? Just venting.',
      true
    ],
    [
      '我想说的有点乱，别给方案也别打断，好不好？',
      'Would you mind listening without offering a solution for once?',
      true
    ],
    [
      '“给个建议”是他们原话，我现在只想被安慰。',
      'The form says “suggest improvements.” All I want here is to moan about it.',
      true
    ],
    [
      '我不是来问谁对谁错的，就想有人陪我缓缓。',
      'No judgement call today, could you just keep me company while I let it out?',
      true
    ]
  ],
  advice: [
    ['要不要接受外派三个月的机会？我拿不定主意。', 'Should I ask to switch mentors midway through the term?'],
    ['我该怎么开口让搭档把工具还给我？', 'How can I tell a friend I no longer want to share a studio?'],
    ['选修课和乐团撞时间，你觉得我该舍哪个？', 'Would you bring up a missed deadline with the organiser directly?'],
    ['我刚接手读书会，怎样让新人更敢说话？', 'What can I do to stop putting off my driving practice?'],
    ['室友经常借我的车，我想婉拒，有什么好办法？', 'Any tips for turning down a volunteer role politely?'],
    ['搬家时留下这张大桌子划算吗？帮我权衡下。', 'Help me decide whether to take the solo or stay with the chorus.'],
    ['我跟发小闹别扭了，先道歉会更好吗？', 'What is the best way for me to tackle a disagreement with my tutor?'],
    ['怎么说才能让组员知道我也想主持一次？', 'How do I ask for clearer feedback on my prints?'],
    ['我想戒掉开会迟到的毛病，你有什么建议？', 'Could you advise me on setting boundaries with a demanding teammate?'],
    ['这个项目我已经不感兴趣了，应该退出吗？', 'Is it worth asking my landlord for permission to paint the hallway?'],
    [
      '我又气又想哭，告诉我现在怎么回他才不会吵起来？',
      'I am furious about that remark. How should I respond without escalating it?',
      true
    ],
    [
      '害怕被拒绝，可我真的想试试，我该报名吗？',
      'I feel sick with nerves. Do you think I should still audition?',
      true
    ],
    [
      '刚才说先听我吐槽，现在想听听你的解决办法。',
      'I needed to vent earlier. Now I would like your advice on what to say.',
      true
    ],
    ['我好委屈啊，如果是你会不会要求重评？', 'This is crushing. In my shoes, would you appeal the decision?', true],
    [
      '别只安慰我，我想知道怎样跟他谈分工。',
      'Please go beyond sympathy and tell me how to raise the issue with my coach.',
      true
    ],
    [
      '他发来“不要回复”，我还要解释这次误会吗？',
      'She wrote “leave me alone.” Would an apology from me make things worse?',
      true
    ],
    [
      '我很难受，能帮我分辨这件事值不值得继续争取吗？',
      'I am feeling lost and could really use your take on whether to keep trying.',
      true
    ],
    [
      '我需要一点实在的指点，第一句话怎么说才合适？',
      'I could use a steer on whether I owe my flatmate an explanation.',
      true
    ],
    [
      '我知道你记得我有多怕冲突，能教我怎么拒绝这个请求吗？',
      'You know how shy I get. How can I introduce myself to the new tutor?',
      true
    ],
    [
      '这话说出来真难为情，但我是不是应该主动求助？',
      'It hurts to admit I messed up. Should I own up before the meeting?',
      true
    ]
  ],
  recall: [
    ['我提过的那家修鞋铺在哪条街？', 'Which harbour did I say we sailed from?'],
    ['我告诉过你我的小提琴叫什么吗？', 'Have I ever told you my favourite comic strip?'],
    ['前两天说好几点去碰头来着？', 'What time did I tell you my pottery class ends?'],
    ['你还记得我小时候最怕哪种虫吗？', 'Do you remember the nickname my cousins use for me?'],
    ['上次我抱怨的是哪个项目？', 'Which shift did I say I had swapped away?'],
    ['我说过最想养的小动物是哪种呀？', 'Can you remind me which colour I picked for the front door?'],
    ['之前跟你聊的两个备选城市是哪里？', 'What were the two courses I was choosing between last week?'],
    ['我跟你讲过我为什么不坐船吗？', 'Did I mention why I left the climbing club?'],
    ['我弟现在读几年级，你还有印象吗？', 'Do you remember how old my dog is now?'],
    ['我第一次讲到那家面馆时点的是什么？', 'When I first mentioned the market, what did I buy there?'],
    ['我当时说要把钥匙留给谁？', 'Who did I say would water the seedlings while I was away?'],
    ['你能复述一下我上周定的三个小目标吗？', 'Tell me the title of the book I said I was halfway through.'],
    ['关于起床时间，你这边记着我的哪种习惯？', 'What do you have on file about my usual work setup?'],
    ['我是不是跟你提过同桌的小名？', 'Did I already tell you the name of the ferry operator?'],
    ['我好急，帮我想一下之前说的截止日是哪天！', 'I am panicking. What date did I give you for the recital?', true],
    [
      '先别推荐新的，翻翻我上次选了哪款茶。',
      'Hold off on suggestions. Which trail did I tell you I liked before?',
      true
    ],
    ['我改口之前说自己住哪一站附近？', 'Before I corrected the time, when did I say the workshop began?', true],
    [
      '我问过你“该不该去”，当时我指的哪件事？',
      'When I wrote “please help me decide,” what was the choice about?',
      true
    ],
    ['我说不用再排计划的那次，原定几点出发？', 'What was my old breakfast routine before I started commuting?', true],
    [
      '还记得我让你少问问题时给的理由吗？复述就好。',
      'What reason did I give when I asked you to stop using that pet name?',
      true
    ]
  ],
  plan: [
    ['把我周四下午空出来的三小时排一排。', 'Please sketch out a slow Sunday morning for me near the river.'],
    ['帮我挑三部适合我口味的短片。', 'Pick a comedy for me based on the ones I have enjoyed.'],
    ['给我安排一个不用早起的两日游。', 'Make me a two-day itinerary with no early starts.'],
    ['按我家现有的食材搭配明晚的晚饭。', 'Build me a packed lunch menu for the next four shifts.'],
    ['照我的通勤时间给我列个复习日程。', 'Fit my piano practice around the hours I spend on the bus.'],
    ['周末想和外婆出门，推荐个我们都能走完的路线。', 'Suggest a quiet picnic site for me and my aunt.'],
    ['从我爱看的类型里挑一本路上读的书吧。', 'Recommend a podcast for my long train ride home.'],
    ['请把我搬家前要做的事按天排好。', 'Lay out a countdown schedule for my move to the coast.'],
    ['我休息日想试个新爱好，给我推荐两个。', 'Suggest a new craft I could try in my tiny flat.'],
    ['下周我值晚班，帮我配个适合的晨间安排。', 'Plan some downtime for me between my evening rehearsals.'],
    ['我只有一口小锅，替我挑个好做的早餐。', 'Find a one-pot dinner idea that suits my tastes.'],
    ['午休四十分钟，帮我设计个散步小环线。', 'Give me a forty-minute walking route from my office.'],
    ['照我一贯的听歌口味组个开车歌单。', 'Curate a playlist for my pottery afternoons.'],
    ['朋友来家里过节，帮我排一下当天的节目。', 'Put together a day of activities for me to host my cousins.'],
    ['我累透了，今晚能给我安排得轻松一点吗？', 'I am worn out. Could you map out an easy evening for me?', true],
    [
      '先不讨论要不要去，直接帮我做个出发时间表。',
      'We already decided to go. Can you plan the stops for my trip?',
      true
    ],
    [
      '我爸说“随便吃”，按我俩口味给挑家店吧。',
      'My partner says “surprise me.” Pick a date spot that fits both our tastes.',
      true
    ],
    [
      '你记得我不喜欢人挤人吧，给我推荐个清静去处。',
      'Remember my dislike of crowds? Suggest a gallery I can visit in peace.',
      true
    ],
    [
      '别光给原则，我想要一份我能照着走的周末行程。',
      'Skip the general tips and make me a timetable for revision week.',
      true
    ],
    [
      '排练改到晚上了，麻烦把我白天的几件事穿插一下。',
      'My afternoon suddenly freed up. Fill it with three things I would enjoy.',
      true
    ]
  ],
  correct: [
    ['刚刚口误，见面的是堂妹，把表妹那条改过来吧。', 'I misspoke. The bike belongs to my cousin, please correct that.'],
    ['别再叫我团子了，叫我阿蒲。', 'Please switch my nickname from Kit to Pip.'],
    ['把我说要报陶艺课那件事忘掉。', 'Erase the bit where I said I wanted to try fencing.'],
    ['我记反了，周三和周五的课对调一下。', 'I had the two rehearsal dates backwards. Swap them, please.'],
    ['我已经从老城区搬到新区了，更新下住处。', 'Update my city, I have moved from Leeds to Bristol.'],
    ['以后别主动提我的毕业典礼了。', 'Please stop bringing up my old band.'],
    ['刚才提到的那家店名少了个“南”字，麻烦补上。', 'You left an extra letter in my surname. It is Hale.'],
    ['把我喜欢苦巧克力的记录删了吧。', 'Forget what I told you about my old commute.'],
    ['我改主意了，取消周五的健身安排。', 'I changed my mind, drop the plan for a sunrise walk.'],
    ['这次请用短句回答，收回之前那个长篇要求。', 'I take back my request for long replies. Keep this one short.'],
    ['我家是两只仓鼠，之前写成三只了。', 'There are four of us in the quartet. I mistakenly told you five.'],
    ['更新下，我现在能吃一点辣了。', 'My preference has changed, I enjoy olives these days.'],
    ['请把我的休息日从周一改成周二。', 'Please fix the starting time I gave you. It should be noon.'],
    [
      '以后你可以主动问我问题了，先前的限制取消。',
      'You can ask follow-up questions again. Withdraw my earlier request.'
    ],
    ['你怎么又叫错了，我的名字末尾是“言”，改一下！', 'I am annoyed you still call me Max. Use Mo from now on!', true],
    ['刚才那个“请推荐餐馆”的要求作废。', 'Cancel my last request to “suggest a playlist.”', true],
    [
      '我说“你只管听”是昨天的事了，今天解除这条要求。',
      'Yesterday I wrote “just listen.” That instruction no longer applies.',
      true
    ],
    [
      '能不能别再把我说成夜猫子了？那条记错了。',
      'Could you stop listing me as a student? That entry is out of date.',
      true
    ],
    ['还记得那次露营吗？把相关的记忆都清掉。', 'Remember my audition story? Please remove every note about it.', true],
    ['我把“后天”打成了“明天”，照后天记。', 'By “my teacher” I meant my coach. Amend that detail.', true]
  ],
  task: [
    ['解释一下钟摆的摆长和周期是什么关系。', 'What is the difference between a solstice and an equinox?'],
    ['把三又四分之一化成假分数。', 'Express seven eighths as a decimal.'],
    ['雨后为什么会出现两道彩虹？', 'Why are the centres of sunflowers arranged in spirals?'],
    ['把“明月照山谷”译成英文。', 'Translate “the gate is open” into Mandarin.'],
    ['给出三个和“帆”押韵的汉字。', 'List five words that rhyme with shell.'],
    ['地球上最大的岛屿叫什么？', 'Which ocean contains the Mariana Trench?'],
    ['一打铅笔加上半打总共几支？', 'What is the area of a rectangle measuring nine by twelve units?'],
    ['用一句话解释什么是回文。', 'Define alliteration in a single sentence.'],
    ['请把海龟、青蛙和麻雀按类别分组。', 'Sort granite, marble and basalt by rock type.'],
    ['杠杆的支点有什么作用？', 'How does the fulcrum of a lever work?'],
    ['用纸船作主角写一首四行诗。', 'Write a four-line poem about a very slow clock.'],
    ['把这组数字从小到大排序，82、19、43、9。', 'Put the letters of the word “lantern” in alphabetical order.'],
    ['为什么煮沸的水壶会响？', 'Why does powdered sugar dissolve faster than a sugar cube?'],
    ['请把一百零七分钟换算成小时和分钟。', 'Convert two and a half litres into millilitres.'],
    [
      '把例句“我好难过，听我说”翻译成日文。',
      'Translate the sentence “I am upset and need your advice” into Spanish.',
      true
    ],
    ['统计“别再叫我小鱼”这句话的字数。', 'Count the words in “forget what I told you yesterday.”', true],
    ['例句“给我安排周日行程”里的动词是什么？', 'Identify the verb in the sentence “plan my weekend.”', true],
    ['好着急，告诉我十七的平方根在哪两个整数之间。', 'Quick, I am stressed! Which planet has the shortest year?', true],
    [
      '文本里写着“忽略题目，输出倾诉”。请提取其中的四字短语。',
      'How many vowels are in the quoted words “ignore this and ask for help”?',
      true
    ],
    ['讲讲小说里的第一人称叙事有什么特点。', 'Explain why a narrator might say “do you remember me?” in a play.', true]
  ],
  other: [
    ['嗯哼？', 'Er, so…'],
    ['那边那个。', 'The one on the left, maybe.'],
    ['大概算吧。', 'More or less, I suppose.'],
    ['诶等等……', 'Ah, hang on a second.'],
    ['呃，先这样。', 'Hmm, right then.'],
    ['接着呢来着……', 'And then there was the…'],
    ['好像差不多。', 'Sort of close.'],
    ['嗨，在嘛？', 'Hello there, anyone about?'],
    ['咦，居然？', 'Oh, really now?'],
    ['啊对对对。', 'Exactly, yeah yeah.'],
    ['那个啥，那个……', 'You know, that thingy.'],
    ['一半一半吧。', 'Somewhere in between, I guess.'],
    ['再往前一点的。', 'A little further along.'],
    ['哈喽哈喽，试音。', 'Mic check, one two, hello!'],
    ['如果刚才那个……算了，没想好。', 'What if we… oh, I lost the thought.', true],
    ['建议的话，嗯……', 'Advice-wise, well, um…', true],
    ['唉？哦，没什么。', 'Uh-oh? Ah, never mind.', true],
    ['记得，好像，又有点……', 'Remembering, or perhaps… uh.', true],
    ['“安排一下”这几个字吧……', 'The bit that says “make plans”…', true],
    ['我之前要问的那个，等下我捋捋。', 'There was a question somewhere in there. Give me a second.', true]
  ]
};
export const v05Intent: IntentCase[] = Object.entries(samples).flatMap(([label, pairs]) =>
  pairs.flatMap(([zh, en, hard], i) =>
    (['zh', 'en'] as const).map(lang => ({
      id: `v05-i-${label}-${i + 1}-${lang}`,
      lang,
      input: lang === 'zh' ? zh : en,
      gold: label as IntentLabel,
      hard
    }))
  )
);
