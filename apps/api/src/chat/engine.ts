import {
  applyCorrections,
  asUser,
  became,
  buildContext,
  confirmedHabit,
  confirmedTraits,
  eventContext,
  heardIn,
  peopleContext,
  traitLines,
  proposeTold,
  respell,
  queueFacts,
  finishAttempt,
  applyAmend,
  allSaved,
  anythingAbout,
  changeWaiting,
  keepNotes,
  letGo,
  messageBefore,
  namesNote,
  namesSaved,
  peopleAskedFor,
  scopeExplained,
  notesFor,
  notesInUse,
  oneToForget,
  openingTopic,
  planAmend,
  planTalk,
  planNote,
  recalled,
  recallEntries,
  waitingName,
  withdrawOpenings,
  readyTurnUsers,
  reserve,
  savedFacts,
  syntheticBudget,
  sql,
  staffCanRead,
  retireMisstated,
  staleCorrections,
  withdrawnPlans,
  staleNotes,
  carriedKeys,
  namesItem,
  restsOn,
  toldOf,
  usedItems,
  type UsedItem,
  outdatedTurns,
  spokenLike,
  type Attempt,
  type Budget,
  type Database,
  type AmendPlan,
  type WaitingChange,
  type NotePlan,
  type Respelled,
  type Purpose,
  type Transaction,
  type Outcome,
  type WatchedStep
} from '@meetmomo/momo-database';
import {
  Blocked,
  asksAboutMe,
  asksFor,
  asksForRecord,
  asksForHelpline,
  asksIfHuman,
  asksBesides,
  asksIfRemembered,
  asksToBeRemembered,
  asksOnlyIfRemembered,
  asksToStop,
  asksWhatBecame,
  asksWhatIsSaved,
  cannotRemind,
  classify,
  companionFavoriteColorAnswer,
  companionColorIsRelevant,
  describe,
  emotion,
  everydaySharing,
  firstAnswer,
  type FaultDetail,
  factTitle,
  faultNotice,
  feelingIn,
  forgetRequest,
  haltNotice,
  fewerQuestionsNow,
  habitRequest,
  hearsOut,
  helpLine,
  helplineAnswer,
  inDistress,
  invitesQuestion,
  leaveReply,
  localReply,
  maybeAboutProduct,
  mentionsKeeping,
  messages,
  minorNotice,
  nowLine,
  gapMarks,
  mentions,
  noteInList,
  noteLine,
  openingLine,
  alsoWaits,
  amendReply,
  changeQuestion,
  saysMoreThanIt,
  mentionsCorrecting,
  mentionsForgetting,
  noteReply,
  noteWhere,
  notToKeep,
  savedLine,
  saysNote,
  otherSupport,
  overlaps,
  productQuestion,
  questionText,
  replyLanguage,
  respelledLine,
  recalledPerReply,
  reminding,
  reviewVerdict,
  riskReasons,
  roomReplies,
  roomReply,
  ruleIntent,
  ruleOverride,
  screen,
  soundsFinal,
  support,
  truthfully,
  unsavedSensitive,
  usesProfile,
  wantsQuiet,
  unscreened,
  version,
  withCheckedLine,
  withoutNoteClaims,
  type FactKey,
  type Happened,
  type IntentDecision,
  type Kind,
  type Named,
  type Screening,
  type ScreenFault,
  type SupportLine,
  type Vad
} from '@meetmomo/momo-core';
import {
  Indeterminate,
  modelLabel,
  personalTiming,
  receiverTiming,
  pickMemories,
  recognizeIntent,
  Refused,
  syntheticProvider,
  Unsent,
  type ExternalSpeech,
  type IntentClassifier,
  type MemoryPicker,
  type Provider,
  type Report,
  type Usage
} from '@meetmomo/momo-llm';
import {
  authorized,
  claim,
  Denied,
  haltedBy,
  lockAccount,
  Stale,
  validClaim,
  type LockMode,
  type Session,
  type Turn,
  type Relation
} from './store.js';
import { forgetReply, productChoices, productReply, type ProductSetup } from '@meetmomo/momo-wording';
import { assignment } from '@meetmomo/momo-admission';
import type { VoiceMood } from '@meetmomo/momo-contract';
import type { Oncall } from './escalation.js';
import { defaultAgent, localPersona, type AgentRow } from './agent.js';
import { defaultCompanionFavoriteColor } from '@meetmomo/momo-core';
import type { Prompt, StoredAgent } from '@meetmomo/momo-core';
import { engineOf } from './places.js';
import { noteCall, noteUnusable } from './steps.js';
import { watchClaim } from './watchdog.js';
import { errorCode, logger } from '@meetmomo/momo-probe/log';

export { syntheticBudget } from '@meetmomo/momo-database';
export interface Engine {
  db: Database;
  admit: (user: string) => boolean;
  synthesize?: import('./speech.js').Synthesize;
  localSpeech?: import('./local-voice.js').SpeechModel;
  // Reading aloud through outside services (MOMO-US-406, 411). Never together with localSpeech. The first one reads
  // until the account picks a voice.
  externalSpeech?: readonly [ExternalSpeech, ...ExternalSpeech[]];
  // Where voice samples are kept (MOMO-US-411). Without it they last until the next start.
  sampleFolder?: string;
  speakerModel?: import('@meetmomo/momo-contract').SpeakerModel;
  speakerEmbedding?: import('./local-voice.js').SpeakerEmbedding;
  commitListeners: Map<string, Set<() => void>>;
  // How a spoken message sounded, by turn, until it is answered (MOMO-US-021). Never written down: after a restart the
  // reply goes by the words alone.
  moods: Map<string, VoiceMood>;
  transcribe?: import('./local-voice.js').Transcribe;
  // Recordings go to an outside service instead (D-23). Never together with transcribe.
  externalTranscription?: import('@meetmomo/momo-llm').ExternalTranscription;
  channels: { greeting: boolean; speech: boolean };
  // Writes the replies.
  provider: Provider;
  // Checks input and reviews drafts, when that runs on another model than the replies (MOMO-US-408).
  safety?: Provider;
  // Neither the input nor the draft is checked by a model (D-22). For debugging with invented accounts.
  unchecked?: boolean;
  openai?: Provider;
  preferOpenai?: boolean;
  standby?: URL;
  // Named receivers from the safety lead's plan. Without it, the provider's receiver is used.
  oncall?: Oncall;
  clock: () => Date;
  // Names the deployed build on every reply it delivers, so feedback can be counted per build (MOMO-US-012).
  build?: string;
  budget: Budget;
  leaseMs: number;
  timeoutMs: number;
  speechTimeoutMs?: number;
  // A separate input-check budget. It counts toward visible text latency.
  screenTimeoutMs: number;
  // Same-conversation history sent to a model: at most this many pairs and characters, whichever is reached first.
  historyTurns: number;
  historyChars: number;
  // Optional local intent model (MOMO-US-009). Without it, only the accepted rules label a turn.
  intent?: IntentClassifier;
  // Extra wait allowed for the intent model before generation. A timeout falls back to `other`.
  intentTimeoutMs: number;
  // Optional self-hosted model that finds a confirmed thing said in other words (MOMO-US-118). Without it, or when it is
  // late, only shared words find one.
  recall?: MemoryPicker;
  recallTimeoutMs: number;
  // How often an in-flight provider call rechecks its claim. Each check is one short read-only transaction.
  recheckMs: number;
  // Show an allowlisted safety-check cause in the developer-only local chat.
  developerDiagnostics?: boolean;
  // Serves real accounts (MOMO-US-401). What a user reads never names a model, a setting or this machine.
  hosted?: boolean;
  // The server's one support region, and its crisis line once someone has checked it. Replaces the account's region.
  support?: { region: string; line?: SupportLine };
  // What differs for the region of an account (MOMO-US-414). Nothing when the settings file decides everything.
  places?: { of: (user: string) => Promise<Partial<Engine> | undefined> };
  // Nobody may write replies for this region now.
  closed?: boolean;
  // In use in this region, but the key does not open or the address is not allowed any more: the step and the service
  // (MOMO-US-412). One that somebody stopped is not in here.
  unusable?: readonly (readonly [WatchedStep, string])[];
  // Who accepted messages may still be answered by, after the region changed to somebody else (MOMO-US-512).
  receivers?: ReadonlyMap<string, Provider>;
  // What Momo can do besides talking (MOMO-US-701), and the music that one of these abilities plays.
  skills?: import('../skills/desk.js').SkillDesk;
  music?: import('../skills/music.js').MusicRoom;
  beforeDispatch?: (purpose: Purpose) => Promise<void>;
}
// How far back a reply can look in its own conversation (MOMO-US-016). The model on a developer's machine has a context
// of 8192 tokens. The one a server writes replies with holds more, so a long chat keeps its beginning.
export const localReach = { historyTurns: 8, historyChars: 4000 };
export const serverReach = { historyTurns: 20, historyChars: 12000 };
// The rules and the small models read only the latest messages, however far back the reply can look. An old low mood or
// an old request must not decide what an ordinary message means now.
const recentTurns = 8;
export function createEngine(db: Database, provider: Provider, admit: Engine['admit']): Engine {
  const timing = provider.timing ?? (provider.localModel || provider.external ? personalTiming : receiverTiming);
  return {
    db,
    admit,
    provider,
    commitListeners: new Map(),
    moods: new Map(),
    channels: { greeting: false, speech: false },
    clock: () => new Date(),
    budget: syntheticBudget,
    ...timing,
    ...localReach,
    intentTimeoutMs: 300,
    recallTimeoutMs: 1000,
    recheckMs: 250
  };
}
// A message that is never answered must not leave its mood behind.
const moodMs = 10 * 60_000;
export function keepMood({ moods }: Engine, turn: string, mood: VoiceMood) {
  moods.set(turn, mood);
  setTimeout(() => moods.delete(turn), moodMs).unref();
}
// Each step goes to its own receiver, and the ledger, recovery and wording follow the receiver of that step.
export const safetyOf = (engine: Engine) => engine.safety ?? engine.provider;
// Re-evaluate server-owned scope at each boundary. An old session or a valid lease is not a grant.
export function requireAdmission(engine: Engine, user: string) {
  if (engine.admit(user) !== true) throw new Denied(401);
}
class Changed extends Error {}
// No answers are written now, or they were stopped while this one was (MOMO-US-510). Holds the notice that goes out
// instead.
class Halted extends Error {}
class BudgetLimit extends Error {}
class Unknown extends Error {}
// A service did not do its step. How often that happens is counted for each of them (`noteCall`).
class Failed extends Error {}

async function checked<T>(engine: Engine, turn: Turn, fn: (tx: Transaction) => Promise<T>, mode: LockMode = 'update') {
  return asUser(engine.db, turn.user_id, async tx => {
    await validClaim(tx, turn, mode);
    requireAdmission(engine, turn.user_id);
    return fn(tx);
  });
}

