import { cookies, headers } from "next/headers";
import { DESKTOP_LANGUAGE_OPTIONS, type DesktopLanguageCode } from "@/lib/desktop/preferences";
import { DEFAULT_LANGUAGE } from "@/lib/i18n/core";
import { LANGUAGE_COOKIE, primeLanguage } from "@/lib/i18n/store";

/** The best supported language for an Accept-Language header, or null. */
export function languageFromAcceptHeader(header: string | null | undefined): DesktopLanguageCode | null {
  if (!header) return null;
  const wanted = header
    .split(",")
    .map((part) => {
      const [tag = "", ...params] = part.trim().split(";");
      const q = params.find((param) => param.trim().startsWith("q="));
      return { tag: tag.trim().toLowerCase(), q: q ? Number(q.trim().slice(2)) || 0 : 1 };
    })
    .filter((entry) => entry.tag && entry.q > 0)
    .sort((a, b) => b.q - a.q);
  for (const { tag } of wanted) {
    const exact = DESKTOP_LANGUAGE_OPTIONS.find((option) => option.code.toLowerCase() === tag);
    if (exact) return exact.code;
    const base = tag.split("-")[0];
    // "pt" alone reads as Brazil, "en" as the US: the most common variant of each.
    const sameBase = DESKTOP_LANGUAGE_OPTIONS.find((option) => option.code.toLowerCase().split("-")[0] === base);
    if (sameBase) return sameBase.code;
  }
  return null;
}

/**
 * The language a server render uses: the browser's saved choice (the
 * `homeio.lang` cookie), else, for pages a visitor without a Homeio account
 * sees, what their browser asks for. Also primes `t()` for server components.
 */
export async function requestLanguage({ browserFallback = false } = {}): Promise<DesktopLanguageCode> {
  const saved = (await cookies()).get(LANGUAGE_COOKIE)?.value;
  const known = DESKTOP_LANGUAGE_OPTIONS.find((option) => option.code === saved)?.code;
  const language =
    known ?? (browserFallback ? languageFromAcceptHeader((await headers()).get("accept-language")) : null) ?? DEFAULT_LANGUAGE;
  primeLanguage(language);
  return language;
}
