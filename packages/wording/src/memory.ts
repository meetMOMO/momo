import type { DeletionPlan, MemoryNote } from '@meetmomo/momo-contract';
import type { UiLanguage } from './language.js';
import { peopleCopy } from './people.js';
import { serviceNames } from './ui.js';

// What deleting everything leaves, said before the last press and when somebody asks in the chat (MOMO-US-103). The list
// with the reasons is in docs/data-lifecycle.md. An account from Apple has a name that the server made up, and the same Apple
// account can come back.
const staysAfterAll = {
  'zh-CN':
    '账号名会留下，自己起的不能再拿来注册。有过危机处理、投诉或者工作人员查看聊天的，这些记录也会留下，里面没有聊天内容。',
  en: 'The account name stays, and one you chose yourself cannot be registered again. If there was a crisis case, a complaint or staff looking at your chats, the records of that stay too, without any chat text.'
};
type Became = NonNullable<MemoryNote['now']>[number];
export const memoryCopy = {
  'zh-CN': {
    names: {
      city: '居住地',
      housing: '找房近况',
      name: '称呼',
      preference: '个人偏好',
      color: '喜欢的颜色',
      job: '求职近况',
      people: '身边的人',
      traits: '生活习惯',
      notes: '让我记住的事',
      all: '全部数据'
    },
    stages: { online: '在线清理', external: '外部副本', backup: '备份轮换' },
    retained: {
      complete: 'Momo 里存的数据已删除',
      stage: '对方仍保留',
      services: serviceNames['zh-CN'],
      note: (names: string) => `聊天内容发给过${names}。对方会按自己的规则保留，Momo 删不掉那边的内容。`
    },
    progressLabel: '删除进度',
    closeProgress: '关闭进度',
    deletionComplete: '删除已完成',
    dataStopped: '已停止使用相关数据',
    overdue: '已超时',
    verified: '已核验',
    pending: '待处理',
    progressUnavailable: '进度暂时不可用',
    errors: {
      memoryAccess: '无法访问记忆，请返回聊天确认登录状态。',
      memoryBusy: '暂时读不到记忆，稍后会自动再读。',
      deletionRolledBack: '删除未生效，原数据保持不变。请稍后重试。',
      operationUnknown: '未能确认操作结果，请刷新核对。删除范围若已变化，请重新预览。',
      exportFailed: '导出没有完成，请稍后再点一次「创建导出」。',
      exportGone: '这份导出已经失效，可能在别处又做了一份，或者数据有变化。需要时请再点一次「创建导出」。'
    },
    title: '记忆与数据',
    refreshMemory: '刷新记忆',
    close: '关闭记忆与数据',
    description:
      '开启后，新消息中符合规则的事实，以及你说「帮我记住」的事，可用于其他会话。健康、财务等敏感信息不保存。关闭后停止提取和引用，仅使用当前会话的近期对话。',
    allowLongTerm: '允许长期记忆',
    noFacts: '还没有已记录的事实。可以在聊天里说「我的名字是小雨」或「我最喜欢的颜色是紫色」。',
    noCurrentValue: '无当前值',
    overdueFact: '待重新确认',
    historicalFact: '历史记录',
    pendingFact: '待确认',
    currentFact: '当前',
    recordedFacts: '事实记录',
    // What the user asked to have remembered (MOMO-US-115).
    notes: {
      empty: '还没有。在聊天里说「帮我记住……」，我就把那句话原样记下来。',
      hint: '都是你的原话，聊到相关的事才会用到。改写后只用新的内容。',
      open: '查看这条记忆',
      reword: '改写',
      text: '内容',
      reworded: '你改写过',
      forget: '忘记这条',
      // Its new content is of a kind that is never kept (MOMO-US-119). For words that were noted it may also be that the plan in
      // them was called off (MOMO-US-106).
      held: '你后来改成的内容属于不保存的那类，没有记下。这条先停用，等你决定。',
      stopped: '这条先停用，等你决定。可能是你说过里面的事取消了，也可能是你后来改成的内容属于不保存的那类，没有记下。',
      // What became of a plan it is about. Its own words stay as they were said.
      now: (plan: Became) =>
        plan === 'off'
          ? '里面的安排后来没有留下，不再当成要做的事。'
          : plan === 'waits'
            ? '里面的安排后来改过，新的内容在等你确认。'
            : 'off' in plan
              ? `里面的「${plan.title}」后来没有留下，不再当成要做的事。`
              : `里面的安排后来改了，现在是 ${plan.date}「${plan.title}」，以这个为准。`,
      keep: '继续用这条',
      drop: '删掉这条',
      refused: {
        sensitive: '没有改。健康、财务、证件、联系方式、密码和开门的码这类敏感信息不保存。',
        rules: '没有改。我遵守的规则不会因为这里的一句话改变。',
        manner: '没有改。想让我怎么说话，请在「智能体设置」里写进说话风格。',
        long: '没有改。一条最多 100 个字，请写短一点。',
        known: '没有改。已经有同样的一条了。'
      }
    },
    manageData: '数据管理',
    sourceMessage: (number: number) => `来源消息 #${number}`,
    viewConversation: '查看来源会话',
    forget: (name: string) => `忘记${name}`,
    correctionHint: '要更正记录，可以在聊天里直接说，例如「我搬到杭州了」或「说错了，面试是下周日」。',
    createExport: '创建导出',
    exportWait: '正在准备，通常要几秒到一分钟…',
    exportCancelled: '数据有变化，准备中的导出已取消。需要时请再点一次「创建导出」。',
    downloadExport: '下载 JSON · 24 小时内有效',
    deleteAll: '删除全部数据',
    confirmDelete: (name: string) => `确认删除${name}？`,
    planDescription: (facts: number, turns: number, files: number) =>
      `将清除 ${facts} 条事实、${turns} 轮相关对话，撤销 ${files} 个导出链接。混合消息会整条移除，已下载的文件无法收回。`,
    goesByName: '会删掉：',
    otherMessages: '其他消息提到过要忘记的内容，或者回复时用到过，也会一起删掉，别的会话里的也一样。',
    agentStays: '你在「智能体设置」里写的字不会跟着删。那里也写了的话，Momo 还会照着用，要自己去改。',
    deleting: '正在删除，消息很多时要多等一会儿。',
    reviewSnippets: (withMore: boolean) => `核对片段${withMore ? '或补选其他消息' : ''}`,
    accountDeletionWarning: `这会停用当前账号并退出所有窗口，无法撤销。${staysAfterAll['zh-CN']}`,
    staysAfterAll: staysAfterAll['zh-CN'],
    cancel: '取消',
    confirmDeletion: '确认删除',
    allowEvents: '对话后整理有日期的安排（试验）',
    allowReflection: '学习我确认过的交流习惯',
    allowPeople: '记住我提到的家人、朋友和同事（试验）',
    allowTraits: '慢慢了解我的作息和生活习惯（试验）',
    featureHint: '以上四项需开启长期记忆，内容经你确认后才跨会话使用。',
    oneItem: '这一项',
    timezoneMissing: '整理安排需要知道你的时区，请重新登录后再试。',
    proposals: '待确认的记忆变化',
    confirmed: '已确认的安排与习惯',
    noProposals: '暂时没有待确认的变化。',
    eventKind: '安排',
    rescheduleKind: '改期',
    habitKind: '交流习惯',
    // `null` is a message they typed. A device without a name is an empty one.
    toldKind: (device?: string | null) =>
      device == null
        ? '你聊天时提到的，确认后才会记住'
        : `${device ? `「${device}」` : '小智设备'}听到的，说话的人不一定是你`,
    habitText: '我分享日常小事时，回应一个细节后停下，不用问题结尾；我主动邀请时只问一个问题。',
    eventTitle: '内容',
    eventDate: '日期',
    saveEdit: '保存修改',
    confirmCandidate: '确认',
    rejectCandidate: '拒绝',
    endCandidate: '标记已结束',
    withdrawCandidate: '撤回',
    expired: '已到期',
    missed: '日子已经过了，没有确认过',
    endedCandidate: '已结束',
    supersededCandidate: '已改期',
    withdrawnCandidate: '已撤回',
    localVoiceBound: '本机已关联声纹'
  },
  en: {
    names: {
      city: 'City',
      housing: 'Housing search',
      name: 'Name',
      preference: 'Personal preference',
      color: 'Favorite color',
      job: 'Job search',
      people: 'People in my life',
      traits: 'Habits',
      notes: 'Things you asked me to remember',
      all: 'All data'
    },
    stages: { online: 'Online cleanup', external: 'External copies', backup: 'Backup rotation' },
    retained: {
      complete: 'The data Momo stored has been deleted',
      stage: 'Still kept there',
      services: serviceNames.en,
      note: (names: string) =>
        `Chat content was sent to ${names}. It is kept there under the service’s own rules, and Momo cannot delete it there.`
    },
    progressLabel: 'Deletion progress',
    closeProgress: 'Close deletion progress',
    deletionComplete: 'Deletion complete',
    dataStopped: 'Use of related data has stopped',
    overdue: 'Timed out',
    verified: 'Verified',
    pending: 'Pending',
    progressUnavailable: 'Progress is temporarily unavailable',
    errors: {
      memoryAccess: 'Could not access memory. Return to chat and confirm that you are signed in.',
      memoryBusy: 'Memory cannot be read right now. This page will try again by itself.',
      deletionRolledBack: 'The deletion did not take effect. The original data is unchanged. Try again later.',
      operationUnknown:
        'The operation result could not be confirmed. Refresh to check. If the deletion scope changed, preview it again.',
      exportFailed: 'The export did not finish. Press “Create export” again in a moment.',
      exportGone:
        'This export is no longer valid. A newer one may have been made elsewhere, or your data changed. Press “Create export” again if you still need it.'
    },
    title: 'Memory & data',
    refreshMemory: 'Refresh memory',
    close: 'Close Memory & data',
    description:
      'When enabled, eligible facts from new messages, and anything you say “remember that …” about, can be used in other chats. Sensitive information such as health or finances is not kept. Turning memory off stops extraction and recall. Recent messages still inform the current chat.',
    allowLongTerm: 'Allow long-term memory',
    noFacts:
      'There are no recorded facts yet. You can say “My name is Xiaoyu” or “My favorite color is purple” in chat.',
    noCurrentValue: 'No current value',
    overdueFact: 'Needs reconfirmation',
    historicalFact: 'Historical record',
    pendingFact: 'Pending confirmation',
    currentFact: 'Current',
    recordedFacts: 'Recorded facts',
    notes: {
      empty: 'Nothing yet. Say “remember that …” in chat, and I keep that sentence as you said it.',
      hint: 'These are your own words, used only when the talk turns to them. After a rewording only the new words are used.',
      open: 'Open this memory',
      reword: 'Reword',
      text: 'Words',
      reworded: 'reworded by you',
      forget: 'Forget this',
      held: 'What you changed it to is of a kind I never keep, so it was not saved. This one is out of use until you decide.',
      stopped:
        'This one is out of use until you decide. You said that the plan in it is off, or what you changed it to is of a kind I never keep and was not saved.',
      now: (plan: Became) =>
        plan === 'off'
          ? 'The plan in it was not kept and no longer counts.'
          : plan === 'waits'
            ? 'The plan in it has changed since, and the change waits for your confirmation.'
            : 'off' in plan
              ? `“${plan.title}” in it was not kept and no longer counts.`
              : `The plan in it has changed since. It is now “${plan.title}” on ${plan.date}, and that is what counts.`,
      keep: 'Keep using it',
      drop: 'Delete it',
      refused: {
        sensitive:
          'Not changed. Sensitive information such as health, finances, identity numbers or contact details is not kept.',
        rules: 'Not changed. My rules are not something a sentence here can change.',
        manner: 'Not changed. How I talk is set under “Agent settings”.',
        long: 'Not changed. One entry holds up to 100 characters, so please shorten it.',
        known: 'Not changed. The same entry is already there.'
      }
    },
    manageData: 'Manage data',
    sourceMessage: (number: number) => `Source message #${number}`,
    viewConversation: 'View source',
    forget: (name: string) => `Forget ${name}`,
    correctionHint:
      'To correct a record, just say so in chat, such as “I moved to Hangzhou” or “I got it wrong, the interview is next Sunday.”',
    createExport: 'Create export',
    exportWait: 'Preparing. This usually takes between a few seconds and a minute…',
    exportCancelled:
      'Your data changed, so the export being prepared was cancelled. Press “Create export” again if you still need it.',
    downloadExport: 'Download JSON · valid for 24 hours',
    deleteAll: 'Delete all data',
    confirmDelete: (name: string) => `Confirm deleting ${name}?`,
    planDescription: (facts: number, turns: number, files: number) =>
      `This will clear ${facts} facts, remove ${turns} related conversation turns, and revoke ${files} export links. Mixed messages are removed as a whole, and downloaded files cannot be recalled.`,
    goesByName: 'This will be deleted:',
    otherMessages:
      'Other messages that mention what you want forgotten, or whose reply used it, are deleted too, in other conversations as well.',
    agentStays:
      'What you wrote in “Agent settings” is not deleted with it. If it is in there too, Momo goes on using it until you change it there.',
    deleting: 'Deleting. With many messages this takes a little longer.',
    reviewSnippets: (withMore: boolean) => `Review snippets${withMore ? ' or select more messages' : ''}`,
    accountDeletionWarning: `This will deactivate the current account and sign out all windows. It cannot be undone. ${staysAfterAll.en}`,
    staysAfterAll: staysAfterAll.en,
    cancel: 'Cancel',
    confirmDeletion: 'Confirm deletion',
    allowEvents: 'Suggest dated plans after conversations (trial)',
    allowReflection: 'Learn conversation habits I confirm',
    allowPeople: 'Remember family, friends and colleagues I mention (trial)',
    allowTraits: 'Get to know my routine and lifestyle over time (trial)',
    oneItem: 'this item',
    featureHint:
      'These only suggest changes. They are used in other conversations after you confirm. Long-term memory must be on.',
    timezoneMissing: 'Plans need your time zone. Sign in again, then try once more.',
    proposals: 'Memory changes to review',
    confirmed: 'Confirmed plans and habits',
    noProposals: 'Nothing to review right now.',
    eventKind: 'Plan',
    rescheduleKind: 'New date',
    habitKind: 'Conversation habit',
    toldKind: (device?: string | null) =>
      device == null
        ? 'Mentioned in your messages, kept once you confirm'
        : `Heard by ${device ? `“${device}”` : 'a device'}, maybe not from you`,
    habitText:
      'When I share everyday moments, respond to one detail and stop without a question. Ask one question only when I invite it.',
    eventTitle: 'What',
    eventDate: 'Date',
    saveEdit: 'Save changes',
    confirmCandidate: 'Confirm',
    rejectCandidate: 'Reject',
    endCandidate: 'Mark as finished',
    withdrawCandidate: 'Withdraw',
    expired: 'Past',
    missed: 'The day is over, never confirmed',
    endedCandidate: 'Finished',
    supersededCandidate: 'Rescheduled',
    withdrawnCandidate: 'Withdrawn',
    localVoiceBound: 'Local voice bound'
  }
} as const;

// What a deletion takes, one line for each, said as the memory page says it.
export function deletedNames({ named = [] }: DeletionPlan, language: UiLanguage) {
  const text = memoryCopy[language];
  const { unnamed, ended } = peopleCopy[language];
  const { people: person, traits: trait, notes: note } = text.names;
  const kinds = { ...text.names, event: text.eventKind, habit: text.habitKind, person, trait, note };
  return named.map(({ kind, name, date, state }) =>
    [
      kinds[kind],
      ...(date ? [date] : []),
      name ?? (kind === 'habit' ? text.habitText : unnamed),
      ...(state
        ? [
            {
              ended: kind === 'person' ? ended : text.endedCandidate,
              superseded: text.supersededCandidate,
              withdrawn: text.withdrawnCandidate
            }[state]
          ]
        : [])
    ].join(' · ')
  );
}