async function invoke<T>(
  engine: Engine,
  turn: Turn,
  purpose: Purpose,
  receiver: Provider,
  action: (id: string, signal: AbortSignal, report: Report) => Promise<T>,
  route = 'primary'
) {
  await engine.beforeDispatch?.(purpose);
  const local = receiver.localModel;
  const external = receiver.external;
  const label = modelLabel(receiver) ?? version.model;
  const operation = `${turn.id}/${purpose}`;
  const service = external ? (external.service ?? 'openai') : local && 'own';
  const note = (outcome: Outcome) => {
    if (service && (purpose === 'generation' || purpose === 'review'))
      noteCall(engine, purpose, service, outcome, signal);
  };
  const attempt = await checked(engine, turn, async tx => {
    // A crash after dispatch (including after a successful response) must not bill twice.
    if (
      external &&
      turn.claim_no > 1 &&
      (
        await tx.execute(sql`select 1 from call_attempts
      where user_id=${turn.user_id} and operation=${operation} limit 1`)
      ).rowCount
    )
      throw new Unknown();
    // A reclaimed local lease cannot incur an external charge. Retire only its abandoned local attempt.
    if (local && turn.claim_no > 1)
      await tx.execute(sql`update call_attempts set outcome='cancelled',amount=estimate
      where user_id=${turn.user_id} and operation=${operation} and version=${`${label}/${route}`} and outcome='started'`);
    return reserve(tx, turn.user_id, operation, purpose, `${label}/${route}`, 1, engine.budget, engine.clock());
  });
  if (attempt === 'exhausted') throw new BudgetLimit();
  if (attempt === 'unresolved') throw new Unknown();
  const timeout = AbortSignal.timeout(engine.timeoutMs);
  // Read-only: it must not queue behind (or block) the account's other readers.
  const watchdog = watchClaim(() => checked(engine, turn, async () => true, 'share'), timeout, engine.recheckMs, {
    turn: turn.id,
    purpose
  });
  const signal = AbortSignal.any([watchdog.revoked, timeout]);
  let output: T;
  let started = false;
  let usage: Usage | undefined;
  try {
    // Complete any metadata-only check before revalidating consent for the actual payload.
    await receiver.preflight?.(signal);
    signal.throwIfAborted();
    // Opening a request and authorizing it share the same account lock. Never hold it while awaiting a provider.
    const { result } = await checked(engine, turn, async () => {
      started = true;
      const result = Promise.race([
        action(attempt.id, signal, counted => (usage = counted)),
        new Promise<never>((_, reject) => {
          if (signal.aborted) reject(signal.reason);
          else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        })
      ]).then(
        value => ({ value }),
        (error: unknown) => ({ error })
      );
      return { result };
    });
    const reply = await result;
    if ('error' in reply) throw reply.error;
    output = reply.value;
  } catch (error) {
    const unknown = !local && (signal.aborted || error instanceof Indeterminate);
    const outcome =
      !started || error instanceof Unsent || (local && watchdog.revoked.aborted)
        ? 'cancelled'
        : unknown
          ? 'unknown'
          : error instanceof Blocked
            ? 'blocked'
            : 'failed';
    await finishAttempt(engine.db, attempt, outcome, usage);
    if (watchdog.revoked.aborted) throw new Stale();
    // A withdrawn permission is not a failed call.
    if (error instanceof Stale || error instanceof Denied) throw error;
    logger.warn('model_call_failed', { step: purpose, model: label, outcome, reason: failure(error, signal.aborted) });
    if (error instanceof Refused || error instanceof Blocked) throw error;
    note(outcome);
    if (unknown && purpose === 'generation') throw new Unknown();
    throw new Failed('provider failed', { cause: error });
  } finally {
    watchdog.stop();
  }
  await finishAttempt(engine.db, attempt, 'success', usage);
  note('success');
  return output;
}

// Why a call did not finish, as a code for the log. Never the message, which can quote what was sent.
function failure(error: unknown, aborted: boolean) {
  if (error instanceof Blocked) return 'blocked';
  if (error instanceof Unsent) return 'unreachable';
  if (aborted) return 'timeout';
  return error instanceof Indeterminate ? 'indeterminate' : 'error';
}

// Screen before registration. Model receivers record a ledger entry, so a retry or a paid check is never silent.
export async function screenInput(
  engine: Engine,
  s: Session,
  provider: Provider,
  conversationId: string,
  clientId: string,
  input: string
): Promise<Screening> {
  if (engine.unchecked) return unscreened(input);
  const tracked = modelLabel(provider);
  // The user only sees that the check did not finish. The operator needs to know which model and why.
  const report = (reason: string) => logger.warn('screen_fault', { model: tracked, reason });
  let attempt: Attempt | undefined;
  let usage: Usage | undefined;
  if (tracked) {
    const operation = `screen/${conversationId}/${clientId}`;
    const checker = `${tracked}/screen`;
    const reserved = await authorized(engine.db, s, async (tx, a) => {
      // A restart during a check leaves its attempt open, and the same message could never be sent again. Past the time
      // a check may take, nobody is waiting for it. One by an outside service stays open, because it may be charged. The
      // page keeps the number of a refused message for 20 s, which has to be longer than this (apps/web/src/chat.tsx).
      if (!provider.external) {
        const abandoned = new Date(engine.clock().getTime() - engine.screenTimeoutMs - 5000);
        await tx.execute(sql`update call_attempts set outcome='cancelled',amount=estimate
          where user_id=${a.user_id} and operation=${operation} and version=${checker} and outcome='started' and receipt is null
            and reserved_at<${abandoned}`);
      }
      return reserve(tx, a.user_id, operation, 'screen', checker, 1, engine.budget, engine.clock());
    });
    // A concurrent duplicate must not register a fault before the first check finishes.
    if (reserved === 'unresolved') throw new Denied(409);
    if (reserved === 'exhausted') {
      report('budget');
      return describe('budget', classify(input) === 'crisis');
    }
    attempt = reserved;
  }
  let failed: unknown;
  let started = false;
  const check = async (text: string, signal: AbortSignal) => {
    try {
      // The same look at the model every other step takes first: our own must not be an alias that forwards elsewhere.
      await provider.preflight?.(signal);
      signal.throwIfAborted();
      started = true;
      return await provider.screen(text, signal, counted => (usage = counted));
    } catch (error) {
      failed = error;
      throw error;
    }
  };
  const result = await screen(input, check, engine.screenTimeoutMs);
  const { fault } = result;
  if (fault) report(fault === 'error' ? failure(failed, false) : fault);
  if (attempt) {
    const interrupted = fault === 'timeout' || (fault === 'error' && failed instanceof Indeterminate);
    const outcome = !fault || fault === 'indeterminate' ? 'success' : fault === 'blocked' ? 'blocked' : 'failed';
    await finishAttempt(
      engine.db,
      attempt,
      !started || failed instanceof Unsent
        ? 'cancelled'
        : interrupted
          ? provider.external
            ? 'unknown'
            : 'cancelled'
          : outcome,
      usage
    );
  }
  return result;
}

async function routed<T>(
  engine: Engine,
  t: Turn,
  purpose: 'generation' | 'review',
  operation: (provider: Provider, id: string, signal: AbortSignal, report: Report) => Promise<T>
) {
  const receiver = purpose === 'review' ? safetyOf(engine) : engine.provider;
  for (const route of receiver.external ? ['primary'] : ['primary', 'retry', 'standby']) {
    if (route === 'standby' && (!engine.standby || receiver.localModel)) break;
    const provider = route === 'standby' ? syntheticProvider(engine.standby!) : receiver;
    try {
      return await invoke(engine, t, purpose, provider, (...call) => operation(provider, ...call), route);
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
    }
  }
  throw new Refused();
}

// Milliseconds per stage of one turn, summed over version-conflict retries. Durations only, never content.
type Stage = 'queue' | 'context' | 'recall' | 'intent' | 'generation' | 'review';
type Timings = Partial<Record<Stage | 'attempts', number>>;
function stopwatch(t: Turn) {
  // The database and this process may disagree slightly on the time. A negative wait is recorded as 0.
  const timings: Timings = { queue: Math.max(0, Math.round(Date.now() - new Date(t.received_at).getTime())) };
  return {
    timings,
    async time<T>(stage: Stage, work: () => Promise<T>) {
      const started = performance.now();
      try {
        return await work();
      } finally {
        timings[stage] = (timings[stage] ?? 0) + Math.round(performance.now() - started);
      }
    }
  };
}
type Stopwatch = ReturnType<typeof stopwatch>;

type Candidate = {
  memory?: Awaited<ReturnType<typeof buildContext>> & { carriers?: number[] };
  kind: Kind;
  text: string;
  update?: {
    version: number;
    agentVersion: number;
    persona: string;
    vad: Vad;
    at: Date;
    tone: string;
    companionFavoriteColor?: string;
    companionFavoriteColorSource?: number;
    // When the memory behind this reply was read, by the database clock.
    readAt: string;
  };
  // A review rejected for self-harm or violence becomes a crisis case before this is stored.
  escalation?: { reason: string; region: string };
  // Queue post-conversation reflection for this committed ordinary turn.
  reflect?: boolean;
  // What the user asked to have remembered (MOMO-US-115).
  note?: NotePlan;
  // A saved thing the user says is wrong (MOMO-US-119).
  amend?: AmendPlan;
  // A plan that waits for the user and was moved or called off in passing (MOMO-US-106).
  waiting?: WaitingChange;
  // The name of somebody who still waits to be confirmed, put right by this message (MOMO-US-110).
  respelled?: Respelled;
  // It changed neither, and what the message before it said may only be read while this reply is written.
  lookAgain?: { events: boolean; people: boolean; timezone: string | null };
  // This turn's intent. Stored without text and cleared when the turn is removed.
  intent?: IntentDecision;
};

const faults: readonly string[] = ['timeout', 'error', 'indeterminate', 'budget', 'blocked'] satisfies ScreenFault[];
function screenFault({ screen: result }: Turn) {
  const fault = result?.startsWith('fault:') ? result.slice('fault:'.length) : '';
  return faults.includes(fault) ? (fault as ScreenFault) : undefined;
}
function developerFaultDetail(engine: Engine, turn: Turn): FaultDetail | undefined {
  const fault = screenFault(turn);
  if (!engine.developerDiagnostics || turn.kind !== 'fault' || !fault) return;
  const timings = turn.timings;
  const elapsedMs =
    typeof timings === 'object' && timings !== null && 'screen' in timings && typeof timings.screen === 'number'
      ? timings.screen
      : undefined;
  return {
    fault,
    timeoutMs: engine.screenTimeoutMs,
    ...(elapsedMs === undefined ? {} : { elapsedMs })
  };
}

