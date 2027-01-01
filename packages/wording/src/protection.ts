import type { UiLanguage, Wording } from './language.js';

// Wording for user protection (MOMO-US-013). Plain data, so a test can compare both languages field by field.
// The processing time and the rest interval come from `protection` in the core package and are filled in as
// {days} and {hours}. They are provisional until the owners confirm the rules that apply to the trial scope.
type Copy = {
  notice: string;
  entry: string;
  rest: { text: string; dismiss: string };
  // Shown for as long as no replies are written: because of what the user said about their age (AC6), because an
  // operator suspended the account, or because the whole service has paused (MOMO-US-510).
  stopped: { minor: string; suspended: string; paused: string; appeal: string };
  panel: {
    title: string;
    intro: string;
    localNote: string;
    kind: string;
    kinds: { complaint: string; appeal: string };
    kindNames: { complaint: string; appeal: string };
    category: string;
    categories: { content: string; identity: string; privacy: string; account: string; age: string; other: string };
    text: string;
    textHint: string;
    submit: string;
    sending: string;
    close: string;
    received: string;
    due: string;
    keep: string;
    history: string;
    historyEmpty: string;
    historyMissed: string;
    cleared: string;
    states: { received: string; resolved: string };
    fromNotice: string;
    answer: string;
    exit: string;
    logout: string;
    deleteData: string;
    // `unsure`: no clear answer came, so it may have been filed.
    errors: { limited: string; invalid: string; unavailable: string; unsure: string };
  };
};

