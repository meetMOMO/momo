import { z } from 'zod';
import {
  clientTypes,
  complaintCategories,
  complaintKinds,
  externalServices,
  factKeys,
  feedbackCategories,
  memoryScopes,
  outsideVoice,
  relationTypes,
  traitCategories,
  voiceMoods,
  voiceServices
} from './index.js';

// What the API answers, as schemas, so that the published document (MOMO-US-602) and the types the code is checked
// against are the same thing. The page only needs the types: `index.ts` passes them on without loading this file.
const id = z.uuid();
const time = z.string().meta({ description: 'ISO 8601 时间', examples: ['2026-12-24T08:00:00.000Z'] });
const day = z.string().meta({ description: '年-月-日', examples: ['2026-12-24'] });
const count = z.number().int();
const yes = z.literal(true);
const revision = count.meta({ description: '改动时要带上看到的版本号，对不上就返回 changed' });

// ── Logins and devices ────────────────────────────────────────────────────────────────────────────────────
// POST /login and POST /login/refresh for a phone. `access` goes into `Authorization: Bearer`. `refresh` buys the next
// pair once.
export const appTokens = z.object({
  user: z.string(),
  login: id.meta({ description: '这次登录的编号，和 GET /sessions 里的 id 相同' }),
  access: z.string().meta({ description: '放在 Authorization: Bearer 里，15 分钟有效' }),
  accessExpires: time,
  refresh: z.string().meta({ description: '只能换一次。换到新的一对后，旧的不能再用' }),
  refreshExpires: time
});
// POST /sessions/handoff (MOMO-US-609).
export const handoffCode = z.object({
  code: z.string().meta({ description: '只能用一次。不要显示出来，也不要保存' }),
  expires: time,
  tokens: appTokens.meta({ description: '这台手机换到的新的一对。先存好它，再把码交给另一台设备' })
});
// GET /sessions: every login of the account that still works.
export const loginRecord = z.object({
  id,
  client: z.enum(clientTypes),
  name: z.string().nullable(),
  created_at: time,
  last_used: time,
  current: z.boolean()
});
// GET /devices
export const deviceRecord = z.object({
  id,
  name: z.string().nullable(),
  board: z.string().nullable(),
  firmware: z.string().nullable(),
  bound_at: time,
  last_used: time,
  recall: z.boolean(),
  remember: z.boolean(),
  outdated: z.boolean().meta({ description: '录音现在的接收方和用户当时同意的不同。重新同意前设备不会听' }),
  // Only of a round display (MOMO-US-627). It says the same over Bluetooth, where anyone can read it.
  display: z.string().nullable().meta({ description: '圆屏在蓝牙里报的编号。没有就是别的设备，或者还不知道' })
});
// POST /devices/tickets
export const displayTicketMade = z.object({
  ticket: z.string().meta({ description: '交给圆屏，圆屏联网后拿它来绑定。只能用一次' }),
  expires: time
});
// POST /devices/:id/secret
export const displaySecret = z.object({
  secret: z.string().meta({ description: '只对这一次蓝牙连接有用。圆屏自己也算得出来，对得上才算是同一个账户' })
});
export const devices = z.object({
  address: z.string().optional().meta({ description: '填进设备的 OTA 地址。没有就是这台服务器不接设备' }),
  // Only for invented accounts, while the safety checks are off or the owners have not accepted them (MOMO-US-623).
  trial: yes.optional().meta({ description: '试用，只能用虚构账号' }),
  // Who hears a device: `momo` itself or an outside service.
  receiver: z.string().optional().meta({ description: '谁把录音转成文字。momo 是自己的服务，其他是外部服务' }),
  // While it is off, no device may use or keep anything.
  memory: z.boolean().optional().meta({ description: '长期记忆开着没有。关着时设备的两个开关都打不开' }),
  devices: z.array(deviceRecord)
});

