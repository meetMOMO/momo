import { z } from 'zod';
import type * as answers from './responses.js';

// The HTTP contract of the chat API (/api/chat and /api/local), shared by the API and the web client.
// Request bodies are zod schemas the API parses. Responses are the JSON shapes the API sends; route handlers
// check their values against them with `satisfies`. A field renamed on either side fails the build instead of the page.
// Timestamps are ISO strings, as JSON carries them. Phones use the same shapes under /api/v1 (`api.ts`).

// ── Vocabulary ────────────────────────────────────────────────────────────────────────────────────────────
export const factKeys = ['city', 'housing', 'name', 'preference', 'color', 'job'] as const;
export type FactKey = (typeof factKeys)[number];
// People and traits (MOMO-EPIC-005) are forgotten as a whole kind, or one item at a time.
// What the user asked to have remembered (MOMO-US-115) is forgotten the same way.
export const memoryScopes = ['people', 'traits', 'notes'] as const;
export type MemoryScope = (typeof memoryScopes)[number];
export type DeletionKey = FactKey | MemoryScope | 'all';
// Relations to the user only, never between other people. A pet is listed apart and is not a person.
export const relationTypes = [
  'father',
  'mother',
  'partner',
  'child',
  'sibling',
  'grandparent',
  'relative',
  'friend',
  'ex',
  'colleague',
  'manager',
  'report',
  'classmate',
  'teacher',
  'roommate',
  'neighbor',
  'pet'
] as const;
export type RelationType = (typeof relationTypes)[number];
export const traitCategories = ['routine', 'living', 'diet', 'work_style'] as const;
export type TraitCategory = (typeof traitCategories)[number];
// Preset voices exposed by the local TTS receiver. The field is optional so profiles
// saved before voice settings existed continue to decode as the Serena default.
export const agentVoices = ['Serena', 'Vivian'] as const;
export type AgentVoice = (typeof agentVoices)[number];
// A voice of an outside service (MOMO-US-411). Its id starts with the service, so a saved choice also says who is sent
// the text. The rest is the service's own name for it, which may hold spaces and brackets.
export const voiceServices = ['minimax', 'aliyun'] as const;
export type VoiceService = (typeof voiceServices)[number];
export type OutsideVoice = `${VoiceService}/${string}`;
export const outsideVoice = z.custom<OutsideVoice>(
  value => typeof value === 'string' && /^(?:minimax|aliyun)\/[^\p{Cc}]{1,128}$/u.test(value)
);
// ── Requests ──────────────────────────────────────────────────────────────────────────────────────────────
export const uuid = z.uuid();
export const loginRequest = z.strictObject({ user: z.string().min(1).max(64), password: z.string().min(1).max(128) });
// POST /register on a server (MOMO-US-404). The invitation is typed by hand, so its shape is judged with the code itself.
// `notice` repeats which notice the page showed. The birth date is only used to work out the age.
// Another version asks every account to agree again (MOMO-US-503). It changes with the text in the wording package.
export const signupNoticeVersion = '2027-01-01-2';
export const adultAge = 18;
export const registerRequest = z.strictObject({
  invitation: z.string().trim().min(1).max(64),
  user: z.string().min(1).max(64),
  password: z.string().min(1).max(128),
  birthDate: z.iso.date(),
  contact: z.strictObject({
    name: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(/^[^\p{Cc}]+$/u),
    phone: z
      .string()
      .trim()
      .regex(/^\+?\d[\d -]{3,22}\d$/)
  }),
  notice: z.string().max(32),
  agreed: z.literal(true),
  timezone: z.string().min(1).max(80).optional()
});
export type RegisterRequest = z.input<typeof registerRequest>;
// While a server is debugged with MOMO_SIGNUP=open (D-41), anyone may come in: a name, a password and the same agreement,
// which also says that they are an adult.
export const openRegisterRequest = registerRequest.omit({ invitation: true, birthDate: true, contact: true });
// Sign in with Apple (MOMO-US-615). `token` is what Apple signed for this app, `nonce` the words whose SHA-256 went into
// the request. Whoever comes this way has no name to think up and no password.
export const appleStatement = z.strictObject({
  token: z.string().min(1).max(8192),
  nonce: z.string().min(32).max(128)
});
// Why nobody was registered, for the page to say. `invitation` does not say what is wrong with the code.
export const registerErrors = ['closed', 'invitation', 'adults_only', 'notice_changed'] as const;
export type RegisterError = (typeof registerErrors)[number];
// Why a new password is not taken, sent as a 400: it is one that others would guess (MOMO-US-404).
export const passwordErrors = ['weak_password'] as const;
// Why somebody who is logged in cannot go on: a temporary password has to be replaced (MOMO-US-502), or the current
// notice has not been agreed to (MOMO-US-503).
export const accessErrors = ['new_password_needed', 'notice_needed'] as const;
export type AccessError = (typeof accessErrors)[number];
// Apple vouches for somebody who has no account here yet (MOMO-US-615). Only a signup, with the notice, opens one.
export const appleErrors = ['signup_needed'] as const;
export type AppleError = (typeof appleErrors)[number];
// POST /notice
export const noticeAgreement = z.strictObject({ version: z.string().min(1).max(40) });
// POST /recover: a new password with the recovery code (MOMO-US-509).
export const recoveryRequest = z.strictObject({
  user: z.string().min(1).max(64),
  code: z.string().min(1).max(64),
  next: z.string().min(8).max(128)
});
// POST /recovery-code. Without a password it only answers an account that has none yet.
export const recoveryCodeRequest = z.strictObject({ password: z.string().min(1).max(128).optional() });
// GET /register. `anyone`: no invitation is asked for, so the form is a name and a password. `apple`: the server can check
// who Apple vouches for, also while nobody new is let in.
export type SignupState = Out<'signupState'>;
// Where a login lives (MOMO-US-601). The page keeps its cookie. A phone gets tokens. A device is added by binding it.
export const clientTypes = ['web', 'ios', 'android', 'device'] as const;
export type ClientType = (typeof clientTypes)[number];
// What the user calls it. Only the user writes it, so it holds no address, model or place we looked up.
export const clientName = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[^\p{Cc}]+$/u);
// POST /login with this answers with tokens and sets no cookie.
export const appClient = z.strictObject({ type: z.enum(['ios', 'android']), name: clientName.optional() });
export const refreshRequest = z.strictObject({ refresh: z.string().min(1).max(1024) });
// POST /login/handoff: the code a signed-in phone asked for, for another device of the same person (MOMO-US-609).
export const handoffRequest = z.strictObject({ code: z.string().regex(/^[0-9a-f]{64}$/) });
export const renameRequest = z.strictObject({ name: clientName });
// POST /devices links a xiaozhi device (MOMO-US-621). `receiver` repeats who the page said would hear it, and
// `understood` that it may pick up other people, that they should know, and that it is for adults only.
export const deviceBinding = z.strictObject({
  code: z.string().regex(/^\d{6}$/),
  name: clientName,
  receiver: z.string().min(1).max(64),
  understood: z.literal(true)
});
// PUT /devices/:id. Both switches are off after linking (MOMO-US-624). `receiver` agrees to a new one.
export const deviceSettings = z.strictObject({
  recall: z.boolean().optional(),
  remember: z.boolean().optional(),
  receiver: z.string().min(1).max(64).optional()
});
// Sixteen random bytes that one side of a Bluetooth connection made up for it.
const nonce = z.string().regex(/^[0-9a-f]{32}$/);
// POST /devices/tickets asks for a ticket that a round display hands in to be linked, instead of six digits
// (MOMO-US-627). The same consent as above.
export const displayTicket = deviceBinding.omit({ code: true });
// POST /devices/:id/secret: what the phone and the display made up for this one connection.
export const displayConnection = z.strictObject({ phone: nonce, display: nonce });
// How somebody sounded while speaking, as the service that writes down recordings names it (MOMO-US-021). A guess.
export const voiceMoods = ['neutral', 'happy', 'sad', 'angry', 'fearful', 'disgusted', 'surprised'] as const;
export type VoiceMood = (typeof voiceMoods)[number];
export const messageRequest = z.strictObject({
  client_message_id: uuid,
  // Only for a message that was spoken: what /transcribe said about it. It shapes this one reply and is not stored.
  mood: z
    .enum(voiceMoods)
    .optional()
    .meta({ description: '说话时的情绪，原样带回 /transcribe 给的 mood。只用于这一次回复，不保存' }),
  externalModel: z.string().min(1).max(128).optional(),
  // The page can play music under this number, which it makes up when it is opened (MOMO-US-702).
  player: uuid.optional(),
  opening: uuid
    .optional()
    .meta({ description: '这条消息回答 Momo 主动问的那一句，填 channels 里 inbox 的编号。那一句已经没有了也照常收下' }),
  input: z
    .string()
    .min(1)
    .max(2000)
    // PostgreSQL cannot store a NUL. Refused here, before the input check, or the message would be checked and then lost.
    .refine(text => !!text.trim() && !text.includes('\0'))
});
// POST /players/:id: the buttons of the page's player. `ended` says that the song with this `start` is over.
export const playerAction = z.discriminatedUnion('do', [
  z.strictObject({ do: z.literal('play'), song: z.string().max(80).optional(), all: z.boolean().optional() }),
  z.strictObject({ do: z.enum(['next', 'previous', 'pause', 'resume', 'stop']) }),
  z.strictObject({ do: z.literal('ended'), start: z.number().int().min(0) })
]);
export type PlayerAction = z.output<typeof playerAction>;
export const deletionScope = z.strictObject({
  key: z.enum([...factKeys, ...memoryScopes, 'all']),
  extras: z.array(z.number().int().positive()).max(1000).default([]),
  // One person or one trait. Only with the matching key.
  item: uuid.optional()
});
export const deletionRequest = deletionScope.extend({
  revision: z.string().length(64),
  // Only with `all`, for an account that signs in with Apple: a fresh code, to end what Apple keeps about it too.
  appleCode: z.string().min(1).max(1024).optional()
});
const text = (limit: number) =>
  z
    .string()
    .trim()
    .max(limit)
    .refine(value => !value.includes('\0'));
