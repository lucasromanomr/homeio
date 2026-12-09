import { readDesktopPreferences, type DesktopLanguageCode } from "@/lib/desktop/preferences";
import { DEFAULT_LANGUAGE } from "@/lib/i18n/core";

export const LANGUAGE_CHANGED_EVENT = "homeio:desktop-preferences";

// Starts at the default on purpose: the server renders English, so the client
// keeps English through hydration and switches once `startLanguageSync` runs.
let currentLanguage: DesktopLanguageCode = DEFAULT_LANGUAGE;
const listeners = new Set<() => void>();

export function getLanguage() {
  return currentLanguage;
}

export function getServerLanguage() {
  return DEFAULT_LANGUAGE;
}

export function setLanguage(language: DesktopLanguageCode) {
  if (language === currentLanguage) return;
  currentLanguage = language;
  if (typeof document !== "undefined") {
    document.documentElement.lang = language;
  }
  listeners.forEach((listener) => listener());
}

export function subscribeLanguage(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function readStoredLanguage() {
  return readDesktopPreferences(
    typeof window === "undefined" ? undefined : window.localStorage,
  ).language;
}

/** Follows the language saved in desktop preferences, in this tab and others. */
export function startLanguageSync() {
  if (typeof window === "undefined") return () => {};

  const sync = () => setLanguage(readStoredLanguage());
  sync();
  window.addEventListener(LANGUAGE_CHANGED_EVENT, sync);
  window.addEventListener("storage", sync);
  return () => {
    window.removeEventListener(LANGUAGE_CHANGED_EVENT, sync);
    window.removeEventListener("storage", sync);
  };
}
