import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { fetch as streamingFetch } from 'expo/fetch';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import {
  signupNoticeVersion,
  type AgentProfile,
  type AppTokens,
  type ComplaintRecord,
  type Conversations,
  type DeletionReceipt,
  type NoticeState,
  type RecoveryCode,
  type SignupState
} from '@meetmomo/momo-contract';
import { check, touch, type CodeMissed, type Draft, type RestRecord } from '@meetmomo/momo-wording';
import type { Vouched } from './apple.ts';
import { apiClient, Failure, type Fetch } from './client.ts';
import type { DraftBox } from './conversation.ts';
import { crashReport } from './crash.ts';
import { voice } from '../modules/voice/index.ts';

// What the whole app shares: the login, what is kept on this phone, and which stage it is in (MOMO-US-611).
if (!globalThis.crypto?.randomUUID)
  Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: Crypto.randomUUID }, configurable: true });

const extra = Constants.expoConfig!.extra as { server: string; apple?: boolean; watch?: boolean };
// The only server this app talks to, which has the web page too.
export const { server } = extra;
export const version = Constants.expoConfig!.version!;
const platform = Platform.OS === 'ios' ? 'ios' : 'android';
export { platform };
// Whether this build may ask Apple who somebody is (MOMO-US-615).
export const withApple = platform === 'ios' && !!extra.apple;
// Whether the watch app came along (MOMO-US-609). Android has none.
export const withWatch = platform === 'ios' && !!extra.watch;

// Everything kept here is in the system's safe storage, does not move to another phone and is in no backup. Readable
// after the first unlock, because a call goes on while the phone is locked.
const options = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
async function load<T>(name: string): Promise<T | undefined> {
  const text = await SecureStore.getItemAsync(name, options).catch(() => null);
  return text ? (JSON.parse(text) as T) : undefined;
}
const save = (name: string, value: unknown) =>
  value === undefined
    ? SecureStore.deleteItemAsync(name, options)
    : SecureStore.setItemAsync(name, JSON.stringify(value), options);