// ── Conversations ─────────────────────────────────────────────────────────────────────────────────────────
export const agentProfile = z.object({
  name: z.string(),
  description: z.string(),
  style: z.string(),
  voice: z.union([z.enum(['Serena', 'Vivian']), outsideVoice]).optional(),
  favoriteColor: z.string().nullable().optional(),
  version: revision,
  rememberedFavoriteColor: z.string().optional(),
  rememberedFavoriteColorSource: count.optional()
});
export const conversationRecord = z.object({
  id,
  created_at: time,
  // Which kind of login started it, and what the user calls that one (MOMO-US-604). Null for conversations from before.
  client: z.enum(clientTypes).nullable().meta({ description: '在哪里开始的' }),
  name: z.string().nullable().meta({ description: '那台手机或设备的名字' })
});
// Who can read along on a server (MOMO-US-503). `staff`: people who work on Momo can, while it is being debugged.
export const noticeState = z.object({
  version: z.string().meta({ description: '现在这一版说明的编号。同意时带回来' }),
  staff: z.boolean().meta({ description: '调试期间工作人员能不能看到聊天内容。常驻说明要跟着它变' }),
  filing: z
    .object({
      icp: z.string().optional().meta({ description: 'ICP 备案号' }),
      police: z.string().optional().meta({ description: '公安联网备案号' })
    })
    .optional()
    .meta({ description: '这台服务器的网站备案号，网页写在登录和注册页的最下面。没有填就没有这一项' })
});
// GET /register
export const signupState = z.object({
  open: z.boolean().meta({ description: '现在能不能注册' }),
  notice: z.string().meta({ description: '现在这一版说明的编号。和 App 里的不一样就不能注册，要先更新 App' }),
  anyone: z.literal(true).optional().meta({ description: '不用邀请码。没有这一项就要邀请码、出生日期和紧急联系人' }),
  apple: z
    .literal(true)
    .optional()
    .meta({ description: '能通过 Apple 登录。不开放注册时也可能有，已有账号的人照样能登录' })
});
// GET /contact (MOMO-US-404)
export const emergencyContact = z.object({
  name: z.string(),
  phone: z.string(),
  changed_at: time.nullable().meta({ description: '上次更换的时间。没有换过就是空的' }),
  check: z.boolean().meta({ description: '服务器恢复过备份，这里可能是以前的那一个，用户还没有核对' })
});
export const recoveryCode = z.object({
  code: z.string().meta({ description: '恢复码，只给这一次。完整显示给用户，不要存' })
});
export const conversations = z.object({
  user: z.string(),
  agreed: z.boolean().optional().meta({ description: 'false 时还没有同意现在的说明，先请用户看过并同意，才能发消息' }),
  // Why no replies are written now, if they are not (MOMO-US-013 AC6, 510). Everything else goes on working.
  stopped: z.enum(['minor', 'suspended', 'paused']).optional().meta({
    description:
      '现在不生成回复的原因。查看、导出、删除和投诉照常，显示说明。minor：用户说过自己未满 18 岁。suspended：工作人员停用了这个账号。这两种要显示申诉入口，申诉用 POST /complaints，kind 是 appeal，category 分别是 age 和 account。paused：整个服务暂停回复，恢复后自动消失。以后会增加新的原因，不认识的当作 paused'
  }),
  signIn: z
    .array(z.enum(['password', 'apple']))
    .optional()
    .meta({ description: '这个账号用什么登录。没有 password 就没有口令和恢复码，不要显示那两页' }),
  // Only for accounts that gave one at signup (MOMO-US-404).
  contact: z.enum(['given', 'check']).optional().meta({
    description:
      '注册时填了紧急联系人才有。check：服务器恢复过备份，留着的可能是以前的那一个，请用户核对，再用 PUT /contact 存一次。以后会增加新的值，不认识的当作 given'
  }),
  agent: agentProfile.optional(),
  onboarding: z.enum(['pending', 'skipped', 'done']),
  music: z
    .literal(true)
    .optional()
    .meta({ description: '能放音乐：在通话里说“放首歌”就放。没有这一项就是这台服务器没有开' }),
  conversations: z.array(conversationRecord)
});
export const created = z.object({ id });
export const turnAccepted = z.object({
  id,
  state: z.string().meta({ description: 'queued、processing、committed、paused、cancelled 等' })
});
// GET and POST /players/:id (MOMO-US-702). The page plays what this says: a new `start` means from the beginning.
export const playerState = z.object({
  state: z.enum(['playing', 'paused', 'stopped']),
  songs: z.array(z.object({ id: z.string(), title: z.string(), ms: count })),
  // Which of them. Absent until something was played.
  at: count.optional(),
  all: z.boolean(),
  start: count
});
export const replyFeedback = z.object({
  id: id.meta({ description: '编号，申诉时报这个' }),
  category: z.enum(feedbackCategories),
  appeal: z.boolean(),
  note: z.string().nullable(),
  improve: z.boolean()
});
const asked = z
  .string()
  .optional()
  .meta({ description: '这条消息回答的是 Momo 主动问的哪一句，显示在用户的话前面。忘记那件安排后就没有了' });
