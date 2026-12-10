import {
  isDesktopLanguageCode,
  readDesktopPreferences,
  type DesktopLanguageCode,
} from "@/lib/desktop/preferences";
import { DEFAULT_LANGUAGE } from "@/lib/i18n/core";

export const LANGUAGE_CHANGED_EVENT = "homeio:desktop-preferences";

/**
 * The language also lives in this cookie so the server can render the first
 * paint (sign-in screen, "Opening your desktop", the shell) in it. The source
 * of truth stays the per-browser desktop preferences in localStorage.
 */
export const LANGUAGE_COOKIE = "homeio.lang";

let currentLanguage: DesktopLanguageCode = DEFAULT_LANGUAGE;
let primed = false;
const listeners = new Set<() => void>();

export function languageFromCookie(value: string | undefined | null): DesktopLanguageCode {
  return value && isDesktopLanguageCode(value) ? value : DEFAULT_LANGUAGE;
}

export function getLanguage() {
  return currentLanguage;
}

/**
 * Seeds the language the server rendered with, before anything translates, so
 * `t()` outside React agrees with the server HTML during hydration. On the
 * client this happens once; on the server every render sets it (one Homeio
 * serves one household, so concurrent renders in different languages are rare
 * and at worst a text is corrected at hydration).
 */
export function primeLanguage(language: DesktopLanguageCode) {
  if (typeof window !== "undefined") {
    if (primed) return;
    primed = true;
  }
  currentLanguage = language;
}

function writeLanguageCookie(language: DesktopLanguageCode) {
  if (typeof document === "undefined") return;
  const wanted = `${LANGUAGE_COOKIE}=${language}`;
  if (document.cookie.split("; ").includes(wanted)) return;
  document.cookie = `${wanted}; path=/; max-age=31536000; samesite=lax`;
}

export function setLanguage(language: DesktopLanguageCode) {
  writeLanguageCookie(language);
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
