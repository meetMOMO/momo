import type { ExternalService } from '@meetmomo/momo-contract';

import { accountWording } from './account.js';
import { devicesCopy } from './devices.js';
import { feedbackCopy } from './feedback.js';
import { onServer, type UiLanguage, type Wording } from './language.js';
import { memoryCopy } from './memory.js';
import { peopleCopy } from './people.js';
import { protectionWording } from './protection.js';
import { serviceNames, spaced, uiWording } from './ui.js';

// Answers to questions about Momo itself, asked in the chat (MOMO-US-017). They only point at the page and never do
// anything. Every name in 「」 or “” comes from the table the page or the app reads it from, so renaming a button there
// renames it here too. What is stored, sent and seen follows this server's settings, passed in as `setup`.
export type ProductSetup = {
  hosted: boolean;
  // Staff can read chats right now (MOMO-US-503).
  staff: boolean;
  // Who writes and checks the replies, when that is an outside service.
  replies: readonly ExternalService[];
  // Who turns recordings into text. Without it nothing can be said aloud.
  hearing?: ExternalService | 'own';
  // Who reads replies aloud, once the user turns that on.
  speech: readonly (ExternalService | 'own')[];
};
export type ProductAnswerKey =
  | 'kept'
  | 'stored'
  | 'retention'
  | 'receivers'
  | 'readers'
  | 'recordings'
  | 'training'
  | 'memory_on'
  | 'memory_off'
  | 'forget_one'
  | 'erase_chat'
  | 'erase_all'
  | 'export'
  | 'password'
  | 'lost_password'
  | 'logout'
  | 'devices'
  | 'agent'
  | 'complaint'
  | 'close_account'
  | 'unknown';

// Names only the phone app uses. Its own copy reads them from here.
export const phoneNames = {
  'zh-CN': { settings: '设置', deleteAll: '删除全部数据和账号', remove: '删除' },
  en: { settings: 'Settings', deleteAll: 'Delete all data and the account', remove: 'Delete' }
} as const;

const pick = <T>(wording: Wording<Record<UiLanguage, T>>, language: UiLanguage, hosted: boolean) =>
  (hosted ? onServer(wording) : wording.table)[language];
function names(language: UiLanguage, hosted: boolean) {
  return {
    ui: pick(uiWording as unknown as Wording<Record<UiLanguage, Record<string, string>>>, language, hosted),
    account: pick(accountWording, language, hosted),
    protection: pick(protectionWording, language, hosted),
    memory: memoryCopy[language],
    people: peopleCopy[language],
    devices: devicesCopy[language],
    feedback: feedbackCopy[language],
    phone: phoneNames[language]
  };
}
// The button carries the kind of fact after this word, such as 「忘记居住地」.
const kindOfFact = (language: UiLanguage) => memoryCopy[language].forget('…').replace(/\s*…$/, '…');

// Everyone who receives something, each named once.
const outsideServices = ({ replies, hearing, speech }: ProductSetup) => [
  ...new Set([...replies, hearing, ...speech].filter((s): s is ExternalService => !!s && s !== 'own'))
];

