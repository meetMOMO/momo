import { getLocales } from 'expo-localization';
import {
  accessCopy,
  accountWording,
  agentCopy,
  contactCopy,
  devicesCopy,
  displayCopy,
  memoryCopy,
  onboardingText,
  onboardingWording,
  onServer,
  pendingCopy,
  peopleCopy,
  protectionWording,
  signupCopy,
  uiWording,
  watchNotice,
  day as dayOf,
  when as at,
  type UiKey,
  type UiLanguage
} from '@meetmomo/momo-wording';
import { appCopy, type AppCopy } from './copy.ts';
import type { Failure } from './client.ts';

// The language follows the phone, which has its own setting per app. An app talks to a server, so the wording is the
// one a server's page has.
export const language: UiLanguage = getLocales()[0]?.languageCode === 'zh' ? 'zh-CN' : 'en';
export const own: AppCopy = appCopy[language];
export const account = onServer(accountWording)[language];
export const protection = onServer(protectionWording)[language];
export const access = accessCopy[language];
export const signup = signupCopy[language];
export const agreement = signup.notice;
export const contact = contactCopy[language];
export const agent = agentCopy[language];
// The line that is always there follows who can read along (MOMO-US-503).
export const noticeFor = (staff?: boolean) => (staff === undefined ? protection.notice : watchNotice(language, staff));
export const onboarding = onboardingText(onServer(onboardingWording)[language], true);
export const memory = memoryCopy[language];
export const people = peopleCopy[language];
export const pending = pendingCopy[language];
export const devices = devicesCopy[language];
export const display = displayCopy[language];
const table = onServer(uiWording)[language];
export const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? `{${name}}`));
export const ui = (key: UiKey, values: Record<string, string | number> = {}) => fill(table[key], values);

// Every code has its own sentence that says what to do. One this app does not know yet goes by `retry`.
export const failed = ({ code, retry }: Failure) =>
  (
    ({
      ...own.failures,
      ...own.apple.failures,
      ...own.watch.failures,
      notice_changed: own.signup.noticeChanged,
      unconfirmed: own.unconfirmed,
      export_cancelled: memory.exportCancelled,
      export_failed: memory.errors.exportFailed
    }) as Record<string, string>
  )[code] ?? (retry ? own.failures.busy : own.failures.refused);
export const when = (time: string) => at(language, time);
export const day = (time: string) => dayOf(language, time);