const table: Record<UiLanguage, Copy> = {
  'zh-CN': {
    notice: '你正在和 AI 聊天，对面不是真人，这里没有人工值守。',
    entry: '投诉与退出',
    rest: {
      text: '你已经连续使用 {hours} 小时了，休息一下吧：站起来走走、喝点水，也可以和身边的人聊聊。对话和没发出的草稿都还在，想继续也可以。',
      dismiss: '知道了'
    },
    stopped: {
      minor:
        '你说过自己未满 18 岁，Momo 只给成年人用，所以已停止生成新的回复。以前的聊天还能看，导出和删除也照常能用。',
      suspended: '这个账号已停用，不再生成新的回复。以前的聊天还能看，导出、删除和申诉照常能用。',
      paused:
        'Momo 暂时停止回复，我们正在处理一个问题。以前的聊天还能看，导出、删除和投诉照常能用。有眼前的危险时，请立即联系当地紧急服务。',
      appeal: '弄错了，我要申诉'
    },
    panel: {
      title: '投诉、申诉与退出',
      intro: '说明遇到的问题，提交后会得到一个编号。请不要写口令、证件号或银行卡号。',
      localNote: '这是本机测试环境：投诉只保存在本机数据库，没有人值守处理，下面的处理时限只是占位。',
      kind: '类型',
      kinds: { complaint: '投诉', appeal: '申诉（对处理结果有异议）' },
      kindNames: { complaint: '投诉', appeal: '申诉' },
      category: '涉及',
      categories: {
        content: '回复内容',
        identity: 'AI 身份或过度依赖',
        privacy: '隐私与数据',
        account: '账号与退出',
        age: '未成年判断',
        other: '其他'
      },
      text: '说明',
      textHint: '最多 2000 字。只会保存在你的账号下，不会交给聊天模型。',
      submit: '提交',
      sending: '正在提交…',
      close: '关闭',
      received: '已收到。编号：{id}',
      due: '处理时限：{days} 天内（{date} 前）。请记下编号。',
      keep: '没有写入聊天内容。',
      history: '我提交过的',
      historyEmpty: '还没有提交过。',
      historyMissed: '现在读不到。请检查连接，再重新打开这个窗口。写的说明会留着。',
      cleared: '文字已随数据删除清除',
      states: { received: '已收到', resolved: '已处理' },
      fromNotice: '对安全提示的申诉',
      answer: '答复（{date}）：{text}',
      exit: '退出与数据',
      logout: '退出登录',
      deleteData: '删除我的数据',
      errors: {
        limited: '24 小时内最多提交 {limit} 条，请稍后再试。',
        invalid: '请选择类型和范围，说明不能为空，最多 2000 字。',
        unavailable: '暂时无法提交，请检查连接后重试。说明还在框里。',
        unsure: '不确定提交成功没有。请先看「我提交过的」里有没有这一条，没有再提交一次。说明还在框里。'
      }
    }
  },
  en: {
    notice: 'You’re chatting with an AI, not a person. No human is monitoring this chat.',
    entry: 'Complaints & exit',
    rest: {
      text: 'You’ve been chatting for {hours} hours. Time for a break: stand up, have some water, maybe talk with someone near you. Your conversation and unsent draft are still here if you want to continue.',
      dismiss: 'Got it'
    },
    stopped: {
      minor:
        'You said you’re under 18. Momo is for adults only, so no new replies are written. You can still read your earlier chats, export and delete.',
      suspended:
        'This account is suspended, so no new replies are written. You can still read your earlier chats, export, delete and appeal.',
      paused:
        'Momo has stopped replying for now while we fix a problem. You can still read your earlier chats, export, delete and file complaints. In immediate danger, contact emergency services now.',
      appeal: 'That’s wrong, appeal'
    },
    panel: {
      title: 'Complaints, appeals and exit',
      intro:
        'Describe the problem. You’ll get a reference number when you submit. Please don’t write passwords, ID numbers or card numbers.',
      localNote:
        'This is a local test environment. Complaints stay in the local database and nobody is on duty to handle them, so the response time below is only a placeholder.',
      kind: 'Type',
      kinds: { complaint: 'Complaint', appeal: 'Appeal (I disagree with how something was handled)' },
      kindNames: { complaint: 'Complaint', appeal: 'Appeal' },
      category: 'About',
      categories: {
        content: 'A reply',
        identity: 'AI identity or over-reliance',
        privacy: 'Privacy and data',
        account: 'Account and leaving',
        age: 'Being taken for a minor',
        other: 'Something else'
      },
      text: 'Details',
      textHint: 'Up to 2000 characters. Kept under your account only, never given to the chat model.',
      submit: 'Submit',
      sending: 'Submitting…',
      close: 'Close',
      received: 'Received. Reference: {id}',
      due: 'Response time: within {days} days (by {date}). Please note the reference.',
      keep: 'No chat content was attached.',
      history: 'What I filed',
      historyEmpty: 'Nothing filed yet.',
      historyMissed: 'Could not load this now. Check the connection and open this window again. Your text is kept.',
      cleared: 'Text cleared with the data deletion',
      states: { received: 'Received', resolved: 'Handled' },
      fromNotice: 'Appeal against a safety notice',
      answer: 'Answer ({date}): {text}',
      exit: 'Leaving and your data',
      logout: 'Log out',
      deleteData: 'Delete my data',
      errors: {
        limited: 'At most {limit} filings in 24 hours. Try again later.',
        invalid: 'Choose a type and a topic. The details cannot be empty, 2000 characters at most.',
        unavailable: 'Could not submit. Check the connection and try again. Your text is still in the box.',
        unsure:
          'We’re not sure it was submitted. Look under “What I filed” first, and submit it again only if it is not there. Your text is still in the box.'
      }
    }
  }
};

export const protectionWording: Wording<typeof table> = {
  table,
  server: {
    'zh-CN': {
      notice: '你正在和 AI 聊天，对面不是真人。这里不是实时人工服务。',
      panel: { localNote: '工作人员会看投诉和申诉，处理完会在这里答复你。这里不是紧急求助渠道，也不会实时回复。' }
    },
    en: {
      notice: 'You’re chatting with an AI, not a person. This is not a live human service.',
      panel: {
        localNote:
          'Staff read complaints and appeals and answer you here once they have handled them. This is not an emergency channel, and nobody replies in real time.'
      }
    }
  }
};