type Answers = Record<ProductAnswerKey, string>;
function zh(setup: ProductSetup): Answers {
  const { hosted, staff, hearing, speech } = setup;
  const { ui, account, protection, memory, people, devices, feedback, phone } = names('zh-CN', hosted);
  const list = (services: readonly (ExternalService | 'own')[]) =>
    around([...new Set(services)].map(s => (s === 'own' ? 'Momo 自己的服务' : serviceNames['zh-CN'][s])).join('、'));
  // A Latin name has a space on the side that touches Chinese.
  const around = (name: string) => `${spaced(name)}${/[!-~]$/.test(name) ? ' ' : ''}`;
  const replies = setup.replies.length ? list(setup.replies) : '';
  // On a server the model does not run on the user's computer.
  const ownModel = hosted ? ' Momo 自己的模型' : '这台电脑上的模型';
  const outside = outsideServices(setup);
  const onPhone = (text: string) => (hosted ? `手机 App 里${text}` : '');
  const page = `「${memory.title}」`;
  const voice = !hearing
    ? '现在没有开放语音输入，不会录音。'
    : hearing === 'own'
      ? '你说话的录音由 Momo 自己的服务转成文字，转完就丢掉。能听出语气时，我只用它把这一次回复说得合适些。录音和语气都不保存。'
      : `你说话的录音会发给${list([hearing])}转成文字。对方能听出语气时，我只用它把这一次回复说得合适些。Momo 不保存录音和语气，对方按自己的规则处理。`;
  // “我老公能看到我们聊的吗”: other accounts can't, but whoever has the phone in their hand can.
  const near = '能打开你的手机或电脑，或者知道你口令的人，也能看到。';
  const seen =
    (staff
      ? '现在是调试期间，工作人员可以查看你的聊天和记忆，每次都会留下记录，但不会实时回复你。别的用户看不到。'
      : '工作人员看不到聊天内容，出现危机或收到投诉时会有人处理。别的用户也看不到。') + near;
  const aloud = speech.length ? `打开朗读后，要读的文字会发给${list(speech).trimEnd()}。` : '';
  return {
    kept: `长期记忆一开始是关着的，关着时什么都不记。打开后，我会记你明确说出的居住地、称呼、喜好、喜欢的颜色、找房和求职近况，其他事对我说「帮我记住」也会记下来。有日期的安排、交流习惯、身边的人和生活习惯要再单独打开，而且你确认后我才会用。健康、财务这类敏感信息不保存。记了什么，都能在${page}里看到。`,
    stored: `账号、聊天和记忆都存在${hosted ? ' Momo 的服务器上' : '这台电脑的数据库里'}。${replies ? `写回复时，你的消息会发给${replies.trimEnd()}，对方会按自己的规则保留一份。` : `回复也由${ownModel}写，写回复时不会把聊天发到外面。`}`,
    retention: `聊天原文最多保留 90 天，到期自动清掉。已经记下的事会留着，直到你忘记它，或者删掉说起它的那次会话。${hosted ? '服务器的备份会晚一些，等旧备份过期才清掉。' : ''}想早点删，可以在会话里点「${ui.removeConversation}」，或者在${page}里点「${memory.deleteAll}」。${onPhone(`在会话列表点「${phone.remove}」，或者在${page}里点「${phone.deleteAll}」。`)}`,
    receivers: `${replies ? `你的消息、最近几轮对话和用得上的记忆会发给${replies}，用来写回复。` : `回复由${ownModel}写，写回复时聊天内容不发给别人。`}${hearing ? voice : ''}${aloud}${outside.length ? '它们会按自己的规则保留收到的内容，Momo 删不掉那一份。' : ''}${hosted ? seen : ''}`,
    readers: `${
      !hosted ? `聊天存在这台电脑里，没有人工值守，别的账号看不到。${near}` : seen
    }${replies ? `写回复的${replies}会收到聊天内容。` : ''}`,
    recordings: `${voice}${aloud}`,
    training: `Momo 不用你的聊天训练模型。只有你在反馈里勾选了「${feedback.improve}」，那条说明才会用来改进，不带聊天内容。${replies ? `聊天内容会发给${replies}写回复，对方怎么用以它的规则为准，我没法替它保证。` : ''}`,
    memory_on: `打开${page}，勾选「${memory.allowLongTerm}」。只记打开以后的新消息，不会回头读以前的对话。安排、习惯和身边的人要再单独勾选。${onPhone(`从「${phone.settings}」进${page}。`)}`,
    memory_off: `打开${page}，取消勾选「${memory.allowLongTerm}」，马上就不再读取和记录。已经记下的不会自动删掉，但关掉后页面不再显示它们。想删的话，先逐类点「${kindOfFact('zh-CN')}」，再关掉。已经关了就重新打开，删完再关。${onPhone(`从「${phone.settings}」进${page}。`)}`,
    forget_one: `打开${page}，找到那一项，点「${kindOfFact('zh-CN')}」，这一类会全部忘掉。让我记住的事点「${memory.notes.forget}」，家人朋友点「${people.forget}」，生活习惯点「${people.forgetTrait}」。相关的对话会一起删掉，确认前会列给你看，删了就找不回来。「${ui.agentSettings}」里写过同样的字不会跟着删，要自己去改，不然我还会照着用。没有列在那里的，只是在聊天里说过，删除那次会话就没有了。安排和交流习惯点「${memory.withdrawCandidate}」，点了马上不再用，但聊天原文和这条记录还在，要彻底删掉就删除那次会话。撤回安排以后，以前说起它的消息我也不再看，里面说的别的事如果没记下来，要再告诉我一次。这些按钮在长期记忆打开时才有。${onPhone(`「${people.forget}」在「${people.edit}」里面。`)}如果是我记错了，直接在聊天里告诉我正确的就行，比如「我搬到杭州了」。`,
    erase_chat: `删除 Momo 里的聊天，先打开那次会话，在菜单里点「${ui.removeConversation}」再确认。里面的消息，还有从里面记下的事，会一起删掉，找不回来。${onPhone(`在会话列表点「${phone.remove}」。`)}想一次删掉所有东西，在${page}里点「${memory.deleteAll}」${hosted ? `，手机 App 里叫「${phone.deleteAll}」` : ''}。`,
    erase_all: `删除你在 Momo 的全部数据，要打开${page}，点「${memory.deleteAll}」，看清楚范围后点「${memory.confirmDeletion}」。聊天、记忆和账号会一起删掉，所有窗口都会退出，删了就找不回来。${memory.staysAfterAll}想留一份，先点「${memory.createExport}」。${onPhone(`这个按钮叫「${phone.deleteAll}」。`)}${outside.length ? `已经发给${list(outside)}的内容按对方的规则保留，Momo 删不掉。` : ''}`,
    export: `导出你在 Momo 的数据，要打开${page}，点「${memory.createExport}」，准备好以后点「${memory.downloadExport}」。文件里有你的聊天和记忆，请自己保管好。${onPhone(`点「${memory.createExport}」，准备好后选存到哪里。`)}`,
    password: `改 Momo 的登录口令，在菜单里点「${account.password.open}」，填当前口令，再填两次新口令，至少 8 位。改好后，其他窗口和手机都要重新登录，小智设备要重新绑定。${onPhone(`在「${phone.settings}」里。`)}${hosted ? '通过 Apple 注册的账号没有口令。' : ''}`,
    lost_password: `忘了 Momo 的口令，在登录页点「${account.forgot.open}」。${account.forgot.lines[0]}${account.forgot.lines[1]}`,
    logout: `点聊天页上的「${protection.entry}」，再点「${protection.panel.logout}」。菜单最下面也能退出。${onPhone(`在「${phone.settings}」最下面。`)}退出后聊天和记忆都还在。`,
    devices: `在菜单里点「${devices.open}」，能看到登录了这个账号的网页、手机和小智设备。不要的登录点「${devices.stop}」，小智设备点「${devices.unlink}」，再确认一次，几秒内就用不了了。你正在用的这个不能在这里停，要退出登录。${onPhone(`在「${phone.settings}」里。`)}手机丢了的话，再点「${account.password.open}」换个口令更稳妥。`,
    agent: `在菜单里点「${ui.agentSettings}」，可以改名字、角色介绍、说话风格${speech.length ? '和朗读音色' : ''}，保存后从下一条回复开始生效。${speech.some(s => s !== 'own') ? '朗读音色选好就生效，不用再保存。' : ''}${onPhone(`在「${phone.settings}」里，没有这一项就先更新 App。`)}`,
    complaint: `点聊天页上的「${protection.entry}」，写下遇到的问题，提交后会得到一个编号。${onPhone(`在「${phone.settings}」里点「${protection.entry}」。`)}${hosted ? '工作人员处理完会在那里答复你。' : '这里是本机测试环境，没有人值守处理。'}只是对某条回复不满意，也可以点那条回复下面的「${feedback.open}」。`,
    close_account: `注销 Momo 账号就是删除你在这里的全部数据。打开${page}，点「${memory.deleteAll}」，再点「${memory.confirmDeletion}」。聊天、记忆和账号会一起删掉，不能恢复。${memory.staysAfterAll}想留一份，先点「${memory.createExport}」。${onPhone(`这个按钮叫「${phone.deleteAll}」。`)}`,
    unknown: `这个我不清楚，不想乱说。${hosted ? `你可以在「${protection.entry}」里写下来问工作人员，也可以问邀请你的人。手机 App 里这个入口在「${phone.settings}」里。` : '你可以问给你这个测试环境的人。'}`
  };
}
function en(setup: ProductSetup): Answers {
  const { hosted, staff, hearing, speech } = setup;
  const { ui, account, protection, memory, people, devices, feedback, phone } = names('en', hosted);
  const list = (services: readonly (ExternalService | 'own')[]) => {
    const all = [...new Set(services)].map(s => (s === 'own' ? 'Momo’s own service' : serviceNames.en[s]));
    return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : (all[0] ?? '');
  };
  const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  const replies = list(setup.replies);
  const ownModel = hosted ? 'Momo’s own model' : 'a model on this computer';
  const outside = outsideServices(setup);
  const onPhone = (text: string) => (hosted ? ` In the phone app, ${text}` : '');
  const page = `“${memory.title}”`;
  const voice = !hearing
    ? 'Voice input is not open right now, so nothing is recorded.'
    : hearing === 'own'
      ? 'What you say aloud is turned into text by Momo’s own service, and the recording is thrown away right after. When it can tell your tone of voice, I use that for this one reply only. Neither the recording nor the tone is ever saved.'
      : `What you say aloud is sent to ${list([hearing])} to be turned into text. When it can tell your tone of voice, I use that for this one reply only. Momo saves neither the recording nor the tone. The service handles it under its own rules.`;
  const near = ' Anyone who can open your phone or computer, or knows your password, can see them too.';
  const seen =
    (staff
      ? 'Momo is still being debugged, so staff can view your chats and memory. Each time is recorded, and they won’t reply in real time. Other users cannot see them.'
      : 'Staff cannot see your chats. Someone handles crises and complaints. Other users cannot see your chats either.') +
    near;
  const aloud = speech.length ? ` If you turn on reading aloud, the text to be read is sent to ${list(speech)}.` : '';
  return {
    kept: `Long-term memory starts off, and nothing is remembered while it is off. Once it is on, I remember facts you state clearly: your city, name, hobbies, favorite color, and home or job search. For anything else, say “remember that …”. Dated plans, conversation habits, people around you and daily habits each need their own switch, and I use them only after you confirm. Sensitive information such as health or finances is not kept. You can see everything under ${page}.`,
    stored: `Your account, chats and memory are stored ${hosted ? 'on Momo’s server' : 'in the database on this computer'}. ${replies ? `To write a reply, your messages are sent to ${replies}, which keeps a copy under its own rules.` : `Replies are written by ${ownModel} too, so your chats are not sent out for that.`}`,
    retention: `The text of your chats is kept for at most 90 days and then cleared automatically. Things I have remembered stay until you forget them or delete the conversation you said them in.${hosted ? ' Copies in the server’s backups go a little later, when the old backups expire.' : ''} To delete sooner, use “${ui.removeConversation}” in a conversation, or “${memory.deleteAll}” under ${page}.${onPhone(`tap “${phone.remove}” in the list of conversations, or “${phone.deleteAll}” under ${page}.`)}`,
    receivers: `${replies ? `Your messages, the last few turns and any memory that applies are sent to ${replies} to write the replies.` : `Replies are written by ${ownModel}, and your chats are not sent to anyone for that.`}${hearing ? ` ${voice}` : ''}${aloud}${outside.length ? ' They keep what they receive under their own rules, and Momo cannot delete that copy.' : ''}${hosted ? ` ${seen}` : ''}`,
    readers: `${
      !hosted
        ? `Your chats stay on this computer, no human is monitoring them, and other accounts cannot see them.${near}`
        : seen
    }${replies ? ` ${upper(replies)}, which writes the replies, receives what you write.` : ''}`,
    recordings: `${voice}${aloud}`,
    training: `Momo does not train models on your chats. Only if you tick “${feedback.improve}” when giving feedback is that note used to improve Momo, without the conversation.${replies ? ` Your chats are sent to ${replies} to write replies. How it uses them follows its own rules, and I can’t vouch for that.` : ''}`,
    memory_on: `Open ${page} and tick “${memory.allowLongTerm}”. Only messages after that are remembered, never earlier conversations. Plans, habits and people each have their own switch.${onPhone(`open ${page} from “${phone.settings}”.`)}`,
    memory_off: `Open ${page} and untick “${memory.allowLongTerm}”. Reading and recording stop at once. What is already remembered is not deleted by itself, but the page no longer shows it while memory is off. To delete it, use “${kindOfFact('en')}” for each kind first and then switch memory off. If it is off already, turn it on again, delete, and switch it off.${onPhone(`open ${page} from “${phone.settings}”.`)}`,
    forget_one: `Open ${page}, find the item and choose “${kindOfFact('en')}”, which forgets everything of that kind. For something you asked me to remember choose “${memory.notes.forget}”, for a person “${people.forget}”, and for a daily habit “${people.forgetTrait}”. Related messages are deleted with it. You see them before you confirm, and they cannot be recovered. The same words in “${ui.agentSettings}” stay until you change them there, and I go on using them. What is not listed there was only said in chat, and goes when you delete that conversation. For plans and conversation habits, “${memory.withdrawCandidate}” makes me stop using them at once. The chat text and the entry stay, and to remove those, delete that conversation. After you withdraw a plan I no longer read the earlier messages about it either, so if one of them said something else that is not in your memory, tell me again. These buttons are there only while long-term memory is on.${onPhone(`“${people.forget}” is behind “${people.edit}”.`)} If I got something wrong, just tell me the right thing in chat, such as “I moved to Hangzhou”.`,
    erase_chat: `To delete a chat in Momo, open the conversation, choose “${ui.removeConversation}” in the menu and confirm. Its messages and anything remembered from them are deleted together and cannot be recovered.${onPhone(`tap “${phone.remove}” in the list of conversations.`)} To delete everything at once, use “${memory.deleteAll}” under ${page}${hosted ? `, which the phone app calls “${phone.deleteAll}”` : ''}.`,
    erase_all: `To delete all your data in Momo, open ${page}, choose “${memory.deleteAll}”, check what is included and choose “${memory.confirmDeletion}”. Your chats, memory and account are deleted together, every window is signed out, and none of it can be recovered. ${memory.staysAfterAll} To keep a copy, choose “${memory.createExport}” first.${onPhone(`the button is called “${phone.deleteAll}”.`)}${outside.length ? ` What was already sent to ${list(outside)} is kept under their own rules, and Momo cannot delete it there.` : ''}`,
    export: `To export your data from Momo, open ${page}, choose “${memory.createExport}”, and when it is ready choose “${memory.downloadExport}”. The file holds your chats and memory, so keep it somewhere safe.${onPhone(`choose “${memory.createExport}”, then pick where to save it.`)}`,
    password: `To change your Momo password, choose “${account.password.open}” in the menu, enter your current password, then the new one twice, at least 8 characters. Other windows and phones have to log in again afterwards, and Xiaozhi devices have to be linked again.${onPhone(`it is under “${phone.settings}”.`)}${hosted ? ' An account made with Apple has no password.' : ''}`,
    lost_password: `If you forgot your Momo password, choose “${account.forgot.open}” on the login page. ${account.forgot.lines[0]} ${account.forgot.lines[1]}`,
    logout: `Choose “${protection.entry}” on the chat page, then “${protection.panel.logout}”. You can also log out at the bottom of the menu.${onPhone(`it is at the bottom of “${phone.settings}”.`)} Your chats and memory stay.`,
    devices: `Choose “${devices.open}” in the menu to see the pages, phones and Xiaozhi devices logged in to this account. For a login you don’t want choose “${devices.stop}”, for a Xiaozhi device “${devices.unlink}”, and confirm. It stops working within seconds. The one you are using now can’t be stopped there, so log out instead.${onPhone(`it is under “${phone.settings}”.`)} If you lost a phone, it is safer to use “${account.password.open}” as well.`,
    agent: `Choose “${ui.agentSettings}” in the menu. You can change the name, the profile, the speaking style${speech.length ? ' and the voice' : ''}. Saved changes apply from the next reply.${speech.some(s => s !== 'own') ? ' A voice applies as soon as you pick it, without saving.' : ''}${onPhone(`it is under “${phone.settings}”. If it is not there, update the app first.`)}`,
    complaint: `Choose “${protection.entry}” on the chat page and describe the problem. You get a reference number when you submit.${onPhone(`choose “${protection.entry}” under “${phone.settings}”.`)} ${hosted ? 'Staff answer you there once they have handled it.' : 'This is a local test environment, so nobody is on duty to handle it.'} If it is only about one reply, you can also use “${feedback.open}” under that reply.`,
    close_account: `Closing your Momo account means deleting all your data here. Open ${page}, choose “${memory.deleteAll}”, then “${memory.confirmDeletion}”. Your chats, memory and account are deleted together and cannot be recovered. ${memory.staysAfterAll} To keep a copy, choose “${memory.createExport}” first.${onPhone(`the button is called “${phone.deleteAll}”.`)}`,
    unknown: `I don’t know that, and I don’t want to guess. ${hosted ? `You can write it down under “${protection.entry}” to ask the staff, or ask the person who invited you. In the phone app, that is under “${phone.settings}”.` : 'You can ask whoever gave you this test environment.'}`
  };
}
export const productAnswers = (language: UiLanguage, setup: ProductSetup): Answers =>
  language === 'en' ? en(setup) : zh(setup);