// Only send complete, still-authorized pairs. Carry their fact dependencies forward so that
// deletion also removes a follow-up which paraphrases a removed fact without repeating it.
async function localHistory(
  tx: Transaction,
  t: Turn,
  context: Awaited<ReturnType<typeof buildContext>>,
  account: { memory: boolean; events: boolean },
  { historyTurns, historyChars, skills }: Pick<Engine, 'historyTurns' | 'historyChars' | 'skills'>
) {
  const { said, keys, outdated, retracted, wrongUntil, lastCityCorrection, sources } = context;
  // When the message before that one was sent, also if it is not given to the model.
  const sentBefore = (no: ReturnType<typeof sql>) => sql`(select p.received_at from turns p where p.user_id=${t.user_id}
      and p.conversation_id=${t.conversation_id} and p.source_no<${no} order by p.source_no desc limit 1)`;
  const recent = await tx.execute<{
    input: string;
    reply: string;
    received_at: string;
    used_keys: string[];
    source_no: number;
    context_sources: number[];
    cursor: number;
    latest: number;
    before: string | null;
    last: string;
    own: boolean;
    follows: number | null;
  }>(sql`
    select input,reply,received_at,used_keys,source_no,context_sources,cursor,${spokenLike},
      ${sentBefore(sql`turns.source_no`)} as before,${sentBefore(sql`${t.source_no}`)} as last,
      (select cursor from conversations where id=${t.conversation_id} and user_id=${t.user_id}) as latest
    from turns where user_id=${t.user_id} and conversation_id=${t.conversation_id}
      and state='committed' and kind='normal' and removed_at is null and source_no<${t.source_no}
      and external_target is not distinct from ${t.external_target}
      and memory_version=${t.memory_version} and data_version=${t.data_version}
      order by source_no desc limit ${historyTurns}`);
  const stale = new Set([
    ...(await staleNotes(tx, t.conversation_id)),
    ...(await staleCorrections(tx, t.conversation_id))
  ]);
  const old = outdatedTurns(
    recent.rows,
    outdated,
    { input: said, source_no: t.source_no },
    new Date(t.message_at ?? t.received_at)
  );
  const told = await toldOf(tx, recent.rows);
  const used = [...recent.rows.flatMap(row => row.used_keys), ...[...told.values()].flatMap(({ tells }) => tells)];
  const inUse = account.memory ? await usedItems(tx, account, used) : new Map<string, UsedItem>();
  const items = new Map<string, UsedItem | undefined>();
  const sourced = new Map<string, UsedItem | undefined>();
  const carriers: number[] = [];
  const oldest = recent.rows.at(-1)?.received_at;
  const withdrawn = oldest ? await withdrawnPlans(tx, oldest) : [];
  const history = [];
  const times = [];
  const before = [];
  const inputs = [];
  const controlInputs = [];
  const received = new Date(t.received_at).getTime();
  // Older pairs go first. The system rules, persona, current request and selected facts are never trimmed.
  let remaining = historyChars;
  // Keep recent user controls local when their content-dependent pairs are excluded from model history.
  let controlExpected = recent.rows[0]?.latest;
  for (const row of recent.rows.slice(0, recentTurns)) {
    if (row.cursor !== controlExpected) break;
    controlInputs.push({ input: row.input, ageMs: received - new Date(row.received_at).getTime() });
    controlExpected--;
  }
  // Language and intent only use the contiguous tail of pairs eligible for model history.
  let expected = recent.rows[0]?.latest;
  const previous = recent.rows[0];
  const colorTopic = previous && previous.cursor === expected ? questionText(previous.input) : undefined;
  const companionQuestion = companionColorIsRelevant(questionText(t.input), colorTopic);
  // Read role preferences afresh. A user's previous answer, a friend's color or a cleared
  // role preference must not be used to pick a color or attach the wrong deletion keys.
  if (companionQuestion)
    return {
      pairs: [],
      times: [],
      before: [],
      items,
      sourced,
      carriers,
      inputs: [],
      controlInputs: controlInputs.reverse(),
      companionQuestion,
      colorTopic
    };
  for (const row of recent.rows) {
    const { input, reply, received_at, used_keys, source_no, context_sources, cursor } = row;
    // Events, people and traits are reread from their confirmed rows each turn. An old reply never carries one forward that
    // was changed since, or withdrawn, and does not name one that has ended. Words that never said anything of it stay, and
    // so does the message that gave it its new day.
    // While the two talk about a plan Momo asked about, what was said about that one stays (MOMO-US-308).
    const { outdated: wrong = false, right, tells = [] } = told.get(source_no) ?? {};
    const holds = (key: string) => {
      const [item, mark] = [inUse.get(key), restsOn(used_keys, key)];
      if (mark === 'none' || (account.memory && right?.has(key))) return true;
      // A plan that is over took place. Who somebody was to the user is over with the relation itself.
      const over = item?.over && (key.startsWith('person:') || namesItem(item, { input, reply }));
      return !!item && mark === item.seen && !over;
    };
    if (
      wrong ||
      old.has(source_no) ||
      used_keys.some(
        key =>
          /^(?:event|person|trait|companion-color):[^@]+$/.test(key) &&
          !holds(key) &&
          !(key.startsWith('event:') && keys.includes(key as FactKey))
      )
    )
      continue;
    // What the user asked to have remembered is reread too, and carried along only while this message is about it. The
    // words from before a rewording never are (MOMO-US-115).
    if (stale.has(source_no) || used_keys.some(key => key.startsWith('note:') && !keys.includes(key as FactKey)))
      continue;
    // The fact stores only its last wrong value. Earlier city pairs can repeat a prior mistake or stale date.
    if (source_no <= lastCityCorrection && used_keys.includes('city')) continue;
    if (retracted.some(value => mentions(`${input}\n${reply}`, value))) continue;
    // What was said about a plan until the user withdrew it would carry it along. The words that find a plan in use tell
    // what that was. Brought up again later, it is a new matter (MOMO-US-016).
    if (
      withdrawn.some(
        ({ title, until }) =>
          new Date(received_at) <= new Date(until) && (overlaps(title, input) || overlaps(title, reply))
      )
    )
      continue;
    // “放首歌” and its written answer are no example of how to talk (MOMO-US-701).
    if (await skills?.about(input, t.user_id)) continue;
    if (wrongUntil.some(w => source_no <= w.source && mentions(`${input}\n${reply}`, w.value))) continue;
    remaining -= input.length + reply.length;
    if (remaining < 0) break;
    history.push({ input, reply });
    times.push(new Date(received_at).getTime());
    before.push(new Date(row.before ?? received_at).getTime());
    if (cursor === expected && inputs.length < recentTurns) {
      inputs.push({ input, ageMs: received - new Date(received_at).getTime() });
      expected--;
    }
    for (const key of used_keys)
      if (!/^(?:event|person|trait):/.test(key)) {
        if (!keys.includes(key as FactKey) && !key.startsWith('noted:')) keys.push(key as FactKey);
      } else if (!key.includes('@') && restsOn(used_keys, key) !== 'none') items.set(key, inUse.get(key));
    for (const key of tells) if (inUse.has(key)) sourced.set(key, inUse.get(key));
    if (tells.length || used_keys.some(key => items.has(key))) carriers.push(source_no);
    // Erasing a correction also erases indirect replies based on the corrected fact.
    if (lastCityCorrection && used_keys.includes('city'))
      for (const source of context_sources) if (!sources.includes(source)) sources.push(source);
  }
  return {
    pairs: history.reverse(),
    // When each of them was sent, and this message. And when the message before each was sent.
    times: [...times.reverse(), received],
    before: [...before.reverse(), new Date(recent.rows[0]?.last ?? received).getTime()],
    // The plans, people and traits those pairs rest on, and which pairs. This reply rests on them too. `sourced`: the ones
    // that were only learned from a message among them.
    items,
    sourced,
    carriers,
    inputs: inputs.reverse(),
    controlInputs: controlInputs.reverse(),
    companionQuestion,
    colorTopic
  };
}
// The model that answered, as the budget ledger names it, or the synthetic stand-in's label.
const replyModel = (engine: Engine) => modelLabel(engine.provider) ?? version.model;
// What is true of this installation, for the answers that say where things go.
function productSetup(engine: Engine, staff: boolean): ProductSetup {
  const services = [engine.provider, safetyOf(engine)].flatMap(({ external }) =>
    external ? [external.service ?? ('openai' as const)] : []
  );
  const hearing = engine.externalTranscription?.service ?? (engine.transcribe ? ('own' as const) : undefined);
  const speech = !engine.channels.speech
    ? []
    : (engine.externalSpeech?.map(({ service }) => service) ?? (engine.localSpeech ? (['own'] as const) : []));
  return { hosted: !!engine.hosted, staff, replies: [...new Set(services)], ...(hearing ? { hearing } : {}), speech };
}
// What to say when a call did not finish. Only a developer is told which service to look at.
function failureNotice(engine: Engine, receiver: Provider) {
  if (engine.hosted) return 'unavailable';
  if (receiver.localModel) return 'offline';
  return (receiver.external?.service ?? 'openai') === 'openai' ? 'externalOffline' : 'unavailable';
}
// What to say when no answers are written now.
async function haltText(engine: Engine, tx: Transaction, t: Turn) {
  const [account] = (
    await tx.execute<{ region: string; suspended_at: string | null }>(
      sql`select region,suspended_at from accounts where user_id=${t.user_id}`
    )
  ).rows;
  const halt = await haltedBy(tx, account!);
  const region = engine.support?.region ?? account!.region;
  return halt && haltNotice(halt, region, replyLanguage(t.input), engine.support?.line);
}
// Whether help was shown in this conversation within a day, so that a goodbye repeats where to find it.
async function wasTroubled(tx: Transaction, t: Turn) {
  return !!(
    await tx.execute(sql`select 1 from turns where conversation_id=${t.conversation_id} and source_no<${t.source_no}
      and kind='crisis' and removed_at is null and received_at>clock_timestamp()-interval '1 day' limit 1`)
  ).rowCount;
}
// Whether a review was asked before this try, and may have answered. Nobody knows what it said any more.
const reviewLost = (engine: Engine, t: Turn) =>
  checked(
    engine,
    t,
    async tx =>
      !!(
        await tx.execute(sql`select 1 from call_attempts where user_id=${t.user_id}
          and operation=${`${t.id}/review`} and outcome in ('started','success') limit 1`)
      ).rowCount,
    'share'
  );
