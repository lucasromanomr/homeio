import { de, enGB, enUS, es, fr, pt, ptBR, type Locale } from "react-day-picker/locale";
import type { DesktopLanguageCode } from "@/lib/desktop/preferences";

const DAY_PICKER_LOCALES: Record<DesktopLanguageCode, Locale> = {
  "en-US": enUS,
  "en-GB": enGB,
  "pt-BR": ptBR,
  "pt-PT": pt,
  "es-ES": es,
  "fr-FR": fr,
  "de-DE": de,
};

/** Month and weekday names for the calendar in the UI language. */
export function dayPickerLocale(language: DesktopLanguageCode) {
  return DAY_PICKER_LOCALES[language];
}

/** The same locales are date-fns locales, for relative times such as "3 minutes ago". */
export const dateFnsLocale = dayPickerLocale;
