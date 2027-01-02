import { callSign, VoiceInput, type CallState, type StopVoice, type VoiceSubmit } from './voice-input';
import {
  ChannelsPanel,
  announceChange,
  channelsCopy,
  useSpeech,
  tabId,
  type SpeechMode,
  type SpeechState
} from './channels';
import {
  api,
  guessable,
  keepAsking,
  post,
  RequestError,
  localChat,
  chatApi,
  chatPath,
  petPath,
  accountChannel,
  limit
} from './chat-api';
import { deleteAllId, MemoryPanel, Progress, type Receipt } from './memory-panel';
import { candidateElementId, PendingNotice, revealElement } from './pending-notice';
import { Answering, OpeningCard, useQuietMoment, type Opening } from './opening';
import { AgentPanel, type Agent } from './agent-panel';
import { hasModelStatus, ModelPicker, useLocalModel, type ModelSelection } from './model-picker';
import { MusicBar, MusicToggle } from './music-bar';
import { music, player, useMusicOf } from './music';
import { serverBuild } from './server-build';
import { LanguagePicker, uiText, useUiLanguage, when, type UiKey, type UiLanguage } from './i18n';
import { PhraseGuide } from './phrase-guide';
import { MessageLog, PendingMessage, ReplyMessage } from './chat-messages';
import { messageForDraft, reconcileDraft, type Draft } from './chat-draft';
import { Onboarding } from './onboarding';
import {
  AgreeNotice,
  Filing,
  lost,
  newRecoveryCode,
  NewPasswordForm,
  pressed,
  RecoverForm,
  RecoveryCodeCard,
  RecoveryCodePanel,
  StepHeading,
  useNotice,
  type CodeRequest,
  type LoggedIn
} from './access';
import { accountCopy } from './account-copy';
import { accessCopy, contactCopy, openingCopy, signupCopy, type CodeMissed } from '@meetmomo/momo-wording';
import { Modal, notify, Overlays, StandingNotice, useAsk } from './overlays';
import { ContactPanel } from './contact-panel';
import { PasswordPanel } from './password-panel';
import { DevicesPanel } from './devices-panel';
import { devicesCopy } from './devices-copy';
import { onboardingText } from './onboarding-copy';
import { SignupForm, useSignup } from './signup';
import { SpeakerVerifier } from './speaker-verification';
import { removeSpeakerIdentityConversation } from './speaker-storage';
import { petCopy } from './pet/copy';
import momoCat from './pet/momo-cat.png';
import { PagePet } from './pet/page-pet';
import { Pet } from './pet/pet';
import type { PetState } from './pet/moods';
import { shell } from './pet/shell';
import { usePetOpen, usePetShown, usePetState } from './pet/use-pet-state';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  ArrowUp,
  Brain,
  Cat,
  KeyRound,
  LifeBuoy,
  MonitorSmartphone,
  LoaderCircle,
  LogOut,
  Maximize2,
  Menu,
  MessageCircle,
  Phone,
  Plus,
  Settings2,
  Trash2,
  X
} from 'lucide-react';
import './chat.css';
import './pet/pet.css';
import { clearRest, ProtectionPanel, useRestReminder, type ComplaintDraft } from './protection';
import { protectionCopy } from './protection-copy';
import { fill, ProtectionNotice, StoppedNotice } from './protection-notice';
import { accessErrors, newest } from '@meetmomo/momo-contract';
import type {
  Conversations as Account,
  History,
  OnboardingChoice,
  OnboardingHintResult,
  PendingReview,
  Reply,
  SpeakerModel,
  Transcript
} from '@meetmomo/momo-contract';

