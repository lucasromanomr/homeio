import { Fragment, createElement, type ReactNode } from "react";
import { translate, type Translate, type TranslationVars } from "@/lib/i18n/core";
import { getLanguage } from "@/lib/i18n/store";

// No "use client" here: `t`, `msg` and `uiLocale` also run in server
// components (after `primeLanguage`), while the hooks live in ./react.
export { msg, type Translate, type TranslationVars } from "@/lib/i18n/core";
export { getLanguage, primeLanguage } from "@/lib/i18n/store";
export { LanguageProvider, useLanguage, useT } from "@/lib/i18n/react";

/** Translates outside React (toasts, presenters) with the current UI language. */
export const t: Translate = ((text: unknown, vars?: TranslationVars) =>
  typeof text === "string" ? translate(getLanguage(), text, vars) : text) as Translate;

/** The locale for `toLocaleString` and `Intl` formatting: the UI language. */
export function uiLocale(): string {
  return getLanguage();
}

/**
 * Puts elements (a link, a bold name) into a translated sentence, so the whole
 * sentence stays one key: withNodes(translated, { terms: <a>…</a> }) for a text
 * such as "Read the {terms}.".
 * Placeholders with no node are left as they are.
 */
export function withNodes(text: string, nodes: Record<string, ReactNode>): ReactNode {
  const parts = text.split(/\{(\w+)\}/);
  if (parts.length === 1) return text;
  return parts.map((part, index) => {
    if (index % 2 === 0) return part;
    return Object.prototype.hasOwnProperty.call(nodes, part)
      ? createElement(Fragment, { key: index }, nodes[part])
      : `{${part}}`;
  });
}