// What comes before the steps: how the user feels, and that nothing is done for them.
const before: Record<UiLanguage, { annoyed: string; low: string; asked: string }> = {
  'zh-CN': {
    annoyed: '确实挺烦人的。',
    low: '听起来你现在挺不好受的，想说说也可以，我在。',
    asked: '这个我不能替你做，要你自己来。'
  },
  en: {
    annoyed: 'That does sound annoying. ',
    low: 'It sounds like you’re having a hard time. You can tell me about it too, I’m here. ',
    asked: 'I can’t do this for you, so here is how. '
  }
};
export function productReply(
  language: UiLanguage,
  setup: ProductSetup,
  { topic, asked, feeling }: { topic: ProductAnswerKey; asked: boolean; feeling?: 'annoyed' | 'low' }
) {
  const words = before[language];
  return `${feeling ? words[feeling] : ''}${asked ? words.asked : ''}${productAnswers(language, setup)[topic]}`;
}

// “忘掉我的名字” (MOMO-US-114). Nothing is deleted from the chat, and that comes first. `item`: the one thing that is meant, by
// its kind and what it says, when there is just one.
export type ForgetItem = {
  kind: 'city' | 'name' | 'preference' | 'color' | 'housing' | 'job' | 'event' | 'person' | 'note';
  name: string;
};
export function forgetReply(
  language: UiLanguage,
  setup: ProductSetup,
  // `still`: they asked whether it is gone already. Other things may be, so only this one is spoken of.
  { feeling, item, still }: { feeling?: 'annoyed' | 'low'; item?: ForgetItem; still?: boolean }
) {
  const opening = `${feeling ? before[language][feeling] : ''}${
    language === 'en'
      ? `${still && item ? 'It has not been deleted.' : 'Nothing has been deleted yet.'} I can’t delete things from the chat, so you have to do it yourself. `
      : `${still && item ? '还没有删掉。' : '还没有删掉任何东西。'}我不能在聊天里替你删，要你自己来。`
  }`;
  if (!item) return `${opening}${productAnswers(language, setup).forget_one}`;
  const { memory, people } = names(language, setup.hosted);
  const { kind, name } = item;
  const onPhone = kind === 'person' && setup.hosted;
  if (language === 'en') {
    const related =
      'Related messages are deleted with it. You see them before you confirm, and they cannot be recovered.';
    const steps = {
      note: `choose “${memory.notes.forget}”. ${related}`,
      person: `choose “${people.forget}”. ${related}${onPhone ? ` In the phone app, that is behind “${people.edit}”.` : ''}`,
      event: `choose “${memory.withdrawCandidate}”, and I stop using it at once. The chat text and the entry stay, and to remove those, delete that conversation.`
    };
    return kind === 'note' || kind === 'person' || kind === 'event'
      ? `${opening}You probably mean “${name}”. Open “${memory.title}”, find it and ${steps[kind]}`
      : `${opening}You probably mean “${name}”. Open “${memory.title}”, find it and choose “${memory.forget(memory.names[kind])}”, which forgets everything of that kind. ${related}`;
  }
  const related = '相关的对话会一起删掉，确认前会列给你看，删了就找不回来。';
  const steps = {
    note: `点「${memory.notes.forget}」。${related}`,
    person: `点「${people.forget}」。${related}${onPhone ? `手机 App 里「${people.forget}」在「${people.edit}」里面。` : ''}`,
    event: `点「${memory.withdrawCandidate}」，点了马上不再用，但聊天原文和这条记录还在，要彻底删掉就删除那次会话。`
  };
  return kind === 'note' || kind === 'person' || kind === 'event'
    ? `${opening}你说的应该是「${name}」。打开「${memory.title}」，找到它，${steps[kind]}`
    : `${opening}你说的应该是「${name}」。打开「${memory.title}」，找到它，点「${memory.forget(memory.names[kind])}」，这一类会全部忘掉。${related}`;
}

