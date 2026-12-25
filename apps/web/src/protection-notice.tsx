import { Bot } from 'lucide-react';
import { stopAppeals, type StopReason } from '@meetmomo/momo-contract';
import { protectionCopy } from './protection-copy';
import type { UiLanguage } from './i18n';

// Presentational parts of user protection (MOMO-US-013). They read nothing from the page or the network.
export const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? `{${name}}`));

// Shown on every conversation page and the welcome screen. The button is the first of the two steps to the panel.
// On a server the line follows who can read along at the moment (MOMO-US-503), so the page passes it in.
export function ProtectionNotice({ language, text, open }: { language: UiLanguage; text: string; open: () => void }) {
  return (
    <div className="ai-notice" role="note">
      <Bot size={16} aria-hidden="true" />
      <span>{text}</span>
      <button type="button" onClick={open}>
        {protectionCopy[language].entry}
      </button>
    </div>
  );
}

// On top of the chat for as long as the replies are stopped (MOMO-US-013 AC6, 510). Writing stays possible, so that a
// message in need still gets help.
export function StoppedNotice({
  language,
  reason,
  appeal
}: {
  language: UiLanguage;
  reason: StopReason;
  appeal: () => void;
}) {
  const text = protectionCopy[language].stopped;
  return (
    <div className="memory-hint stopped-notice" role="status">
      <p>{text[reason]}</p>
      {stopAppeals[reason] && (
        <div>
          <button type="button" className="btn secondary" onClick={appeal}>
            {text.appeal}
          </button>
        </div>
      )}
    </div>
  );
}

export function RestReminder({
  language,
  hours,
  dismiss
}: {
  language: UiLanguage;
  hours: number;
  dismiss: () => void;
}) {
  const text = protectionCopy[language].rest;
  return (
    <div className="memory-hint rest-reminder" role="status">
      <p>{fill(text.text, { hours })}</p>
      <div>
        <button type="button" className="btn secondary" onClick={dismiss}>
          {text.dismiss}
        </button>
      </div>
    </div>
  );
}