function Login({
  refresh,
  codeMissed,
  models,
  watching,
  language,
  expired,
  restricted
}: {
  refresh: () => void;
  // There may be a recovery code that nobody has seen (MOMO-US-509).
  codeMissed: (why: CodeMissed) => void;
  models: ModelSelection;
  // Who can read along now (MOMO-US-503).
  watching: string;
  language: UiLanguage;
  expired: boolean;
  // Logged in, but with a temporary password (MOMO-US-502).
  restricted: boolean;
}) {
  const [error, setError] = useState<UiKey | 'limited' | 'weak'>();
  const [forgot, setForgot] = useState(false);
  // A server takes registrations in a form of its own, with an invitation (MOMO-US-404) unless it says otherwise.
  const signup = useSignup();
  const [signingUp, setSigningUp] = useState(false);
  // What stands between a password and the chat: a password of one's own, and a look at the recovery code.
  const [step, setStep] = useState<'new-password' | 'recover' | { code: string; signedIn: boolean } | undefined>(
    restricted ? 'new-password' : undefined
  );
  const [recovered, setRecovered] = useState(false);
  function enter() {
    announceChange();
    refresh();
  }
  const who = useRef<string>(undefined);
  // What a good password leads to. Only a server hands the code out unasked. On a developer's machine it is in the menu.
  async function welcome(
    user: string | undefined,
    { newPassword }: LoggedIn,
    ways: CodeRequest[] = serverBuild ? [{}] : []
  ) {
    who.current = user;
    if (newPassword) return setStep('new-password');
    const { code, missed } = await newRecoveryCode(ways);
    // A recovery whose answer got lost may have used up the code they have. Only they know whether it did, so none is
    // made unasked.
    const used = user !== undefined && lost.recovery === user;
    if (used) lost.recovery = undefined;
    if (code) return setStep({ code, signedIn: true });
    enter();
    if (used) codeMissed('used');
    else if (missed) codeMissed('unseen');
  }
  const [register, setRegister] = useState(localChat && !serverBuild);
  // Testing `serverBuild` here and below keeps the simulated chat's test accounts out of the server bundle.
  const [testUser, setTestUser] = useState(serverBuild ? '' : 'synthetic-a');
  const [testPassword, setTestPassword] = useState(serverBuild ? '' : 'local-a');
  const [busy, setBusy] = useState(false);
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      const user = String(data.get('user') ?? '');
      const answer = await post<LoggedIn>('/login', {
        user,
        password: data.get('password'),
        ...(localChat ? { register, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } : {})
      });
      await welcome(user, answer);
    } catch (e) {
      // The same wording for a known and an unknown name: the limit never says whether the account exists.
      if (e instanceof RequestError && e.status === 429) setError('limited');
      else if (guessable(e)) setError('weak');
      else if (!localChat) setError('loginFailed');
      else if (e instanceof RequestError && e.status === 409) setError('accountUsed');
      else if (e instanceof RequestError && e.status === 400) setError('invalidAccount');
      else setError('serviceUnavailable');
    } finally {
      setBusy(false);
    }
  }
  if (step || (serverBuild && signingUp))
    return (
      <div className="login-panel">
        <div className="login-heading">
          <img src={momoCat} alt="" width="40" height="40" />
          <LanguagePicker language={language} />
        </div>
        {step === 'new-password' ? (
          <NewPasswordForm language={language} done={() => void welcome(who.current, {})} expire={enter} />
        ) : step === 'recover' ? (
          <RecoverForm
            language={language}
            done={code => setStep({ code, signedIn: false })}
            // The code they had is used up and the one after it was never seen, so a new one takes nothing away.
            entered={(user, answer, password) => void welcome(user, answer, [{ password }, { password }])}
            back={() => setStep(undefined)}
          />
        ) : step ? (
          <RecoveryCodeCard
            language={language}
            code={step.code}
            done={() => {
              setStep(undefined);
              if (step.signedIn) return enter();
              setRecovered(true);
              setRegister(false);
            }}
          />
        ) : (
          <SignupForm
            signup={signup ?? 'invited'}
            watching={watching}
            language={language}
            // A new account has no code but the one whose answer got lost.
            done={(user, answer, made) => void welcome(user, answer, made ? [{}, { password: made }] : undefined)}
            back={() => setSigningUp(false)}
          />
        )}
      </div>
    );
  return (
    <>
      <form className="login-panel" onSubmit={login}>
        <div className="login-heading">
          <img src={momoCat} alt="" width="40" height="40" />
          <LanguagePicker language={language} />
          {hasModelStatus && <ModelPicker models={models} language={language} />}
        </div>
        <div>
          <StepHeading name={uiText(language, register ? 'createAccount' : 'login')}>
            {uiText(language, 'loginTitle')}
          </StepHeading>
          <p>{localChat ? uiText(language, 'localIntro') : uiText(language, 'syntheticIntro')}</p>
        </div>
        {serverBuild || localChat ? (
          <label>
            {uiText(language, 'localAccount')}
            <input
              name="user"
              required
              autoComplete="username"
              pattern={'[a-zA-Z0-9_\\-]{1,32}'}
              maxLength={32}
              placeholder={uiText(language, 'accountPlaceholder')}
            />
          </label>
        ) : (
          <label>
            {uiText(language, 'testAccount')}
            <select
              className="ui-select"
              name="user"
              value={testUser}
              onChange={event => {
                const next = event.target.value;
                setTestUser(next);
                setTestPassword(next === 'synthetic-a' ? 'local-a' : 'local-b');
              }}
            >
              <option value="synthetic-a">synthetic-a</option>
              <option value="synthetic-b">synthetic-b</option>
            </select>
          </label>
        )}
        {serverBuild || localChat ? (
          <label>
            {uiText(language, 'localPassword')}
            <input
              type="password"
              name="password"
              required
              minLength={8}
              maxLength={128}
              placeholder={uiText(language, 'passwordPlaceholder')}
              autoComplete={register ? 'new-password' : 'current-password'}
            />
          </label>
        ) : (
          <label>
            {uiText(language, 'testPassword')}
            <input
              type="password"
              name="password"
              required
              minLength={1}
              maxLength={128}
              value={testPassword}
              onChange={event => setTestPassword(event.target.value)}
              autoComplete="current-password"
            />
            <small className="test-password-hint">
              {language === 'zh-CN'
                ? '开发测试口令已自动填入'
                : 'The development test password is filled in automatically'}
            </small>
          </label>
        )}
        {expired && !error && !recovered && <p role="status">{accountCopy[language].expired}</p>}
        {recovered && !error && <p role="status">{accessCopy[language].recover.done}</p>}
        {error && (
          <p role="alert">
            {error === 'limited'
              ? accountCopy[language].limited
              : error === 'weak'
                ? accountCopy[language].password.errors.weak
                : uiText(language, error)}
          </p>
        )}
        <button className="btn primary" disabled={busy}>
          {register ? uiText(language, 'createAccount') : uiText(language, 'login')}
        </button>
        {localChat && !register && (
          <button type="button" className="login-toggle" aria-haspopup="dialog" onClick={() => setForgot(true)}>
            {accountCopy[language].forgot.open}
          </button>
        )}
        {serverBuild ? (
          signup && (
            <button type="button" className="login-toggle" disabled={busy} onClick={() => setSigningUp(true)}>
              {signup === 'anyone' ? signupCopy[language].anyone.open : signupCopy[language].open}
            </button>
          )
        ) : localChat ? (
          <button
            type="button"
            className="login-toggle"
            disabled={busy}
            onClick={() => {
              setRegister(!register);
              setError(undefined);
            }}
          >
            {register ? uiText(language, 'existingAccount') : uiText(language, 'firstUse')}
          </button>
        ) : (
          <a className="login-toggle" href="/local">
            {uiText(language, 'realModel')}
          </a>
        )}
      </form>
      {forgot && (
        <Modal className="overlay-question" aria-labelledby="forgot-title" light close={() => setForgot(false)}>
          <h2 id="forgot-title">{accountCopy[language].forgot.title}</h2>
          {accountCopy[language].forgot.lines.map(line => (
            <p key={line}>{line}</p>
          ))}
          <div>
            <button type="button" className="btn secondary" onClick={() => setForgot(false)}>
              {accountCopy[language].forgot.close}
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                setForgot(false);
                setStep('recover');
              }}
            >
              {accessCopy[language].recover.open}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

const maxLength = 2000;
// A phone or a tablet with nothing but its screen. A mouse or a trackpad means that there is a real keyboard too. A pen
// does not, and a pen does not hover.
const onlyFingers = () => matchMedia('(pointer: coarse)').matches && !matchMedia('(any-hover: hover)').matches;
type Act = {
  state: PetState;
  // The conversation was read, so what stands in it is known.
  ready: boolean;
  player?: HTMLAudioElement;
  notice?: string;
  // Goes on while the conversation above the pet may be closed.
  call?: CallState;
  // What Momo said last in that call.
  said?: string;
  // Why a call broke off, or what became of the last words in it, stands in the conversation.
  trouble: boolean;
  // The newest reply is not an ordinary one but, say, a call for help. Its words come before the cat.
  special: boolean;
};

function Transcript({
  id,
  visible,
  saved,
  saveDraft,
  refresh,
  removed,
  historyRevision,
  audio,
  voiceEnabled,
  beginActivity,
  reportActivity,
  reportCall,
  releaseVoice,
  speaker,
  speakerEnabled,
  onSpeakerChanged,
  speakerModel,
  models,
  agent,
  language,
  guide,
  setGuide,
  openGuide,
  spoke,
  openProtection,
  openNote,
  notice,
  agreed,
  changedElsewhere,
  canPlay,
  small,
  perform,
  opening,
  settleOpening
}: {
  id: string;
  visible: boolean;
  saved?: Draft;
  saveDraft: (next?: Draft) => void;
  refresh: (status?: number) => void;
  removed: () => void;
  historyRevision: number;
  audio: SpeechMode;
  voiceEnabled?: boolean;
  beginActivity: (id: string, stopVoice?: StopVoice) => void;
  reportActivity: (id: string, busy: boolean) => void;
  reportCall: (id: string, calling: boolean) => void;
  releaseVoice: (id: string) => void;
  speaker: SpeakerVerifier;
  speakerEnabled: boolean;
  onSpeakerChanged: () => void;
  speakerModel?: SpeakerModel;
  models: ModelSelection;
  agent?: Agent;
  language: UiLanguage;
  guide: boolean;
  setGuide: (open: boolean) => void;
  openGuide: () => void;
  // A message was accepted. Lets the page offer the one reminder to someone who skipped the explanation.
  spoke: (client: string) => void;
  openProtection: () => void;
  // Must stay the same function, for the memoised reply rows.
  openNote: (id: string) => void;
  notice: string;
  // Whether the person has agreed to the current notice. Until then the server takes no message (MOMO-US-503).
  agreed: boolean;
  // Another phone or page changed the companion or the list of conversations. Must stay the same function.
  changedElsewhere: () => void;
  // This server plays music (MOMO-US-702).
  canPlay: boolean;
  // In the pet's window.
  small: boolean;
  // What the pet has to act out (MOMO-US-608). Must stay the same function.
  perform?: (act: Act) => void;
  // What Momo asked first (MOMO-US-308), and the three ways it ends here.
  opening?: Opening;
  settleOpening: (id: string, how: 'answered' | 'dismissed' | 'stopped') => void;
}) {
  const model = models.selected;
  // On a developer's machine nobody knows the model either while the server is away. Voice goes on for the last one.
  const lastModel = useRef(model);
  if (model) lastModel.current = model;
  const spokenTo = lastModel.current;
  const voiceReady = !hasModelStatus || spokenTo?.state === 'ready';
  const stopVoice = useRef<StopVoice>(() => {});
  const [voiceActive, setVoiceActive] = useState(false);
  const audible = !!audio && (visible || voiceActive);
  const speech = useSpeech(audible);
  const submitted = useRef(new Map<string, number>());
  // Sent from here and not answered yet. The answer may have started or stopped the music.
  const asked = useRef(new Set<string>());
  const [songsOpen, setSongsOpen] = useState(false);
  useEffect(() => {
    music.wait(id, !!speech.playing);
    return () => music.wait(id, false);
  }, [id, speech.playing]);
  useEffect(() => {
    if (!voiceActive) return;
    music.lower(true);
    return () => music.lower(false);
  }, [voiceActive]);
  const recordings = useRef(new Map<string, string>());
  // What was said in the call that is on.
  const called = useRef(new Set<string>());
  const [, refreshRecordings] = useState(0);
  // A stable function, so reply feedback does not break the memoised reply rows. A 401 sends the page to log in.
  const latestRefresh = useRef(refresh);
  latestRefresh.current = refresh;
  const expireFeedback = useRef(() => latestRefresh.current(401)).current;
  const [unknownVoice, setUnknownVoice] = useState<string>();
  function clearRecordings() {
    for (const url of recordings.current.values()) URL.revokeObjectURL(url);
    recordings.current.clear();
  }
  useLayoutEffect(() => {
    const leave = () => {
      clearRecordings();
      refreshRecordings(value => value + 1);
    };
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      clearRecordings();
    };
  }, []);
  useLayoutEffect(() => {
    if (!audible) submitted.current.clear();
  }, [audible]);
  const path = `/conversations/${id}`;
  const [history, setHistory] = useState<History>();
  // MOMO-US-114: only the first message on the page that holds an unsaved kind of information gets the notice.
  const firstUnsaved = history?.replies.find(reply => reply.unsaved)?.reply_id;
  // Check the conversation's data version before restoring a draft from a previous visit.
  const restoring = saved?.dataVersion !== undefined && saved.dataVersion !== history?.dataVersion;
  const draft = restoring ? '' : (saved?.text ?? '');
  const replaced = restoring ? undefined : saved?.replaced;
  const input = useRef<HTMLTextAreaElement>(null);
  const [sending, setSending] = useState(false);
  // What the box waits for, and the message that is refused since then while an earlier try of it is checked.
  const underway = useRef<{ id: string; arrived: boolean; end: () => void }>(undefined);
  const refused = useRef<{ id: string; since: number }>(undefined);
  // The same for what was recorded: what to do as soon as the message is in the conversation.
  const arriving = useRef(new Map<string, () => void>()).current;
  const [submitting, setSubmitting] = useState(0);
  const [checkingTurn, setCheckingTurn] = useState(false);
  const turnRevision = useRef(0);
  const waiting =
    sending ||
    submitting > 0 ||
    checkingTurn ||
    !!history?.pending.some(turn => turn.state === 'queued' || turn.state === 'processing');
  const busy = waiting || voiceActive;
  useLayoutEffect(() => {
    reportActivity(id, busy);
  }, [id, busy, reportActivity]);
  // Not before the history is there: only then is it known whether a reply is on its way.
  const quiet = useQuietMoment(visible && history ? opening?.id : undefined, busy, draft);
  const [answeringId, setAnsweringId] = useState<string>();
  const answering = opening?.id === answeringId ? opening : undefined;
  function answer(id: string) {
    setAnsweringId(id);
    // The user pressed the button to answer, so the message box is where they want to be.
    input.current?.focus({ preventScroll: true });
  }
  const [call, setCall] = useState<CallState>();
  const {
    doing,
    tone,
    ready,
    notice: told,
    said
  } = usePetState(history, {
    waiting,
    listening: call === 'calling',
    reading: !!speech.playing,
    aloud: audible,
    calling: voiceActive
  });
  const [error, setError] = useState<UiKey>();
  const trouble = call === 'failed' || !!unknownVoice || !!error;
  const special = (history?.replies.at(-1)?.kind ?? 'normal') !== 'normal';
  useEffect(() => {
    if (!visible) return;
    perform?.({ state: { doing, tone }, ready, player: speech.player, notice: told, call, said, trouble, special });
  }, [visible, doing, tone, ready, speech.player, told, call, said, trouble, special, perform]);
  function changeDraft(text: string, replaced?: string) {
    saveDraft(text ? { text, dataVersion: history?.dataVersion, retry: saved?.retry, replaced } : undefined);
    setError(undefined);
  }
  // A phrase from the guide only fills the message box. Sending stays the user's decision.
  function fill(text: string, restore = false) {
    if (sending || restoring) return;
    changeDraft(text, restore ? undefined : (saved?.replaced ?? draft));
    requestAnimationFrame(() => {
      const box = input.current;
      if (!box) return;
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
    });
  }
  const [offline, setOffline] = useState(false);
  const load = useRef<() => void>(() => {});
  // A conversation opens with its newest messages (MOMO-US-001). This puts the ones before them above, when asked to, and
  // says whether it could.
  const loadEarlier = useRef(async () => true);
  const [readingEarlier, setReadingEarlier] = useState(false);
  // The replies were taken off the page and are being read again.
  const [refilling, setRefilling] = useState(false);
  const rewind = useRef<(working: boolean) => void>(() => {});
  const previousHistoryRevision = useRef(historyRevision);
  useLayoutEffect(() => {
    if (previousHistoryRevision.current === historyRevision) return;
    previousHistoryRevision.current = historyRevision;
    rewind.current(busy);
  }, [historyRevision, busy]);
  const controller = useRef<AbortController | null>(null);
  // The callback is scoped to this transcript's account and conversation for its entire lifetime.
  const handleRemoved = useRef(removed).current;
  useEffect(() => {
    const abort = new AbortController();
    controller.current = abort;
    let events: EventSource;
    let notificationCheck: { revision: number; timer: number } | undefined;
    let notified = -1;
    let version: number | undefined;
    let account: string | undefined;
    let cursor = 0,
      reading = false,
      queued = false;
    // Where the page starts, if there is something before it.
    let earlier: number | undefined;
    let historyEpoch = 0;
    let replies = new Map<string, Reply>();
    function forget() {
      historyEpoch++;
      replies.clear();
      cursor = 0;
      earlier = undefined;
    }
    function subscribe() {
      const stream = new EventSource(`${chatApi}${path}/events`);
      events = stream;
      notified = -1;
      stream.addEventListener('change', event => {
        if (stream !== events || abort.signal.aborted) return;
        try {
          const revision = JSON.parse((event as MessageEvent<string>).data).revision;
          if (Number.isSafeInteger(revision)) {
            notified = revision;
            if (notificationCheck && notified >= notificationCheck.revision) {
              clearTimeout(notificationCheck.timer);
              notificationCheck = undefined;
            }
          }
        } catch {
          // A damaged notification cannot replace the authenticated history read.
        }
        void read();
      });
      stream.addEventListener('account', event => {
        if (stream !== events || abort.signal.aborted) return;
        // The switches and the memory panel are read again every few seconds anyway.
        const { settings, conversations } = JSON.parse((event as MessageEvent<string>).data);
        const mark = `${settings}/${conversations}`;
        if (account !== undefined && account !== mark) changedElsewhere();
        account = mark;
      });
      stream.addEventListener('unavailable', () => {
        if (stream !== events || abort.signal.aborted) return;
        // The stream cannot distinguish an expired account from a removed conversation.
        // Stop capture and playback now, even if the authenticated history check takes time.
        stopVoice.current('gone');
        speech.stop();
        clearRecordings();
        refreshRecordings(value => value + 1);
        setOffline(true);
        stream.close();
        void read();
      });
      stream.onerror = () => {
        if (stream !== events || abort.signal.aborted) return;
        stopVoice.current('offline');
        setOffline(true);
        void read();
      };
    }
    function checkSubscription(revision: number) {
      // A proxy can keep a dead upstream stream open. Allow several 400 ms notification
      // cycles to catch up with a known HTTP revision before replacing that stream.
      const caughtUp = () => notified >= revision && events.readyState !== EventSource.CLOSED;
      if (notificationCheck !== undefined || caughtUp()) return;
      const timer = window.setTimeout(() => {
        notificationCheck = undefined;
        if (abort.signal.aborted || caughtUp()) return;
        events.close();
        subscribe();
      }, 1500);
      notificationCheck = { revision, timer };
    }
    function reset(status: number) {
      const missing = status === 404;
      if (abort.signal.aborted) return;
      clearTimeout(notificationCheck?.timer);
      events.close();
      abort.abort();
      setHistory(undefined);
      if (missing) handleRemoved();
      else refresh(status);
    }
    async function read() {
      if (abort.signal.aborted) return;
      if (reading) {
        queued = true;
        return;
      }
      reading = true;
      try {
        do {
          queued = false;
          const epoch = historyEpoch;
          const readingRevision = turnRevision.current;
          const from = cursor ? `after=${cursor}` : `before=${newest}`;
          // On a network that passes nothing this would be the last time the page reads.
          const answer = limit(30_000, abort.signal);
          const page = await api<History>(`${path}/turns?${from}`, 'GET', undefined, answer.signal).finally(answer.end);
          if (abort.signal.aborted) return;
          if (epoch !== historyEpoch) {
            queued = true;
            continue;
          }
          if (version !== undefined && version !== page.dataVersion) {
            // Drop buffered audio as soon as the old transcript becomes invalid, even if reloading stalls.
            speech.stop();
            clearRecordings();
            forget();
            version = page.dataVersion;
            setHistory(undefined);
            setError(undefined);
            stopVoice.current('changed');
            setUnknownVoice(undefined);
            submitted.current.clear();
            queued = true;
            continue;
          }
          version = page.dataVersion;
          for (const reply of page.replies) replies.set(reply.reply_id, reply);
          if (!cursor) earlier = page.earlier;
          cursor = page.cursor;
          if (page.more) {
            queued = true;
            continue;
          }
          const next = { ...page, earlier, replies: [...replies.values()] };
          setUnknownVoice(id =>
            id && [...next.pending, ...next.replies].some(t => t.client_message_id === id) ? undefined : id
          );
          setHistory(next);
          setRefilling(false);
          if (readingRevision === turnRevision.current) setCheckingTurn(false);
          checkSubscription(page.revision);
          setOffline(false);
        } while (queued);
      } catch (e) {
        if (abort.signal.aborted) return;
        // A server that is busy or restarting says 503. That ends nothing: the next read tries again.
        if (e instanceof RequestError && [401, 404, 410].includes(e.status)) reset(e.status);
        else {
          stopVoice.current('offline');
          setOffline(true);
        }
      } finally {
        reading = false;
      }
    }
    load.current = read;
    let goingBack = false;
    loadEarlier.current = async () => {
      if (earlier === undefined || goingBack) return true;
      goingBack = true;
      setReadingEarlier(true);
      const epoch = historyEpoch;
      const answer = limit(20_000, abort.signal);
      try {
        const page = await api<History>(`${path}/turns?before=${earlier}`, 'GET', undefined, answer.signal);
        if (abort.signal.aborted) return true;
        if (epoch !== historyEpoch || version !== page.dataVersion) {
          // Something was deleted meanwhile. The other read clears the page and starts again.
          void read();
          return true;
        }
        replies = new Map([...page.replies.map(reply => [reply.reply_id, reply] as const), ...replies]);
        earlier = page.earlier;
        const more = { earlier, replies: [...replies.values()] };
        setHistory(previous => previous && { ...previous, ...more });
        return true;
      } catch (e) {
        if (abort.signal.aborted) return true;
        if (!(e instanceof RequestError && [401, 404, 410].includes(e.status))) return false;
        reset(e.status);
        return true;
      } finally {
        answer.end();
        goingBack = false;
        if (!abort.signal.aborted) setReadingEarlier(false);
      }
    };
    rewind.current = working => {
      // Removing a conversation can also remove dependent replies in a different conversation.
      // Clear the incremental read cache, while leaving that conversation's requests and mic alone.
      for (const reply of replies.values()) submitted.current.delete(reply.client_message_id);
      forget();
      speech.stop();
      setRefilling(true);
      setHistory(previous => previous && { ...previous, replies: [], pending: [] });
      if (working) {
        turnRevision.current++;
        setCheckingTurn(true);
      }
      void read();
    };
    subscribe();
    // Lost notifications must not strand a committed turn.
    const timer = setInterval(read, 4000);
    window.addEventListener('focus', read);
    void read();
    return () => {
      clearInterval(timer);
      clearTimeout(notificationCheck?.timer);
      window.removeEventListener('focus', read);
      events.close();
      abort.abort();
    };
  }, [path, refresh, stopVoice, handleRemoved]);
  useEffect(() => {
    if (!history) return;
    if (speech.playing && !history.replies.some(r => r.reply_id === speech.playing)) speech.stop();
    // Paint the start of each new reply before requesting speech. Never read history on reconnect.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        for (const r of history.replies) {
          const sentAt = submitted.current.get(r.client_message_id);
          if (submitted.current.delete(r.client_message_id) && r.kind === 'normal' && audible)
            void speech.speak(r.reply_id, sentAt);
        }
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [history, audible]);
  // The answer to “不聊了” also ends the listening (MOMO-US-015).
  useEffect(() => {
    let leaving = false;
    for (const reply of history?.replies ?? [])
      if (called.current.delete(reply.client_message_id) && reply.leaving) leaving = true;
    if (leaving) stopVoice.current();
  }, [history]);
  useEffect(() => {
    let answered = false;
    for (const reply of history?.replies ?? []) if (asked.current.delete(reply.client_message_id)) answered = true;
    if (answered) music.refresh();
  }, [history]);
  useLayoutEffect(() => {
    if (!history || !saved) return;
    const next = reconcileDraft(saved, history);
    if (next !== saved) saveDraft(next);
  }, [history, saved, saveDraft]);
  useLayoutEffect(() => {
    // It is in the conversation, so nothing is left to wait for.
    for (const { client_message_id: client } of [...(history?.pending ?? []), ...(history?.replies ?? [])]) {
      arriving.get(client)?.();
      const message = underway.current;
      if (message?.id !== client) continue;
      message.arrived = true;
      message.end();
    }
  }, [history]);
  const canSend = agreed && !sending && !!draft.trim() && (!hasModelStatus || model?.state === 'ready');
  async function postTurn(
    message: ReturnType<typeof messageForDraft> & Pick<Transcript, 'mood'>,
    signal?: AbortSignal
  ) {
    const body = {
      ...message,
      ...(answering ? { opening: answering.id } : {}),
      ...(spokenTo?.provider === 'openai' ? { externalModel: spokenTo.model } : {}),
      ...(canPlay ? { player } : {})
    };
    if (canPlay) asked.current.add(message.client_message_id);
    if (audible) submitted.current.set(message.client_message_id, Date.now());
    await api(`${path}/turns`, 'POST', body, signal);
    if (answering) settleOpening(answering.id, 'answered');
  }
  function checkTurn() {
    // A history read started before the acknowledgement may not contain the accepted turn yet.
    turnRevision.current++;
    setCheckingTurn(true);
    load.current();
  }
  function voiceChanged(active: boolean) {
    setVoiceActive(active);
    if (active) beginActivity(id, reason => stopVoice.current(reason));
    else releaseVoice(id);
  }
  function callChanged(active: boolean) {
    called.current.clear();
    if (active) speaker.beginIdentityCall();
    else speaker.endIdentityCall();
    reportCall(id, active);
  }
  function rememberRecording(client: string, recording: Blob) {
    const previous = recordings.current.get(client);
    if (previous) URL.revokeObjectURL(previous);
    recordings.current.set(client, URL.createObjectURL(recording));
    refreshRecordings(value => value + 1);
  }
  function forgetRecording(client: string) {
    const url = recordings.current.get(client);
    if (!url) return;
    URL.revokeObjectURL(url);
    recordings.current.delete(client);
    refreshRecordings(value => value + 1);
  }
  const submitVoice: VoiceSubmit = async ({ text, mood }, recording, recordingSignal, keep) => {
    // A dispatched turn survives mute and hangup. Never turn a lost acknowledgement into a draft, and only a recording
    // tries again, with the same number.
    const message = messageForDraft({ text });
    rememberRecording(message.client_message_id, recording);
    called.current.add(message.client_message_id);
    const signal = controller.current?.signal;
    setSubmitting(count => count + 1);
    const post = (withdrawn?: AbortSignal) => {
      const answer = limit(30_000, signal);
      // It may have come through all the same, so this ends like a lost answer: the page says that it is not sure.
      withdrawn?.addEventListener('abort', answer.end, { signal: answer.signal });
      return postTurn({ ...message, ...(mood && { mood }) }, answer.signal).finally(answer.end);
    };
    try {
      const arrived = new Promise<void>(resolve => arriving.set(message.client_message_id, resolve));
      await (keep ? Promise.race([arrived, keep(post)]) : post());
      spoke(message.client_message_id);
    } catch (error) {
      forgetRecording(message.client_message_id);
      if (!signal?.aborted) {
        // A server has no other model to be in conflict with. It refuses a number while it checks an earlier try of it.
        if (!serverBuild && error instanceof RequestError && error.status === 409) {
          submitted.current.delete(message.client_message_id);
          // A late rejection still needs a notice. The model is not asked for again then: what is being said by now may
          // already be for another one.
          if (recordingSignal.aborted) notify.failed(uiText(language, 'priorVoiceRejected'));
          else {
            setError('modelConflict');
            models.recheck();
          }
        } else setUnknownVoice(message.client_message_id);
      }
      throw error;
    } finally {
      arriving.delete(message.client_message_id);
      if (!signal?.aborted) checkTurn();
      setSubmitting(count => count - 1);
    }
  };
  async function send(event: FormEvent) {
    event.preventDefault();
    if (!canSend || !saved || !controller.current) return;
    const message = messageForDraft(saved);
    beginActivity(id);
    input.current?.focus({ preventScroll: true });
    saveDraft({ ...saved, retry: message });
    setSending(true);
    setError(undefined);
    const { signal } = controller.current;
    const answer = limit(20_000, signal);
    const sent = { id: message.client_message_id, arrived: false, end: answer.end };
    underway.current = sent;
    const before = refused.current;
    refused.current = undefined;
    try {
      await postTurn(message, answer.signal);
      spoke(message.client_message_id);
      if (signal.aborted) return;
      saveDraft();
    } catch (e) {
      if (signal.aborted) return;
      if (sent.arrived) return spoke(message.client_message_id);
      if (e instanceof RequestError && [401, 404, 410].includes(e.status)) {
        if (e.status === 404) handleRemoved();
        else refresh(e.status);
        return;
      }
      if (localChat && e instanceof RequestError && e.status === 409) {
        // A server refuses a number only while it checks an earlier try of it. Under a new one the message would be there
        // twice. A check is over after 13 s at the latest, even if the server went down in the middle. What is refused
        // for longer than that never got in, and never will under this number.
        const { client_message_id: number } = message;
        const since = before?.id === number ? before.since : performance.now();
        if (serverBuild && performance.now() - since < 20_000) {
          refused.current = { id: number, since };
          return;
        }
        submitted.current.delete(message.client_message_id);
        saveDraft({ ...saved, retry: undefined });
        setError('modelConflict');
        models.recheck();
        return;
      }
      if (e instanceof RequestError && e.code === 'notice_needed') {
        // The notice changed while this page was open. Reading the account again brings it up.
        submitted.current.delete(message.client_message_id);
        saveDraft({ ...saved, retry: undefined });
        changedElsewhere();
        return;
      }
    } finally {
      answer.end();
      underway.current = undefined;
      if (!signal.aborted) checkTurn();
      setSending(false);
    }
  }
  async function showEarlier() {
    if (!(await loadEarlier.current())) notify.failed(uiText(language, 'earlierFailed'));
  }
  const alert = error ?? (!sending && saved?.retry?.input === draft ? 'submitUnknown' : undefined);
  async function resume(client: string) {
    beginActivity(id);
    setSubmitting(count => count + 1);
    try {
      await api(`${path}/turns/${client}/resume`, 'POST');
    } catch {
      notify.failed(uiText(language, 'retryUnknown'));
    } finally {
      checkTurn();
      setSubmitting(count => count - 1);
    }
  }
  async function cancel(client: string) {
    try {
      await api(`${path}/turns/${client}`, 'DELETE');
    } catch {
      notify.failed(uiText(language, 'stopFailed'));
    }
    load.current();
  }
  return (
    <>
      <div className="thread-body" style={visible ? undefined : { display: 'none' }}>
        <ProtectionNotice language={language} text={notice} open={openProtection} />
        {offline && <p role="status">{uiText(language, 'recovering')}</p>}
        {opening && quiet && !answering && (
          <OpeningCard
            opening={opening}
            answer={() => answer(opening.id)}
            dismiss={() => settleOpening(opening.id, 'dismissed')}
            stop={() => settleOpening(opening.id, 'stopped')}
          />
        )}
        <MessageLog
          history={history}
          settled={!!history && !refilling}
          readingEarlier={readingEarlier}
          showEarlier={showEarlier}
          sending={sending}
          language={language}
          small={small}
        >
          {!history ? (
            <p>{uiText(language, 'reading')}</p>
          ) : (
            !history.replies.length &&
            !history.pending.length && (
              <div className="welcome">
                <MessageCircle size={36} />
                <h2>{uiText(language, 'emptyTitle')}</h2>
                <p>
                  {uiText(
                    language,
                    !localChat ? 'syntheticEmpty' : model?.provider === 'ollama' ? 'localEmpty' : 'assistant'
                  )}
                </p>
              </div>
            )
          )}
          {history?.replies.map(item => {
            const playing = speech.playing === item.reply_id;
            const unsavedNotice = item.unsaved && item.reply_id === firstUnsaved;
            const readable = audible && item.kind === 'normal';
            const pending = readable && submitted.current.has(item.client_message_id);
            return (
              <ReplyMessage
                key={item.reply_id}
                item={item}
                language={language}
                recordingUrl={recordings.current.get(item.client_message_id)}
                expire={expireFeedback}
                unsavedNotice={unsavedNotice}
                openNote={openNote}
                playing={playing}
                // An outside voice takes seconds to answer, so the text never waits for it.
                narration={
                  audio === 'external' ? undefined : pending ? 'pending' : playing ? speech.narration : undefined
                }
                read={
                  readable && (audio === 'synthetic' || playing)
                    ? () => (playing ? speech.stop() : void speech.speak(item.reply_id))
                    : undefined
                }
              />
            );
          })}
          {history?.pending.map(item => (
            <PendingMessage
              key={item.client_message_id}
              item={item}
              local={localChat}
              language={language}
              resume={resume}
              cancel={cancel}
            />
          ))}
        </MessageLog>
        {alert && <p role="alert">{uiText(language, alert)}</p>}
        {unknownVoice && <p role="alert">{uiText(language, 'voiceUnknown')}</p>}
        {canPlay && visible && <MusicBar language={language} open={songsOpen} />}
        {answering && <Answering opening={answering} cancel={() => setAnsweringId(undefined)} />}
        <form className="composer" onSubmit={send}>
          <div className="composer-text" data-text={draft}>
            <textarea
              ref={input}
              aria-label={visible ? uiText(language, 'message') : undefined}
              aria-describedby={`composer-hint-${id}`}
              placeholder={
                !visible
                  ? undefined
                  : localChat
                    ? uiText(language, 'localPlaceholder', { name: agent?.name ?? 'Momo' })
                    : uiText(language, 'syntheticPlaceholder')
              }
              value={draft}
              maxLength={maxLength}
              rows={1}
              readOnly={sending || restoring}
              onChange={e => changeDraft(e.target.value)}
              onKeyDown={e => {
                if (e.key !== 'Enter' || e.shiftKey) return;
                // The keyboard on a screen has no Shift + Enter, so there it is a new line and the button sends. A real
                // one at such a device looks the same from here, and has Ctrl or Cmd to send with.
                if (onlyFingers() && !e.ctrlKey && !e.metaKey) return;
                if (!e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
                  e.preventDefault();
                  if (!e.repeat) e.currentTarget.form?.requestSubmit();
                }
              }}
            />
          </div>
          <div className="composer-tools">
            <button
              type="button"
              className="guide-toggle"
              aria-label={uiText(language, 'phraseGuide')}
              aria-expanded={guide}
              onClick={() => (guide ? setGuide(false) : openGuide())}
            >
              {uiText(language, 'phraseGuide')}
            </button>
            {canPlay && <MusicToggle language={language} open={songsOpen} toggle={setSongsOpen} />}
            <VoiceInput
              language={language}
              cancel={stopVoice}
              submit={submitVoice}
              onActiveChange={voiceChanged}
              onCallChange={callChanged}
              onStateChange={setCall}
              allowed={voiceReady ? voiceEnabled : false}
              offline={offline}
              shown={!!history && !restoring && !sending && voiceReady}
              scope={`${spokenTo?.provider ?? 'synthetic'}/${spokenTo?.model ?? 'rules'}/${history?.dataVersion}`}
              visible={visible}
              speaker={speaker}
              speakerEnabled={speakerEnabled}
              onSpeakerChanged={onSpeakerChanged}
              speakerModel={speakerModel}
              playing={!!speech.playing}
            />
            {replaced && !sending && (
              <button type="button" className="restore-draft" onClick={() => fill(replaced, true)}>
                {uiText(language, 'restoreDraft')}
              </button>
            )}
            <span id={`composer-hint-${id}`} className="composer-hint">
              {sending ? (
                <span role="status">{uiText(language, 'sending')}</span>
              ) : draft.length >= maxLength - 200 ? (
                <span className="character-count" data-full={draft.length === maxLength}>
                  {draft.length} / {maxLength}
                </span>
              ) : (
                !onlyFingers() && <span className="keyboard-hint">{uiText(language, 'sendHint')}</span>
              )}
            </span>
            <button type="submit" className="btn primary" aria-label={uiText(language, 'send')} disabled={!canSend}>
              {sending ? <LoaderCircle size={19} className="chat-spinner" /> : <ArrowUp size={20} />}
            </button>
          </div>
        </form>
      </div>
      {visible && guide && <PhraseGuide pick={fill} close={() => setGuide(false)} disabled={sending || restoring} />}
    </>
  );
}

