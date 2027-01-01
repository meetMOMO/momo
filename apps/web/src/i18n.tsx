import { useEffect, useState } from 'react';
import { uiWording, type UiKey, type UiLanguage } from '@meetmomo/momo-wording';
import { forBuild } from './server-build';

export { serviceNames, spaced, uiWording, when, type UiKey, type UiLanguage } from '@meetmomo/momo-wording';
const storageKey = 'momo.ui.language';
const eventName = 'momo-ui-language';

const copy = forBuild(uiWording);

function readLanguage(): UiLanguage {
  try {
    const value = window.localStorage.getItem(storageKey);
    if (value === 'en' || value === 'zh-CN') return value;
    return navigator.language.toLowerCase().startsWith('en') ? 'en' : 'zh-CN';
  } catch {
    return 'zh-CN';
  }
}
export function useUiLanguage() {
  const [language, setLanguage] = useState<UiLanguage>(() =>
    typeof window === 'undefined' ? 'zh-CN' : readLanguage()
  );
  useEffect(() => {
    const update = () => setLanguage(readLanguage());
    window.addEventListener(eventName, update);
    return () => window.removeEventListener(eventName, update);
  }, []);
  return language;
}
export function setUiLanguage(language: UiLanguage) {
  try {
    window.localStorage.setItem(storageKey, language);
  } catch {
    /* private browsing */
  }
  window.dispatchEvent(new Event(eventName));
}
export function uiText(language: UiLanguage, key: UiKey, values: Record<string, string | number> = {}) {
  return copy[language][key].replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? `{${name}}`));
}
export function LanguagePicker({ language }: { language: UiLanguage }) {
  return (
    <label className="language-picker">
      <span>{uiText(language, 'language')}</span>
      <select
        className="ui-select"
        value={language}
        onChange={event => setUiLanguage(event.target.value as UiLanguage)}
        aria-label={uiText(language, 'language')}
      >
        <option value="zh-CN">{uiText(language, 'chinese')}</option>
        <option value="en">{uiText(language, 'english')}</option>
      </select>
    </label>
  );
}
