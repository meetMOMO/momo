import type { UiLanguage, Wording } from './language.js';

// First-run explanation of what Momo can remember (MOMO-US-112). Plain data, so a test can compare both languages
// field by field. The explanation lists long-term memory and the four trial switches. Greetings and read-aloud
// stay off during text acceptance and are not part of it.
export const onboardingItems = ['memory', 'events', 'reflection', 'people', 'traits'] as const;
export type OnboardingItem = (typeof onboardingItems)[number];
export const onboardingFacets = ['stores', 'where', 'off', 'remove'] as const;
type Item = { label: string; stores: string; where: string; off: string; remove: string };
type Copy = {
  title: string;
  intro: string;
  scope: string;
  dependency: string;
  facets: Record<(typeof onboardingFacets)[number], string>;
  where: { local: string; synthetic: string };
  start: string;
  skip: string;
  skipNote: string;
  failed: string;
  resolved: string;
  hint: { text: string; open: string; dismiss: string };
  items: Record<OnboardingItem, Item>;
};

const table: Record<UiLanguage, Copy> = {
  'zh-CN': {
    title: '先看看 Momo 能记住什么',
    intro: '默认什么都不记。下面每一项由你自己决定开不开，现在不选也可以，之后随时在「记忆与数据」里更改。',
    scope:
      '没开的项，Momo 不会读取、提取或保存。开启后只处理之后发的新消息，不会回头读以前的对话。当前会话的近期对话仍用来接上这次聊天，最长保留 90 天。',
    dependency: '后四项都需要先开启长期记忆。',
    facets: { stores: '记什么', where: '存在哪', off: '怎么关', remove: '怎么删' },
    where: { local: '本机数据库', synthetic: '测试服务的数据库' },
    start: '保存选择并开始聊天',
    skip: '跳过，直接聊天',
    skipNote: '不勾选就开始聊天，等于什么都不开。跳过也不会开启任何一项。',
    failed: '未能保存选择，请稍后重试。也可以先跳过，直接聊天。',
    resolved: '这份选择已在另一个窗口完成，当前状态请在「记忆与数据」查看。',
    hint: {
      text: '你刚才说的内容这次没有被记住，因为长期记忆是关闭的。想让 Momo 记住这类内容，可以在「记忆与数据」里开启。这条提示只出现一次，Momo 不会替你开启。',
      open: '打开「记忆与数据」',
      dismiss: '知道了'
    },
    items: {
      memory: {
        label: '允许长期记忆',
        stores:
          '你明确说出的事实：居住地、称呼、喜好、喜欢的颜色、找房和求职近况，还有你说「帮我记住」的其他事，并附来源消息编号。健康、财务等敏感信息不保存。',
        where: '{where}里你的账号下。来源消息原文最长保留 90 天。',
        off: '在「记忆与数据」取消「允许长期记忆」。立即停止读取、提取和写入，下面四项也随之停用。',
        remove: '在「记忆与数据」逐类选择「忘记…」，或点「删除全部数据」。也可以先创建导出。'
      },
      events: {
        label: '对话后整理有日期的安排（试验）',
        stores:
          '你提到的带日期的安排，如「下周六办摄影展」。先作为待确认的建议，你确认后才会在其他会话里用到。需要知道你的时区。',
        where: '{where}里你的账号下。',
        off: '在「记忆与数据」取消该项。立即不再提出新安排，待确认的建议作废，也不再用于聊天。',
        remove:
          '在「记忆与数据」对已确认的安排点「撤回」，马上不再用，但这条记录和聊天原文还在。要删掉，就删除说起它的那次会话，或点「删除全部数据」。对待确认的点「拒绝」，内容马上清掉。'
      },
      reflection: {
        label: '学习我确认过的交流习惯',
        stores:
          '你明确提出的交流方式偏好，目前只有一种：分享日常小事时，回应一个细节就停下，不用问题结尾。先作为待确认的建议，你确认后才生效。',
        where: '{where}里你的账号下。',
        off: '在「记忆与数据」取消该项。立即不再提出新习惯，待确认的建议作废；已确认的习惯继续沿用，直到你撤回。',
        remove:
          '在「记忆与数据」对已确认的习惯点「撤回」，马上不再用，但这条记录和聊天原文还在。要删掉，就删除说起它的那次会话，或点「删除全部数据」。'
      },
      people: {
        label: '记住我提到的家人、朋友和同事（试验）',
        stores:
          '你提到的家人、朋友和同事的名字、称呼和与你的关系，以及你确认过的喜欢的颜色。不记他们的健康、财务、联系方式或评价。先作为待确认的建议，你确认后才使用。',
        where: '{where}里你的账号下。',
        off: '在「记忆与数据」取消该项。立即不再提出新的人物，待确认的建议作废；已确认的人物继续沿用，直到你撤回或忘记。',
        remove: '在「记忆与数据」的「身边的人」里逐人忘记，或点「删除全部数据」。'
      },
      traits: {
        label: '慢慢了解我的作息和生活习惯（试验）',
        stores:
          '作息、生活方式、饮食口味、工作学习方式四类习惯，从多条消息里慢慢归纳。收集期间只存来源消息编号，不存内容。证据足够后才提出待确认的建议，你确认后才使用。',
        where: '{where}里你的账号下。',
        off: '在「记忆与数据」取消该项。立即不再收集，收集中的证据和待确认的建议作废；已确认的习惯继续沿用，直到你撤回或忘记。',
        remove: '在「记忆与数据」的「生活习惯」里逐条或整类忘记，或点「删除全部数据」。'
      }
    }
  },
  en: {
    title: 'See what Momo can remember first',
    intro:
      'By default Momo remembers nothing. You decide each item below. You can skip this now and change it any time under Memory & data.',
    scope:
      'Items that are off are not read, extracted or saved. Turning one on only covers messages you send afterwards, never earlier conversations. Recent turns of the current conversation still carry this chat, kept for up to 90 days.',
    dependency: 'The last four items need long-term memory to be on first.',
    facets: { stores: 'What is kept', where: 'Where', off: 'Turn off', remove: 'Delete' },
    where: { local: 'the database on this device', synthetic: 'the test service database' },
    start: 'Save my choices and start chatting',
    skip: 'Skip and start chatting',
    skipNote: 'Starting with nothing ticked keeps everything off. Skipping never turns anything on.',
    failed: 'Could not save your choices. Try again later, or skip and start chatting.',
    resolved: 'This was already decided in another window. See Memory & data for the current state.',
    hint: {
      text: 'What you just said was not remembered because long-term memory is off. To let Momo remember things like this, turn it on under Memory & data. This notice appears only once, and Momo will not turn it on for you.',
      open: 'Open Memory & data',
      dismiss: 'Got it'
    },
    items: {
      memory: {
        label: 'Allow long-term memory',
        stores:
          'Facts you state clearly: city, name, hobbies, favorite color, and home or job search status, plus anything else you say “remember that …” about, each with its source message number. Sensitive information such as health or finances is not kept.',
        where: 'In {where}, under your account. The source message text is kept for up to 90 days.',
        off: 'Untick “Allow long-term memory” under Memory & data. Reading, extraction and writing stop at once, and the four items below stop with it.',
        remove:
          'Under Memory & data, choose “Forget …” for each kind, or “Delete all data”. You can create an export first.'
      },
      events: {
        label: 'Suggest dated plans after conversations (trial)',
        stores:
          'Dated plans you mention, such as “a photo show next Saturday”. They start as suggestions and are only used in other conversations after you confirm. Your time zone is needed.',
        where: 'In {where}, under your account.',
        off: 'Untick it under Memory & data. New plans stop at once, suggestions waiting for you are discarded, and plans are no longer used in chat.',
        remove:
          'Under Memory & data, “Withdraw” on a confirmed plan stops its use at once, but the entry and the chat text stay. To delete them, delete the conversation it came from, or choose “Delete all data”. “Reject” on a suggestion clears it at once.'
      },
      reflection: {
        label: 'Learn conversation habits I confirm',
        stores:
          'A way of talking you ask for clearly. There is only one for now: when you share everyday moments, respond to one detail and stop without a question. It starts as a suggestion and takes effect after you confirm.',
        where: 'In {where}, under your account.',
        off: 'Untick it under Memory & data. New habits stop at once and suggestions waiting for you are discarded. A habit you already confirmed stays in use until you withdraw it.',
        remove:
          'Under Memory & data, “Withdraw” on a confirmed habit stops its use at once, but the entry and the chat text stay. To delete them, delete the conversation it came from, or choose “Delete all data”.'
      },
      people: {
        label: 'Remember family, friends and colleagues I mention (trial)',
        stores:
          'The names, forms of address and relation to you of family, friends and colleagues you mention, plus a favorite color you confirm. Their health, finances, contact details and opinions of them are not kept. They start as suggestions and are used after you confirm.',
        where: 'In {where}, under your account.',
        off: 'Untick it under Memory & data. New people stop at once and suggestions waiting for you are discarded. A person you already confirmed stays in use until you withdraw or forget them.',
        remove: 'Under Memory & data, forget one person at a time in “People in my life”, or choose “Delete all data”.'
      },
      traits: {
        label: 'Get to know my routine and lifestyle over time (trial)',
        stores:
          'Four kinds of habits: routine, lifestyle, food taste and how you work or study, gathered slowly from several messages. While gathering, only source message numbers are kept, never the content. A suggestion appears only when the evidence is enough, and is used after you confirm.',
        where: 'In {where}, under your account.',
        off: 'Untick it under Memory & data. Gathering stops at once, and evidence and suggestions waiting for you are discarded. A habit you already confirmed stays in use until you withdraw or forget it.',
        remove:
          'Under Memory & data, forget habits one at a time or as a whole in “Habits”, or choose “Delete all data”.'
      }
    }
  }
};

