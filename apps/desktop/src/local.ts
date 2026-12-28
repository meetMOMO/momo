// What the two pages that come with the app share. Both languages are in the page, local.css shows one of them.
document.documentElement.lang = navigator.language.startsWith('zh') ? 'zh' : 'en';

export const { invoke } = window.__TAURI_INTERNALS__;
export const part = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
