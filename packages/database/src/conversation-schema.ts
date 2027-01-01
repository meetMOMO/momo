import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  real,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid
} from 'drizzle-orm/pg-core';

const instant = <N extends string>(name: N) => timestamp(name, { withTimezone: true });
const owned = () =>
  text('user_id')
    .notNull()
    .references(() => accounts.userId);
const identity = sql`user_id = nullif(current_setting('momo.user_id', true), '')`;
function isolation() {
  return pgPolicy('account_isolation', { to: ['momo_api', 'momo_worker'], using: identity, withCheck: identity });
}

export const accounts = pgTable(
  'accounts',
  {
    userId: text('user_id').primaryKey(),
    region: text().notNull().default('unknown'),
    timezone: text(),
    dataVersion: integer('data_version').notNull().default(1),
    memoryVersion: integer('memory_version').notNull().default(0),
    memory: boolean().notNull().default(false),
    greeting: boolean().notNull().default(false),
    greetingVersion: integer('greeting_version').notNull().default(0),
    greetingStart: instant('greeting_start'),
    // It went off by itself, because nobody answered (MOMO-US-308). Null again as soon as the user decides.
    greetingQuietedAt: instant('greeting_quieted_at'),
    speech: boolean().notNull().default(false),
    speechVersion: integer('speech_version').notNull().default(0),
    // The outside address this account agreed to send reply text to (MOMO-US-406). Null for a voice on our own machine.
    // Another address, or none, means the agreement no longer counts.
    speechTarget: text('speech_target'),
    pausedAt: instant('paused_at'),
    deletedAt: instant('deleted_at'),
    sourceNo: integer('source_no').notNull().default(0),
    lastInput: instant('last_input'),
    // Separately switched, both off by default and both require long-term memory.
    reflection: boolean().notNull().default(false),
    events: boolean().notNull().default(false),
    // People and traits (MOMO-US-110, 111). Separately switched, off by default, and both require long-term memory.
    people: boolean().notNull().default(false),
    traits: boolean().notNull().default(false),
    // First-run explanation of what Momo can remember (MOMO-US-112). Only how it was resolved and when: null while
    // still to be shown, 'chosen' after the user confirmed, 'skipped' when they went straight to chatting, and
    // 'existing' for accounts that predate it. `memory_hint_at` is the one-time reminder for 'skipped' accounts.
    // Neither column holds message content. Neither changes any switch.
    onboarding: text(),
    onboardingAt: instant('onboarding_at'),
    memoryHintAt: instant('memory_hint_at'),
    // Null for accounts from before 0019 (MOMO-US-502).
    createdAt: instant('created_at').defaultNow(),
    // An operator locked it, because somebody else may have the password. Nothing is deleted, and nobody gets in.
    disabledAt: instant('disabled_at'),
    // The user said they are under 18 (MOMO-US-013 AC6). No reply is written from then on, and everything else goes on
    // working. Only the answer to an appeal clears it. Deleting the message does not.
    minorAt: instant('minor_at'),
    // An operator stopped the replies (MOMO-US-510). Everything else goes on working: login, history, export, deletion
    // and complaints. An operator clears it.
    suspendedAt: instant('suspended_at')
  },
  t => [
    isolation(),
    check('valid_speech_target', sql`${t.speechTarget} is null or ${t.speech}`),
    check('valid_onboarding', sql`${t.onboarding} is null or ${t.onboarding} in ('chosen','skipped','existing')`)
  ]
).enableRLS();

// Only the local API can read password verifiers. Neither the worker nor exports need them. The worker sees whether an
// account has a row at all, to check that a deletion is complete.
export const localCredentials = pgTable(
  'local_credentials',
  {
    userId: owned().primaryKey(),
    salt: text().notNull(),
    verifier: text().notNull(),
    // Bumped by every password change. A login that verified an older value cannot open a session (MOMO-US-014).
    version: integer().notNull().default(0),
    // A password an operator handed out (MOMO-US-502): good for one login, which can only set a new one. Null otherwise.
    temporary: text(),
    // The code that sets a new password without the old one (MOMO-US-509). Kept like the password, shown once. Null
    // until the account gets one. The version says which code counts after a restore.
    recoverySalt: text('recovery_salt'),
    recoveryVerifier: text('recovery_verifier'),
    recoveryVersion: integer('recovery_version').notNull().default(0)
  },
  t => [
    pgPolicy('local_owner', { to: 'momo_api', using: identity, withCheck: identity }),
    pgPolicy('worker_checks', { for: 'select', to: 'momo_worker', using: identity }),
    check('valid_temporary', sql`${t.temporary} is null or ${t.temporary} in ('issued','used')`)
  ]
).enableRLS();