// What the reply model may choose from when no rule recognised the question. It answers with a number only.
const titles: Record<UiLanguage, Record<Exclude<ProductAnswerKey, 'unknown'>, string>> = {
  'zh-CN': {
    kept: '长期记忆会记住哪些内容',
    stored: '数据存在哪里',
    retention: '聊天保留多久',
    receivers: '内容会发给哪些公司或服务',
    readers: '谁能看到聊天',
    recordings: '录音会不会保存、发给谁',
    training: '聊天会不会拿去训练模型',
    memory_on: '怎么打开长期记忆',
    memory_off: '怎么关掉长期记忆',
    forget_one: '怎么忘记或改掉记住的某一条',
    erase_chat: '怎么删除一个会话或聊天记录',
    erase_all: '怎么删除全部数据',
    export: '怎么导出或下载自己的数据',
    password: '怎么改口令',
    lost_password: '忘了口令怎么办',
    logout: '怎么退出登录',
    devices: '怎么查看或停用别处的登录、手机丢了怎么办',
    agent: '怎么改 Momo 的名字、说话风格或声音',
    complaint: '怎么投诉或提意见',
    close_account: '怎么注销账号'
  },
  en: {
    kept: 'what long-term memory keeps',
    stored: 'where data is stored',
    retention: 'how long chats are kept',
    receivers: 'which companies or services receive the content',
    readers: 'who can see the chats',
    recordings: 'whether voice recordings are saved and who gets them',
    training: 'whether chats are used to train models',
    memory_on: 'how to turn long-term memory on',
    memory_off: 'how to turn long-term memory off',
    forget_one: 'how to forget or correct one remembered thing',
    erase_chat: 'how to delete a conversation or the chat history',
    erase_all: 'how to delete all data',
    export: 'how to export or download the data',
    password: 'how to change the password',
    lost_password: 'what to do about a forgotten password',
    logout: 'how to log out',
    devices: 'how to see or stop logins elsewhere, or what to do about a lost phone',
    agent: 'how to change Momo’s name, speaking style or voice',
    complaint: 'how to complain or give feedback',
    close_account: 'how to close the account'
  }
};
// `choices[n - 1]` is what number n stands for. The last one is for a question about Momo that nobody wrote down.
export function productChoices(language: UiLanguage, setup: ProductSetup) {
  const answers = productAnswers(language, setup);
  return [
    ...Object.entries(titles[language]).map(([key, title]) => ({ title, answer: answers[key as ProductAnswerKey] })),
    {
      title:
        language === 'en' ? 'another question about Momo or the company behind it' : '关于 Momo 或背后公司的其他问题',
      answer: answers.unknown
    }
  ];
}