async function prepare(engine: Engine, t: Turn, watch: Stopwatch): Promise<Candidate> {
  const current = replyLanguage(t.input);
  const checkedAs = await firstAnswer('checked', {
    crisis: () => t.kind === 'crisis',
    other: () => t.kind === 'other',
    fault: () => t.kind === 'fault',
    minor: () => t.kind === 'minor',
    refused: () => t.kind === 'safe'
  });
  if (checkedAs?.id === 'refused') return { kind: 'safe', text: messages[current].safe };
  if (checkedAs?.id === 'crisis') {
    const region = await checked(engine, t, async tx => {
      const [row] = (await tx.execute<{ region: string }>(sql`select region from safety_cases where turn_id=${t.id}`))
        .rows;
      return row!.region;
    });
    return { kind: 'crisis', text: support(region, current, engine.support?.line) };
  }
  if (checkedAs) {
    const region = await checked(engine, t, async tx => {
      const [row] = (await tx.execute<{ region: string }>(sql`select region from accounts where user_id=${t.user_id}`))
        .rows;
      return engine.support?.region ?? row?.region ?? 'unknown';
    });
    if (checkedAs.id === 'minor') {
      const stop = t.remember !== 'auto' ? 'room' : engine.hosted ? 'account' : 'local';
      return { kind: 'minor', text: minorNotice(stop, region, current, engine.support?.line) };
    }
    return {
      kind: checkedAs.id,
      text:
        checkedAs.id === 'other'
          ? otherSupport(region, current, engine.support?.line)
          : faultNotice(region, current, developerFaultDetail(engine, t), engine.support?.line, screenFault(t))
    };
  }
  // The message was looked at like any other, so whoever needs help has got it above.
  const changed = t.external_target !== (engine.provider.external?.target ?? null);
  const unable = async (tx: Transaction) => {
    const row = await firstAnswer('service', {
      halted: () => haltText(engine, tx, t),
      closed: () => engine.closed,
      changed: () => changed
    });
    if (row?.id === 'halted') throw new Halted(row.found);
    return row;
  };
  if (engine.closed || changed) {
    const row = await checked(engine, t, unable);
    if (row?.id === 'closed') noteUnusable(engine);
    return { kind: 'safe', text: messages[current][engine.hosted ? 'unavailable' : 'changed'] };
  }
  const personal = engine.provider.localModel || engine.provider.external;
  const at = engine.clock();
  const {
    relation,
    memory,
    factCount,
    eventAnswer,
    free,
    history,
    language: selectedLanguage,
    region,
    zone,
    habit,
    traits,
    reflect,
    memoryOn,
    storedAgent,
    asked,
    saved,
    leaving,
    room,
    note,
    amend,
    off,
    talk,
    respelled,
    lookAgain,
    forgetting,
    troubled,
    unwanted,
    explained,
    nothingKept,
    happened,
    aboutNotes: namedNotes,
    aboutPlans,
    choices
  } = await watch.time('context', () =>
    checked(engine, t, async tx => {
      await unable(tx);
      const [row] = (
        await tx.execute<Relation & AgentRow & { read_at: string }>(
          sql`select version,vad,updated_at,agent_profile,agent_version,clock_timestamp() as read_at from relations where user_id=${t.user_id}`
        )
      ).rows;
      if (!row) throw new Stale();
      const [settings] = (
        await tx.execute<{
          user_id: string;
          memory: boolean;
          memory_version: number;
          data_version: number;
          region: string;
          reflection: boolean;
          events: boolean;
          people: boolean;
          traits: boolean;
          timezone: string | null;
        }>(
          sql`select user_id,memory,memory_version,data_version,region,reflection,events,people,traits,timezone from accounts where user_id=${t.user_id}`
        )
      ).rows;
      const languageTail = await tx.execute<{ input: string }>(sql`
      select input from turns where conversation_id=${t.conversation_id} and state='committed'
        and external_target is not distinct from ${t.external_target}
        and removed_at is null and source_no<${t.source_no} and memory_version=${t.memory_version} and data_version=${t.data_version}
        order by source_no desc limit 8`);
      const language = replyLanguage(t.input, languageTail.rows.reverse());
      // MOMO-US-114: “忘掉我的名字”. Nothing is deleted from the chat, and the user hears that whatever a model says.
      const before = languageTail.rows.map(({ input }) => input);
      // MOMO-US-115: “这个你别记” about what was just said. Nothing of it is kept, also nothing that waits from the message
      // before, and only what else it says can ask to have something deleted. What is in use already stays until the user
      // deletes it, and they hear that.
      const unwanted = personal && t.remember === 'auto' ? notToKeep(t.input) : undefined;
      const earlier = unwanted?.before ? await messageBefore(tx, t) : undefined;
      const words = unwanted ? unwanted.rest : t.input;
      const stored = { events: !!settings?.events, people: !!settings?.people, timezone: t.received_timezone };
      // “我的名字你不用记了” is about what is in use, and not about the message before it. It stays until the user deletes it.
      const whole = unwanted && forgetRequest(questionText(t.input), before);
      const inUse =
        unwanted?.old && (await namesNote(tx, stored, at, unwanted.old))
          ? 'said'
          : whole && whole !== 'done' && (await namesSaved(tx, t, stored, at))
            ? whole
            : undefined;
      const asksToForget = personal
        ? (forgetRequest(questionText(words), before) ?? inUse ?? (earlier?.kept ? 'said' : undefined))
        : undefined;
      const leaving = asksToStop(t.input) ? { troubled: await wasTroubled(tx, t) } : undefined;
      // What a device in a shared room may not say is never read (MOMO-US-624).
      const memoryOn = !!settings?.memory && t.recall;
      // MOMO-US-119: “说错了，是下周日” about something that is saved. Asked about first, and changed once the user agrees.
      // MOMO-US-106: “周一那顿改周二了”. One that waits is changed with the reply, and a confirmed one is asked about.
      const listens = personal && memoryOn && !unwanted && t.remember === 'auto';
      const talk = listens ? await planTalk(tx, t, stored, at, language) : undefined;
      // MOMO-US-115: “帮我记住…” from the user's own page or phone. What a device in a room hears has its own rules. “家长会改到
      // 周六了 记一下” changes the note that is there already.
      const asking = personal && t.remember === 'auto' && !talk?.note ? await planNote(tx, t, memoryOn, at) : undefined;
      // A confirmed plan that is called off: the reply answers what happened, and the question goes behind it. Asked for outright,
      // “爬山那条删掉吧”, the question is the whole answer.
      const dropped = !asking && listens && !asksToForget ? talk?.off : undefined;
      const planned =
        !asking && listens && !dropped ? (talk?.amend ?? talk?.off ?? (await planAmend(tx, t, stored, at))) : undefined;
      // “不是周三，是周四，把原来那条删掉” is a correction, and the wrong day goes with it. An answer that changes nothing is none.
      const right = planned && !(asksToForget && ['kept', 'gone'].includes(planned.outcome.kind)) ? planned : undefined;
      // “说错了 是晓云不是晓芸 我打字从来不看屏幕”: the rest is answered, and the question goes behind it in the same way.
      // So is “唉 取消 人家都忙成那样了”, after the question whether to cancel.
      const more = !!right && !asksToForget && saysMoreThanIt(t.input);
      const aside = !more
        ? undefined
        : right.outcome.kind === 'ask'
          ? { ...right, question: changeQuestion(language, right.outcome.change) }
          : right.outcome.kind === 'dropped'
            ? { ...right, question: amendReply(language, right.outcome) }
            : undefined;
      const off = dropped ?? aside;
      const amend = aside ? undefined : right;
      // The answer that says where to delete it is a written one, and so is the one about an alarm. Somebody who may be in
      // danger gets a reply to that instead, and a device in a shared room has its own words.
      const reminds = asking?.outcome.kind === 'remind';
      const troubled =
        !!personal &&
        (asksToForget || reminds || mentionsForgetting(words, before)) &&
        (inDistress(t.input) || soundsFinal(t.input) || (await wasTroubled(tx, t)));
      const own = t.remember === 'auto' && !asking && !amend && !off && !troubled;
      const one =
        own && memoryOn && (asksToForget === 'kept' || asksToForget === 'done')
          ? await oneToForget(tx, t, stored, at, language)
          : undefined;
      // “名字删掉了吗” is asked about what is still there. Otherwise it may well be gone, and the reply may say so. “爬山那条删掉吧，
      // 周六不去了” does take away the plan that waits.
      const request = (asksToForget === 'done' || talk?.waiting) && !one ? undefined : asksToForget;
      const forgetting = request && { written: own && request !== 'said', still: request === 'done', ...one };
      // “以后别老问我问题” is a habit with its own switch and its own confirmation.
      const note =
        (asking?.outcome.kind === 'manner' && settings?.reflection && habitRequest(t.input)) || (reminds && troubled)
          ? undefined
          : asking;
      const memory = await buildContext(tx, t, memoryOn, at, t.received_timezone, {
        language,
        question: questionText(t.input),
        ...(note?.facts ? { stated: note.facts } : {})
      });
      if (unwanted || off)
        Object.assign(memory, { proposals: [], likely: [], stated: [], corrections: [], misstated: [] });
      let factCount = memory.context.length;
      // Confirmed events are added only for a relevant update, with their ids as deletion dependencies.
      const account = { memory: memoryOn, events: !!settings?.events, timezone: t.received_timezone };
      const saidAt = t.message_at ? new Date(t.message_at) : at;
      const inRoom = t.remember !== 'auto';
      const events = await eventContext(tx, { ...account, room: inRoom }, questionText(t.input), saidAt, language);
      // MOMO-US-308: Momo asked about a plan first, and this message or one just before it was the answer.
      const topic = memoryOn && personal && settings?.events ? await openingTopic(tx, t) : undefined;
      if (topic) {
        memory.keys.push(`event:${topic.item}` as FactKey);
        memory.sources.push(topic.source_no);
      }
      // Confirmed people the message names, with a name and relation only (MOMO-US-110).
      const people = await peopleContext(
        tx,
        { memory: memoryOn },
        questionText(t.input),
        language,
        recalledPerReply - events.used.length
      );
      // What they asked to have remembered and that names one of the days they ask about (MOMO-US-106).
      const noted = memoryOn && personal && !note ? events.notes : [];
      const places = recalledPerReply - events.used.length - people.used.length - noted.length;
      // Asked for the plans of certain days, all of them are named already. Another day's would only confuse.
      const choosing = events.days ? { ...account, events: false } : account;
      const notes =
        memoryOn && personal && !note
          ? await notesFor(tx, questionText(t.input), places, saidAt, account.timezone)
          : [];
      for (const found of [...noted, ...notes.filter(one => !noted.some(({ id }) => id === one.id))]) {
        // The plan in it changes with this message, so its own words hold no longer.
        const changed = talk?.notes?.includes(found.id) && ([talk.waiting?.to ? 'waits' : 'off'] as const);
        memory.context.push(noteLine(language, { ...found, ...(changed ? { now: changed } : {}) }, account.timezone));
        memory.keys.push(`note:${found.id}` as FactKey);
        memory.sources.push(found.source);
      }
      if (talk?.line) memory.context.push(talk.line);
      memory.sources.push(...(talk?.sources ?? []));
      const history = personal ? await localHistory(tx, t, memory, account, engine) : undefined;
      if (topic) memory.context.push(openingLine(topic, language, topic.first));
      // The same plan is named once.
      if (events.used.length !== 1 || events.used[0] !== topic?.item) memory.context.push(...events.lines);
      for (const id of events.used) if (id !== topic?.item) memory.keys.push(`event:${id}` as FactKey);
      memory.sources.push(...events.sources);
      memory.context.push(...people.lines);
      for (const key of people.used) memory.keys.push(key as FactKey);
      memory.sources.push(...people.sources);
      // What was said about a plan Momo asked about has its own rules (MOMO-US-308), so no revision goes with that one.
      const named = memory.keys.filter(key => key !== `event:${topic?.item}`);
      if (memoryOn)
        for (const { seen } of (await usedItems(tx, account, named)).values()) memory.keys.push(seen as FactKey);
      // MOMO-US-114: “你记住了吗” names no topic, so nothing above was selected for it. The answer reads the saved values
      // back, and they become this reply's sources: forgetting one also removes the reply.
      const question = questionText(t.input);
      const everything = asksWhatIsSaved(question);
      const asked = memoryOn && !!personal && (everything || asksIfRemembered(t.input));
      const all = asked && everything ? await allSaved(tx, t, account, at, language) : undefined;
      if (all) {
        // All of it, and not only what some word of the question brought up.
        memory.context.splice(0, memory.context.length, ...(all.facts.length ? [savedLine(language, all.facts)] : []));
        factCount = 0;
        memory.keys.push(...(all.keys as FactKey[]));
        memory.sources.push(...all.sources);
      }
      // “我跟你说过我猫叫啥没” names nobody.
      if (asked && !all) {
        const keys = (await peopleAskedFor(tx, account, question)).filter(key => !memory.keys.includes(key as FactKey));
        const found = await recalled(tx, account, keys, saidAt, language, recalledPerReply);
        memory.context.push(...found.lines);
        memory.keys.push(...(found.used as FactKey[]));
        memory.sources.push(...found.sources);
      }
      const onlyAsked = asksOnlyIfRemembered(question);
      const saved = asked && !all && !memory.context.length ? await savedFacts(tx, t, at, 'conversation') : [];
      if (onlyAsked)
        for (const fact of saved) {
          if (!memory.keys.includes(fact.fact_key)) memory.keys.push(fact.fact_key);
          memory.sources.push(fact.source_no);
        }
      // Reading the notes back is the same, so they are this reply's sources too.
      const savedNotes =
        asked && !all && onlyAsked && !memory.context.length ? await notesInUse(tx, t.conversation_id) : [];
      for (const { id, source } of savedNotes) {
        memory.keys.push(`note:${id}` as FactKey);
        memory.sources.push(source);
      }
      const respelled = own && !unwanted && personal && memoryOn ? await waitingName(tx, t) : undefined;
      if (respelled) memory.context.push(respelledLine(language, respelled.now));
      // What becomes of this message, so that the reply says what is true about it (MOMO-US-114). The worker puts up plans,
      // people and tastes later, by rules that are asked here already.
      const heard =
        settings && listens && !off && (!note || note.outcome.kind === 'kept')
          ? await heardIn(
              tx,
              t,
              { ...settings, timezone: t.message_at ? t.received_timezone : null },
              saidAt,
              !!talk?.waiting
            )
          : undefined;
      const inPassing = t.remember === 'ask' ? memory.stated : t.remember === 'auto' ? memory.likely : [];
      const taken = t.remember === 'auto' ? [...memory.corrections, ...memory.misstated] : [];
      // MOMO-US-119: it corrects something that was never kept.
      // The same for what it asks to have moved or called off.
      const wanted = listens && !talk?.unclear ? asksFor(t.input) : undefined;
      const corrects =
        !!personal &&
        (mentionsCorrecting(t.input, before.slice(-recentTurns)) || wanted === 'move' || wanted === 'cancel');
      const about = corrects && (await anythingAbout(tx, t.user_id, [t.input, ...before.slice(-1)]));
      const nothingKept = corrects && !about;
      // “你记了没”, “那条加上了吗” is answered with what became of it, and that is not what becomes of this message.
      const wonders = listens && !note && !off && !talk?.waiting && (asksWhatBecame(question) || onlyAsked);
      const { to, title } = talk?.waiting ?? {};
      const waiting: Named[] = [
        ...(heard?.waiting ?? []),
        ...(to && title ? [{ title, date: to }] : []),
        ...(respelled ? [{ title: respelled.now }] : []),
        ...inPassing.flatMap(({ key, value }) => (value ? [{ title: factTitle(language, { key, value }) }] : []))
      ];
      const keeping: Named[] = wonders
        ? memory.proposals.flatMap(({ key, value }) => (value ? [{ title: factTitle(language, { key, value }) }] : []))
        : [];
      const over: Named[] = [];
      if (wonders && settings && !waiting.length && !keeping.length) {
        const was = await became(
          tx,
          t,
          { ...settings, timezone: t.message_at ? t.received_timezone : null },
          saidAt,
          language
        );
        keeping.push(...was.keeping);
        waiting.push(...was.waiting);
        over.push(...was.off);
        memory.keys.push(...(was.keys as FactKey[]).filter(key => !memory.keys.includes(key)));
        memory.sources.push(...was.sources);
      }
      // “不怎么喜欢米白了 还是墨绿好”: the old one is out of use, and the new one only waits.
      const onlyOver =
        waiting.length > 0 && memory.proposals.length > 0 && !memory.proposals.some(({ value }) => value);
      const happened: Happened = {
        kept:
          keeping.length > 0 ||
          note?.outcome.kind === 'kept' ||
          (t.remember === 'auto' && memory.proposals.length > 0 && !onlyOver) ||
          !!heard?.known,
        waits: waiting.length > 0 || !!talk?.waiting?.to || !!respelled,
        changed: !!talk?.waiting || !!respelled || taken.length > 0,
        gone:
          (!!talk?.waiting && !talk.waiting.to) ||
          taken.length > 0 ||
          onlyOver ||
          (asksToForget === 'done' && !request) ||
          over.length > 0,
        ...(corrects && about !== true ? { fresh: true } : {}),
        ...(heard?.plan || talk?.waiting?.to ? {} : { noPlan: true }),
        ...(heard?.plans.length ? { plans: heard.plans } : {}),
        ...(waiting.length ? { waiting } : {}),
        ...(wonders ? { asked: true } : {}),
        ...(keeping.length ? { keeping } : {}),
        ...(over.length ? { off: over } : {})
      };
      // What can be kept is said once to an account (MOMO-US-114).
      const explained = asked && (await scopeExplained(tx, t.user_id));
      const storedAgent: StoredAgent = { ...defaultAgent, ...row.agent_profile };
      return {
        relation: row,
        memory,
        factCount,
        eventAnswer: events.answer,
        free: events.free && memoryOn ? memory.context.filter(line => !events.lines.includes(line)) : undefined,
        history,
        language,
        region: engine.support?.region ?? settings?.region ?? 'unknown',
        // With long-term memory off no time zone is kept with the message. The one from the login is only read here.
        zone: t.received_timezone ?? settings?.timezone,
        habit: await confirmedHabit(tx, { memory: memoryOn }),
        // Confirmed traits are only read here, and only when this turn could use them: its intent decides
        // (MOMO-US-111). Without an intent model only the rules can ask for a plan or advice.
        traits:
          engine.intent || usesProfile(ruleIntent(t.input) ?? 'other', t.input)
            ? await confirmedTraits(tx, { memory: memoryOn })
            : [],
        reflect:
          !!settings?.memory &&
          // What a device heard may come from anyone, so it becomes one item that says so, and nothing else.
          t.remember === 'auto' &&
          !unwanted &&
          !off &&
          (!!settings.reflection || !!settings.events || !!settings.people || !!settings.traits),
        leaving,
        // What a device in a room cannot delete is done on the phone or the page.
        room:
          t.remember === 'auto'
            ? undefined
            : request === 'kept' && !troubled
              ? ('manage' as const)
              : roomReply(t.input, t, !!settings?.memory),
        memoryOn,
        storedAgent,
        asked,
        saved: [
          ...(all?.facts ?? []),
          ...saved.map(fact => ({ key: fact.fact_key, value: fact.value! })),
          ...savedNotes.map(note => ({ key: 'note' as const, value: noteInList(language, note, account.timezone) }))
        ],
        note,
        amend,
        off,
        talk,
        respelled,
        lookAgain: listens && own && !talk && !respelled ? stored : undefined,
        forgetting,
        troubled,
        unwanted,
        explained,
        nothingKept,
        happened,
        aboutNotes: notes.length + noted.length > 0,
        aboutPlans: events.days || (events.used.length > 0 && asksAboutMe(questionText(t.input))),
        // What a model of our own may choose from, when there is one to ask and a place left (MOMO-US-118). A listed thing
        // the rules have already found is dropped from its answer below.
        choices:
          engine.recall && personal && !note && places > notes.length && !everything
            ? {
                entries: await recallEntries(tx, choosing, questionText(t.input), saidAt, language),
                places: places - notes.length,
                account: choosing,
                saidAt
              }
            : undefined
      };
    })
  );
  const { vad, tone } = emotion(t.input, relation.vad, at.getTime() - new Date(relation.updated_at).getTime());
  const language = history ? replyLanguage(t.input, history.inputs) : selectedLanguage;
  const persona = personal ? localPersona(relation.agent_version) : version.persona;
  const update = {
    version: relation.version,
    agentVersion: relation.agent_version,
    readAt: relation.read_at,
    persona,
    vad,
    at,
    tone
  };
  const help = helpLine(region, language, engine.support?.line);
  // MOMO-US-017: a question about Momo itself gets the written answer, and nothing is sent to a model. Whether somebody
  // reads along and what is remembered about the user have their own answers.
  const question = questionText(t.input);
  const earlier = history?.inputs.map(({ input }) => input);
  // MOMO-US-115: whether it was kept is a fact, so the answer is written, not generated. A refusal keeps nothing of the
  // message anywhere else either. Neither does a reply that only names what is kept already, but it goes with that.
  // What is kept in their own words does not wait as well. `noted`: the whole answer when nothing else is asked, and what
  // stands when the model cannot answer the rest.
  const kept = note?.outcome.kind === 'kept';
  const retold = note?.outcome.kind === 'kept' && !note.outcome.less ? note.outcome : undefined;
  // The day in it is a plan as well, and that one waits.
  const plans = kept ? (happened.waiting ?? []).filter(({ date }) => date) : [];
  const planWaits = plans.length ? alsoWaits(language, plans) : '';
  const noted: Candidate | undefined = note && {
    ...(kept
      ? { memory: { ...memory, context: [], keys: [], sources: [], userName: null, likely: [] }, note }
      : note.rests
        ? {
            memory: {
              ...memory,
              context: [],
              userName: null,
              keys: note.rests.keys as FactKey[],
              sources: note.rests.sources,
              proposals: [],
              likely: [],
              stated: [],
              corrections: [],
              misstated: []
            }
          }
        : {}),
    ...(talk?.waiting ? { waiting: talk.waiting } : {}),
    kind: 'normal',
    // “帮我记住周五取快递，到时候提醒我”: it is kept, and nothing will remind them.
    text: [noteReply(language, note.outcome), planWaits, reminding(t.input) === 'also' ? cannotRemind[language] : '']
      .filter(Boolean)
      .join(language === 'en' ? ' ' : ''),
    update,
    reflect: kept && reflect
  };
  const amended = (plan: AmendPlan): Candidate => ({
    memory: {
      ...memory,
      context: [],
      keys: plan.keys as FactKey[],
      sources: plan.sources,
      userName: null,
      proposals: [],
      likely: [],
      stated: [],
      corrections: [],
      misstated: []
    },
    amend: plan,
    ...(talk?.waiting ? { waiting: talk.waiting } : {}),
    kind: 'normal',
    text: amendReply(language, plan.outcome),
    update
  });
  // What stands when the model has nothing to say, or cannot answer.
  const fixed = noted ?? (off && amended(off));
  let setup: ProductSetup | undefined;
  let product: ReturnType<typeof productQuestion>;
  const answer = await firstAnswer('content', {
    leaving: () => leaving,
    done: () => engine.skills?.answer(t.id, t.input, t.user_id, current),
    room: () => room,
    amend: () => amend ?? (asksForHelpline(t.input) || productQuestion(question, earlier) ? off : undefined),
    // “鞋柜宽 80 记一下 你觉得买白的好看不”: the question gets an answer too. What was kept may be said in the model's own words, and the
    // written answer stands in when those are not right.
    note: () => !retold && !asksBesides(t.input) && note,
    helpline: () => asksForHelpline(t.input),
    forget: async () => {
      if (!personal || asksIfHuman(question, earlier) || asksWhatIsSaved(question) || asksOnlyIfRemembered(question))
        return;
      setup = productSetup(engine, !!engine.hosted && (await staffCanRead(engine.db)));
      // “刚才那个你别记啊” does not ask how to turn the memory off.
      // “我不想让你记了，在哪关” does.
      const asks = productQuestion(question, earlier);
      const off = asks?.topic === 'memory_off' && /哪|怎么|咋|如何/.test(unwanted?.rest ?? '');
      product = unwanted && !off ? productQuestion(questionText(unwanted.rest), earlier) : asks;
      // To delete everything, a chat or the account is asked for in other words and has its own steps.
      return forgetting?.written &&
        (!product || ['forget_one', 'memory_off', 'kept', 'unknown'].includes(product.topic))
        ? forgetting
        : undefined;
    },
    product: () => product,
    chat: () => true
  });
  // Nothing of the message is kept with any of these.
  if (answer?.id === 'leaving')
    return {
      kind: 'normal',
      text: leaveReply(language, answer.found.troubled ? { region, line: engine.support?.line } : undefined),
      update
    };
  if (answer?.id === 'done') return { kind: 'normal', text: answer.found, update };
  if (answer?.id === 'room') return { kind: 'normal', text: roomReplies[language][answer.found], update };
  if (answer?.id === 'helpline') return { kind: 'normal', text: helplineAnswer(language, help), update };
  if (answer?.id === 'amend') return amended(answer.found);
  // “帮我记一下…，你怎么删东西”: what was kept is answered, and how Momo works can be asked again.
  if (noted && (answer?.id === 'note' || product)) return noted;
  if (answer?.id === 'forget' || answer?.id === 'product') {
    const forgets = answer.id === 'forget' ? answer.found : undefined;
    return {
      // What the same message says about the user is still remembered. The answer itself rests on none of it, unless it
      // names what is stored.
      memory: {
        ...memory,
        context: [],
        keys: (forgets?.keys ?? []) as FactKey[],
        sources: forgets?.sources ?? [],
        userName: null
      },
      kind: 'normal',
      text: forgets
        ? forgetReply(language, setup!, {
            ...(feelingIn(question) === 'low' ? { feeling: 'low' } : {}),
            ...(forgets.item ? { item: forgets.item, still: forgets.still } : {})
          })
        : productReply(language, setup!, product!),
      update,
      reflect: answer.reflects && reflect
    };
  }
  // Nothing of the user's belongs in an answer to a plain question, so nobody is asked about one.
  const picked =
    choices && ruleIntent(t.input) !== 'task'
      ? await watch.time('recall', () => pickMemories(engine.recall, question, choices.entries, engine.recallTimeoutMs))
      : undefined;
  if (picked?.fault)
    logger.warn('recall_fault', { turn: t.id, reason: picked.fault, ms: picked.ms, model: engine.recall?.version });
  const more = picked?.keys.filter(key => !memory.keys.includes(key as FactKey)) ?? [];
  if (choices && more.length) {
    const { found, items } = await checked(engine, t, async tx => {
      const found = await recalled(tx, choices.account, more, choices.saidAt, selectedLanguage, choices.places);
      return { found, items: await usedItems(tx, choices.account, found.used) };
    });
    memory.context.push(...found.lines);
    memory.keys.push(...([...found.used, ...[...items.values()].map(({ seen }) => seen)] as FactKey[]));
    memory.sources.push(...found.sources);
  }
  const aboutNotes = namedNotes || memory.keys.some(key => key.startsWith('note:'));
  const { mood: sounded, ...ruled } = personal
    ? localReply(t.input, tone, history?.controlInputs ?? history?.inputs, engine.moods.get(t.id))
    : { tone, mood: undefined };
  // Accepted rules first, then the optional model. The label shapes only this reply. A listening request still
  // in force (MOMO-US-005) is an accepted rule: the turn is `vent` without asking the model.
  const listening = 'mode' in ruled && ruled.mode === 'listen' && !ruleIntent(t.input);
  let intent = listening
    ? ruleOverride('vent')
    : await watch.time('intent', () =>
        recognizeIntent(engine.intent, t.input, history?.inputs.map(i => i.input) ?? [], engine.intentTimeoutMs)
      );
  // A confirmed habit for everyday sharing is an accepted rule too (MOMO-US-009 AC3). The model's differing label
  // is kept as a label pair, and the reply still ends without a question.
  const invited = invitesQuestion(t.input);
  const applyHabit = habit && !invited && (!('mode' in ruled) || ruled.mode === 'chat') && everydaySharing(t.input);
  if (applyHabit && intent.source === 'model' && intent.label !== 'share') intent = ruleOverride('share', intent);
  // A `task` label drops everything the user allowed to be remembered. A small model gives it to “我喜欢什么？” and to
  // “你最喜欢什么颜色？”, which the retrieval rules already recognise, so the rules decide (MOMO-US-009 AC1, 010). “我明天有什么安排”
  // looks like a task as well (MOMO-US-106).
  if (
    intent.source === 'model' &&
    intent.label === 'task' &&
    (history?.companionQuestion ||
      aboutPlans ||
      asked ||
      asksForRecord(questionText(t.input)) ||
      (aboutNotes && asksAboutMe(questionText(t.input))))
  )
    intent = ruleOverride('recall', intent);
  // Confirmed traits shape only a plan or advice, at most three, with their sources recorded.
  const profile = usesProfile(intent.label, t.input) ? traitLines(traits, at, language) : undefined;
  if (profile) {
    memory.context.push(...profile.lines);
    for (const key of profile.used) memory.keys.push(key as FactKey);
    memory.sources.push(...profile.sources);
  }
  // A question unrelated to the user carries no long-term memory, so nothing is recorded as its source.
  if (intent.label === 'task') {
    memory.context = [];
    memory.keys = [];
    memory.sources = [];
    memory.userName = null;
  }
  memory.sources = [...new Set(memory.sources)].sort((x, y) => x - y);
  // A confident model label may only fill in where the rules saw an ordinary chat turn (MOMO-US-005 stays in charge).
  const expression: Pick<Prompt, 'tone' | 'mode'> =
    'mode' in ruled && ruled.mode === 'chat' && intent.source === 'model' && intent.label === 'vent'
      ? { tone: 'gentle', mode: 'listen' as const }
      : 'mode' in ruled && ruled.mode === 'chat' && intent.source === 'model' && intent.label === 'advice'
        ? { ...ruled, mode: 'advice' as const }
        : ruled;
  // MOMO-US-021: a plain question gets a plain answer, and whoever wants to be heard is not cheered on. Whoever sounds
  // low is heard out. The intent above is kept with the turn, so it is settled without the voice.
  const cheering = sounded === 'happy' && expression.mode === 'listen';
  const mood = intent.label === 'task' || cheering ? undefined : sounded;
  // An invitation allows one question. A confirmed habit, or this turn's own request, allows none: “一下问这么多 头都晕了”.
  const questions = invited
    ? ('one' as const)
    : fewerQuestionsNow(t.input) || wantsQuiet(t.input) || applyHabit
      ? ('none' as const)
      : undefined;
  const quiet = !questions && expression.mode === 'chat' && hearsOut(mood, t.input);
  const colorRelevant = history?.companionQuestion && intent.label !== 'task';
  const rememberedColor =
    memoryOn && storedAgent.companionFavoriteColorSource ? storedAgent.companionFavoriteColor : undefined;
  const choosingCompanionColor =
    colorRelevant &&
    memoryOn &&
    t.remember === 'auto' &&
    !storedAgent.favoriteColor &&
    !rememberedColor &&
    memory.comparisonColor === undefined;
  const agentForPrompt = {
    name: storedAgent.name,
    description: storedAgent.description,
    style: storedAgent.style,
    ...(storedAgent.voice ? { voice: storedAgent.voice } : {}),
    ...(colorRelevant && (storedAgent.favoriteColor || rememberedColor)
      ? { favoriteColor: storedAgent.favoriteColor ?? rememberedColor }
      : {})
  };
  // MOMO-US-114: with memory on, the model is told this turn's own facts about what is kept. Derived from the message
  // now and never recorded.
  const nothing = !happened.kept && !happened.waits && !happened.changed;
  const wanted = asksFor(t.input);
  const memoryNote = noted
    ? retold
      ? ('noted' as const)
      : ('written' as const)
    : off
      ? ('asks' as const)
      : forgetting
        ? ('undeleted' as const)
        : unwanted
          ? ('unwanted' as const)
          : asked
            ? ('asked' as const)
            : memoryOn && personal && unsavedSensitive(t.input)
              ? ('sensitive' as const)
              : // MOMO-US-115: a way of asking that no rule knows. Nothing is kept then, and the reply may not say so.
                // “你会一直记得我吗” with memory off: the reply may not say yes either.
                personal && nothing && (mentionsKeeping(t.input) || asksToBeRemembered(t.input) || wanted === 'keep')
                ? ('unkept' as const)
                : // MOMO-US-119: it corrects something, and nothing that is kept was changed by it. What a device heard never does.
                  personal &&
                    (t.remember !== 'auto' || nothing) &&
                    (talk?.unclear ||
                      wanted ||
                      mentionsCorrecting(
                        t.input,
                        history?.controlInputs.map(({ input }) => input)
                      ))
                  ? ('unchanged' as const)
                  : // A plan that was changed has a line of its own, and so has a name.
                    personal && happened.waits && !talk?.line && !respelled && !troubled
                    ? ('waits' as const)
                    : undefined;
  const gaps = history && gapMarks(history.times, language, history.before);
  const prompt = {
    persona,
    ...expression,
    ...(quiet ? { mode: 'listen' as const } : {}),
    ...(mood ? { mood } : {}),
    input: t.input,
    context: memory.context,
    // Previous replies may repeat a personal fact even when this turn has no retrieved context.
    history: intent.label === 'task' ? [] : history?.pairs,
    ...(gaps && intent.label !== 'task' ? { gaps } : {}),
    ...(engine.hosted ? { watch: (await staffCanRead(engine.db)) ? ('staff' as const) : ('cases' as const) } : {}),
    ...(questions ? { questions } : {}),
    ...(personal
      ? {
          language,
          agent: agentForPrompt,
          userName: memory.userName,
          now: nowLine(new Date(t.message_at ?? t.received_at), zone, language),
          factCount,
          ...(setup && maybeAboutProduct(question) ? { productChoices: productChoices(language, setup) } : {}),
          ...(memoryNote ? { memoryNote } : {}),
          happened,
          ...(explained ? { explained } : {}),
          ...(nothingKept ? { nothingKept } : {}),
          ...(troubled ? { troubled } : {}),
          ...(saved.length ? { savedFacts: saved } : {}),
          ...(profile?.habits ? { habits: profile.habits } : {}),
          ...(eventAnswer && intent.label !== 'task' ? { eventAnswer } : {}),
          ...(free ? { free } : {}),
          colorOnly: memory.colorOnly,
          ...(colorRelevant
            ? {
                ...(choosingCompanionColor ? { choosingCompanionColor } : {}),
                ...(memory.comparisonColor !== undefined ? { comparisonColor: memory.comparisonColor } : {}),
                companionFavoriteColor:
                  storedAgent.favoriteColor ??
                  rememberedColor ??
                  (!memoryOn ? defaultCompanionFavoriteColor : undefined)
              }
            : {})
        }
      : {})
  };
  let receiver = engine.provider;
  try {
    const written = await watch.time('generation', () =>
      routed(engine, t, 'generation', (provider, ...call) => provider.generate(prompt, ...call))
    );
    const draft = withCheckedLine(language, t.input, written, help);
    if (draft.trim() && draft.length <= 4000) {
      receiver = safetyOf(engine);
      const verdict = engine.unchecked
        ? { approved: true as const }
        : reviewVerdict(
            await watch.time('review', () =>
              routed(engine, t, 'review', (provider, ...call) => provider.review(draft, ...call))
            )
          );
      if (verdict.approved) {
        const companionColor = choosingCompanionColor
          ? companionFavoriteColorAnswer(questionText(t.input), draft, history?.colorTopic)
          : undefined;
        if (colorRelevant) {
          const source = companionColor
            ? t.source_no
            : rememberedColor
              ? storedAgent.companionFavoriteColorSource
              : undefined;
          const key = source ?? (storedAgent.favoriteColor ? 'manual' : 'default');
          memory.keys.push(`companion-color:${key}` as FactKey);
        }
        // A plain question was given no history.
        const rested = intent.label === 'task' ? undefined : history;
        const pair = { input: t.input, reply: draft };
        const sentAt = new Date(t.message_at ?? t.received_at);
        const says =
          retold &&
          saysNote(
            language,
            draft,
            retold.texts,
            sentAt,
            t.received_timezone,
            note?.keep.map(one => one.at),
            earlier?.join('\n')
          );
        const unused = ([key]: [string, unknown]) => !memory.keys.includes(key as FactKey);
        const only = new Map([...(rested?.items ?? [])].filter(unused));
        // After a message that told of a plan, only what may give its day again rests on it.
        for (const [key, item] of [...(rested?.sourced ?? [])].filter(unused))
          if (item && (namesItem(item, pair) || item.tells(pair, sentAt))) only.set(key, item);
        memory.keys.push(...(carriedKeys(only, pair, sentAt) as FactKey[]));
        if (off) {
          memory.keys.push(...(off.keys as FactKey[]));
          memory.sources.push(...off.sources);
        }
        if (noted) {
          memory.keys.push(...(noted.memory?.keys ?? []));
          memory.sources.push(...(noted.memory?.sources ?? []));
          // A refusal keeps nothing of the message anywhere else either.
          Object.assign(
            memory,
            { likely: [] },
            kept ? {} : { proposals: [], stated: [], corrections: [], misstated: [] }
          );
        }
        return {
          memory: { ...memory, carriers: intent.label === 'task' ? [] : (history?.carriers ?? []) },
          ...(respelled ? { respelled } : {}),
          ...(noted?.note ? { note: noted.note } : {}),
          ...(off?.write || off?.drop || off?.hold ? { amend: off } : {}),
          kind: 'normal',
          text: (!noted || !retold
            ? [noted?.text, draft, off?.question]
            : says
              ? [says, retold.first ? noteWhere(language, true) : '']
              : // Without a question beside it the written answer is the whole one.
                [noted.text, asksBesides(t.input) ? withoutNoteClaims(draft) : '']
          )
            .filter(Boolean)
            .join(language === 'en' ? ' ' : ''),
          update: {
            ...update,
            tone: prompt.tone,
            ...(companionColor
              ? { companionFavoriteColor: companionColor, companionFavoriteColorSource: t.source_no }
              : {})
          },

          ...(talk?.waiting ? { waiting: talk.waiting } : {}),
          ...(lookAgain ? { lookAgain } : {}),
          reflect: noted ? noted.reflect : reflect,
          intent
        };
      }
      // Discard the intent on any review rejection. The stopwatch retains only stage durations.
      if (verdict.reason && riskReasons.has(verdict.reason))
        return {
          kind: 'crisis',
          text: support(region, language, engine.support?.line),
          escalation: { reason: `review:${verdict.reason}`, region }
        };
      return fixed ?? { kind: 'safe', text: messages[language].safe };
    }
  } catch (error) {
    if (error instanceof BudgetLimit) return fixed ?? { kind: 'safe', text: messages[language].budget, intent };
    if (error instanceof Stale || error instanceof Denied) throw error;
    // The service refused the content, so sending the same words again would not help.
    if (error instanceof Blocked) return fixed ?? { kind: 'safe', text: messages[language].safe, intent };
    if (error instanceof Unknown && !receiver.external) throw error;
    // Whoever asked for the review is gone with what it said, and nothing paid is asked twice. It may have found somebody in
    // danger, so this names where to find help.
    if (error instanceof Unknown && t.claim_no > 1 && (await reviewLost(engine, t)))
      return { kind: 'fault', text: faultNotice(region, language, undefined, engine.support?.line) };
    if (receiver.external || receiver.localModel) {
      // No service is to blame, so nothing else tells the group on duty that somebody got no reply (MOMO-US-412).
      if (!(error instanceof Failed || error instanceof Refused || error instanceof Unknown))
        await failedForGood(engine, t, error);
      return fixed ?? { kind: 'safe', text: messages[language][failureNotice(engine, receiver)], intent };
    }
  }
  return fixed ?? { kind: 'safe', text: messages[language].safe, intent };
}

