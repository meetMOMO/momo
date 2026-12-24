import { z } from 'zod';

// The HTTP contract of the chat API (/api/chat and /api/local), shared by the API and the web client.
// Request bodies are zod schemas the API parses. Responses are the JSON shapes the API sends; route handlers
// check their values against them with `satisfies`. The web client imports types only, so a field renamed on
// either side fails the build instead of the page. Timestamps are ISO strings, as JSON carries them.

// ── Vocabulary ────────────────────────────────────────────────────────────────────────────────────────────
export const factKeys = ['city', 'housing', 'name', 'preference', 'color', 'job'] as const;
export type FactKey = (typeof factKeys)[number];
// People and traits (MOMO-EPIC-005) are forgotten as a whole kind, or one item at a time.
export const memoryScopes = ['people', 'traits'] as const;
export type MemoryScope = (typeof memoryScopes)[number];
export type DeletionKey = FactKey | MemoryScope | 'all';
export type Kind = 'normal' | 'safe' | 'crisis' | 'other' | 'fault';
// `told` was said to a device in a room where anyone may speak (MOMO-US-624). It becomes facts once confirmed.
export type ProposalKind = 'event' | 'habit' | 'person' | 'trait' | 'told';
export type ToldProposal = { facts: { key: FactKey; value: string }[] };
export type EventProposal = { title: string; date: string; replaces?: string };
export type HabitProposal = { category: 'fewer_questions'; scope: 'everyday_sharing' };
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
// A confirmed person. `aliasSources` and `profileSources` name the message each learned field came from, so
// deleting that message drops the derived field. Manual edits have no source and survive source cleanup.
export type PersonProfile = {
  favoriteColor?: string;
};
export type PersonRecord = {
  name: string | null;
  relation: RelationType;
  aliases: string[];
  aliasSources?: Record<string, number>;
  profile?: PersonProfile;
  profileSources?: Record<string, number>;
};
// A proposed change to a confirmed person: another way the user refers to them, a safe profile field, or the end
// of the relation.
export type PersonChange =
  | { action: 'alias'; alias: string; name: string | null; relation: RelationType }
  | { action: 'profile'; favoriteColor: string; name: string | null; relation: RelationType }
  | { action: 'end'; name: string | null; relation: RelationType };
export type TraitRecord = { category: TraitCategory; value: string; stability: 'recurring' | 'stated_stable' };

// ── Requests ──────────────────────────────────────────────────────────────────────────────────────────────
export const uuid = z.uuid();
export const loginRequest = z.strictObject({ user: z.string().min(1).max(64), password: z.string().min(1).max(128) });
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
export const messageRequest = z.strictObject({
  client_message_id: uuid,
  externalModel: z.string().min(1).max(128).optional(),
  input: z
    .string()
    .min(1)
    .max(2000)
    // PostgreSQL cannot store a NUL. Refused here, before the input check, or the message would be checked and then lost.
    .refine(text => !!text.trim() && !text.includes('\0'))
});
export const deletionScope = z.strictObject({
  key: z.enum([...factKeys, ...memoryScopes, 'all']),
  extras: z.array(z.number().int().positive()).max(1000).default([]),
  // One person or one trait. Only with the matching key.
  item: uuid.optional()
});
export const deletionRequest = deletionScope.extend({ revision: z.string().length(64) });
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
export type OnboardingHintResult = { show: boolean };
// pending: show the explanation. skipped: no explanation was read and no reminder was given yet. done: neither.
export type OnboardingState = 'pending' | 'skipped' | 'done';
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
  // Filings one account may make in a rolling 24 hours, so the form cannot be used to flood the receiver.
  complaintDailyLimit: 5
} as const;

// POST /complaints (MOMO-US-013). A complaint, or an appeal against how something was handled, with one category and
// the user's own words. Nothing else is attached: no message, memory or recording.
export const complaintKinds = ['complaint', 'appeal'] as const;
export const complaintCategories = ['content', 'identity', 'privacy', 'account', 'other'] as const;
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

