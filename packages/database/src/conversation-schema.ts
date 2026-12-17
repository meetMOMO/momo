import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  unique,
  uuid
} from 'drizzle-orm/pg-core';

const instant = (name: string) => timestamp(name, { withTimezone: true });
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
    speech: boolean().notNull().default(false),
    speechVersion: integer('speech_version').notNull().default(0),
    pausedAt: instant('paused_at'),
    deletedAt: instant('deleted_at'),
    sourceNo: integer('source_no').notNull().default(0),
    lastInput: instant('last_input'),
    // Separately switched, both off by default and both require long-term memory.
    reflection: boolean().notNull().default(false),
    events: boolean().notNull().default(false)
  },
  () => [isolation()]
).enableRLS();

// Only the local API can read password verifiers. Neither the worker nor exports need them.
export const localCredentials = pgTable(
  'local_credentials',
  {
    userId: owned().primaryKey(),
    salt: text().notNull(),
    verifier: text().notNull()
  },
  () => [pgPolicy('local_owner', { to: 'momo_api', using: identity, withCheck: identity })]
).enableRLS();

export const sessions = pgTable(
  'login_sessions',
  {
    id: uuid().primaryKey(),
    userId: owned(),
    expires: instant('expires').notNull()
  },
  () => [isolation()]
).enableRLS();

export const conversations = pgTable(
  'conversations',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owned(),
    createdAt: instant('created_at').notNull().defaultNow(),
    revokedAt: instant('revoked_at'),
    cursor: integer().notNull().default(0),
    revision: integer().notNull().default(0)
  },
  t => [isolation(), unique().on(t.userId, t.id)]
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
    state: text().notNull().default('queued'),
    kind: text().notNull(),
    claimNo: integer('claim_no').notNull().default(0),
    leaseUntil: instant('lease_until'),
    dataVersion: integer('data_version').notNull(),
    memoryVersion: integer('memory_version').notNull(),
    replyId: uuid('reply_id').unique(),
    reply: text(),
    cursor: integer(),
    committedAt: instant('committed_at'),
    persona: text(),
    policy: text(),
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
    intentMs: integer('intent_ms')
  },
  t => [
    isolation(),
    foreignKey({ columns: [t.userId, t.conversationId], foreignColumns: [conversations.userId, conversations.id] }),
    unique().on(t.userId, t.conversationId, t.clientId),
    unique().on(t.userId, t.sourceNo),
    unique().on(t.userId, t.id),
    unique().on(t.conversationId, t.cursor),
    check('valid_state', sql`${t.state} in ('queued','processing','paused','cancelled','committed','removed')`),
    check('valid_kind', sql`${t.kind} in ('normal','crisis','safe','other','fault')`),
    check(
      'valid_intent',
      sql`(${t.intent} is null and ${t.intentSource} is null) or (${t.intent} in ('share','vent','advice','recall','plan','correct','task','other') and ${t.intentSource} in ('rule','model','fallback','fault:timeout','fault:error','fault:invalid'))`
    ),
    check(
      'committed_only',
      sql`(${t.state} = 'committed' and ${t.reply} is not null and ${t.replyId} is not null and ${t.cursor} is not null and ${t.committedAt} is not null) or (${t.state} <> 'committed' and ${t.reply} is null)`
    ),
    index('turn_order')
      .on(t.userId, t.conversationId, t.sourceNo)
      .where(sql`${t.state} in ('queued','processing','paused')`)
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

// One external companion identity per account and role (for example a Letta agent). The replica only holds
// the authorized projection of the recorded data and consent versions. Any change of either is rebuilt.
export const companionAgents = pgTable(
  'companion_agents',
  {
    userId: owned(),
    role: text().notNull().default('momo'),
    backend: text().notNull(),
    agentId: text('agent_id').notNull(),
    projection: text(),
    data: integer('data_version'),
    consent: integer('consent_version'),
    createdAt: instant('created_at').notNull().defaultNow(),
    revokedAt: instant('revoked_at')
  },
  t => [isolation(), primaryKey({ columns: [t.userId, t.role] })]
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
    receipt: text().unique()
  },
  t => [
    isolation(),
    index('operation_attempts').on(t.userId, t.operation),
    check('positive_estimate', sql`${t.estimate} > 0`),
    check('valid_cost', sql`${t.amount} >= 0`),
    check('valid_outcome', sql`${t.outcome} in ('started','success','failed','cancelled','unknown')`)
  ]
).enableRLS();

export const facts = pgTable(
  'facts',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owned(),
    turnId: uuid('turn_id').notNull(),
    sourceNo: integer('source_no').notNull(),
    key: text('fact_key').notNull(),
    // Distinguishes values that are current together, such as two interests from one message.
    item: text().notNull().default(''),
    value: text(),
    state: text().notNull().default('pending'),
    started: instant('valid_from').notNull(),
    ends: instant('valid_until'),
    retainedBy: uuid('retained_by'),
    // A later message that moved this interval's boundary or replaced a misstated value. Deleting it deletes the fact.
    correctedBy: uuid('corrected_by'),
    // The misstated value, kept only so old replies that repeat it stay out of later prompts.
    retracted: text(),
    confirmedAt: instant('confirmed_at'),
    consent: integer('consent_version').notNull()
  },
  t => [
    isolation(),
    foreignKey({ columns: [t.userId, t.turnId], foreignColumns: [turns.userId, turns.id] }),
    unique('facts_user_id_source_no_fact_key_item_unique').on(t.userId, t.sourceNo, t.key, t.item),
    index('facts_for_key').on(t.userId, t.key, t.sourceNo),
    check('fact_state', sql`${t.state} in ('pending','confirmed','blocked','ended')`)
  ]
).enableRLS();

// Memory changes proposed after a conversation. Only a user-confirmed row takes part in later replies.
export const candidates = pgTable(
  'memory_candidates',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owned(),
    turnId: uuid('turn_id').notNull(),
    sourceNo: integer('source_no').notNull(),
    kind: text().notNull(),
    slot: text().notNull(),
    proposal: jsonb(),
    state: text().notNull().default('proposed'),
    revision: integer().notNull().default(0),
    rules: text().notNull(),
    consent: integer('consent_version').notNull(),
    data: integer('data_version').notNull(),
    createdAt: instant('created_at').notNull(),
    decidedAt: instant('decided_at'),
    validUntil: instant('valid_until')
  },
  t => [
    isolation(),
    foreignKey({ columns: [t.userId, t.turnId], foreignColumns: [turns.userId, turns.id] }),
    // A repeated or replayed job can never propose the same source twice, even after a rejection.
    unique().on(t.userId, t.turnId, t.kind, t.slot),
    check('candidate_kind', sql`${t.kind} in ('event','habit')`),
    check(
      'candidate_state',
      sql`${t.state} in ('proposed','confirmed','rejected','withdrawn','ended','superseded','blocked')`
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
  () => [isolation()]
).enableRLS();

export const greetings = pgTable(
  'greetings',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owned(),
    source: integer('source_no').notNull(),
    version: integer('consent_version').notNull(),
    data: integer('data_version').notNull(),
    policy: text().notNull(),
    created: instant('created_at').notNull(),
    sent: instant('sent_at'),
    read: instant('read_at'),
    hidden: instant('hidden_at'),
    body: text()
  },
  t => [isolation(), unique().on(t.userId, t.source)]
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
