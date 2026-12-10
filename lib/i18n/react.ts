"use client";

import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { DesktopLanguageCode } from "@/lib/desktop/preferences";
import { DEFAULT_LANGUAGE, createTranslator, type Translate } from "@/lib/i18n/core";
import {
  getLanguage,
  primeLanguage,
  startLanguageSync,
  subscribeLanguage,
} from "@/lib/i18n/store";

const ServerLanguageContext = createContext<DesktopLanguageCode>(DEFAULT_LANGUAGE);

export function useLanguage() {
  const serverLanguage = useContext(ServerLanguageContext);
  return useSyncExternalStore(subscribeLanguage, getLanguage, () => serverLanguage);
}

/** Returns `t` for the current UI language and re-renders when it changes. */
export function useT(): Translate {
  const language = useLanguage();
  return useMemo(() => createTranslator(language), [language]);
}

/**
 * Mount once near the root with the language the server rendered in (from the
 * language cookie). Children then follow the saved preference live.
 */
export function LanguageProvider({
  language,
  children,
}: {
  language: DesktopLanguageCode;
  children: ReactNode;
}) {
  primeLanguage(language);
  useEffect(() => startLanguageSync(), []);
  return createElement(ServerLanguageContext.Provider, { value: language }, children);
}