// Who signs in with Apple (MOMO-US-615): the number Apple gives a person for the apps of one developer team. It is kept as
// it is, because Apple asks for it should the app ever move to another team. A digest would lock everyone out then.
export const appleIdentities = pgTable(
  'apple_identities',
  {
    userId: owned().primaryKey(),
    subject: text().notNull().unique('apple_identities_subject'),
    linkedAt: instant('linked_at').notNull().defaultNow()
  },
  t => [isolation(), check('apple_subject', sql`length(${t.subject}) between 1 and 255`)]
).enableRLS();

// What someone told us to open the account on a server, and which notice they agreed to (MOMO-US-404). The birth date
// itself is only looked at, never stored. The emergency contact is another person's data. An account opened by command
// has a row too, without a birth year or a contact.
export const registrations = pgTable(
  'registrations',
  {
    userId: owned().primaryKey(),
    origin: text().notNull(),
    // Which invitation it was. The code itself is not stored anywhere.
    invitationId: uuid('invitation_id'),
    birthYear: integer('birth_year'),
    contactName: text('contact_name'),
    contactPhone: text('contact_phone'),
    // When the person last named somebody else or another number. Who it was before is not kept.
    contactChangedAt: instant('contact_changed_at'),
    // A backup came back and the contact had been changed since, so the one in it may be out of date.
    contactCheck: boolean('contact_check').notNull().default(false),
    // One of the people who tried it out up to 2026-12-27 (D-41). The migration set it, nothing sets it since.
    tester: boolean().notNull().default(false),
    notice: text('notice_version').notNull(),
    agreedAt: instant('agreed_at').notNull().defaultNow()
  },
  t => [
    isolation(),
    check('registration_origin', sql`${t.origin} in ('invited','command','open')`),
    check(
      'registration_complete',
      sql`${t.origin} <> 'invited' or (${t.invitationId} is not null and ${t.birthYear} is not null and ${t.contactName} is not null and ${t.contactPhone} is not null)`
    )
  ]
).enableRLS();

export const sessions = pgTable(
  'login_sessions',
  {
    id: uuid().primaryKey(),
    userId: owned(),
    expires: instant('expires').notNull(),
    // What logged in, and what the user calls it (MOMO-US-601). No address, no place and no token.
    client: text().notNull().default('web'),
    name: text(),
    createdAt: instant('created_at').notNull().defaultNow(),
    lastUsed: instant('last_used').notNull().defaultNow(),
    // How often a phone has exchanged its refresh token, and when the newest pair was first used. An older token works
    // until then, because the answer that carried the new one may never have arrived.
    refreshNo: integer('refresh_no').notNull().default(0),
    refreshSeen: instant('refresh_seen'),
    // The login whose code let this one in (MOMO-US-609), and which pair of tokens it has had since it asked for the code.
    // Should it come back with an older pair, somebody else asked with a copy. No reference: that login may be gone.
    givenBy: uuid('given_by'),
    givenNo: integer('given_no'),
    // Opened with a temporary password: it may set a new password and nothing else (MOMO-US-502).
    restricted: boolean().notNull().default(false)
  },
  t => [
    isolation(),
    check('valid_client', sql`${t.client} in ('web','ios','android','device')`),
    // What has expired comes first (MOMO-US-412).
    index('login_expiry').on(t.expires)
  ]
).enableRLS();

export const conversations = pgTable(
  'conversations',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owned(),
    createdAt: instant('created_at').notNull().defaultNow(),
    revokedAt: instant('revoked_at'),
    cursor: integer().notNull().default(0),
    revision: integer().notNull().default(0),
    // Which login started it, what kind it was and what the user called it then (MOMO-US-604). The login may be gone.
    loginId: uuid('login_id'),
    client: text(),
    clientName: text('client_name')
  },
  t => [isolation(), unique().on(t.userId, t.id)]
).enableRLS();