export const reply = z.object({
  reply_id: id,
  client_message_id: id,
  input: z.string(),
  reply: z.string(),
  // More kinds may come. A client shows the text of one it does not know and never reads it aloud.
  kind: z.enum(['normal', 'safe', 'crisis', 'other', 'fault', 'minor']).meta({
    description:
      'normal 是普通回复，只有它可以朗读。crisis、other、fault 是求助和出错提示，minor 是用户自述未满 18 岁后的说明，都要完整显示。以后会增加新的种类，不认识的照常显示文字，不要朗读'
  }),
  // How it was said, so that a client can show a fitting face (MOMO-US-608). Absent for notices and calls for help.
  tone: z.enum(['warm', 'bright', 'gentle']).optional().meta({
    description:
      '这条回复的语气，用来配表情。warm 温暖，bright 明快，gentle 轻柔。提示和求助没有这一项。以后会增加新的语气，不认识的当作没有'
  }),
  // The caller's own feedback on this reply, if any (MOMO-US-012).
  feedback: replyFeedback.optional(),
  // MOMO-US-114: the message holds a kind of information that is never kept and long-term memory was on when it was
  // sent. Computed when the history is read, never stored. The page tells the user once per conversation.
  unsaved: yes.optional().meta({ description: '这条消息里有不会记住的内容，每个会话提醒用户一次就够' }),
  // MOMO-US-115: what this reply says it kept, so the page can lead to it. Gone once that is forgotten.
  noted: z.array(id).optional().meta({ description: '这条回复按用户的要求记下的事，编号对应 /memory 里的 notes' }),
  // MOMO-US-015: worked out from the message on every read, never stored.
  leaving: yes.optional().meta({ description: '用户在这条消息里说了不聊或道别。正在连续收音的页面收到后停止收音' }),
  // MOMO-US-308: put together from the plan on every read, so it goes with the plan.
  asked
});
export const pendingTurn = z.object({ client_message_id: id, state: z.string(), input: z.string(), asked });
export const history = z.object({
  revision: count.meta({ description: '会话的版本。和事件里的对比，知道有没有落下' }),
  cursor: count.meta({ description: '下次从这里往后取' }),
  more: z.boolean().meta({ description: '还有更多，用新的 cursor 接着取' }),
  earlier: count.optional().meta({ description: '只在带 before 时有：前面还有更早的，用它作下一次的 before' }),
  replies: z.array(reply),
  pending: z.array(pendingTurn).meta({ description: '还没有回复的消息' }),
  dataVersion: count.meta({ description: '变大说明删过内容，手机上存的要先清掉，再从 after=0 重新取' })
});