export const agentInput = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1)
    .max(24)
    .regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .·_-]*$/u),
  description: text(300),
  style: text(120),
  voice: z.union([z.enum(agentVoices), outsideVoice]).optional(),
  // A manually selected companion preference. Conversation-learned values are kept separately by the API.
  favoriteColor: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .regex(/^[\p{L}\p{M}\p{N} .,'’_-]+$/u)
    .nullable()
    .optional(),
  version: z.number().int().nonnegative()
});
// PUT /agent. A voice of another service sends new replies somewhere else. `speechReceiver` is the address the page
// showed for it. Without the right one the voice changes and reading aloud is turned off (MOMO-US-411).
export const agentEdit = agentInput.extend({ speechReceiver: z.string().max(200).optional() });
// POST /voices/sample
export const voiceSample = z.strictObject({ voice: outsideVoice });
// Edits of a confirmed person on the memory page. Each names the revision the user saw.
const label = z
  .string()
  .trim()
  .min(1)
  .max(20)
  .regex(/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} .·'’_-]*$/u);
const profileValue = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} .,'’_-]*$/u);
export const personEdit = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('rename'), revision: z.number().int().nonnegative(), name: label }),
  z.strictObject({ action: z.literal('add_alias'), revision: z.number().int().nonnegative(), alias: label }),
  z.strictObject({ action: z.literal('remove_alias'), revision: z.number().int().nonnegative(), alias: label }),
  z.strictObject({
    action: z.literal('update_profile'),
    revision: z.number().int().nonnegative(),
    profile: z.strictObject({ favoriteColor: profileValue.nullable().optional() })
  }),
  z.strictObject({
    action: z.literal('merge'),
    revision: z.number().int().nonnegative(),
    into: uuid,
    intoRevision: z.number().int().nonnegative()
  })
]);
// POST /notes/:id. The user's own rewording of something they asked to have remembered.
export const noteEdit = z.strictObject({
  revision: z.number().int().nonnegative(),
  text: z.string().trim().min(1).max(500)
});
// A user-created relationship-graph node. It has no chat-turn provenance and is
// kept separate from extracted memory proposals.
export const manualPerson = z.strictObject({ name: label, relation: z.enum(relationTypes) });
export const memoryFeatures = z.strictObject({
  reflection: z.boolean().optional(),
  events: z.boolean().optional(),
  people: z.boolean().optional(),
  traits: z.boolean().optional()
});
// POST /onboarding. The first-run explanation lists the long-term memory switch and the four trial switches. Greetings
// and read-aloud are not part of it. A trial switch needs long-term memory, as on the memory page.
export const onboardingChoice = z.union([
  z.strictObject({ action: z.literal('skip') }),
  z
    .strictObject({
      action: z.literal('choose'),
      memory: z.boolean(),
      reflection: z.boolean(),
      events: z.boolean(),
      people: z.boolean(),
      traits: z.boolean()
    })
    .refine(choice => choice.memory || !(choice.reflection || choice.events || choice.people || choice.traits))
]);
// POST /onboarding/hint names the message the user just sent. The answer says whether to show the one reminder.
export const onboardingHint = z.strictObject({ client_message_id: uuid });
// ── User protection (MOMO-US-013) ─────────────────────────────────────────────────────────────────────────────
// Every number is provisional (暂定) until the owners confirm the rules that apply to the trial scope. They are
// recorded in requirements/plans/2026-12-17-parameters.md and live only here, so a decision changes one file.
export const protection = {
  // Reminder to rest after this much continuous use, and again after every further full interval.
  restIntervalMinutes: 120,
  // Continuous use ends after this long without any activity from the user. The timer starts over on return.
  restGapMinutes: 30,
  // What the receipt promises. No staffed recipient exists yet, so this is a placeholder, not a commitment.
  complaintResponseDays: 7,
  // The same for an appeal by someone whose replies stopped because they said they are under 18 (D-31).
  ageAppealDays: 3,
  // Filings one account may make in a rolling 24 hours, so the form cannot be used to flood the receiver.
  complaintDailyLimit: 5
} as const;