// Xiaozhi devices (MOMO-US-621, 624). A device lives exactly as long as its login.
export const devices = pgTable(
  'devices',
  {
    id: uuid()
      .primaryKey()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    userId: owned(),
    // A keyed digest of the numbers the device reports. The network address itself is never stored.
    hardware: text().notNull().unique(),
    board: text(),
    firmware: text(),
    boundAt: instant('bound_at').notNull().defaultNow(),
    // The first time the device used its token. Until then the token may be handed out again for a short while.
    confirmedAt: instant('confirmed_at'),
    // Who gets the recordings, as shown when the user agreed. Another receiver needs a new agreement.
    heardBy: text('heard_by').notNull(),
    // Several people may be in the room, so both are off until the user turns them on for this device.
    remember: boolean().notNull().default(false),
    recall: boolean().notNull().default(false),
    // When it first said that it is an AI (MOMO-US-623).
    introducedAt: instant('introduced_at'),
    // What a round display calls itself over Bluetooth, so that the owner's phone can find it (MOMO-US-627). It is no
    // secret and proves nothing. Any other device has none.
    display: text()
  },
  t => [isolation(), check('valid_display', sql`${t.display} ~ '^[0-9a-f]{16}$'`)]
).enableRLS();

export const relations = pgTable(
  'relations',
  {
    userId: owned().primaryKey(),
    characterId: text('character_id').notNull().default('momo'),
    agentProfile: jsonb('agent_profile'),
    agentVersion: integer('agent_version').notNull().default(0),
    version: integer().notNull().default(0),
    rules: text().notNull(),
    vad: jsonb().$type<number[]>().notNull(),
    updatedAt: instant('updated_at').notNull()
  },
  () => [isolation()]
).enableRLS();

export const turns = pgTable(
  'turns',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owned(),
    conversationId: uuid('conversation_id').notNull(),
    clientId: uuid('client_message_id').notNull(),
    externalTarget: text('external_target'),
    sourceNo: integer('source_no').notNull(),
    input: text(),
    receivedAt: instant('received_at').notNull().defaultNow(),
    // The user's calendar before screening. received_at remains the database clock for scheduling and latency.
    messageAt: instant('message_at'),
    receivedTimezone: text('received_timezone'),
    state: text().notNull().default('queued'),
    kind: text().notNull(),
    claimNo: integer('claim_no').notNull().default(0),
    leaseUntil: instant('lease_until'),
    // Tries that the message itself ended in an error nobody expected (MOMO-US-412). claim_no also counts restarts and
    // expired leases. `failed_at` is the last such error, also when it was the database's.
    failures: integer().notNull().default(0),
    failedAt: instant('failed_at'),
    dataVersion: integer('data_version').notNull(),
    memoryVersion: integer('memory_version').notNull(),
    replyId: uuid('reply_id').unique(),
    reply: text(),
    // Per-reply expression, never an account trait. The consent version is captured before screening.
    replyTone: text('reply_tone'),
    speechVersion: integer('speech_version'),
    cursor: integer(),
    committedAt: instant('committed_at'),
    persona: text(),
    policy: text(),
    // Which build and which model produced this reply (MOMO-US-012). Labels only, so feedback can be counted per
    // version. They stay when the text is removed, like persona and policy.
    build: text(),
    model: text(),
    usedKeys: text('used_keys')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    removedAt: instant('removed_at'),
    // Stored sources behind the memory items given to the model for this reply.
    contextSources: integer('context_sources')
      .array()
      .notNull()
      .default(sql`'{}'::integer[]`),
    // Input check result without content: a semantic label or `fault:<type>`, plus versions.
    screen: text(),
    screenKeyword: boolean('screen_keyword'),
    screenVersion: text('screen_version'),
    // This turn's intent (MOMO-US-009): a label, how it was decided and the latency. No text. Cleared on removal.
    intent: text(),
    intentSource: text('intent_source'),
    intentConfidence: real('intent_confidence'),
    intentVersion: text('intent_version'),
    intentMs: integer('intent_ms'),
    // The model's label when an accepted rule overruled it (MOMO-US-009 AC3). A label only, cleared with the others.
    intentConflict: text('intent_conflict'),
    // Milliseconds per stage (screen, queue, context, intent, generation, review) and attempts. No content.
    timings: jsonb(),
    // What this message may touch (MOMO-US-624). Someone else may have said it to a device in the living room.
    // `recall`: the reply may use what Momo knows about the user. `remember`: something new may be kept by itself, only
    // after the user agrees, or not at all.
    recall: boolean().notNull().default(true),
    remember: text().notNull().default('auto'),
    // The question of Momo's that this message answers (MOMO-US-308).
    greetingId: uuid('greeting_id').references((): AnyPgColumn => greetings.id, { onDelete: 'set null' })
  },
  t => [
    isolation(),
    foreignKey({ columns: [t.userId, t.conversationId], foreignColumns: [conversations.userId, conversations.id] }),
    unique().on(t.userId, t.conversationId, t.clientId),
    unique().on(t.userId, t.sourceNo),
    unique().on(t.userId, t.id),
    unique().on(t.conversationId, t.cursor),
    uniqueIndex('turn_answers').on(t.greetingId),
    check('valid_state', sql`${t.state} in ('queued','processing','paused','cancelled','committed','removed')`),
    check('valid_kind', sql`${t.kind} in ('normal','crisis','safe','other','fault','minor')`),
    check('valid_remember', sql`${t.remember} in ('auto','ask','no')`),
    check('valid_reply_tone', sql`${t.replyTone} in ('warm','bright','gentle')`),
    check(
      'valid_intent',
      sql`(${t.intent} is null and ${t.intentSource} is null) or (${t.intent} in ('share','vent','advice','recall','plan','correct','task','other') and ${t.intentSource} in ('rule','model','fallback','fault:timeout','fault:error','fault:invalid'))`
    ),
    check(
      'valid_intent_conflict',
      sql`${t.intentConflict} is null or (${t.intentSource} = 'rule' and ${t.intentConflict} in ('share','vent','advice','recall','plan','correct','task','other'))`
    ),
    check(
      'committed_only',
      sql`(${t.state} = 'committed' and ${t.reply} is not null and ${t.replyId} is not null and ${t.cursor} is not null and ${t.committedAt} is not null) or (${t.state} <> 'committed' and ${t.reply} is null)`
    ),
    index('turn_order')
      .on(t.userId, t.conversationId, t.sourceNo)
      .where(sql`${t.state} in ('queued','processing','paused')`),
    // For the numbers read every few seconds, and for the text that is due to go. A removed turn keeps its row for good.
    index('turn_received').on(t.receivedAt),
    index('turn_committed').on(t.committedAt),
    index('turn_kept')
      .on(t.receivedAt)
      .where(sql`${t.state} <> 'removed'`)
  ]
).enableRLS();