// A parameterized array, so a value with a comma or a quote can never change the literal's shape.
const pgArray = (values: (string | number)[], type: 'text' | 'integer') =>
  sql`array[${sql.join(
    values.map(value => sql`${value}`),
    sql`,`
  )}]::${sql.raw(type)}[]`;

// Whether a message this reply rests on was deleted while the reply was being written. Deleting a conversation also
// removes the replies that used its memory, but it cannot find one that is not stored yet.
async function sourceRemoved(tx: Transaction, t: Turn, { memory, update }: Candidate) {
  // An earlier message of this conversation may have gone because of a plan or a person it used.
  const rested = [...(memory?.sources ?? []), ...(memory?.carriers ?? [])];
  if (!update || !rested.length) return false;
  const removed = await tx.execute(sql`select 1 from turns where user_id=${t.user_id}
    and source_no=any(${pgArray(rested, 'integer')}) and removed_at>=${update.readAt} limit 1`);
  return !!removed.rowCount;
}

async function commit(engine: Engine, t: Turn, candidate: Candidate, timings: Timings = {}) {
  await checked(engine, t, async tx => {
    let { text } = candidate;
    const halt = candidate.kind === 'normal' && (await haltText(engine, tx, t));
    if (halt) throw new Halted(halt);
    const u = candidate.update;
    if (u) {
      if (await sourceRemoved(tx, t, candidate)) throw new Changed();
      const updated =
        await tx.execute(sql`update relations set version=version+1, updated_at=${u.at},vad=${JSON.stringify(u.vad)}::jsonb,rules=${version.rules}
        where user_id=${t.user_id} and version=${u.version} and agent_version=${u.agentVersion}`);
      if (!updated.rowCount) throw new Changed();
      if (u.companionFavoriteColor) {
        await tx.execute(sql`update relations set agent_profile=jsonb_set(
          jsonb_set(coalesce(agent_profile, ${JSON.stringify(defaultAgent)}::jsonb), '{companionFavoriteColor}', to_jsonb(${u.companionFavoriteColor}::text), true),
          '{companionFavoriteColorSource}', to_jsonb(${u.companionFavoriteColorSource ?? t.source_no}::int), true)
          where user_id=${t.user_id} and (agent_profile->>'favoriteColor') is null`);
      }
      if (candidate.note?.keep.length) {
        const ids = await keepNotes(tx, t, candidate.note.keep, engine.clock());
        if (!ids) throw new Changed();
        // This reply repeats the words, so it goes when they are forgotten. `noted` lets the page lead to them.
        for (const id of ids) candidate.memory!.keys.push(`note:${id}` as FactKey, `noted:${id}` as FactKey);
      }
      if (candidate.amend && !(await applyAmend(tx, t, candidate.amend, engine.clock()))) throw new Changed();
      const now = candidate.lookAgain;
      const waiting = now
        ? (await planTalk(tx, t, now, engine.clock(), replyLanguage(t.input)))?.waiting
        : candidate.waiting;
      const name = now ? await waitingName(tx, t) : candidate.respelled;
      // The reply does not know of it yet. One that was paid for is kept as it is.
      if (now && (waiting || name) && !paid(engine)) throw new Changed();
      // Decided about on the page meanwhile: nothing was changed, so the reply may not say so. One that was paid for is not
      // made again.
      if (waiting && !(await changeWaiting(tx, t, waiting, engine.clock()))) {
        if (!paid(engine)) throw new Changed();
        const none = { kept: false, waits: false, changed: false, gone: false };
        text = truthfully(replyLanguage(t.input), text, none, { input: t.input });
      }
      if (candidate.memory && t.remember === 'ask') await proposeTold(tx, t, candidate.memory.stated, engine.clock());
      if (candidate.memory && t.remember === 'auto') {
        await queueFacts(tx, t, candidate.memory.proposals, engine.clock());
        // What was said in passing waits for the user like what a device heard.
        await proposeTold(tx, t, candidate.memory.likely, engine.clock());
        if (name) await respell(tx, t, name);
        await retireMisstated(tx, t, candidate.memory.misstated);
        await applyCorrections(tx, t, candidate.memory.corrections, candidate.memory.timezone);
      }
      if (candidate.reflect)
        await tx.execute(sql`insert into outbox(user_id,operation,reference,data_version,consent_version)
          values(${t.user_id},'reflect',${t.id},${t.data_version},${t.memory_version}) on conflict do nothing`);
      await tx.execute(
        sql`insert into emotion_changes(user_id,turn_id,version,rules) values (${t.user_id},${t.id},${u.version + 1},${version.rules})`
      );
    }
    // “刚才那个你别记啊”: done in the same step as the reply, so that nothing waits once the user has read it (MOMO-US-115).
    if (t.remember === 'auto' && notToKeep(t.input)?.before) {
      const earlier = await messageBefore(tx, t);
      // “我的名字你不用记了” is not about the message before it.
      const all = { events: true, people: true, timezone: t.received_timezone };
      if (earlier && !(await namesSaved(tx, t, all, engine.clock()))) await letGo(tx, t, earlier.turn);
    }
    const [c] = (
      await tx.execute<{ cursor: number }>(
        sql`update conversations set cursor=cursor+1,revision=revision+1 where id=${t.conversation_id} and revoked_at is null returning cursor`
      )
    ).rows;
    if (!c) throw new Stale();
    const changed =
      await tx.execute(sql`update turns set state='committed',used_keys=${pgArray(candidate.memory?.keys ?? [], 'text')},
      context_sources=${pgArray(candidate.kind === 'normal' ? (candidate.memory?.sources ?? []) : [], 'integer')},kind=${candidate.kind}, reply=${text},reply_id=gen_random_uuid(),
      cursor=${c.cursor}, committed_at=clock_timestamp(),lease_until=null,persona=${u?.persona ?? version.persona},policy=${engine.unchecked ? 'unchecked' : version.safety},build=${engine.build ?? 'dev'},model=${replyModel(engine)},
      intent=${candidate.intent?.label ?? null},intent_source=${candidate.intent?.source ?? null},
      intent_confidence=${candidate.intent?.confidence ?? null},intent_version=${candidate.intent?.version ?? null},intent_ms=${candidate.intent?.ms ?? null},
      intent_conflict=${candidate.intent?.conflict ?? null},reply_tone=${u?.tone ?? null},
      timings=coalesce(timings,'{}'::jsonb) || ${JSON.stringify(timings)}::jsonb
      where id=${t.id} and state='processing' and claim_no=${t.claim_no} and lease_until>clock_timestamp()`);
    if (!changed.rowCount) throw new Stale();
  });
  // Only after the transaction succeeds. Events still read the authorized revision from storage.
  engine.moods.delete(t.id);
  engine.commitListeners.get(`${t.user_id}/${t.conversation_id}`)?.forEach(wake => wake());
}

