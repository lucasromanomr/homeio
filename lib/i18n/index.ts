"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { createTranslator, translate, type Translate, type TranslationVars } from "@/lib/i18n/core";
import {
  getLanguage,
  getServerLanguage,
  startLanguageSync,
  subscribeLanguage,
} from "@/lib/i18n/store";

export { msg, type Translate, type TranslationVars } from "@/lib/i18n/core";
export { getLanguage } from "@/lib/i18n/store";

/** Translates outside React (toasts, presenters) with the current UI language. */
export const t: Translate = ((text: unknown, vars?: TranslationVars) =>
  typeof text === "string" ? translate(getLanguage(), text, vars) : text) as Translate;

export function useLanguage() {
  return useSyncExternalStore(subscribeLanguage, getLanguage, getServerLanguage);
}

/** Returns `t` for the current UI language and re-renders when it changes. */
export function useT(): Translate {
  const language = useLanguage();
  return useMemo(() => createTranslator(language), [language]);
}

/** Mount once near the root so the UI follows the saved language. */
export function LanguageSync() {
  useEffect(() => startLanguageSync(), []);
  return null;
}