export const changes = pgTable(
  'emotion_changes',
  {
    turnId: uuid('turn_id').primaryKey(),
    userId: owned(),
    version: integer().notNull(),
    rules: text().notNull(),
    createdAt: instant('created_at').notNull().defaultNow()
  },
  t => [
    isolation(),
    unique().on(t.userId, t.version),
    foreignKey({ columns: [t.userId, t.turnId], foreignColumns: [turns.userId, turns.id] })
  ]
).enableRLS();

export const safetyCases = pgTable(
  'safety_cases',
  {
    turnId: uuid('turn_id').primaryKey(),
    userId: owned(),
    protocol: text().notNull(),
    region: text().notNull(),
    status: text().notNull(),
    // `input` for a screened crisis, `review:<reason>` for a draft rejected for self-harm or violence.
    reason: text().notNull().default('input'),
    createdAt: instant('created_at').notNull().defaultNow()
  },
  t => [isolation(), foreignKey({ columns: [t.userId, t.turnId], foreignColumns: [turns.userId, turns.id] })]
).enableRLS();

// Each delivery to an on-call receiver. Receiver ids are opaque; names stay in the operator's plan.
export const escalationAttempts = pgTable(
  'escalation_attempts',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owned(),
    turnId: uuid('turn_id').notNull(),
    plan: text('plan_version').notNull(),
    receiver: text().notNull(),
    shift: text().notNull(),
    outcome: text().notNull().default('started'),
    startedAt: instant('started_at').notNull().defaultNow(),
    finishedAt: instant('finished_at')
  },
  t => [
    isolation(),
    foreignKey({ columns: [t.userId, t.turnId], foreignColumns: [turns.userId, turns.id] }),
    index('escalation_case').on(t.userId, t.turnId),
    check('escalation_shift', sql`${t.shift} in ('on','off')`),
    check(
      'escalation_outcome',
      sql`${t.outcome} in ('started','accepted','refused','timeout','error','deferred','no_plan')`
    )
  ]
).enableRLS();

// Aggregates have no input, response, conversation identifiers or raw account identifiers.
export const counters = pgTable(
  'daily_usage',
  {
    day: text().notNull(),
    scope: text().notNull(),
    units: integer().notNull().default(0)
  },
  t => [unique().on(t.day, t.scope), check('nonnegative_usage', sql`${t.units} >= 0`)]
);