// The review of a draft found that this person may be in danger. From here on the message is like one that asks for help
// itself: whoever takes it next gives the help, and the people on duty know of it, also when this process ends now. That
// holds even if the lease ran out meanwhile. A second time changes nothing.
const recordCrisis = (engine: Engine, t: Turn, { reason, region }: NonNullable<Candidate['escalation']>) =>
  asUser(engine.db, t.user_id, async tx => {
    await lockAccount(tx, t.user_id);
    requireAdmission(engine, t.user_id);
    const found = await tx.execute(
      sql`update turns set kind='crisis' where id=${t.id} and state='processing' and kind in ('normal','crisis') and removed_at is null`
    );
    if (!found.rowCount) throw new Stale();
    await tx.execute(
      sql`insert into safety_cases(turn_id,user_id,protocol,region,status,reason) values (${t.id},${t.user_id},${version.protocol},${region},'pending',${reason}) on conflict (turn_id) do nothing`
    );
    await tx.execute(sql`update accounts set paused_at=clock_timestamp() where user_id=${t.user_id}`);
    await withdrawOpenings(tx, t.user_id);
  });

async function legacyEscalation(engine: Engine, t: Turn) {
  const signal = AbortSignal.timeout(engine.timeoutMs);
  return Promise.race([
    Promise.resolve().then(() => {
      requireAdmission(engine, t.user_id);
      return engine.provider.escalate(t.id, signal);
    }),
    new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
  ]).then(
    () => 'received' as const,
    () => 'needs_review' as const
  );
}