// POST /complaints (MOMO-US-013). A complaint, or an appeal against how something was handled, with one category and
// the user's own words. Nothing else is attached: no message, memory or recording.
export const complaintKinds = ['complaint', 'appeal'] as const;
// `age`: the replies stopped because of what the user said about their age (AC6). Only offered while they are stopped.
export const complaintCategories = ['content', 'identity', 'privacy', 'account', 'age', 'other'] as const;
export const complaintRequest = z.strictObject({
  kind: z.enum(complaintKinds),
  category: z.enum(complaintCategories),
  text: z
    .string()
    .trim()
    .min(1)
    .max(2000)
    .refine(text => !/\0/.test(text))
});
// Which category an appeal against stopped replies takes, by the reason `GET /conversations` gives (MOMO-US-013 AC6,
// 510). Nobody decides about one user when the whole service has paused.
export const stopAppeals = { minor: 'age', suspended: 'account', paused: undefined } as const;
export type StopReason = keyof typeof stopAppeals;
export type ComplaintKind = (typeof complaintKinds)[number];
export type ComplaintCategory = (typeof complaintCategories)[number];
export type ComplaintRequest = z.input<typeof complaintRequest>;
// PUT /replies/:reply/feedback (MOMO-US-012). One category per reply and an optional note. The note is used for
// improvement only when `improve` is true, and only after a deterministic redaction. A note needs a normal reply:
// feedback on a safety notice is an appeal, which takes the one category and nothing else.
export const feedbackCategories = ['wrong_memory', 'inappropriate', 'too_forward', 'wrong_tone'] as const;
export const feedbackNoteLimit = 500;
export const replyFeedbackRequest = z
  .strictObject({
    category: z.enum(feedbackCategories),
    note: z
      .string()
      .trim()
      .min(1)
      .max(feedbackNoteLimit)
      .refine(text => !/\0/.test(text))
      .optional(),
    improve: z.boolean().optional()
  })
  .refine(request => !request.improve || request.note !== undefined);