// ── Reading aloud, greetings, voices ──────────────────────────────────────────────────────────────────────
// What Momo asked first (MOMO-US-308).
export const inboxItem = z.object({
  id: id.meta({ description: '用户点「回复」后，把它放进第一条消息的 opening' }),
  body: z.string(),
  sent_at: time,
  read_at: time.nullable()
});
export const channels = z.object({
  user: z.string(),
  available: z.object({
    greeting: z.boolean(),
    speech: z.boolean(),
    input: z.boolean().optional(),
    localSpeech: z.boolean().optional(),
    // Who writes the replies, when that is an outside service (MOMO-US-613). The first-run explanation names it.
    replyService: z
      .enum(externalServices)
      .optional()
      .meta({ description: '回复由哪个外部服务写。消息、最近几轮对话和用得上的记忆会发给它' }),
    // Reading aloud sends the reply text to this address (MOMO-US-406). Turning it on repeats the address, so nobody
    // agrees to one receiver and gets another.
    speechReceiver: z.string().optional().meta({ description: '朗读时文字发到哪里。打开朗读时要原样带回来' }),
    // Who that is. Both follow the voice the account picked (MOMO-US-411).
    speechService: z.enum(voiceServices).optional(),
    // Recordings go to this outside service to be transcribed (D-23). Absent when Momo's own service does it.
    inputReceiver: z.enum(externalServices).optional().meta({ description: '录音发给哪个外部服务转文字' }),
    speaker: z.enum(['campplus', 'eres2netv2']).optional()
  }),
  greeting: z.boolean().meta({ description: 'Momo 可以先问用户确认过的安排' }),
  speech: z.boolean(),
  paused: z.boolean().meta({ description: '因为求助暂停了主动开口，只有用户自己能恢复' }),
  timezone: z.string().nullable(),
  inbox: z.array(inboxItem).meta({ description: '等用户回答的问句，最多一条。没有就是空的' }),
  quieted: yes.optional().meta({ description: '连续两句没有回应，主动开口自动关掉了。用户重新打开或关掉后消失' }),
  plans: yes.optional().meta({ description: '长期记忆和「安排」都开着。没有这一项，打开主动开口也没有可问的' })
});
export const speechTicket = z.object({
  id: id.meta({ description: '拿它取声音，一分钟内有效，只能取一次' }),
  tone: z.string().optional(),
  config: z.string().optional(),
  committedAt: z.number().optional()
});
export const transcript = z.object({
  text: z.string(),
  mood: z
    .enum(voiceMoods)
    .optional()
    .meta({ description: '听起来的情绪，是识别服务的猜测。服务不提供时没有这一项。发送这句话时原样带上' })
});
export const voice = z.object({
  id: outsideVoice,
  name: z.string(),
  description: z.string().optional(),
  language: z.string().meta({ description: 'BCP 47，例如 zh、pt' }),
  // Who it sounds like. Absent when the service does not tell.
  speaker: z.enum(['woman', 'man', 'child']).optional()
});
export const voiceGroup = z.object({
  service: z.enum(voiceServices),
  receiver: z.string().meta({ description: '选了这组里的声音，朗读的文字就发到这里' }),
  voices: z.array(voice),
  // The service did not say what it offers. Asking again tries again.
  unavailable: yes.optional()
});
export const voices = z.object({ selected: outsideVoice, groups: z.array(voiceGroup) });