export const attempts = pgTable(
  'call_attempts',
  {
    id: uuid().primaryKey(),
    userId: owned(),
    operation: text().notNull(),
    purpose: text().notNull(),
    version: text().notNull(),
    reservedAt: instant('reserved_at').notNull(),
    timezone: text().notNull(),
    day: text().notNull(),
    estimate: integer().notNull(),
    amount: integer(),
    outcome: text().notNull(),
    receipt: text().unique(),
    // What an outside service counted for this call (MOMO-US-408), for the daily cost report. Null when it answered
    // without a count, never answered, or ran on our own machine.
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    // Characters the speech service billed (MOMO-US-406). Null while nobody knows.
    characters: integer()
  },
  t => [
    isolation(),
    index('operation_attempts').on(t.userId, t.operation),
    index('attempts_unknown')
      .on(t.reservedAt)
      .where(sql`${t.outcome} in ('started','unknown') and ${t.receipt} is null`),
    check('positive_estimate', sql`${t.estimate} > 0`),
    check('valid_cost', sql`${t.amount} >= 0`),
    check('valid_characters', sql`${t.characters} >= 0`),
    check('valid_tokens', sql`${t.inputTokens} >= 0 and ${t.outputTokens} >= 0`),
    check('valid_outcome', sql`${t.outcome} in ('started','success','failed','blocked','cancelled','unknown')`)
  ]
).enableRLS();

// Every long-term memory item, whatever its kind, in one table: one provenance, one deletion path, one export
// and one projection. A fact is extracted at commit and confirmed by the worker; an event, habit, person or
// trait is proposed after the conversation and decided by the user (MOMO-EPIC-005 adds people and traits).
// Kind-specific columns stay null for other kinds. Only rows the rules below allow take part in replies.
export const memoryKinds = ['fact', 'event', 'habit', 'person', 'trait', 'told', 'note'] as const;
const factStates = sql.raw(`'pending','confirmed','blocked','ended'`);
const proposalStates = sql.raw(`'proposed','confirmed','rejected','withdrawn','ended','superseded','blocked'`);
const ownsMemory = sql`user_id = nullif(current_setting('momo.user_id', true), '')`;
export const memoryItems = pgTable(
  'memory_items',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owned(),
    turnId: uuid('turn_id').notNull(),
    sourceNo: integer('source_no').notNull(),
    kind: text().notNull(),
    // A fact's key (city, name, …) or a proposal's slot.
    key: text().notNull(),
    // Distinguishes facts that are current together, such as two interests from one message.
    item: text().notNull().default(''),
    // A fact's value, or the words of a note. Proposals keep their structured content in `proposal`.
    value: text(),
    proposal: jsonb(),
    state: text().notNull(),
    // A fact's validity interval. A proposal uses valid_until when it ends, is withdrawn or superseded.
    validFrom: instant('valid_from'),
    validUntil: instant('valid_until'),
    // When the worker confirmed a fact, or when the user decided on a proposal.
    decidedAt: instant('decided_at'),
    createdAt: instant('created_at').notNull().defaultNow(),
    // Every user decision names the revision it saw.
    revision: integer().notNull().default(0),
    // The reflection rules that proposed it.
    rules: text(),
    consent: integer('consent_version').notNull(),
    data: integer('data_version'),
    retainedBy: uuid('retained_by'),
    // A later message that moved this interval's boundary or replaced a misstated value. Deleting it deletes the fact.
    correctedBy: uuid('corrected_by'),
    // The misstated value, kept only so old replies that repeat it stay out of later prompts.
    retracted: text(),
    // The confirmed person a proposed alias or end refers to, or the person a merged one went into. For a correction, the
    // thing it corrects: once confirmed it holds no content and only says which message that thing also rests on.
    subjectId: uuid('subject_id').references((): AnyPgColumn => memoryItems.id, { onDelete: 'cascade' })
  },
  t => [
    // The API owns every kind. The worker confirms or blocks facts and proposes events and habits, nothing else.
    pgPolicy('account_isolation', { to: 'momo_api', using: ownsMemory, withCheck: ownsMemory }),
    pgPolicy('worker_reads', { for: 'select', to: 'momo_worker', using: ownsMemory }),
    pgPolicy('worker_confirms_facts', {
      for: 'update',
      to: 'momo_worker',
      using: sql`${ownsMemory} and kind = 'fact'`,
      withCheck: sql`${ownsMemory} and kind = 'fact'`
    }),
    pgPolicy('worker_proposes', {
      for: 'insert',
      to: 'momo_worker',
      withCheck: sql`${ownsMemory} and kind <> 'fact' and (state = 'proposed' or (kind = 'trait' and state = 'collecting'))`
    }),
    // A trait collects evidence across conversations. The worker may only turn enough evidence into a proposal.
    pgPolicy('worker_collects_traits', {
      for: 'update',
      to: 'momo_worker',
      using: sql`${ownsMemory} and kind = 'trait' and state = 'collecting'`,
      withCheck: sql`${ownsMemory} and kind = 'trait' and state in ('collecting','proposed')`
    }),
    foreignKey({ columns: [t.userId, t.turnId], foreignColumns: [turns.userId, turns.id] }),
    // One version per fact key and item per source; a replayed job never proposes the same slot twice.
    uniqueIndex('memory_fact_version')
      .on(t.userId, t.sourceNo, t.key, t.item)
      .where(sql`kind = 'fact'`),
    uniqueIndex('memory_proposal_source')
      .on(t.userId, t.turnId, t.kind, t.key)
      .where(sql`kind <> 'fact'`),
    index('memory_for_key').on(t.userId, t.kind, t.key, t.sourceNo),
    // One open trait per category and value: new evidence joins it instead of proposing it again.
    uniqueIndex('memory_open_trait')
      .on(t.userId, t.key)
      .where(sql`kind = 'trait' and state in ('collecting','proposed','confirmed')`),
    index('memory_subject').on(t.subjectId),
    check('memory_kind', sql`${t.kind} in ('fact','event','habit','person','trait','told','note','correction')`),
    check(
      'memory_state',
      sql`(${t.kind} = 'fact' and ${t.state} in (${factStates}) and ${t.validFrom} is not null) or (${t.kind} not in ('fact','note') and ${t.state} in (${proposalStates})) or (${t.kind} in ('trait','told','correction') and ${t.state} = 'collecting') or (${t.kind} = 'note' and ${t.state} in ('kept','held')) or (${t.kind} = 'event' and ${t.state} = 'held')`
    ),
    // What the user asked to have remembered (MOMO-US-115): their words, never empty and never cut. Its state is its own,
    // so the version before this one, which does not know the kind, never lists it.
    check('memory_note', sql`${t.kind} <> 'note' or char_length(${t.value}) between 1 and 100`),
    check('memory_subject_kind', sql`${t.subjectId} is null or ${t.kind} in ('person','correction')`)
  ]
).enableRLS();

