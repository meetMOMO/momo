import de from './de';
import en, { type Words } from './en';
import es from './es';
import fr from './fr';
import ja from './ja';
import ko from './ko';
import nl from './nl';
import zh from './zh';

// To add a language: a file next to these and a line here. The types ask for every text.
export const languages: Record<string, { name: string; words: Words }> = {
  en: { name: 'English', words: en },
  nl: { name: 'Nederlands', words: nl },
  de: { name: 'Deutsch', words: de },
  fr: { name: 'Français', words: fr },
  es: { name: 'Español', words: es },
  ja: { name: '日本語', words: ja },
  ko: { name: '한국어', words: ko },
  zh: { name: '简体中文', words: zh }
};

/** The first of these that the page speaks. A region counts for its language. */
export function speak(wanted: readonly (string | null)[]) {
  for (const tag of wanted) {
    const language = tag?.toLowerCase().split('-')[0];
    if (language && Object.hasOwn(languages, language)) return language;
  }
  return 'en';
}

export const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole));