export const onboardingWording: Wording<typeof table> = {
  table,
  server: {
    'zh-CN': {
      scope:
        '没开的项，Momo 不会读取、提取或保存。开启后只处理之后发的新消息，不会回头读以前的对话。当前会话的近期对话仍用来接上这次聊天，最长保留 90 天。回复是外部模型服务写的，你的消息、最近几轮对话和用得上的记忆会发给它。',
      where: { local: 'Momo 服务器的数据库' }
    },
    en: {
      scope:
        'Items that are off are not read, extracted or saved. Turning one on only covers messages you send afterwards, never earlier conversations. Recent turns of the current conversation still carry this chat, kept for up to 90 days. Replies are written by an external model service, which receives your messages, those recent turns and any memory that applies.',
      where: { local: 'the database on Momo’s server' }
    }
  }
};

// One item's text with where it is stored filled in. `local` is the real chat: the developer's own on this device, or
// the one on a server.
export function onboardingText(copy: Copy, local: boolean) {
  const where = local ? copy.where.local : copy.where.synthetic;
  const fill = (text: string) => text.replaceAll('{where}', where);
  return {
    ...copy,
    items: Object.fromEntries(
      onboardingItems.map(item => [item, { ...copy.items[item], where: fill(copy.items[item].where) }])
    ) as Record<OnboardingItem, Item>
  };
}