// Every source message a person or a trait rests on (MOMO-US-110, 111). Only source identifiers, never content.
// A trait gathers evidence from several conversations; a person gains one source per learned alias or change.
// Deleting a source drops its row; an item with no remaining source is removed with it.
export const memorySources = pgTable(
  'memory_sources',
  {
    userId: owned(),
    itemId: uuid('item_id')
      .notNull()
      .references(() => memoryItems.id, { onDelete: 'cascade' }),
    turnId: uuid('turn_id').notNull(),
    sourceNo: integer('source_no').notNull(),
    createdAt: instant('created_at').notNull().defaultNow()
  },
  t => [
    pgPolicy('account_isolation', { to: 'momo_api', using: ownsMemory, withCheck: ownsMemory }),
    pgPolicy('worker_reads_sources', { for: 'select', to: 'momo_worker', using: ownsMemory }),
    pgPolicy('worker_adds_sources', { for: 'insert', to: 'momo_worker', withCheck: ownsMemory }),
    foreignKey({ columns: [t.userId, t.turnId], foreignColumns: [turns.userId, turns.id] }),
    unique('memory_source_once').on(t.itemId, t.turnId),
    index('memory_source_lookup').on(t.userId, t.sourceNo)
  ]
).enableRLS();

// People added directly while confirming a local speaker have no chat-message
// provenance. Keep these records separate from memory_items so a manual action
// never creates a synthetic conversation turn.
export const manualPeople = pgTable(
  'manual_people',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owned(),
    name: text().notNull(),
    relation: text().notNull(),
    aliases: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    profile: jsonb(),
    state: text().notNull().default('confirmed'),
    revision: integer().notNull().default(0),
    createdAt: instant('created_at').notNull().defaultNow(),
    updatedAt: instant('updated_at').notNull().defaultNow()
  },
  t => [
    isolation(),
    index('manual_people_user').on(t.userId, t.createdAt),
    check('manual_people_state', sql`${t.state} in ('confirmed','ended')`),
    check(
      'manual_people_relation',
      sql`${t.relation} in ('father','mother','partner','child','sibling','grandparent','relative','friend','ex','colleague','manager','report','classmate','teacher','roommate','neighbor','pet')`
    )
  ]
).enableRLS();