// ── Responses ─────────────────────────────────────────────────────────────────────────────────────────────
// POST /login and POST /login/refresh for a phone. `access` goes into `Authorization: Bearer`. `refresh` buys the next
// pair once. Both ends are ISO times.
export type AppTokens = {
  user: string;
  access: string;
  accessExpires: string;
  refresh: string;
  refreshExpires: string;
};
// GET /sessions: every login of the account that still works.
export type LoginRecord = {
  id: string;
  client: ClientType;
  name: string | null;
  created_at: string;
  last_used: string;
  current: boolean;
};
// GET /devices. Absent address: this server does not take devices.
export type DeviceRecord = {
  id: string;
  name: string | null;
  board: string | null;
  firmware: string | null;
  bound_at: string;
  last_used: string;
  recall: boolean;
  remember: boolean;
  // Recordings go to someone else than the user agreed to. The device does not listen until they agree again.
  outdated: boolean;
};
export type Devices = {
  // What to enter in the device's own settings page.
  address?: string;
  // Only for invented accounts, while the safety checks are off or the owners have not accepted them (MOMO-US-623).
  trial?: true;
  // Who hears a device: `momo` itself or an outside service.
  receiver?: string;
  // Long-term memory of the account. While it is off, no device may use or keep anything.
  memory?: boolean;
  devices: DeviceRecord[];
};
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

export type Agent = Omit<z.infer<typeof agentInput>, 'version'>;
// GET /conversations (local) and PUT /agent.
export type AgentProfile = Agent & {
  version: number;
  rememberedFavoriteColor?: string;
  rememberedFavoriteColorSource?: number;
};

// GET /conversations
export type Conversations = {
  user: string;
  agent?: AgentProfile;
  onboarding: OnboardingState;
  conversations: { id: string; created_at: string }[];
};
// POST /conversations, POST /exports, POST /speech/:reply
export type Created = { id: string };

// POST /conversations/:id/turns
export type TurnAccepted = { id: string; state: string };
export type Reply = {
  reply_id: string;
  client_message_id: string;
  input: string;
  reply: string;
  kind: Kind;
  // The caller's own feedback on this reply, if any (MOMO-US-012).
  feedback?: ReplyFeedback;
  // MOMO-US-114: the message holds a kind of information that is never kept and long-term memory was on when it
  // was sent. Computed when the history is read, never stored. The page tells the user once per conversation.
  unsaved?: true;
};
export type PendingTurn = { client_message_id: string; state: string; input: string };
// GET /conversations/:id/turns?after=<cursor>
export type History = {
  revision: number;
  cursor: number;
  more: boolean;
  replies: Reply[];
  pending: PendingTurn[];
  dataVersion: number;
};

// GET /channels
export type SpeakerModel = 'campplus' | 'eres2netv2';
export type InboxItem = { id: string; body: string; sent_at: string; read_at: string | null };
export type Channels = {
  user: string;
  available: {
    greeting: boolean;
    speech: boolean;
    input?: boolean;
    localSpeech?: boolean;
    // Reading aloud sends the reply text to this address (MOMO-US-406). Turning it on repeats the address, so nobody
    // agrees to one receiver and gets another.
    speechReceiver?: string;
    // Who that is. Both follow the voice the account picked (MOMO-US-411).
    speechService?: VoiceService;
    // Recordings go to this outside service to be transcribed (D-23). Absent when Momo's own service does it.
    inputReceiver?: ExternalService;
    speaker?: SpeakerModel;
  };
  greeting: boolean;
  speech: boolean;
  paused: boolean;
  timezone: string | null;
  inbox: InboxItem[];
};

// GET /voices (MOMO-US-411)
export type Voice = {
  id: OutsideVoice;
  name: string;
  description?: string;
  // BCP 47, such as zh or pt.
  language: string;
  // Who it sounds like. Absent when the service does not tell.
  speaker?: 'woman' | 'man' | 'child';
};
export type VoiceGroup = {
  service: VoiceService;
  // Where a reply goes once one of these voices reads it.
  receiver: string;
  voices: Voice[];
  // The service did not say what it offers. Asking again tries again.
  unavailable?: true;
};
export type Voices = { selected: OutsideVoice; groups: VoiceGroup[] };

