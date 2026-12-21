import { Bot } from 'lucide-react';
import { protectionCopy } from './protection-copy';
import type { UiLanguage } from './i18n';

// Presentational parts of user protection (MOMO-US-013). They read nothing from the page or the network.
export const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? `{${name}}`));

// Shown on every conversation page and the welcome screen. The button is the first of the two steps to the panel.
export function ProtectionNotice({ language, open }: { language: UiLanguage; open: () => void }) {
  const text = protectionCopy[language];
  return (
    <div className="ai-notice" role="note">
      <Bot size={16} aria-hidden="true" />
      <span>{text.notice}</span>
      <button type="button" onClick={open}>
        {text.entry}
      </button>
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
