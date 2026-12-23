import { useUiLanguage } from './i18n';

export const notFoundCopy = {
  'zh-CN': { title: '找不到这个页面', hint: '网址可能写错了。', home: '回到首页' },
  en: { title: 'Page not found', hint: 'The address may be wrong.', home: 'Back to the home page' }
} as const;

// Every address of the server build that is not the chat.
export function NotFound() {
  const language = useUiLanguage();
  const text = notFoundCopy[language];
  return (
    <main className="not-found" lang={language}>
      <img src="/momo.svg" alt="" width="52" />
      <h1>{text.title}</h1>
      <p>{text.hint}</p>
      <a className="btn primary" href="/">
        {text.home}
      </a>
    </main>
  );
}