// `user` goes along when asking how far the deletion is.
export type Receipt = DeletionReceipt & { user: string };
export type Stage = 'opening' | 'signed_out' | 'signed_in' | 'outdated' | 'deleted';
type State = {
  stage: Stage;
  // The login ended by itself, so the login page says why and the user comes back to where they were.
  expired: boolean;
  // Logged out on this phone, and the server did not confirm it. The login page says so until somebody logs in.
  untold?: boolean;
  account?: Conversations;
  // Whether staff can read along at the moment (MOMO-US-503). Unknown until the server has said so.
  staff?: boolean;
  // Who may sign up, and how (MOMO-US-615). Unknown until the server has said so.
  signup?: SignupState;
  // Apple vouches for somebody who has no account yet. Kept only until they have signed up or gone back.
  vouched?: Vouched;
  // Given out after a first login and shown this once (MOMO-US-509). It is never stored here.
  recoveryCode?: string;
  // No answer came about it, so there may be one that nobody has seen.
  codeMissed?: CodeMissed;
  last?: string;
  receipt?: Receipt;
  // Hours of use without a break, when it is time to say so (MOMO-US-013).
  rest?: number;
};
let state: State = { stage: 'opening', expired: false };
const listeners = new Set<() => void>();
const set = (change: Partial<State>) => {
  state = { ...state, ...change };
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const current = () => state;
export const useApp = () => useSyncExternalStore(subscribe, current);

const app = `${platform}/${version}`;
export const client = apiClient({
  server,
  app,
  fetch: streamingFetch as unknown as Fetch,
  vault: { read: () => load<AppTokens>('tokens'), write: tokens => save('tokens', tokens) },
  ended(why) {
    if (why === 'app_outdated') set({ stage: 'outdated' });
    // It was ended by logging out, so there is nothing to explain.
    else if (leaving) signedOut(false);
    else if (!erasing) set({ stage: 'signed_out', expired: true });
  }
});
// Somebody is logging out, which can take long. From then on nothing of theirs is written to this phone any more.
let leaving: object | undefined;

// What was typed and not sent, the latest few. The user name says whose they are.
type Drafts = { user: string; drafts: [id: string, draft: Draft][] };
let writing = Promise.resolve();
const kept = async () => (await load<Drafts>('drafts')) ?? { user: '', drafts: [] };
export const drafts: DraftBox = {
  async read(id) {
    await writing;
    return (await kept()).drafts.find(([key]) => key === id)?.[1];
  },
  write(id, draft) {
    writing = writing
      .catch(() => {})
      .then(async () => {
        if (leaving) return;
        const { user, drafts } = await kept();
        const others = drafts.filter(([key]) => key !== id).slice(0, 4);
        // The login may have ended while it was being sent. It is still the same person's.
        await save('drafts', {
          user: (await client.user()) ?? user,
          drafts: draft ? [[id, draft], ...others] : others
        });
      });
    return writing;
  }
};

// What is being typed on a page of the settings. `known` is what was saved when that began, and what went out since then
// without a clear answer: one of them is what the server has, unless somebody else changed it. In memory only.
const unsaved = new Map<string, { user: string; draft: unknown }>();
const draftOn = <Draft>(page: string) => ({
  read() {
    const kept = unsaved.get(page);
    return kept && kept.user === state.account?.user ? (kept.draft as Draft) : undefined;
  },
  // When the page goes away. Whoever goes back gives it up. Whose login has ended finds it again, unless the app was closed.
  leave(draft?: Draft) {
    const { expired, account } = state;
    if (draft && expired && account) unsaved.set(page, { user: account.user, draft });
    else unsaved.delete(page);
  }
});
// About Momo. `voice`: once one is picked.
type Written = Pick<AgentProfile, 'name' | 'description' | 'style'>;
export type ProfileDraft = { known: Written[]; now: Written & Pick<AgentProfile, 'voice'> };
export const profileDraft = draftOn<ProfileDraft>('momo');
// Another emergency contact (MOMO-US-404).
export type ContactDraft = { known: Invited['contact'][]; now: Invited['contact'] };
export const contactDraft = draftOn<ContactDraft>('contact');

// A complaint that was written and not sent, as the web page keeps it (MOMO-US-505). In memory only: until it is sent, they
// log out or somebody else logs in. `about`: the stop it was written under.
export type ComplaintDraft = Pick<ComplaintRecord, 'kind' | 'category'> & {
  text: string;
  about?: ComplaintRecord['category'];
};
let unfiled: ComplaintDraft | undefined;
export const complaintDraft = {
  read: () => unfiled,
  keep: (draft?: ComplaintDraft) => void (unfiled = draft)
};

// A crash is written down as it happens and told the next time the app is open and logged in (MOMO-US-614).
const errors = (globalThis as { ErrorUtils?: { getGlobalHandler(): Handler; setGlobalHandler(next: Handler): void } })
  .ErrorUtils;
type Handler = (error: unknown, fatal?: boolean) => void;
const usual = errors?.getGlobalHandler();
export function noteCrash(error: unknown) {
  try {
    const about = { app, system: `${platform} ${Platform.Version}`, phone: voice.phone };
    SecureStore.setItem('crash', JSON.stringify(crashReport(error, about)), options);
  } catch {
    // Reporting must not get in the way of what comes next.
  }
}
errors?.setGlobalHandler((error, fatal) => {
  if (fatal) noteCrash(error);
  usual?.(error, fatal);
});
async function tellCrash() {
  const crash = await load<object>('crash');
  if (!crash) return;
  try {
    await client.call('POST', '/crashes', crash);
  } catch (error) {
    // Told another time, unless the server will never take it.
    if (error instanceof Failure && error.retry) return;
  }
  await save('crash', undefined);
}

// iOS keeps the keychain when an app is removed. Installed again, perhaps by someone else, it starts from nothing.
async function freshInstall() {
  const mark = new File(Paths.document, 'installed');
  if (mark.exists) return;
  for (const name of ['tokens', 'drafts', 'agreed', 'rest', 'crash', 'receipt']) await save(name, undefined);
  mark.create();
}

// An export that was being shared when the system closed the app.
function dropExports() {
  try {
    for (const file of Paths.cache.list()) if (/^momo-.*\.json$/.test(file.name)) file.delete();
  } catch {
    // Tried again the next time the app opens.
  }
}
// The conversation whose call button was just tapped. A link from elsewhere can open the call page too, and must not
// turn on the microphone.
let tapped: string | undefined;
export const dial = (conversation: string) => void (tapped = conversation);
export function dialed(conversation: string) {
  const yes = tapped === conversation;
  tapped = undefined;
  return yes;
}

export async function askNotice() {
  // What was true a while ago may not be now.
  set({
    staff: await client.open<NoticeState>('GET', '/notice').then(
      ({ staff }) => staff,
      () => undefined
    )
  });
}
// Without an answer the page goes on offering what it knew before. Knowing nothing yet, it has to say so: this tells why.
export async function askSignup(): Promise<Failure | undefined> {
  try {
    set({ signup: await client.open<SignupState>('GET', '/register') });
  } catch (error) {
    // An older server has no signup for phones.
    if (error instanceof Failure && !error.retry) set({ signup: undefined });
    else if (!state.signup) return error instanceof Failure ? error : new Failure('offline', true);
  }
}
// The app shows the notice it was built with. Once the server has a newer one, only a newer app can sign anybody up.
export const signupOffered = ({ signup }: State) =>
  !signup?.open ? 'closed' : signup.notice === signupNoticeVersion ? 'open' : 'outdated';
export async function open() {
  void askNotice();
  await freshInstall().catch(() => {});
  dropExports();
  const receipt = await load<Receipt>('receipt');
  if (await client.user()) {
    void tellCrash();
    return set({ stage: 'signed_in', receipt });
  }
  set({ stage: receipt ? 'deleted' : 'signed_out', receipt });
}
// Right after a login, asked for in one way after the other while no answer comes. Without the password the server gives a
// code only to whoever has none yet, which is everybody after a first login.
type CodeRequest = { password?: string };
async function newCode(ways: CodeRequest[]): Promise<{ code?: string; missed?: boolean }> {
  for (const way of ways)
    try {
      return { code: (await client.call<RecoveryCode>('POST', '/recovery-code', way)).code };
    } catch (error) {
      if (!way.password && error instanceof Failure && !error.retry) return {};
    }
  return { missed: ways.length > 0 };
}
// The name whose new password got no clear answer. It may be set all the same.
let unrecovered: string | undefined;
type Way = Parameters<typeof client.enter>[0];
type Body = { user?: string; [field: string]: unknown };
async function enter(way: Way, body: Body, clientName: string, ways: CodeRequest[] = [{}]) {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const name = await client.enter(way, { ...body, clientName, timezone: timeZone });
  leaving = undefined;
  // Someone else's drafts are none of this account's business.
  await writing.catch(() => {});
  const same = (state.account?.user ?? (await kept()).user) === name;
  if (!same) {
    unsaved.clear();
    unfiled = undefined;
    await save('drafts', undefined);
  }
  // A code stands in for a password, and with Apple there is none.
  const { code, missed } = await newCode(way.endsWith('/apple') ? [] : ways);
  // A recovery whose answer got lost may have used up the code they have. Only they know whether it did, so none is made
  // unasked.
  const used = unrecovered !== undefined && unrecovered === body.user;
  if (used) unrecovered = undefined;
  set({
    stage: 'signed_in',
    expired: false,
    untold: undefined,
    account: undefined,
    last: same ? state.last : undefined,
    recoveryCode: code,
    codeMissed: code ? undefined : used ? 'used' : missed ? 'unseen' : undefined,
    vouched: undefined
  });
}
export const signIn = (user: string, password: string, clientName: string) =>
  enter('/login', { user, password }, clientName);
// `false`: Apple vouches for them, but they have no account yet. The signup page goes on from there.
export async function signInWithApple({ token, nonce, at }: Vouched, clientName: string) {
  try {
    await enter('/login/apple', { token, nonce }, clientName);
    return true;
  } catch (error) {
    if (!(error instanceof Failure) || error.code !== 'signup_needed') throw error;
    const offered = signupOffered(state);
    if (offered === 'closed') throw error;
    // Nobody is to agree to a notice that no longer holds.
    if (offered === 'outdated') throw new Failure('notice_changed', false);
    set({ vouched: { token, nonce, at } });
    return false;
  }
}
export const forgetVouched = () => set({ vouched: undefined });

// What an invitation asks for on top (MOMO-US-404).
export type Invited = { invitation: string; birthDate: string; contact: { name: string; phone: string } };
const agreement = { notice: signupNoticeVersion, agreed: true };
// The name whose signup ended without a clear no. It may have worked all the same.
let unanswered: string | undefined;
export async function signUp(user: string, password: string, invited: Invited | undefined, clientName: string) {
  try {
    // A new account has no code but the one whose answer got lost.
    await enter('/register', { user, password, ...invited, ...agreement }, clientName, [{}, { password }]);
  } catch (error) {
    const code = error instanceof Failure ? error.code : undefined;
    // An invitation is looked at before the name, and the signup that worked has used it up.
    if (unanswered === user && (code === 'name_taken' || code === 'invitation_refused'))
      return enter('/login', { user, password }, clientName).catch((failed: unknown) => {
        throw failed instanceof Failure && failed.code === 'wrong_password' ? error : failed;
      });
    if (!(error instanceof Failure) || error.retry) unanswered = user;
    throw error;
  }
}
// The same for a new password with the recovery code: the try that worked has used the code up. Then this logs in, and the
// code that comes with that takes nothing away, because nobody has seen the one before it.
export async function recover(user: string, code: string, next: string, clientName: string) {
  try {
    const fresh = await client.open<RecoveryCode>('POST', '/recover', { user, code, next });
    if (unrecovered === user) unrecovered = undefined;
    return fresh.code;
  } catch (error) {
    if (unrecovered === user && error instanceof Failure && error.code === 'wrong_password') {
      await enter('/login', { user, password: next }, clientName, [{ password: next }, { password: next }]).catch(
        (failed: unknown) => {
          throw failed instanceof Failure && failed.code === 'wrong_password' ? error : failed;
        }
      );
      return;
    }
    if (!(error instanceof Failure) || error.retry) unrecovered = user;
    throw error;
  }
}
export const signUpWithApple = ({ token, nonce }: Vouched, invited: Invited | undefined, clientName: string) =>
  enter('/register/apple', { token, nonce, ...invited, ...agreement }, clientName);
// An account that came with Apple has no password, so there is nothing to change and no code to keep. An older server does
// not say, and has only passwords.
export const hasPassword = ({ account }: State) => !!account && (account.signIn?.includes('password') ?? true);
export const usesApple = ({ account }: State) => !!account?.signIn?.includes('apple');
export const codeKept = () => set({ recoveryCode: undefined, codeMissed: undefined });
export async function signOut() {
  const mine = (leaving = {});
  try {
    // Before the server is told, which may take long and not outlive the app, and again for an export made meanwhile.
    await clear();
    const heard = await client.logout();
    // Somebody has logged in meanwhile. What is here now is theirs.
    if (leaving !== mine) return;
    await clear();
    signedOut(!heard);
  } finally {
    if (leaving === mine) leaving = undefined;
  }
}
const signedOut = (untold: boolean) =>
  set({
    stage: 'signed_out',
    expired: false,
    untold,
    account: undefined,
    last: undefined,
    rest: undefined,
    recoveryCode: undefined,
    codeMissed: undefined
  });
async function clear() {
  stretch = undefined;
  unsaved.clear();
  unfiled = undefined;
  dropExports();
  // What was typed just before is on its way there.
  await writing.catch(() => {});
  for (const name of ['drafts', 'agreed', 'rest']) await save(name, undefined);
}
export async function reloadAccount() {
  void askNotice();
  const account = await client.call<Conversations>('GET', '/conversations');
  // Somebody else may have logged in while it was on its way (MOMO-US-604).
  if (account.user === (await client.user())) set({ account });
}
// The name, the introduction, the style and the voice. What the server answers holds from here on, also in the titles.
// `speechReceiver`: where the text of replies goes with that voice, as the user has just read it (MOMO-US-411).
type AgentEdit = Pick<AgentProfile, 'name' | 'description' | 'style' | 'voice' | 'version'> & {
  speechReceiver?: string;
};
export async function saveAgent(edit: AgentEdit) {
  const user = await client.user();
  const agent = await client.call<AgentProfile>('PUT', '/agent', edit);
  if (state.account?.user === user) set({ account: { ...state.account!, agent } });
}
// Another emergency contact, whom they have told (MOMO-US-404). That there is one is all that stays here.
export async function saveContact(contact: Invited['contact']) {
  const user = await client.user();
  await client.call('PUT', '/contact', { contact, agreed: true });
  if (state.account?.user === user) set({ account: { ...state.account!, contact: 'given' } });
}
// Where it matters what kind of account it is, and the list of conversations may not have got an answer.
export const knowAccount = async () => {
  if (!state.account) await reloadAccount();
};
export const visited = (last: string | undefined) => set({ last });

// Who may turn this account's recordings into text, as the user last agreed on this phone.
export const agreed = {
  // Only their own word counts. Another account on this phone has agreed to nothing.
  async read() {
    const record = await load<{ user: string; receiver: string }>('agreed');
    return record && record.user === (await client.user()) ? record : undefined;
  },
  async write(receiver: string) {
    const user = await client.user();
    if (!leaving) await save('agreed', { user, receiver });
  }
};

// The whole account is gone, and with it every login. Only the receipt stays, to see how far the deletion is.
async function erased(receipt: Receipt) {
  await save('receipt', receipt);
  // Before the logout, which may not outlive the app, and after it, as in `signOut`.
  await clear();
  await client.logout();
  await clear();
  set({ stage: 'deleted', receipt, account: undefined, last: undefined, expired: false, rest: undefined });
}
// The server has deleted the logins some time before its answer is here, because it still talks to Apple. What the pages
// ask meanwhile is refused, and that is no reason to say that the login expired.
let erasing = false;
export async function eraseAll(ask: () => Promise<Receipt>) {
  erasing = true;
  try {
    await erased(await ask());
  } catch (error) {
    if (!(await client.user())) set({ stage: 'signed_out', expired: true });
    throw error;
  } finally {
    erasing = false;
  }
}
export async function forgetReceipt() {
  await save('receipt', undefined);
  set({ stage: 'signed_out', receipt: undefined });
}

// Continuous use, judged by touches and calls: an account name and three times, and nothing about what is said.
let stretch: RestRecord | undefined;
export async function active() {
  const user = state.stage === 'signed_in' && state.account?.user;
  if (!user) return;
  stretch ??= await load<RestRecord>('rest');
  if (leaving) return;
  const now = Date.now();
  const same = stretch?.user === user;
  const { record, hours } = check(stretch, user, now);
  if (hours) set({ rest: hours });
  // Touches are frequent. Every ten seconds is enough.
  if (hours || !same || !stretch || now < stretch.last || now - stretch.last > 10_000) {
    stretch = touch(record, user, now);
    await save('rest', stretch);
  }
}
export const rested = () => set({ rest: undefined });
