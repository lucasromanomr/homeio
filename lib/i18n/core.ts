import type { DesktopLanguageCode } from "@/lib/desktop/preferences";
import { messages as deDE } from "@/lib/i18n/messages/de-DE";
import { messages as esES } from "@/lib/i18n/messages/es-ES";
import { messages as frFR } from "@/lib/i18n/messages/fr-FR";
import { messages as ptBR } from "@/lib/i18n/messages/pt-BR";
import { messages as ptPT } from "@/lib/i18n/messages/pt-PT";

/**
 * Homeio's UI strings are written in English in the code and used as their own
 * translation keys (gettext style): `t("Settings")` returns the English text when
 * a language has no entry for it, so an untranslated string never breaks the UI.
 * Placeholders use `{name}` and are filled from `vars`.
 */
/** A missing value (null or undefined) is shown as nothing. */
export type TranslationVars = Record<string, string | number | null | undefined>;
export type MessageCatalog = Readonly<Record<string, string>>;

// English (US and UK) is the text in the code, so it needs no catalog.
const CATALOGS: Partial<Record<DesktopLanguageCode, MessageCatalog>> = {
  "pt-BR": ptBR,
  "pt-PT": ptPT,
  "es-ES": esES,
  "fr-FR": frFR,
  "de-DE": deDE,
};

export const TRANSLATED_LANGUAGES = Object.keys(CATALOGS) as DesktopLanguageCode[];

export function getCatalog(language: DesktopLanguageCode): MessageCatalog | undefined {
  return CATALOGS[language];
}

export function interpolate(text: string, vars?: TranslationVars) {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name] ?? "") : match,
  );
}

export function translate(language: DesktopLanguageCode, text: string, vars?: TranslationVars) {
  const catalog = getCatalog(language);
  // Own keys only: dynamic text such as "constructor" must not hit Object.prototype.
  const translated = catalog && Object.prototype.hasOwnProperty.call(catalog, text) ? catalog[text] : undefined;
  return interpolate(typeof translated === "string" && translated ? translated : text, vars);
}

/** Anything that is not a string (an unset title, a React node) passes through as it is. */
export type Translate = <T>(text: T, vars?: TranslationVars) => T extends string ? string : T;

export function createTranslator(language: DesktopLanguageCode): Translate {
  return ((text: unknown, vars?: TranslationVars) =>
    typeof text === "string" ? translate(language, text, vars) : text) as Translate;
}

/** Marks a string for translation where it is defined; translate it where it is shown. */
export function msg<T extends string>(text: T): T {
  return text;
}

export const DEFAULT_LANGUAGE: DesktopLanguageCode = "en-US";