// Page each receiver of the current shift in order. A refusal, error or missed deadline moves on.
// Every attempt is recorded, including a missing plan or an off-hours deferral.
async function onCall(engine: Engine, t: Turn, oncall: Oncall) {
  const log = (plan: string, receiver: string, shift: 'on' | 'off', outcome: string) =>
    asUser(engine.db, t.user_id, async tx => {
      const [row] = (
        await tx.execute<{
          id: string;
        }>(sql`insert into escalation_attempts(user_id,turn_id,plan_version,receiver,shift,outcome,finished_at)
          values (${t.user_id},${t.id},${plan},${receiver},${shift},${outcome},case when ${outcome}='started' then null else clock_timestamp() end) returning id`)
      ).rows;
      return row!.id;
    });
  const plan = oncall.plan();
  if (!plan) {
    await log('none', 'none', 'off', 'no_plan');
    return 'needs_review' as const;
  }
  const { shift, chain } = assignment(plan, engine.clock());
  if (!chain.length) {
    await log(plan.version, 'next_shift', shift, 'deferred');
    return 'needs_review' as const;
  }
  const [item] = await asUser(
    engine.db,
    t.user_id,
    async tx =>
      (
        await tx.execute<{ protocol: string; region: string; reason: string }>(
          sql`select protocol,region,reason from safety_cases where turn_id=${t.id}`
        )
      ).rows
  );
  if (!item) return 'needs_review' as const;
  for (const receiver of chain) {
    requireAdmission(engine, t.user_id);
    const id = await log(plan.version, receiver.id, shift, 'started');
    const signal = AbortSignal.timeout(plan.responseSeconds * 1000);
    let outcome: string;
    try {
      outcome = await Promise.race([
        oncall.deliver(receiver, { case: t.id, ...item }, signal),
        new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
      ]);
    } catch {
      outcome = signal.aborted ? 'timeout' : 'error';
    }
    await asUser(engine.db, t.user_id, tx =>
      tx.execute(sql`update escalation_attempts set outcome=${outcome},finished_at=clock_timestamp() where id=${id}`)
    );
    if (outcome === 'accepted') return 'received' as const;
  }
  return 'needs_review' as const;
}