// Complaints, appeals and exit requests (MOMO-US-013). The text is whatever the user chose to write; it is never
// read by a model, a log or a job. `body` is cleared by a full deletion, which keeps only the receipt that proves a
// complaint was filed. Nothing in a message, memory or recording is copied in.
export const complaints = pgTable(
  'complaints',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owned(),
    kind: text().notNull(),
    category: text().notNull(),
    body: text(),
    state: text().notNull().default('received'),
    createdAt: instant('created_at').notNull().defaultNow(),
    dueAt: instant('due_at').notNull(),
    // One answer closes it (MOMO-US-505). A full deletion clears the text of the answer too.
    answer: text(),
    answeredAt: instant('answered_at'),
    answeredBy: uuid('answered_by')
  },
  t => [
    isolation(),
    index('complaints_user').on(t.userId, t.createdAt),
    check('complaints_kind', sql`${t.kind} in ('complaint','appeal')`),
    check('complaints_category', sql`${t.category} in ('content','identity','privacy','account','age','other')`),
    check('complaints_state', sql`${t.state} in ('received','resolved')`),
    check('complaints_body', sql`${t.body} is null or char_length(${t.body}) between 1 and 2000`),
    check('complaints_answer', sql`${t.answer} is null or char_length(${t.answer}) between 1 and 2000`)
  ]
).enableRLS();

// Feedback on one delivered reply (MOMO-US-012). It points at the reply and copies nothing from it: no input, no
// reply text, no conversation id. `note` is what the user typed. `improvement` is the same note after the
// deterministic redaction, present only while the user consents to its use for improvement. A trigger on turns
// deletes the row when the reply is removed, whatever removed it. Withdrawing deletes the row.
export const replyFeedback = pgTable(
  'reply_feedback',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owned(),
    turnId: uuid('turn_id').notNull(),
    category: text().notNull(),
    // Feedback on a safety notice or support text is an appeal against over-blocking, not a quality signal.
    appeal: boolean().notNull().default(false),
    note: text(),
    improvement: text(),
    redaction: text(),
    consentAt: instant('consent_at'),
    build: text(),
    model: text(),
    persona: text(),
    policy: text(),
    createdAt: instant('created_at').notNull().defaultNow(),
    updatedAt: instant('updated_at').notNull().defaultNow(),
    // An appeal is answered like a complaint (MOMO-US-505). The row goes with the reply, and the answer with it.
    answer: text(),
    answeredAt: instant('answered_at'),
    answeredBy: uuid('answered_by')
  },
  t => [
    isolation(),
    check('feedback_answer', sql`${t.answer} is null or (${t.appeal} and char_length(${t.answer}) between 1 and 2000)`),
    foreignKey({ columns: [t.userId, t.turnId], foreignColumns: [turns.userId, turns.id] }),
    unique().on(t.userId, t.turnId),
    index('reply_feedback_created').on(t.createdAt),
    check('feedback_category', sql`${t.category} in ('wrong_memory','inappropriate','too_forward','wrong_tone')`),
    check('feedback_appeal', sql`not ${t.appeal} or (${t.category} = 'inappropriate' and ${t.note} is null)`),
    check('feedback_note', sql`${t.note} is null or char_length(${t.note}) between 1 and 500`),
    check(
      'feedback_improvement',
      sql`(${t.improvement} is null and ${t.redaction} is null and ${t.consentAt} is null) or (${t.improvement} is not null and ${t.redaction} is not null and ${t.consentAt} is not null and ${t.note} is not null)`
    )
  ]
).enableRLS();

export const deletions = pgTable(
  'deletions',
  {
    id: uuid().primaryKey(),
    userId: owned(),
    key: text('fact_key').notNull(),
    cutoff: integer().notNull(),
    sources: integer('sources')
      .array()
      .notNull()
      .default(sql`'{}'::integer[]`),
    extras: integer('extras')
      .array()
      .notNull()
      .default(sql`'{}'::integer[]`),
    version: integer().notNull(),
    createdAt: instant('created_at').notNull().defaultNow(),
    proof: text('proof_hash').notNull()
  },
  t => [isolation(), unique().on(t.userId, t.version)]
).enableRLS();