export type FeedbackCategory = (typeof feedbackCategories)[number];
export type ReplyFeedbackRequest = z.input<typeof replyFeedbackRequest>;
export type OnboardingChoice = z.input<typeof onboardingChoice>;
export type PersonEdit = z.input<typeof personEdit>;
export type ManualPerson = z.input<typeof manualPerson>;
export type MemoryFeatures = z.input<typeof memoryFeatures>;
export type LoginRequest = z.input<typeof loginRequest>;
export type MessageRequest = z.input<typeof messageRequest>;
export type DeletionScope = z.input<typeof deletionScope>;
export type DeletionRequest = z.input<typeof deletionRequest>;
export type AgentInput = z.input<typeof agentInput>;

export type AppClient = z.input<typeof appClient>;
export type DeviceBinding = z.input<typeof deviceBinding>;
export type DeviceSettings = z.input<typeof deviceSettings>;
export type DisplayTicket = z.input<typeof displayTicket>;
export type DisplayConnection = z.input<typeof displayConnection>;

// Outside model services, as the budget ledger names them. `external` is any other compatible endpoint.
export const externalServices = ['openai', 'aliyun', 'minimax', 'external'] as const;
export type ExternalService = (typeof externalServices)[number];

// ── Responses ─────────────────────────────────────────────────────────────────────────────────────────────
// The shapes live in `responses.ts` as schemas, for the published document (MOMO-US-602). Only their types pass here, so
// that the page does not carry them.
type Out<Name extends keyof typeof answers> = z.output<(typeof answers)[Name]>;
export type AppTokens = Out<'appTokens'>;
export type HandoffCode = Out<'handoffCode'>;
export type LoginRecord = Out<'loginRecord'>;
export type DeviceRecord = Out<'deviceRecord'>;
export type Devices = Out<'devices'>;
export type DisplayTicketMade = Out<'displayTicketMade'>;
export type DisplaySecret = Out<'displaySecret'>;
export type AgentProfile = Out<'agentProfile'>;
export type ConversationRecord = Out<'conversationRecord'>;
export type Conversations = Out<'conversations'>;
export type Created = Out<'created'>;
export type TurnAccepted = Out<'turnAccepted'>;
export type PlayerState = Out<'playerState'>;
export type Reply = Out<'reply'>;
export type PendingTurn = Out<'pendingTurn'>;
export type History = Out<'history'>;
// The `before` that reads a conversation from its end. No cursor gets this far.
export const newest = 2147483647;
export type InboxItem = Out<'inboxItem'>;
export type Channels = Out<'channels'>;
export type SpeechTicket = Out<'speechTicket'>;
export type Transcript = Out<'transcript'>;
export type Voice = Out<'voice'>;
export type VoiceGroup = Out<'voiceGroup'>;
export type Voices = Out<'voices'>;
export type MemoryFact = Out<'memoryFact'>;
export type EventProposal = Out<'eventProposal'>;
export type HabitProposal = Out<'habitProposal'>;
export type PersonProfile = Out<'personProfile'>;
export type PersonRecord = Out<'personRecord'>;
export type PersonChange = Out<'personChange'>;
export type TraitRecord = Out<'traitRecord'>;
export type ToldProposal = Out<'toldProposal'>;
export type CorrectionProposal = Out<'correctionProposal'>;
export type MemoryProposal = Out<'memoryProposal'>;
export type AboutMe = Out<'aboutMe'>;
export type MemoryNote = Out<'memoryNote'>;
export type NoteSaved = Out<'noteSaved'>;
export type MemoryStatus = Out<'memoryStatus'>;
export type Decision = Out<'decision'>;
export type OnboardingHintResult = Out<'onboardingHintResult'>;
export type DeletionPlan = Out<'deletionPlan'>;
export type DeletionReceipt = Out<'deletionReceipt'>;
export type DeletionStatus = Out<'deletionStatus'>;
export type ExportTicket = Out<'exportTicket'>;
export type ReplyFeedback = Out<'replyFeedback'>;
export type ComplaintReceipt = Out<'complaintReceipt'>;
export type ComplaintRecord = Out<'complaintRecord'>;
export type NoticeState = Out<'noticeState'>;
export type RecoveryCode = Out<'recoveryCode'>;
export type EmergencyContact = Out<'emergencyContact'>;
export type Kind = Reply['kind'];
export type SpeakerModel = NonNullable<Channels['available']['speaker']>;
export type ProposalKind = MemoryProposal['kind'];
export type AboutItem<P> = Omit<AboutMe['events'][number], 'proposal'> & { proposal: P | null };
// pending: show the explanation. skipped: no explanation was read and no reminder was given yet. done: neither.
export type OnboardingState = Conversations['onboarding'];
export type Agent = Omit<z.infer<typeof agentInput>, 'version'>;