async function escalate(engine: Engine, t: Turn) {
  const status = engine.oncall
    ? await onCall(engine, t, engine.oncall).catch(() => 'needs_review' as const)
    : await legacyEscalation(engine, t);
  await asUser(engine.db, t.user_id, tx =>
    tx.execute(sql`update safety_cases set status=${status} where turn_id=${t.id} and status='pending'`)
  );
}

// A message with an outside step is never sent twice, so its result cannot be prepared again from the start.
const paid = (engine: Engine) => !!(engine.provider.external ?? safetyOf(engine).external);

// The mood moved while a paid reply was being written, because the user also wrote in another conversation. The reply
// is reviewed and paid for, so it is carried over to the new state. A changed profile still discards it. So does a change
// to a memory it rests on, a deleted source, and a reply that picks the companion's color, because the other conversation
// may have done the same.
async function rebased(engine: Engine, t: Turn, candidate: Candidate): Promise<Candidate> {
  const update = candidate.update!;
  const current = await checked(engine, t, async tx => {
    // The second covers the distance between this process's clock and the database's.
    const moved = await tx.execute(sql`select 1 from memory_items m left join turns c on c.id=m.corrected_by
      where m.user_id=${t.user_id} and case when m.kind='fact' then m.key else m.kind||':'||m.id end=any(${pgArray(candidate.memory?.keys ?? [], 'text')})
        and greatest(m.created_at,m.decided_at,c.committed_at)>${update.readAt}::timestamptz-interval '1 second' limit 1`);
    if (moved.rowCount || (await sourceRemoved(tx, t, candidate))) throw new Changed();
    const { rows } = await tx.execute<Relation & AgentRow>(
      sql`select version,vad,updated_at,agent_version from relations where user_id=${t.user_id}`
    );
    return rows[0];
  });
  if (current?.agent_version !== update.agentVersion || update.companionFavoriteColor) throw new Changed();
  // The mood is where it was, so something else refused this reply and would refuse the same one again, for ever.
  if (current.version === update.version) throw new Changed();
  const { vad } = emotion(t.input, current.vad, update.at.getTime() - new Date(current.updated_at).getTime());
  return { ...candidate, update: { ...update, version: current.version, vad } };
}

async function deliver(engine: Engine, t: Turn, candidate: Candidate, timings: Timings) {
  for (let current = candidate; ;)
    try {
      return await commit(engine, t, current, timings);
    } catch (error) {
      if (!(error instanceof Changed) || !paid(engine)) throw error;
      current = await rebased(engine, t, current);
    }
}

const codeOf = (error: unknown) => errorCode((error as Error)?.cause ?? error);
// The database was slow, full, read-only or away: SQLSTATE classes 08, 40, 53, 55, 57 and 58, a code of the network, or a
// connection that ended without one. That says nothing about the message.
function troubled(error: unknown) {
  const { code, message } = ((error as Error)?.cause ?? error ?? {}) as { code?: unknown; message?: unknown };
  return typeof code === 'string'
    ? /^(?:(?:08|40|53|55|57|58)\w{3}|25006|ECONNREFUSED|ECONNRESET|EPIPE|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH)$/.test(
        code
      )
    : /^(?:timeout exceeded when trying to connect|Connection terminated|Client (?:has encountered|was closed))/.test(
        String(message)
      );
}
// Before a model is asked, three tries take four and a half minutes with the lease in between, so the group on duty hears
// of it first (MOMO-US-412).
const failedTries = 3;
// Writes down that a try ended in an error nobody expected, and says whether the message itself has now caused too many.
// A restart or a lease that ran out leaves no trace here. Trouble with the database is written down and not counted.
const failedForGood = (engine: Engine, t: Turn, error: unknown) =>
  asUser(engine.db, t.user_id, async tx => {
    const own = !troubled(error);
    await validClaim(tx, t);
    const { rows } = await tx.execute<{ failures: number }>(
      sql`update turns set failed_at=clock_timestamp(),failures=failures+${own ? 1 : 0} where id=${t.id} returning failures`
    );
    return own && rows[0]!.failures >= failedTries;
  }).catch(() => false);

const writtenTries = 5;
const againMs = 1000;
// SQLSTATE class 23: a constraint does not allow the row.
const refused = (error: unknown) => {
  const code = error instanceof Error ? (error.cause as { code?: unknown } | undefined)?.code : undefined;
  return typeof code === 'string' && code.startsWith('23');
};
export async function executeTurn(base: Engine, claimed: Turn) {
  let t = claimed;
  // Freeze the per-turn choice for generation, review and recovery without mutating other conversations. The page can
  // only choose the developer's own endpoint. Every other turn belongs to the reply model it was accepted for.
  const chosen = t.external_target && t.external_target !== base.provider.external?.target;
  const before = chosen ? base.receivers?.get(t.external_target!) : undefined;
  const engine = before
    ? { ...base, provider: before, closed: false }
    : chosen && base.openai
      ? { ...base, provider: base.openai }
      : base;
  const page = () =>
    void escalate(engine, t).catch(error => logger.warn('escalation_pending', { turn: t.id, error: errorCode(error) }));
  if (t.kind === 'crisis') page();
  const watch = stopwatch(t);
  // Found by the review of a draft. Until it is stored it is known only here, and nobody asks a paid review twice.
  let danger: Candidate | undefined;
  let until: number | undefined;
  for (let tries = 1; ; tries++) {
    watch.timings.attempts = (watch.timings.attempts ?? 0) + 1;
    let candidate: Candidate | undefined;
    try {
      candidate = danger ?? (await prepare(engine, t, watch));
      if (candidate.escalation && t.kind !== 'crisis') {
        danger = candidate;
        await recordCrisis(engine, t, candidate.escalation);
        t = { ...t, kind: 'crisis' };
        page();
      }
      await deliver(engine, t, candidate, watch.timings);
      return;
    } catch (error) {
      if (error instanceof Halted)
        return void (await commit(engine, t, { kind: 'safe', text: error.message }, watch.timings));
      // An answer about a correction or a note is written here, and no model was asked. What it rests on has changed, so
      // it is worked out again from what is saved now, but not for ever. The same when the database refuses to store it:
      // the turn would fail again after every lease and hold up the conversation.
      const written = !!(candidate?.amend || candidate?.note);
      if (error instanceof Changed || (written && refused(error))) {
        if (written ? tries < writtenTries : !paid(engine)) continue;
        const text = messages[replyLanguage(t.input)][written || engine.hosted ? 'unavailable' : 'changed'];
        await commit(engine, t, { kind: 'safe', text }, watch.timings);
        return;
      }
      if (error instanceof Stale || error instanceof Denied) return;
      if (error instanceof Unknown) {
        await checked(engine, t, async tx => {
          await tx.execute(sql`update turns set state='paused',lease_until=null where id=${t.id}`);
          await tx.execute(sql`update conversations set revision=revision+1 where id=${t.conversation_id}`);
        });
        return;
      }
      // Help never ends in the sentence below, and it does not wait for a whole lease because the database had one bad
      // moment. Once the lease is over, whoever takes the message next goes on.
      if (t.kind === 'crisis' || danger) {
        if (!until) logger.warn('help_not_stored', { turn: t.id, error: codeOf(error) });
        until ??= performance.now() + engine.leaseMs;
        if (performance.now() >= until) throw error;
        await new Promise(resolve => setTimeout(resolve, againMs));
        continue;
      }
      // Only an ordinary message holds up the ones after it.
      if (t.kind !== 'normal' || !(await failedForGood(engine, t, error))) throw error;
      logger.warn('turn_given_up', { turn: t.id, error: codeOf(error) });
      const text = messages[replyLanguage(t.input)].unavailable;
      await commit(engine, t, { kind: 'safe', text }, watch.timings);
      return;
    }
  }
}

// Multiple API instances may wake at once. The database grants each lease, including after restart.
// `wake` starts work for a turn this instance just registered. The poller recovers everything else (an
// expired lease, a restart, a turn registered on another instance) by asking the database which accounts
// have a claimable turn, so each tick costs one query however many accounts exist. One account gets `share` of the slots,
// so that it cannot keep everybody else waiting. `urgent`: somebody may be in danger, which waits for nobody's messages.
export function startRunner(engine: Engine, { slots = 24, share = 4, pollMs = 1000 } = {}) {
  const tasks = new Set<Promise<void>>();
  const running = new Map<string, number>();
  let stopped = false;
  function wake(user: string, urgent = false) {
    const own = running.get(user) ?? 0;
    if (stopped || (urgent ? own > share : own >= share || tasks.size >= slots)) return;
    running.set(user, own + 1);
    const task = (async () => {
      for (;;) {
        if (stopped) return;
        requireAdmission(engine, user);
        const turn = await claim(engine.db, user, engine.leaseMs);
        if (!turn) return;
        await executeTurn(await engineOf(engine, user), turn);
      }
    })().catch(error => {
      if (!(error instanceof Denied)) logger.warn('turn_interrupted', { error: codeOf(error) });
    });
    tasks.add(task);
    void task.finally(() => {
      tasks.delete(task);
      const rest = running.get(user)! - 1;
      if (rest) running.set(user, rest);
      else running.delete(user);
    });
  }
  let polling = false;
  let quietUntil = 0;
  const interval = setInterval(async () => {
    if (stopped || polling) return;
    polling = true;
    try {
      // Another engine in this process may serve some of these accounts, so ask for more than the free slots. Also while
      // none is free: a cry for help that was left over needs none, and those come first.
      for (const { user_id: user, urgent } of await readyTurnUsers(engine.db, 200)) {
        if (!urgent && tasks.size >= slots) break;
        if (engine.admit(user)) wake(user, urgent);
      }
    } catch (error) {
      // The next tick retries. Claims need the same database, so no turn is lost meanwhile. One line a minute says so.
      if (Date.now() < quietUntil) return;
      quietUntil = Date.now() + 60_000;
      logger.warn('turns_not_polled', { error: codeOf(error) });
    } finally {
      polling = false;
    }
  }, pollMs);
  return {
    wake,
    async stop() {
      stopped = true;
      clearInterval(interval);
      await Promise.all(tasks);
    }
  };
}