// ── Memory ────────────────────────────────────────────────────────────────────────────────────────────────
export const memoryFact = z.object({
  fact_key: z.enum(factKeys),
  item: z.string(),
  value: z.string().nullable(),
  state: z.string(),
  source_no: count,
  turn_id: id,
  valid_from: time,
  valid_until: time.nullable(),
  conversation_id: id,
  overdue: z.boolean(),
  active: z.boolean(),
  uncertain: z.boolean(),
  latest: z.boolean()
});
export const eventProposal = z.object({ title: z.string(), date: day, replaces: z.string().optional() });
export const habitProposal = z.object({
  category: z.literal('fewer_questions'),
  scope: z.literal('everyday_sharing')
});
// A confirmed person. `aliasSources` and `profileSources` name the message each learned field came from, so
// deleting that message drops the derived field. Manual edits have no source and survive source cleanup.
export const personProfile = z.object({ favoriteColor: z.string().optional() });
export const personRecord = z.object({
  name: z.string().nullable(),
  relation: z.enum(relationTypes),
  aliases: z.array(z.string()),
  aliasSources: z.record(z.string(), z.number()).optional(),
  profile: personProfile.optional(),
  profileSources: z.record(z.string(), z.number()).optional()
});
// A proposed change to a confirmed person: another way the user refers to them, a safe profile field, or the end
// of the relation.
const who = { name: z.string().nullable(), relation: z.enum(relationTypes) };
export const personChange = z.discriminatedUnion('action', [
  z.object({ action: z.literal('alias'), alias: z.string(), ...who }),
  z.object({ action: z.literal('profile'), favoriteColor: z.string(), ...who }),
  z.object({ action: z.literal('end'), ...who })
]);
export const traitRecord = z.object({
  category: z.enum(traitCategories),
  value: z.string(),
  stability: z.enum(['recurring', 'stated_stable'])
});
export const toldProposal = z.object({ facts: z.array(z.object({ key: z.enum(factKeys), value: z.string() })) });
// “说错了，是下周日” (MOMO-US-119): one saved thing, its value as it stands and what it would become. `label` is what the
// thing is called. For a note, `before` and `after` are its whole text.
export const correctionProposal = z.object({
  of: z.enum(['event', 'person', 'note']),
  item: id,
  label: z.string(),
  field: z.enum(['date', 'title', 'relation', 'name', 'text']),
  before: z.string(),
  after: z.string()
});
// A rejected or revoked proposal keeps no content, so `proposal` may be null for any kind.
// `sources` lists every message an item rests on: a trait collects several, a person gains one per learned alias.
// `subject_id` ties a proposed person change to the confirmed person it changes. `uncertain` marks a trait with
// no new evidence for 180 days: it is no longer used until the user mentions it again.
const proposed = {
  id,
  state: z.string(),
  revision,
  source_no: count,
  conversation_id: id,
  created_at: time,
  decided_at: time.nullable(),
  expired: z.boolean(),
  sources: z.array(count).optional(),
  subject_id: id.nullable().optional(),
  uncertain: z.boolean().optional()
};
export const memoryProposal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('event'), proposal: eventProposal.nullable(), ...proposed }),
  z.object({ kind: z.literal('habit'), proposal: habitProposal.nullable(), ...proposed }),
  z.object({
    kind: z.literal('person'),
    proposal: z.union([personRecord, personChange]).nullable(),
    ...proposed,
    // Empty for someone the user added by hand: no message says it.
    conversation_id: z.union([id, z.literal('')]).meta({ description: '说起这个人的那段聊天。自己添加的没有，是空的' })
  }),
  z.object({ kind: z.literal('trait'), proposal: traitRecord.nullable(), ...proposed }),
  // Said to a device in a room where anyone may speak (MOMO-US-624). It becomes facts once confirmed.
  z.object({
    kind: z.literal('told'),
    proposal: toldProposal.nullable(),
    device: z.string().nullable().optional(),
    ...proposed
  }),
  z.object({ kind: z.literal('correction'), proposal: correctionProposal.nullable(), ...proposed })
]);
// “About me” (MOMO-US-111 AC5): every confirmed item by category with its sources. The export carries the same view.
const aboutItem = <P extends z.ZodType>(proposal: P) =>
  z.object({
    id,
    state: z.string(),
    proposal: proposal.nullable(),
    sources: z.array(count),
    uncertain: z.boolean().optional()
  });
// Something the user asked to have remembered, in their words (MOMO-US-115).
export const memoryNote = z.object({
  id,
  text: z.string(),
  revision,
  source_no: count,
  conversation_id: id,
  created_at: time,
  // When the user reworded it, if ever.
  edited_at: time.nullable(),
  // Every message it rests on, once it was corrected in a chat (MOMO-US-119).
  sources: z.array(count).optional(),
  // Out of use: what it was to become is never kept, or the plan in it was called off. The user goes on using it or deletes it.
  held: z.boolean().optional(),
  // What became of the plans it is about, when that is not what it says any more (MOMO-US-119).
  // `off` with a title is one of several plans in it.
  now: z
    .array(
      z.union([
        z.object({ title: z.string(), date: z.string() }),
        z.enum(['waits', 'off']),
        z.object({ title: z.string(), off: z.literal(true) })
      ])
    )
    .optional()
});
export const noteSaved = z.object({
  id,
  text: z.string(),
  revision,
  refused: z
    .enum(['sensitive', 'rules', 'manner', 'long', 'known'])
    .optional()
    .meta({ description: '没有改成的原因，这时 text 还是原来那句。没有这一项就是改好了' })
});
export const aboutMe = z.object({
  facts: z.array(z.object({ key: z.enum(factKeys), value: z.string().nullable(), sources: z.array(count) })),
  events: z.array(aboutItem(eventProposal)),
  habits: z.array(aboutItem(habitProposal)),
  people: z.array(aboutItem(personRecord)),
  traits: z.array(aboutItem(traitRecord))
});
export const memoryStatus = z.object({
  enabled: z.boolean(),
  version: count,
  reflection: z.boolean(),
  events: z.boolean(),
  people: z.boolean(),
  traits: z.boolean(),
  timezone: z.string().nullable(),
  facts: z.array(memoryFact),
  candidates: z.array(memoryProposal),
  about: aboutMe,
  // Older servers leave this out.
  notes: z.array(memoryNote).optional().meta({ description: '用户说「帮我记住」的事，最近的在前' })
});
export const decision = z.object({
  id,
  state: z.string(),
  proposal: z
    .union([eventProposal, habitProposal, personRecord, personChange, traitRecord, toldProposal, correctionProposal])
    .nullable(),
  revision
});
export const onboardingHintResult = z.object({ show: z.boolean() });

