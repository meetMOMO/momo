// What stands around the one question Momo asks first (MOMO-US-308). The question itself comes from the server.
export const openingCopy = {
  'zh-CN': {
    label: 'Momo 先问的',
    answer: '回复',
    dismiss: '别再问这件',
    stop: '不要再主动问我',
    answering: '正在回答',
    cancel: '不回答了',
    stopped: '好，以后不主动问了。想恢复的话，在「Momo 可以先开口」那里打开。',
    allow: 'Momo 可以先开口',
    about: '你确认过的安排过后，第二天问一句怎么样了。7 天最多两句，不理它就不再问。',
    plans: '现在没有可问的：要先打开长期记忆和「安排」。',
    quieted: '连续两句你都没有回复，所以自动关掉了。想让它再问，重新打开就行。',
    paused: '你求助以后，它先停下了。',
    resume: '让它继续'
  },
  en: {
    label: 'Momo asks',
    answer: 'Answer',
    dismiss: 'Not about this',
    stop: 'Stop asking me first',
    answering: 'Answering',
    cancel: 'Not now',
    stopped: 'All right, Momo will not ask first any more. “Momo may speak first” turns it on again.',
    allow: 'Momo may speak first',
    about:
      'The day after a plan you confirmed, Momo asks once how it went. At most twice in 7 days, and not again while you leave it unanswered.',
    plans: 'Nothing to ask about yet: turn on long-term memory and plans first.',
    quieted: 'You left two in a row unanswered, so this was turned off. Turn it on again if you want Momo to ask.',
    paused: 'It stopped after you asked for help.',
    resume: 'Let it continue'
  }
} as const;
