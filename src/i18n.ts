// Japanese by default, English on request (?lang=en or the 日本語 | English switch). The language is
// one module-level value: the app root is keyed by it, so switching remounts every page and all text
// (including text built in lib/) is read again in the new language.
import { useSyncExternalStore } from 'react';

export type Lang = 'ja' | 'en';

const KEY = 'ntss.lang';

function detect(): Lang {
  try {
    const q = new URLSearchParams(window.location.search).get('lang');
    if (q === 'en' || q === 'ja') return q;
  } catch {
    /* no address (srcdoc preview) */
  }
  try {
    const saved = window.localStorage.getItem(KEY);
    if (saved === 'en' || saved === 'ja') return saved;
  } catch {
    /* storage blocked */
  }
  return 'ja';
}

let current: Lang = typeof window === 'undefined' ? 'ja' : detect();
const listeners = new Set<() => void>();

export const getLang = (): Lang => current;
export const isJa = (): boolean => current === 'ja';

export function setLang(next: Lang) {
  if (next === current) return;
  current = next;
  try {
    window.localStorage.setItem(KEY, next);
  } catch {
    /* storage blocked: the choice lasts until the page closes */
  }
  applyDocumentLang();
  listeners.forEach((f) => f());
}

export function applyDocumentLang() {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = current;
  document.title = current === 'ja' ? '中村留 仕様検索' : 'Nakamura-Tome Spec Search';
}

export function useLang(): Lang {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => current,
    () => current,
  );
}

/** Inline text in both languages: t('Machines', '機種一覧'). Works for JSX too. */
export function t<V>(en: V, ja: V): V {
  return current === 'ja' ? ja : en;
}