// `external` is the reply model the operator configured with MOMO_REPLY_* (MOMO-US-408). The page only shows it: a
// message that names no model always goes there.
export type ModelOption = {
  provider: 'ollama' | 'openai' | 'external';
  model: string;
  state: 'ready' | 'missing' | 'offline';
  warmup?: true;
};
// GET /model (local chat only). Without a usable model, the OpenAI entry reports `unconfigured`.
export type ModelResponse =
  (ModelOption & { options: ModelOption[] }) | { provider: 'openai'; state: 'unconfigured'; model: null; options: [] };

// MOMO-US-113: what waits for the user's decision, by category. Only `proposed` items count, the same ones the memory
// page lists under "changes to review". `first` is the newest item of the category, where the notice leads to.
export const reviewKinds = ['event', 'habit', 'person', 'trait', 'told', 'correction'] as const;
export type ReviewKind = (typeof reviewKinds)[number];
export type PendingReview = {
  total: number;
  kinds: Record<ReviewKind, { count: number; first: string | null }>;
};
// A plan whose day is over asks for nothing any more.
export const waitsForAnswer = ({ state, expired }: { state: string; expired?: boolean }) =>
  state === 'proposed' && !expired;
export function pendingReview(
  candidates: readonly (Pick<MemoryProposal, 'id' | 'kind' | 'state'> & { expired?: boolean })[]
): PendingReview {
  const kinds = Object.fromEntries(
    reviewKinds.map(kind => [kind, { count: 0, first: null }])
  ) as PendingReview['kinds'];
  let total = 0;
  for (const c of candidates) {
    if (!waitsForAnswer(c)) continue;
    const entry = kinds[c.kind];
    entry.count++;
    entry.first ??= c.id;
    total++;
  }
  return { total, kinds };
}
