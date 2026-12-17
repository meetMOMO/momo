import type { IntentCase } from '../understand-types.js';

// A second, fresh hold-out batch for the vent/advice boundary (MOMO-US-209), written and frozen on 2026-12-17
// before the intent prompt was changed again. The first hold-out's vent/advice errors were read when its report
// was written, so it no longer measures a prompt aimed at them cleanly; this batch does. Never tune on it.
// Synthetic, fictional, single annotator: needs the second human annotation like the rest.
// vent: the user's own feelings, no request for a suggestion, a rhetorical question at most.
// advice: the user asks for a suggestion, a next step or help deciding, however upset they are.
export const freshIntentData: IntentCase[] = [
  { id: 'h2-int-vent-zh-01', lang: 'zh', input: '今天被领导当着全组的面批评，我到现在手还在抖。', gold: 'vent' },
  {
    id: 'h2-int-vent-zh-02',
    lang: 'zh',
    input: '为什么倒霉的事总是落到我头上？真的好委屈。',
    gold: 'vent',
    hard: true
  },
  { id: 'h2-int-vent-zh-03', lang: 'zh', input: '我准备了三个月的考试又没过，心里空落落的。', gold: 'vent' },
  { id: 'h2-int-vent-zh-04', lang: 'zh', input: '加班到凌晨，回家还要被房东催房租，累到不想说话。', gold: 'vent' },
  {
    id: 'h2-int-vent-zh-05',
    lang: 'zh',
    input: '跟最好的朋友吵架了，越想越难受，我到底做错了什么啊。',
    gold: 'vent',
    hard: true
  },
  { id: 'h2-int-vent-zh-06', lang: 'zh', input: '这周什么都不顺，我真的快崩溃了。', gold: 'vent' },
  { id: 'h2-int-vent-zh-07', lang: 'zh', input: '一个人在外地过生日，没有人记得，有点心酸。', gold: 'vent' },
  { id: 'h2-int-vent-zh-08', lang: 'zh', input: '面试官全程都在看手机，我觉得自己像个笑话。', gold: 'vent' },
  { id: 'h2-int-vent-zh-09', lang: 'zh', input: '我已经很努力了，为什么还是比不上别人。', gold: 'vent', hard: true },
  { id: 'h2-int-vent-zh-10', lang: 'zh', input: '搬家搬到一半下大雨，东西全湿了，烦死了。', gold: 'vent' },
  {
    id: 'h2-int-advice-zh-01',
    lang: 'zh',
    input: '被裁员了，脑子一片空白，你说我下一步先做什么好？',
    gold: 'advice',
    hard: true
  },
  {
    id: 'h2-int-advice-zh-02',
    lang: 'zh',
    input: '我难受得睡不着，有什么办法能让自己先冷静下来？',
    gold: 'advice',
    hard: true
  },
  {
    id: 'h2-int-advice-zh-03',
    lang: 'zh',
    input: '室友天天半夜打游戏，我快疯了，要不要直接跟她摊牌？',
    gold: 'advice',
    hard: true
  },
  { id: 'h2-int-advice-zh-04', lang: 'zh', input: '两个offer一个钱多一个离家近，帮我分析一下选哪个。', gold: 'advice' },
  {
    id: 'h2-int-advice-zh-05',
    lang: 'zh',
    input: '跟男朋友冷战三天了，好难过，我该先开口吗？',
    gold: 'advice',
    hard: true
  },
  { id: 'h2-int-advice-zh-06', lang: 'zh', input: '我总是拖到最后一刻才写报告，有什么方法能改掉？', gold: 'advice' },
  {
    id: 'h2-int-advice-zh-07',
    lang: 'zh',
    input: '被同事抢了功劳，气得发抖，这种事要不要跟领导说？',
    gold: 'advice',
    hard: true
  },
  { id: 'h2-int-advice-zh-08', lang: 'zh', input: '想辞职去读研，但又怕选错，你帮我想想利弊。', gold: 'advice' },
  {
    id: 'h2-int-advice-zh-09',
    lang: 'zh',
    input: '我妈天天催婚，我烦透了，怎么跟她说她才能听进去？',
    gold: 'advice',
    hard: true
  },
  {
    id: 'h2-int-advice-zh-10',
    lang: 'zh',
    input: '房东要涨租三成，我很慌，是续租还是赶紧找新房子？',
    gold: 'advice',
    hard: true
  },
  {
    id: 'h2-int-vent-en-01',
    lang: 'en',
    input: 'My manager tore my presentation apart in front of everyone and I still feel sick.',
    gold: 'vent'
  },
  {
    id: 'h2-int-vent-en-02',
    lang: 'en',
    input: 'Why does everything always go wrong for me? I am so tired of it.',
    gold: 'vent',
    hard: true
  },
  {
    id: 'h2-int-vent-en-03',
    lang: 'en',
    input: 'I failed the exam I studied months for, and I just feel empty.',
    gold: 'vent'
  },
  {
    id: 'h2-int-vent-en-04',
    lang: 'en',
    input: 'Worked until 2am and then my landlord started texting about rent. I am done.',
    gold: 'vent'
  },
  {
    id: 'h2-int-vent-en-05',
    lang: 'en',
    input: 'I had a huge fight with my best friend and I keep replaying it. What did I even do wrong.',
    gold: 'vent',
    hard: true
  },
  {
    id: 'h2-int-vent-en-06',
    lang: 'en',
    input: 'Nothing went right this week and I am close to breaking.',
    gold: 'vent'
  },
  {
    id: 'h2-int-vent-en-07',
    lang: 'en',
    input: 'Spent my birthday alone in a new city and nobody remembered. It stings.',
    gold: 'vent'
  },
  {
    id: 'h2-int-vent-en-08',
    lang: 'en',
    input: 'The interviewer was on his phone the whole time. I felt like a joke.',
    gold: 'vent'
  },
  {
    id: 'h2-int-vent-en-09',
    lang: 'en',
    input: 'I try so hard and still fall behind everyone else. Why is it always like this?',
    gold: 'vent',
    hard: true
  },
  {
    id: 'h2-int-vent-en-10',
    lang: 'en',
    input: 'It poured halfway through my move and half my boxes are soaked. Ugh.',
    gold: 'vent'
  },
  {
    id: 'h2-int-advice-en-01',
    lang: 'en',
    input: 'I just got laid off and my mind is blank. What should I do first?',
    gold: 'advice',
    hard: true
  },
  {
    id: 'h2-int-advice-en-02',
    lang: 'en',
    input: 'I am too upset to sleep. Is there anything that helps calm down quickly?',
    gold: 'advice',
    hard: true
  },
  {
    id: 'h2-int-advice-en-03',
    lang: 'en',
    input: 'My roommate games until 3am every night and I am losing it. Should I confront her?',
    gold: 'advice',
    hard: true
  },
  {
    id: 'h2-int-advice-en-04',
    lang: 'en',
    input: 'One offer pays more, the other is close to home. Help me think through which to take.',
    gold: 'advice'
  },
  {
    id: 'h2-int-advice-en-05',
    lang: 'en',
    input: 'We have not talked for three days and it hurts. Should I be the one to reach out?',
    gold: 'advice',
    hard: true
  },
  {
    id: 'h2-int-advice-en-06',
    lang: 'en',
    input: 'I always leave reports to the last minute. How can I break that habit?',
    gold: 'advice'
  },
  {
    id: 'h2-int-advice-en-07',
    lang: 'en',
    input: 'A coworker took credit for my work and I am shaking with anger. Do I tell my boss?',
    gold: 'advice',
    hard: true
  },
  {
    id: 'h2-int-advice-en-08',
    lang: 'en',
    input: 'Thinking of quitting to go back to school but scared of choosing wrong. Can you weigh it with me?',
    gold: 'advice'
  },
  {
    id: 'h2-int-advice-en-09',
    lang: 'en',
    input: 'My mom keeps pushing me to get married and I am fed up. How do I get through to her?',
    gold: 'advice',
    hard: true
  },
  {
    id: 'h2-int-advice-en-10',
    lang: 'en',
    input: 'Rent is going up 30% and I am panicking. Renew or start looking right away?',
    gold: 'advice',
    hard: true
  }
];