// GET /memory
export type MemoryFact = {
  fact_key: FactKey;
  item: string;
  value: string | null;
  state: string;
  source_no: number;
  turn_id: string;
  valid_from: string;
  valid_until: string | null;
  conversation_id: string;
  overdue: boolean;
  active: boolean;
  uncertain: boolean;
  latest: boolean;
};
// A rejected or revoked proposal keeps no content, so `proposal` may be null for any kind.
// `sources` lists every message an item rests on: a trait collects several, a person gains one per learned alias.
// `subject_id` ties a proposed person change to the confirmed person it changes. `uncertain` marks a trait with
// no new evidence for 180 days: it is no longer used until the user mentions it again.
export type MemoryProposal = {
  id: string;
  state: string;
  revision: number;
  source_no: number;
  conversation_id: string;
  created_at: string;
  decided_at: string | null;
  expired: boolean;
  sources?: number[];
  subject_id?: string | null;
  uncertain?: boolean;
} & (
  | { kind: 'event'; proposal: EventProposal | null }
  | { kind: 'habit'; proposal: HabitProposal | null }
  | { kind: 'person'; proposal: PersonRecord | PersonChange | null }
  | { kind: 'trait'; proposal: TraitRecord | null }
  | { kind: 'told'; proposal: ToldProposal | null; device?: string | null }
);
// MOMO-US-113: what waits for the user's decision, by category. Only `proposed` items count, the same ones the memory
// page lists under "changes to review". `first` is the newest item of the category, where the notice leads to.
export const reviewKinds = ['event', 'habit', 'person', 'trait', 'told'] as const;
export type ReviewKind = (typeof reviewKinds)[number];
export type PendingReview = {
  total: number;
  kinds: Record<ReviewKind, { count: number; first: string | null }>;
};
export function pendingReview(candidates: readonly Pick<MemoryProposal, 'id' | 'kind' | 'state'>[]): PendingReview {
  const kinds = Object.fromEntries(
    reviewKinds.map(kind => [kind, { count: 0, first: null }])
  ) as PendingReview['kinds'];
  let total = 0;
  for (const c of candidates) {
    if (c.state !== 'proposed') continue;
    const entry = kinds[c.kind];
    entry.count++;
    entry.first ??= c.id;
    total++;
  }
  return { total, kinds };
}
// “About me” (MOMO-US-111 AC5): every confirmed item by category with its sources. The export carries the same view.
export type AboutItem<P> = { id: string; state: string; proposal: P | null; sources: number[]; uncertain?: boolean };
export type AboutMe = {
  facts: { key: FactKey; value: string | null; sources: number[] }[];
  events: AboutItem<EventProposal>[];
  habits: AboutItem<HabitProposal>[];
  people: AboutItem<PersonRecord>[];
  traits: AboutItem<TraitRecord>[];
};
export type MemoryStatus = {
  enabled: boolean;
  version: number;
  reflection: boolean;
  events: boolean;
  people: boolean;
  traits: boolean;
  timezone: string | null;
  facts: MemoryFact[];
  candidates: MemoryProposal[];
  about: AboutMe;
};
// PUT /memory/candidates/:id/<action> and POST /people/:id
export type Decision = {
  id: string;
  state: string;
  proposal: EventProposal | HabitProposal | PersonRecord | PersonChange | TraitRecord | ToldProposal | null;
  revision: number;
};

// POST /deletions/preview
export type DeletionPlan = {
  key: DeletionKey;
  // One person or trait, and every memory item the deletion removes by choice (the item and its changes).
  item?: string;
  items: string[];
  cutoff: number;
  revision: string;
  turns: number[];
  extras: number[];
  fragments: { source: number; required: boolean; snippet?: string }[];
  facts: number | null;
  files: number | null;
};
// POST /deletions (201)
export type DeletionReceipt = { id: string; proof: string };
// Outside model services, as the budget ledger names them. `external` is any other compatible endpoint.
export const externalServices = ['openai', 'aliyun', 'minimax', 'external'] as const;
export type ExternalService = (typeof externalServices)[number];
// POST /deletions/:id/status
export type DeletionStatus = {
  disabled: true;
  stages: { operation: 'online' | 'external' | 'backup'; state: string; overdue: boolean }[];
  complete: boolean;
  // Services that were sent this account's chat content before the deletion (MOMO-US-408). What they keep follows
  // their own rules and cannot be erased from here, so `complete` only covers Momo's own copies. Absent when none.
  retained?: ExternalService[];
};
// POST /exports (202)
export type ExportTicket = { id: string; expires: string };
// The state of one reply's feedback. `id` is the number to quote; for an appeal it is the appeal number. `note` is
// what the user typed, returned only to them.
export type ReplyFeedback = {
  id: string;
  category: FeedbackCategory;
  appeal: boolean;
  note: string | null;
  improve: boolean;
};
// POST /complaints answers with the receipt: the number to quote, when an answer is due and for how many days.
export type ComplaintReceipt = { id: string; due_at: string; days: number };
// GET /complaints: the account's own filings, newest first. `text` is null once a full deletion cleared it.
export type ComplaintRecord = {
  id: string;
  kind: ComplaintKind;
  category: ComplaintCategory;
  state: 'received' | 'resolved';
  text: string | null;
  created_at: string;
  due_at: string;
};