// `atPet`: opened at the address of the pet (MOMO-US-608). In its window on the desktop that is the same chat, small, with
// the cat below it, and what only the full page has is a click away. In a browser the cat sits on the full page.
export default function Chat({ atPet = false }: { atPet?: boolean }) {
  const pet = atPet && !!shell;
  const language = useUiLanguage();
  const [talkOpen, setTalkOpen, showTalk] = usePetOpen();
  const [catShown, showCat] = usePetShown();
  const pagePet = localChat && !pet && catShown;
  const [act, perform] = useState<Act>({ state: { doing: 'idle' }, ready: false, trouble: false, special: false });
  const models = useLocalModel();
  const [account, setAccount] = useState<Account | null>();
  const selected = models.selected;
  // With an external reply model the server may still load a local safety model on this request.
  const warmModel =
    selected && selected.provider !== 'openai' && selected.state === 'ready' && selected.warmup
      ? `${selected.provider}/${selected.model}`
      : undefined;
  useEffect(() => {
    if (!account?.user || !warmModel) return;
    const warm = () => {
      if (!document.hidden) void api('/model/warmup', 'POST').catch(() => {});
    };
    warm();
    document.addEventListener('visibilitychange', warm);
    return () => document.removeEventListener('visibilitychange', warm);
  }, [account?.user, warmModel]);
  useMusicOf(account?.music && account.user);
  const accountUser = useRef<string | undefined>(undefined);
  const [revision, bump] = useState(0);
  const [historyRevision, invalidateHistory] = useState(0);
  const [error, setError] = useState<UiKey>();
  // The account was asked for and no answer came yet.
  const [unreachable, setUnreachable] = useState(false);
  const [receipt, setReceipt] = useState<Receipt>();
  const [audio, setAudio] = useState<SpeechMode>(false);
  const [speech, setSpeech] = useState<SpeechState>({
    available: false,
    enabled: false,
    mode: localChat ? 'local' : 'synthetic'
  });
  const [speechRevision, refreshSpeech] = useState(0);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>();
  const [speakerModel, setSpeakerModel] = useState<SpeakerModel>();
  const speakerStore = useRef(new Map<string, SpeakerVerifier>()).current;
  const [, refreshSpeaker] = useState(0);
  function speakerFor(user: string, id: string) {
    const key = `${user}/${id}`;
    let speaker = speakerStore.get(key);
    if (!speaker) {
      speaker = new SpeakerVerifier();
      speaker.setIdentityConversation(id === '__new__' ? undefined : id);
      speakerStore.set(key, speaker);
    }
    return speaker;
  }
  const [callThreads, setCallThreads] = useState<Record<string, boolean>>({});
  const voiceOwner = useRef<{ id: string; stop: StopVoice } | undefined>(undefined);
  const stopVoice = useRef<StopVoice>(reason => {
    const owner = voiceOwner.current;
    voiceOwner.current = undefined;
    owner?.stop(reason);
  }).current;
  // Keep a transcript mounted only while displayed or while it is still handling a turn or a call.
  const [activeThreads, setActiveThreads] = useState<Record<string, number>>({});
  const activityOrder = useRef(0);
  // Where somebody spoke or wrote last.
  const used = useRef<string>(undefined);
  const beginActivity = useRef((id: string, stop?: StopVoice) => {
    used.current = id;
    if (!stop) stopVoice('other');
    else if (voiceOwner.current?.id !== id) stopVoice();
    if (stop) voiceOwner.current = { id, stop };
    const order = ++activityOrder.current;
    setActiveThreads(previous => ({ ...previous, [id]: order }));
  }).current;
  const releaseVoice = useRef((id: string) => {
    if (voiceOwner.current?.id === id) voiceOwner.current = undefined;
  }).current;
  const reportActivity = useRef((id: string, busy: boolean) => {
    setActiveThreads(previous => {
      if (busy) {
        // A turn discovered in history must not take precedence over a newly started conversation.
        return id in previous ? previous : { ...previous, [id]: 0 };
      }
      if (!(id in previous)) return previous;
      const updated = { ...previous };
      delete updated[id];
      return updated;
    });
  }).current;
  const reportCall = useRef((id: string, calling: boolean) => {
    // On the phone the cat needs no page to read along. What it says stands in a bubble, and that leads back.
    if (pet && calling) showTalk(false);
    setCallThreads(previous => {
      if (calling) {
        if (previous[id]) return previous;
        return { ...previous, [id]: true };
      }
      if (!previous[id]) return previous;
      const updated = { ...previous };
      delete updated[id];
      return updated;
    });
  }).current;
  const [editing, setEditing] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [renewingCode, setRenewingCode] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [contactLater, setContactLater] = useState(false);
  const [codeMissed, setCodeMissed] = useState<CodeMissed>();
  const [restricted, setRestricted] = useState(false);
  const { notice, filing } = useNotice(language);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [protectionOpen, setProtectionOpen] = useState(false);
  const rest = useRestReminder(account?.user);
  // The login ended but the person did not leave: `expiredUser` keeps their unsent text for this tab until a login
  // as the same account (MOMO-US-014). Another account never sees it, and a logout or reload drops it.
  const expiredUser = useRef<string | undefined>(undefined);
  const [expired, setExpired] = useState(false);
  const [creating, setCreating] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  // Memory suggestions waiting for a decision (MOMO-US-113), reported by the memory panel from its own list.
  const [pending, setPending] = useState<PendingReview>();
  // MOMO-US-308: what Momo asked, and the one dealt with on this page.
  const [asked, setAsked] = useState<Opening>();
  const [settled, setSettled] = useState<string>();
  const hearOpening = useRef((next?: Opening) =>
    setAsked(previous => (previous?.id === next?.id && previous?.body === next?.body ? previous : next))
  ).current;
  const [reveal, setReveal] = useState<{ id?: string; at: number }>();
  // To the memory panel, or to one part of it.
  const openPanel = useCallback(
    (id?: string) => {
      if (pet) openChatPage();
      setMenuOpen(false);
      setGuide(false);
      setInspectorOpen(true);
      setReveal({ id, at: Date.now() });
    },
    [pet]
  );
  // A suggestion that waits, or what a reply says it kept (MOMO-US-115).
  const openMemory = useCallback((id: string) => openPanel(candidateElementId(id)), [openPanel]);
  const sidebar = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const petEntry = useRef<HTMLButtonElement>(null);
  // Keep unsent text in this tab only. Account changes and data deletion clear it.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  // The same for a complaint that is not sent yet (MOMO-US-505). It is not about what is remembered, so it stays when one
  // thing was forgotten in another window. Reading the account again shows whether anybody else is there now, or nobody.
  const complaint = useRef<{ user: string; draft?: ComplaintDraft }>(undefined);
  // Kept here, so the guide stays open across conversations and a visit to the memory page.
  const [guide, setGuide] = useState(false);
  // First-run explanation (MOMO-US-112): saving, a failed save, a decision made in another window, and the one
  // reminder. The memory page is reloaded after a choice so it shows the state the user just selected.
  const [onboardingBusy, setOnboardingBusy] = useState(false);
  const [onboardingFailed, setOnboardingFailed] = useState(false);
  const [memoryHint, setMemoryHint] = useState(false);
  const [memoryRevision, reloadMemory] = useState(0);
  const changedElsewhere = useRef(() => bump(i => i + 1)).current;
  const onboardingState = useRef<Account['onboarding'] | undefined>(undefined);
  onboardingState.current = account?.onboarding;
  const hinting = useRef(false);
  const { thread } = useParams();
  const navigate = useNavigate();
  const openChatPage = () => shell?.openChat();
  useEffect(() => {
    if (!atPet || pet) return;
    showCat(true);
    navigate(chatPath, { replace: true });
  }, [atPet, pet]);
  useEffect(() => {
    const page = document.documentElement;
    const previous = { title: document.title, lang: page.lang };
    return () => {
      document.title = previous.title;
      page.lang = previous.lang;
    };
  }, []);
  // Until somebody is in, each step of getting in names the page itself. A notice to agree to first is such a step too.
  const outside = account === null;
  const title = account && !account.agreed ? accessCopy[language].agree.title : uiText(language, 'chat');
  useEffect(() => {
    if (!outside) document.title = `${title} · Momo`;
    // A screen reader picks its voice by this, and a browser what to translate.
    document.documentElement.lang = language;
  }, [language, outside, title]);
  useEffect(() => {
    if (reveal) return revealElement(reveal.id);
  }, [reveal]);
  const reloadAccount = useRef(() => {
    stopVoice('gone');
    setActiveThreads({});
    setCallThreads({});
    setVoiceEnabled(false);
    setSpeakerModel(undefined);
    for (const speaker of speakerStore.values()) {
      speaker.clear();
      speaker.setEnabled(false);
    }
    speakerStore.clear();
    refreshSpeaker(value => value + 1);
    setAudio(false);
    setSpeech({ available: false, enabled: false, mode: localChat ? 'local' : 'synthetic' });
    setEditing(false);
    setChangingPassword(false);
    setRenewingCode(false);
    setContactOpen(false);
    setContactLater(false);
    setCodeMissed(undefined);
    setRestricted(false);
    setProtectionOpen(false);
    setMenuOpen(false);
    setInspectorOpen(false);
    setPending(undefined);
    setReveal(undefined);
    setGuide(false);
    setOnboardingFailed(false);
    setMemoryHint(false);
    accountUser.current = undefined;
    setAccount(undefined);
    bump(i => i + 1);
  }).current;
  const refresh = useRef((status?: number) => {
    const user = accountUser.current ?? expiredUser.current;
    if (status === 401 && user) {
      expiredUser.current = user;
      setExpired(true);
    } else {
      expiredUser.current = undefined;
      setExpired(false);
      setDrafts({});
    }
    reloadAccount();
  }).current;
  // For the memory panel. They stay the same, so that it is not drawn again with each letter somebody types.
  const closeMemory = useRef(() => {
    setMenuOpen(false);
    setInspectorOpen(false);
    setReveal(undefined);
    toggle.current?.focus();
  }).current;
  const forgetSpeaker = useRef((person: string) => {
    for (const speaker of speakerStore.values()) speaker.removeIdentityPerson(person);
    refreshSpeaker(value => value + 1);
  }).current;
  const afterDeletion = useRef((receipt: Receipt, scope: { key: string; item?: string }) => {
    announceChange();
    setReceipt(receipt);
    if (scope.key === 'all') {
      clearRest();
      refresh();
    } else if (scope.key === 'people' && scope.item) forgetSpeaker(scope.item);
  }).current;
  const discardConversation = useRef(async (user: string, id: string) => {
    if (accountUser.current !== user) return;
    if (voiceOwner.current?.id === id) stopVoice('gone');
    const key = `${user}/${id}`;
    for (const currentSpeaker of speakerStore.values()) currentSpeaker.removeIdentityConversation(id);
    const speaker = speakerStore.get(key);
    speaker?.clear();
    speaker?.setEnabled(false);
    speakerStore.delete(key);
    // Also remove persistent candidates and bindings whose source was deleted.
    await removeSpeakerIdentityConversation(user, id);
    if (accountUser.current !== user) return;
    refreshSpeaker(value => value + 1);
    reportCall(id, false);
    setActiveThreads(previous => {
      const updated = { ...previous };
      delete updated[id];
      return updated;
    });
    setDrafts(previous => {
      const updated = { ...previous };
      delete updated[`${user}/${id}`];
      return updated;
    });
    setAccount(previous =>
      previous?.user === user
        ? { ...previous, conversations: previous.conversations.filter(item => item.id !== id) }
        : previous
    );
    invalidateHistory(i => i + 1);
    bump(i => i + 1);
  }).current;
  // A window or a notice over the menu or the panel is not outside it: closing that leads back there.
  const over = (event: Event) => (event.target as Element).closest?.('[role$="dialog"], [data-slot="toast-region"]');
  // Only on a phone does the panel cover the chat. Beside it, closing changes nothing.
  useEffect(() => {
    if (!inspectorOpen) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && !menuOpen && !over(event)) closeMemory();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [inspectorOpen, menuOpen, closeMemory]);
  useEffect(() => {
    if (!menuOpen) return;
    function closeOutside(event: Event) {
      if (!sidebar.current?.contains(event.target as Node) && !over(event)) setMenuOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || over(event)) return;
      setMenuOpen(false);
      toggle.current?.focus();
    }
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
      document.removeEventListener('keydown', escape);
    };
  }, [menuOpen]);
  useEffect(() => {
    const controller = new AbortController();
    // A server that is busy or restarting, or no network, ends nothing: neither the login nor the text nobody has sent
    // yet.
    keepAsking<Account>('/conversations', controller.signal, () => setUnreachable(true))
      .then(data => {
        if (controller.signal.aborted) return;
        setUnreachable(false);
        if (accountUser.current !== undefined && accountUser.current !== data.user) {
          stopVoice('gone');
          setAudio(false);
          setVoiceEnabled(false);
          setSpeakerModel(undefined);
          for (const speaker of speakerStore.values()) {
            speaker.clear();
            speaker.setEnabled(false);
          }
          speakerStore.clear();
          refreshSpeaker(value => value + 1);
          setEditing(false);
          setDrafts({});
          setActiveThreads({});
          setCallThreads({});
        }
        accountUser.current = data.user;
        expiredUser.current = undefined;
        setExpired(false);
        const ids = new Set(data.conversations.map(item => item.id));
        if (voiceOwner.current && !ids.has(voiceOwner.current.id)) stopVoice('gone');
        setActiveThreads(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => ids.has(id))));
        setCallThreads(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => ids.has(id))));
        const draftKeys = new Set(data.conversations.map(item => `${data.user}/${item.id}`));
        setDrafts(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => draftKeys.has(key))));
        if (complaint.current?.user !== data.user) complaint.current = undefined;
        setAccount(data);
        setError(undefined);
      })
      .catch(e => {
        if (controller.signal.aborted) return;
        setUnreachable(false);
        // The login of the account on the page ended, and this read was the first to hear of it.
        if (accountUser.current !== undefined && e instanceof RequestError && e.status === 401) return refresh(401);
        stopVoice('gone');
        setActiveThreads({});
        setCallThreads({});
        accountUser.current = undefined;
        setRestricted(e instanceof RequestError && e.code === 'new_password_needed');
        setAccount(null);
        if (e instanceof RequestError && e.code === 'new_password_needed') return;
        if (e instanceof RequestError && e.status === 401 && expiredUser.current) return;
        expiredUser.current = undefined;
        setExpired(false);
        setDrafts({});
        complaint.current = undefined;
        if (!(e instanceof RequestError && e.status === 401)) setError('accountUnavailable');
      });
    return () => controller.abort();
  }, [revision, stopVoice]);
  useEffect(() => {
    const bus = new BroadcastChannel(accountChannel);
    bus.onmessage = event => {
      if (event.data?.tab === tabId) return;
      if (event.data?.type === 'speech') {
        // Stop first, then read the current consent. Drafts and microphone sessions are independent.
        setAudio(false);
        refreshSpeech(version => version + 1);
        return;
      }
      if (event.data?.type === 'agent' || event.data?.type === 'onboarding') {
        // Reload metadata without unmounting an open thread or discarding its draft.
        bump(i => i + 1);
        return;
      }
      if (event.data?.type === 'conversation') {
        invalidateHistory(i => i + 1);
        bump(i => i + 1);
        return;
      }
      setReceipt(undefined);
      refresh(expiredUser.current ? 401 : undefined);
    };
    return () => bus.close();
  }, [refresh]);
  // The pet shows the newest conversation and has no list to go back to another. So it stays with one that has a call, a
  // text not sent yet or an answer on its way, also when a phone or a device starts a newer one meanwhile.
  const shown = useRef<string>(undefined);
  const kept = !pet
    ? // At the address without a conversation the page shows the newest too. It stays with the one somebody spoke or wrote
      // in, also once the answer is there, because they want to read it. The list leads to the others.
      account?.conversations.find(({ id }) => id === shown.current && id === used.current)
    : (account?.conversations.find(({ id }) => callThreads[id]) ??
      account?.conversations.find(
        ({ id }) => id === shown.current && (id in activeThreads || drafts[`${account.user}/${id}`])
      ));
  const current = thread ? account?.conversations.find(c => c.id === thread) : (kept ?? account?.conversations[0]);
  shown.current = current?.id;
  // After the login, the notice and the first choices, what was pressed is gone. What comes instead takes the focus.
  const place = account && `${current ? 'chat' : 'welcome'} ${account.agreed}`;
  const center = useRef<HTMLElement>(null);
  const greeting = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (place && pressed() && document.activeElement === document.body) (greeting.current ?? center.current)?.focus();
  }, [place]);
  useEffect(() => {
    if (!pet) return;
    const hide = () => stopVoice();
    window.addEventListener('momo-hidden', hide);
    return () => window.removeEventListener('momo-hidden', hide);
  }, [pet, stopVoice]);
  // Closed or not, these have to be seen: the login, why replies stopped, a notice to agree to, a call for help.
  const urgent =
    account === null ? 'login' : (account?.stopped ?? (account?.agreed === false ? 'agree' : current && act.notice));
  useEffect(() => {
    if (urgent) showTalk();
  }, [urgent, showTalk]);
  useEffect(() => {
    if (act.trouble) showTalk();
  }, [act.trouble, showTalk]);
  // A question about this conversation does not outlive it, nor the login.
  const ask = useAsk(`${account?.user}/${current?.id}`);
  const activeSpeaker = account ? speakerFor(account.user, current?.id ?? '__new__') : undefined;
  // The pet's window does not show it yet: others may be looking at that screen.
  const opening = !pet && account?.agreed !== false && asked?.id !== settled ? asked : undefined;
  // Gone from the page at once. If the server did not hear of it, it comes back.
  async function settleOpening(id: string, how: 'answered' | 'dismissed' | 'stopped') {
    setSettled(id);
    try {
      if (how === 'dismissed') await post(`/greeting/${id}/dismiss`);
      if (how === 'stopped') {
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
        await api('/greeting', 'PUT', { enabled: false, timezone });
        notify.done(openingCopy[language].stopped);
      }
    } catch (e) {
      // Answered or put away in another window already.
      if (e instanceof RequestError && e.status === 404) return;
      setSettled(undefined);
      if (e instanceof RequestError && e.status === 401) refresh(401);
      else notify.failed(channelsCopy[language].operationFailed);
    }
  }
  function saveDraft(draftKey: string, next?: Draft) {
    setDrafts(previous => {
      const updated = { ...previous };
      if (next) updated[draftKey] = next;
      else delete updated[draftKey];
      return updated;
    });
  }
  // A committed reply or a memory switch can change the role color without a profile edit.
  function openAgent() {
    if (localChat) bump(i => i + 1);
    setEditing(true);
  }
  function openGuide() {
    setGuide(true);
    setMenuOpen(false);
    setInspectorOpen(false);
  }
  // Starting a conversation while the explanation is still open counts as skipping it. It changes no switch.
  async function create(settled = false) {
    if (creating) return;
    setCreating(true);
    setMenuOpen(false);
    // Whoever starts a new one wants to see it, also when the answer that it is there gets lost.
    used.current = undefined;
    try {
      if (!settled && account?.onboarding === 'pending') {
        await post('/onboarding', { action: 'skip' });
        announceChange('onboarding');
      }
      const { id } = await post<{ id: string }>('/conversations');
      // Without it in the list the page would show the welcome screen until the list has been read again.
      const made = { id, created_at: new Date().toISOString(), client: 'web' as const, name: null };
      setAccount(previous => previous && { ...previous, conversations: [made, ...previous.conversations] });
      navigate(pet ? petPath : `${chatPath}/${id}`);
      bump(i => i + 1);
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) refresh(401);
      // What this login still needs shows once the account has been read again.
      else if (e instanceof RequestError && accessErrors.some(reason => reason === e.code)) bump(i => i + 1);
      else if (e instanceof RequestError && e.status === 429) notify.failed(accountCopy[language].limited);
      else {
        // It may have been made all the same. Then it shows once the list has been read again.
        bump(i => i + 1);
        notify.failed(uiText(language, 'createConversationFailed'));
      }
    } finally {
      setCreating(false);
    }
  }
  async function start(choice: OnboardingChoice) {
    if (onboardingBusy || creating) return;
    setOnboardingBusy(true);
    setOnboardingFailed(false);
    try {
      await api('/onboarding', 'POST', choice);
      announceChange('onboarding');
    } catch (e) {
      if (e instanceof RequestError && e.status === 409) {
        // Another window decided first. Show what is in force instead of claiming this selection was saved.
        notify.info(onboardingText(language, localChat).resolved);
        reloadMemory(value => value + 1);
        bump(i => i + 1);
      } else if (e instanceof RequestError && e.status === 401) refresh(401);
      else setOnboardingFailed(true);
      setOnboardingBusy(false);
      return;
    }
    setOnboardingBusy(false);
    setAccount(previous => (previous ? { ...previous, onboarding: 'done' } : previous));
    reloadMemory(value => value + 1);
    await create(true);
  }
  // The page asks once per accepted message while the reminder is still open. The server decides whether this
  // message qualifies and claims the reminder atomically, so two windows never both show it.
  async function spoke(client: string) {
    if (onboardingState.current !== 'skipped' || hinting.current) return;
    hinting.current = true;
    try {
      const { show } = await api<OnboardingHintResult>('/onboarding/hint', 'POST', { client_message_id: client });
      if (show) {
        setMemoryHint(true);
        setAccount(previous => (previous ? { ...previous, onboarding: 'done' } : previous));
      }
    } catch {
      // The reminder is a convenience. A failed request never interrupts the chat.
    } finally {
      hinting.current = false;
    }
  }
  async function remove() {
    if (!current || !account) return;
    const sure = await ask({
      title: uiText(language, 'removeConversation'),
      text: uiText(language, 'removeConfirm', { time: when(language, current.created_at) }),
      confirm: uiText(language, 'remove'),
      cancel: uiText(language, 'cancel'),
      danger: true
    });
    if (!sure) return;
    if (voiceOwner.current?.id === current.id) stopVoice();
    setMenuOpen(false);
    try {
      await api(`/conversations/${current.id}`, 'DELETE');
      await discardConversation(account.user, current.id);
      announceChange('conversation');
      navigate(chatPath);
      notify.done(uiText(language, 'removed'));
    } catch {
      notify.failed(uiText(language, 'removeFailed'));
    }
  }
  async function logout() {
    stopVoice();
    try {
      await api('/logout', 'POST');
      announceChange();
      setReceipt(undefined);
      navigate(pet ? petPath : chatPath);
      refresh();
    } catch {
      notify.failed(uiText(language, 'logoutFailed'));
    }
  }
  // What the closed card would say: its words in a call, about the microphone and about whose voice this is.
  const said = current && act.said;
  const petState: PetState = current ? act.state : { doing: 'idle', tone: account?.stopped && 'gentle' };
  const signs = current
    ? [
        ...(act.call && act.call !== 'failed' ? [callSign(language, act.call)] : []),
        ...(act.player ? [uiText(language, 'syntheticVoice')] : [])
      ]
    : !account && unreachable
      ? [uiText(language, 'unreachable')]
      : [];
  return (
    <>
      <main className="shell chat-page" data-pet={pet || undefined} data-closed={(pet && !talkOpen) || undefined}>
        {receipt && <Progress receipt={receipt} close={() => setReceipt(undefined)} />}
        {error && <p role="alert">{uiText(language, error)}</p>}
        {account === undefined ? (
          unreachable ? (
            <p role="status">{uiText(language, 'unreachable')}</p>
          ) : (
            uiText(language, 'connecting')
          )
        ) : !account ? (
          <>
            <Login
              key={String(restricted)}
              refresh={reloadAccount}
              codeMissed={setCodeMissed}
              models={models}
              watching={notice}
              language={language}
              expired={expired}
              restricted={restricted}
            />
            {/* Around the chat in the pet's window there is only the desktop, and the site's first page has them. */}
            {!pet && <Filing filing={filing} />}
          </>
        ) : (
          <div className="chat-frame" data-guide={guide ? 'open' : undefined}>
            <aside ref={sidebar} className="chat-sidebar" data-open={menuOpen || undefined}>
              <div className="sidebar-topline">
                <div className="sidebar-agent">
                  <img src={momoCat} width="34" height="34" alt="" />
                  <b>{account.agent?.name ?? 'Momo'}</b>
                </div>
                {!serverBuild && (
                  <a
                    className="sidebar-annotation"
                    href="/review/labels.html"
                    target="_blank"
                    rel="noreferrer"
                    title={language === 'zh-CN' ? '在新标签打开标注' : 'Open annotation in a new tab'}
                  >
                    {language === 'zh-CN' ? '标注' : 'Labels'} ↗
                  </a>
                )}
                <button
                  className="menu-toggle"
                  ref={toggle}
                  aria-expanded={menuOpen}
                  aria-controls="chat-drawer"
                  aria-label={uiText(language, 'chatMenu')}
                  onClick={() => setMenuOpen(!menuOpen)}
                >
                  {menuOpen ? <X size={19} /> : <Menu size={19} />}
                </button>
              </div>
              {/* The menu button opens all of this on a phone. On wider screens the wrapper has no box of its own. */}
              <div className="sidebar-drawer" id="chat-drawer">
                <div className="sidebar-settings">
                  <LanguagePicker language={language} />
                  {!localChat ? (
                    <span className="sidebar-mode">{uiText(language, 'simulated')}</span>
                  ) : (
                    hasModelStatus && <ModelPicker models={models} language={language} />
                  )}
                </div>
                <button
                  className="btn primary new-thread"
                  onClick={() => void create()}
                  disabled={creating}
                  aria-label={uiText(language, 'newConversation')}
                  title={uiText(language, 'newConversation')}
                >
                  {creating ? <LoaderCircle size={18} className="chat-spinner" /> : <Plus size={18} />}
                  <span>{uiText(language, 'newConversation')}</span>
                </button>
                {localChat && (
                  <button
                    ref={petEntry}
                    className="pet-entry"
                    aria-pressed={catShown}
                    onClick={() => {
                      setMenuOpen(false);
                      showCat(!catShown);
                    }}
                  >
                    <Cat size={17} />
                    {petCopy[language].entry}
                  </button>
                )}
                <div className="chat-menu">
                  <nav aria-label={uiText(language, 'conversations')}>
                    {account.conversations.map(item => (
                      <button
                        key={item.id}
                        aria-current={item.id === current?.id}
                        onClick={() => {
                          setMenuOpen(false);
                          navigate(`${chatPath}/${item.id}`);
                        }}
                      >
                        <MessageCircle size={16} />
                        {when(language, item.created_at)}
                        {item.client && item.client !== 'web' && (
                          <small className="conversation-origin">
                            {item.name ?? devicesCopy[language].clients[item.client]}
                          </small>
                        )}
                        {callThreads[item.id] && (
                          <span className="conversation-call" aria-hidden="true" title={uiText(language, 'callActive')}>
                            <Phone size={15} />
                          </span>
                        )}
                        {item.id !== current?.id && drafts[`${account.user}/${item.id}`] && (
                          <small>{uiText(language, 'draft')}</small>
                        )}
                      </button>
                    ))}
                  </nav>
                  <ChannelsPanel
                    key={speechRevision}
                    user={account.user}
                    callActive={!!(current?.id && callThreads[current.id])}
                    onAudio={setAudio}
                    onSpeech={setSpeech}
                    onInput={setVoiceEnabled}
                    reset={refresh}
                    speaker={activeSpeaker ?? speakerFor(account.user, '__new__')}
                    conversationId={current?.id}
                    speakerEnabled={activeSpeaker?.enabled ?? false}
                    onSpeakerEnabled={enabled => {
                      activeSpeaker?.setEnabled(enabled);
                      refreshSpeaker(value => value + 1);
                    }}
                    onSpeakerChanged={() => refreshSpeaker(value => value + 1)}
                    onSpeakerModel={setSpeakerModel}
                    onOpening={hearOpening}
                  />
                  {current && (
                    <button onClick={remove}>
                      <Trash2 size={16} />
                      {uiText(language, 'removeConversation')}
                    </button>
                  )}
                  <div className="sidebar-bottom">
                    {account.agent && (
                      <button onClick={openAgent}>
                        <Settings2 size={16} />
                        {uiText(language, 'agentSettings')}
                      </button>
                    )}
                    <button
                      className="inspector-toggle"
                      onClick={() => (inspectorOpen ? closeMemory() : openPanel())}
                      aria-expanded={inspectorOpen}
                      aria-controls="memory-inspector"
                    >
                      <Brain size={16} />
                      <span>{uiText(language, 'memoryData')}</span>
                    </button>
                    {localChat && (
                      <button onClick={() => setDevicesOpen(true)}>
                        <MonitorSmartphone size={16} />
                        {devicesCopy[language].open}
                      </button>
                    )}
                    {localChat && (
                      <button onClick={() => setChangingPassword(true)}>
                        <KeyRound size={16} />
                        {accountCopy[language].password.open}
                      </button>
                    )}
                    {localChat && (
                      <button onClick={() => setRenewingCode(true)}>
                        <LifeBuoy size={16} />
                        {accessCopy[language].code.open}
                      </button>
                    )}
                    <button className="logout" onClick={logout}>
                      <LogOut size={16} />
                      <span>{uiText(language, 'logout', { user: account.user.replace(/^local:/, '') })}</span>
                    </button>
                  </div>
                </div>
              </div>
            </aside>
            {editing && account.agent && (
              <AgentPanel
                key={account.user}
                agent={account.agent}
                speech={speech}
                speechChanged={enabled => {
                  setSpeech(previous => ({ ...previous, enabled }));
                  setAudio(enabled ? speech.mode : false);
                }}
                close={() => setEditing(false)}
                saved={agent => {
                  setAccount({ ...account, agent });
                  setEditing(false);
                  announceChange('agent');
                }}
                voiceChanged={agent => {
                  setAccount({ ...account, agent });
                  announceChange('agent');
                  // Another service may read from now on. Ask who it is and whether the consent still holds.
                  refreshSpeech(version => version + 1);
                  announceChange('speech');
                }}
              />
            )}
            {protectionOpen && (
              <ProtectionPanel
                key={account.user}
                language={language}
                stopped={account.stopped}
                saved={complaint.current?.draft}
                keep={draft => {
                  complaint.current = { user: account.user, draft };
                }}
                expire={() => refresh(401)}
                close={() => setProtectionOpen(false)}
                contact={
                  account.contact &&
                  (() => {
                    setProtectionOpen(false);
                    setContactOpen(true);
                  })
                }
                logout={() => {
                  setProtectionOpen(false);
                  void logout();
                }}
                deleteData={() => {
                  setProtectionOpen(false);
                  openPanel(deleteAllId);
                }}
              />
            )}
            {devicesOpen && (
              <DevicesPanel
                key={account.user}
                language={language}
                expire={() => refresh(401)}
                close={() => setDevicesOpen(false)}
              />
            )}
            {changingPassword && (
              <PasswordPanel
                key={account.user}
                language={language}
                expire={() => refresh(401)}
                close={() => setChangingPassword(false)}
              />
            )}
            {contactOpen && (
              <ContactPanel
                key={account.user}
                language={language}
                expire={() => refresh(401)}
                saved={() => {
                  setAccount(previous => previous && { ...previous, contact: 'given' });
                  announceChange('agent');
                }}
                close={() => setContactOpen(false)}
              />
            )}
            {renewingCode && (
              <RecoveryCodePanel
                key={account.user}
                language={language}
                expire={() => refresh(401)}
                close={() => setRenewingCode(false)}
              />
            )}
            <section ref={center} className="chat-center" tabIndex={-1} aria-label={uiText(language, 'chat')}>
              {pet && (
                <div className="pet-bar">
                  <b>{account.agent?.name ?? 'Momo'}</b>
                  <button type="button" onClick={openChatPage}>
                    <Maximize2 size={15} />
                    {petCopy[language].chatPage}
                  </button>
                  <button type="button" aria-label={petCopy[language].close} onClick={() => setTalkOpen(false)}>
                    <X size={17} />
                  </button>
                </div>
              )}
              {account.agreed === false && (
                <AgreeNotice
                  key={account.user}
                  language={language}
                  agreed={() => {
                    setAccount(previous => previous && { ...previous, agreed: true });
                    announceChange('agent');
                  }}
                  expire={() => refresh(401)}
                />
              )}
              {pending && <PendingNotice pending={pending} open={openMemory} />}
              {!current ? (
                <div className="welcome">
                  <img src={momoCat} alt="" width="52" height="52" />
                  <h2 ref={greeting} tabIndex={-1}>
                    {uiText(language, 'welcome', { name: account.agent?.name ?? 'Momo' })}
                  </h2>
                  {localChat ? (
                    <>
                      {hasModelStatus && <ModelPicker models={models} language={language} />}
                      <p>{uiText(language, 'assistant')}</p>
                    </>
                  ) : (
                    <p>{uiText(language, 'syntheticAssistant')}</p>
                  )}
                  <ProtectionNotice language={language} text={notice} open={() => setProtectionOpen(true)} />
                  {account.onboarding === 'pending' ? (
                    <Onboarding
                      language={language}
                      local={localChat}
                      busy={onboardingBusy || creating}
                      failed={onboardingFailed}
                      start={choice => void start(choice)}
                      skip={() => void create()}
                    />
                  ) : (
                    <>
                      <button className="btn primary" onClick={() => void create()} disabled={creating}>
                        {uiText(language, 'startChat')}
                      </button>
                    </>
                  )}
                </div>
              ) : null}
              {account.conversations.map(item => {
                const visible = item.id === current?.id;
                if (!visible && !(item.id in activeThreads)) return null;
                const draftKey = `${account.user}/${item.id}`;
                const threadSpeaker = speakerFor(account.user, item.id);
                return (
                  <Transcript
                    key={draftKey}
                    id={item.id}
                    visible={visible}
                    saved={drafts[draftKey]}
                    saveDraft={next => saveDraft(draftKey, next)}
                    refresh={refresh}
                    removed={() => discardConversation(account.user, item.id)}
                    historyRevision={historyRevision}
                    audio={audio}
                    voiceEnabled={voiceEnabled}
                    beginActivity={beginActivity}
                    reportActivity={reportActivity}
                    reportCall={reportCall}
                    releaseVoice={releaseVoice}
                    speaker={threadSpeaker}
                    speakerEnabled={threadSpeaker.enabled}
                    onSpeakerChanged={() => refreshSpeaker(value => value + 1)}
                    speakerModel={speakerModel}
                    models={models}
                    agent={account.agent}
                    language={language}
                    guide={guide}
                    setGuide={setGuide}
                    openGuide={openGuide}
                    spoke={client => void spoke(client)}
                    openProtection={() => setProtectionOpen(true)}
                    openNote={openMemory}
                    notice={notice}
                    agreed={account.agreed !== false}
                    changedElsewhere={changedElsewhere}
                    canPlay={!!account.music}
                    small={pet}
                    perform={pet || pagePet ? perform : undefined}
                    opening={opening}
                    settleOpening={(id, how) => void settleOpening(id, how)}
                  />
                );
              })}
              {guide && !current && <PhraseGuide close={() => setGuide(false)} disabled />}
              {account.stopped && (
                <StoppedNotice language={language} reason={account.stopped} appeal={() => setProtectionOpen(true)} />
              )}
              {rest.hours !== undefined && (
                <StandingNotice
                  id="rest"
                  text={fill(protectionCopy[language].rest.text, { hours: rest.hours })}
                  close={{ label: protectionCopy[language].rest.dismiss, run: rest.dismiss }}
                />
              )}
              {account.contact === 'check' && !contactOpen && !contactLater && (
                <StandingNotice
                  id="contact-check"
                  text={contactCopy[language].reminder.text}
                  action={{ label: contactCopy[language].reminder.open, run: () => setContactOpen(true) }}
                  close={{ label: contactCopy[language].reminder.later, run: () => setContactLater(true) }}
                />
              )}
              {codeMissed && (
                <StandingNotice
                  id="recovery-code"
                  text={accessCopy[language].code.missed[codeMissed]}
                  action={{
                    label: accessCopy[language].code.open,
                    run: () => {
                      setCodeMissed(undefined);
                      setRenewingCode(true);
                    }
                  }}
                  close={{ label: accessCopy[language].code.missed.close, run: () => setCodeMissed(undefined) }}
                />
              )}
              {memoryHint && (
                <StandingNotice
                  id="memory-hint"
                  text={onboardingText(language, localChat).hint.text}
                  action={{
                    label: onboardingText(language, localChat).hint.open,
                    run: () => {
                      setMemoryHint(false);
                      openPanel();
                    }
                  }}
                  close={{ label: onboardingText(language, localChat).hint.dismiss, run: () => setMemoryHint(false) }}
                />
              )}
            </section>
            {!pet && (
              <aside
                id="memory-inspector"
                className="memory-inspector"
                tabIndex={-1}
                data-open={inspectorOpen || undefined}
                aria-label={uiText(language, 'memoryData')}
              >
                <MemoryPanel
                  key={`${account.user}/${memoryRevision}`}
                  user={account.user}
                  close={closeMemory}
                  onPending={setPending}
                  speakerModel={speakerModel}
                  speakerPersonRemoved={forgetSpeaker}
                  deleted={afterDeletion}
                />
              </aside>
            )}
          </div>
        )}
        {pet && !talkOpen && (said || signs.length > 0) && (
          <button
            type="button"
            className="pet-sign"
            data-call={current && act.call}
            data-said={said ? '' : undefined}
            aria-live="polite"
            onClick={() => setTalkOpen(true)}
          >
            {said && <span>{said}</span>}
            {signs.length > 0 && <small>{signs.join(' · ')}</small>}
          </button>
        )}
        {pagePet && account && (
          <PagePet
            language={language}
            name={account.agent?.name ?? 'Momo'}
            state={petState}
            ready={!current || act.ready}
            player={act.player}
            aside={
              !!account.stopped ||
              account.agreed === false ||
              (current ? act.special : account.onboarding === 'pending')
            }
            hide={() => {
              showCat(false);
              petEntry.current?.focus();
            }}
          />
        )}
        {pet && (
          <Pet
            state={petState}
            ready={current ? act.ready : account !== undefined}
            player={act.player}
            open={talkOpen}
            label={petCopy[language].cat(account?.agent?.name ?? 'Momo')}
            poke={() => setTalkOpen(!talkOpen)}
          />
        )}
      </main>
      <Overlays />
    </>
  );
}