// ── Deleting, exporting, complaints ───────────────────────────────────────────────────────────────────────
export const deletionPlan = z.object({
  key: z.enum([...factKeys, ...memoryScopes, 'all']),
  // One person or trait, and every memory item the deletion removes by choice (the item and its changes).
  item: id.optional(),
  items: z.array(id),
  cutoff: count,
  revision: z.string().meta({ description: '确认删除时带回来。期间有变化就要重新预览' }),
  turns: z.array(count),
  extras: z.array(count),
  fragments: z.array(z.object({ source: count, required: z.boolean(), snippet: z.string().optional() })),
  facts: count.nullable(),
  files: count.nullable(),
  // An older server leaves these two out. A person can be without a name, and a habit of talking is always the same one.
  named: z
    .array(
      z.object({
        kind: z.enum([...factKeys, 'event', 'habit', 'note', 'person', 'trait']),
        name: z.string().nullable(),
        date: z.string().optional(),
        state: z.enum(['ended', 'superseded', 'withdrawn']).optional().meta({ description: '已经不在用的才有' })
      })
    )
    .optional()
    .meta({ description: '会删掉的每一样，名字和记忆页上的一样，要忘记的那样排在最前。确认前要列给用户看' }),
  others: z
    .boolean()
    .optional()
    .meta({ description: '除了说起它的消息，提到或用到过它的其他消息也会删掉。确认前要说明' })
});
export const deletionReceipt = z.object({
  id,
  proof: id.meta({ description: '查删除进度用。全部删除后登录就没了，要在手机上存好' }),
  apple: z.enum(['ended', 'by_hand']).optional().meta({
    description:
      '通过 Apple 登录的账号全部删除后才有。ended：Apple 那边的授权也取消了。by_hand：没能取消，请用户到系统设置的 Apple 账户里自己停用'
  })
});
export const deletionStatus = z.object({
  disabled: yes,
  stages: z.array(
    z.object({ operation: z.enum(['online', 'external', 'backup']), state: z.string(), overdue: z.boolean() })
  ),
  complete: z.boolean(),
  // Services that were sent this account's chat content before the deletion (MOMO-US-408). What they keep follows
  // their own rules and cannot be erased from here, so `complete` only covers Momo's own copies. Absent when none.
  retained: z
    .array(z.enum(externalServices))
    .optional()
    .meta({ description: '收到过聊天内容的外部服务。它们留的部分按它们自己的规则，这里删不掉' })
});
export const exportTicket = z.object({ id, expires: time });
export const exportPending = z.object({ status: z.literal('pending') });
export const complaintReceipt = z.object({ id, due_at: time, days: count });
export const complaintRecord = z.object({
  id,
  kind: z.enum(complaintKinds),
  category: z.enum(complaintCategories),
  state: z.enum(['received', 'resolved']),
  text: z.string().nullable(),
  created_at: time,
  due_at: time,
  source: z.enum(['form', 'notice']).meta({ description: 'notice 是在安全提示上点的申诉，没有文字说明' }),
  answer: z.string().nullable().meta({ description: '工作人员的答复。没处理，或者已经随数据删除时为空' }),
  answered_at: time.nullable()
});