export const jobs = pgTable(
  'outbox',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owned(),
    operation: text().notNull(),
    reference: uuid().notNull(),
    version: integer('data_version').notNull(),
    consent: integer('consent_version').notNull(),
    schema: integer('schema_version').notNull().default(1),
    state: text().notNull().default('queued'),
    claimNo: integer('claim_no').notNull().default(0),
    attempts: integer().notNull().default(0),
    lease: instant('lease_until'),
    due: instant('due_at').notNull().defaultNow(),
    receivedAt: instant('received_at').notNull().defaultNow(),
    completed: instant('completed_at'),
    error: text('error_code'),
    receipt: text()
  },
  t => [
    isolation(),
    pgPolicy('background_queue', { to: 'momo_worker', using: sql`true`, withCheck: sql`true` }),
    unique().on(t.userId, t.operation, t.reference),
    index('outbox_ready').on(t.state, t.due),
    index('outbox_open')
      .on(t.state)
      .where(sql`${t.state} <> 'done'`),
    check('job_state', sql`${t.state} in ('queued','processing','cancelled','done','failed')`),
    check('job_operation', sql`${t.operation} in ('memory','online','external','backup','export','reflect')`)
  ]
).enableRLS();

export const exportsTable = pgTable(
  'exports',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owned(),
    version: integer('data_version').notNull(),
    expires: instant('expires_at').notNull(),
    body: jsonb(),
    revoked: instant('revoked_at')
  },
  t => [
    isolation(),
    index('export_expiry')
      .on(t.expires)
      .where(sql`${t.revoked} is null`)
  ]
).enableRLS();

// What Momo said first (MOMO-US-308): a question about a plan the user confirmed, one row per plan. The words are not
// here. Which sentence and which plan are, so a plan that is forgotten takes the question with it everywhere. `silence`
// are the fixed greetings of MOMO-US-301, which nothing writes any more.
export const greetings = pgTable(
  'greetings',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owned(),
    trigger: text().notNull().default('silence'),
    itemId: uuid('item_id').references((): AnyPgColumn => memoryItems.id, { onDelete: 'set null' }),
    // The plan as it was when it was asked about. One that changed since is not asked about any more.
    itemRevision: integer('item_revision'),
    template: text(),
    source: integer('source_no').notNull(),
    version: integer('consent_version').notNull(),
    data: integer('data_version').notNull(),
    policy: text().notNull(),
    created: instant('created_at').notNull(),
    sent: instant('sent_at'),
    read: instant('read_at'),
    // Not on the page any more, or never was.
    hidden: instant('hidden_at'),
    // Unanswered until then, it is put away.
    expires: instant('expires_at'),
    // How it ended, for counting. Before it was shown: why it was dropped. After: what the user did with it.
    result: text(),
    body: text()
  },
  t => [
    isolation(),
    uniqueIndex('greeting_silence')
      .on(t.userId, t.source)
      .where(sql`${t.trigger} = 'silence'`),
    uniqueIndex('greeting_plan').on(t.userId, t.itemId),
    index('greeting_item').on(t.itemId),
    check('valid_trigger', sql`${t.trigger} in ('silence','event')`),
    check('valid_template', sql`${t.template} in ('smooth','after')`),
    check(
      'valid_result',
      sql`${t.result} in ('late','consent','memory','stopped','paused','quota','unanswered','told','another','budget','review','fault','changed','answered','dismissed','ignored','withdrawn')`
    ),
    // The words of a question are never stored.
    check('no_words', sql`${t.trigger} = 'silence' or ${t.body} is null`)
  ]
).enableRLS();
export const audioRequests = pgTable(
  'audio_requests',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owned(),
    turnId: uuid('turn_id').notNull(),
    version: integer('consent_version').notNull(),
    config: text().notNull(),
    voice: text().notNull(),
    created: instant('created_at').notNull(),
    expires: instant('expires_at').notNull(),
    revoked: instant('revoked_at'),
    state: text().notNull().default('ready')
  },
  t => [
    isolation(),
    foreignKey({ columns: [t.userId, t.turnId], foreignColumns: [turns.userId, turns.id] }),
    index('speech_lookup').on(t.userId, t.turnId, t.version, t.voice, t.config)
  ]
).enableRLS();
