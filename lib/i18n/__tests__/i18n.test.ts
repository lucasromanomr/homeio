import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  TRANSLATED_LANGUAGES,
  createTranslator,
  getCatalog,
  interpolate,
  translate,
} from "@/lib/i18n/core";
import { getLanguage, setLanguage, startLanguageSync, subscribeLanguage } from "@/lib/i18n/store";
import { DESKTOP_LANGUAGE_OPTIONS, DESKTOP_PREFERENCES_STORAGE_KEY } from "@/lib/desktop/preferences";

const ROOT = path.resolve(__dirname, "../../..");
const SOURCE_DIRS = ["app", "components", "hooks", "lib", "modules"];
// t("…"), msg("…") and translateNow("…") with a literal first argument, in
// double or single quotes.
const CALL = /\b(?:t|msg|translateNow)\(\s*("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')/g;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (name === "node_modules" || name === "__tests__" || name === "messages") return [];
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

function literal(quoted: string) {
  if (quoted.startsWith('"')) return JSON.parse(quoted) as string;
  return JSON.parse(`"${quoted.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"')}"`) as string;
}

/** Every key in the code, with the files that use it. */
function usedKeys() {
  const keys = new Map<string, string[]>();
  for (const file of SOURCE_DIRS.flatMap((dir) => sourceFiles(path.join(ROOT, dir)))) {
    for (const match of readFileSync(file, "utf8").matchAll(CALL)) {
      const key = literal(match[1]);
      const files = keys.get(key) ?? [];
      files.push(path.relative(ROOT, file));
      keys.set(key, files);
    }
  }
  return keys;
}

describe("i18n", () => {
  it("falls back to the English text when a language has no entry", () => {
    expect(translate("en-US", "Settings")).toBe("Settings");
    expect(translate("pt-BR", "A string nobody translated")).toBe("A string nobody translated");
  });

  it("translates with the catalog of the chosen language", () => {
    expect(translate("pt-BR", "Settings")).toBe("Ajustes");
    expect(translate("de-DE", "Cancel")).toBe("Abbrechen");
    expect(createTranslator("fr-FR")("Save")).toBe("Enregistrer");
  });

  it("fills placeholders and keeps unknown ones", () => {
    expect(interpolate("{count} apps on {host}", { count: 3 })).toBe("3 apps on {host}");
  });

  it("ignores inherited object keys such as constructor", () => {
    expect(translate("pt-BR", "constructor")).toBe("constructor");
    expect(translate("pt-BR", "__proto__", { name: "x" })).toBe("__proto__");
  });

  it("passes optional texts through untouched", () => {
    const t = createTranslator("pt-BR");
    expect(t(undefined)).toBeUndefined();
    expect(t(null)).toBeNull();
  });

  it("offers a catalog for every language in the picker except English", () => {
    const offered = DESKTOP_LANGUAGE_OPTIONS.map((option) => option.code).filter(
      (code) => !code.startsWith("en-"),
    );
    expect([...TRANSLATED_LANGUAGES].sort()).toEqual([...offered].sort());
  });

  it("has every UI string in every catalog, and nothing stale", () => {
    const keys = usedKeys();
    expect(keys.size).toBeGreaterThan(500);
    for (const language of TRANSLATED_LANGUAGES) {
      const catalog = getCatalog(language) ?? {};
      // Each line names the key and where it is used, ready to paste into the catalog.
      const missing = [...keys]
        .filter(([key]) => !Object.prototype.hasOwnProperty.call(catalog, key))
        .map(([key, files]) => `${JSON.stringify(key)} in ${[...new Set(files)].join(", ")}`);
      const stale = Object.keys(catalog).filter((key) => !keys.has(key));
      expect(missing, `lib/i18n/messages/${language}.ts is missing ${missing.length} key(s)`).toEqual([]);
      expect(stale, `lib/i18n/messages/${language}.ts has keys no code uses`).toEqual([]);
    }
  });

  it("keeps placeholders intact in every translation", () => {
    for (const language of TRANSLATED_LANGUAGES) {
      for (const [key, value] of Object.entries(getCatalog(language) ?? {})) {
        const wanted = (key.match(/\{\w+\}/g) ?? []).sort();
        expect({ language, key, found: (value.match(/\{\w+\}/g) ?? []).sort() }).toEqual({
          language,
          key,
          found: wanted,
        });
      }
    }
  });

  it("follows the language saved in desktop preferences", () => {
    const storage = new Map<string, string>();
    const listeners = new Map<string, () => void>();
    const fakeWindow = {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
      },
      addEventListener: (name: string, listener: () => void) => listeners.set(name, listener),
      removeEventListener: (name: string) => listeners.delete(name),
    };
    const previous = globalThis.window;
    Object.assign(globalThis, { window: fakeWindow });
    try {
      storage.set(DESKTOP_PREFERENCES_STORAGE_KEY, JSON.stringify({ language: "es-ES" }));
      let changes = 0;
      const unsubscribe = subscribeLanguage(() => changes++);
      const stop = startLanguageSync();
      expect(getLanguage()).toBe("es-ES");

      storage.set(DESKTOP_PREFERENCES_STORAGE_KEY, JSON.stringify({ language: "pt-BR" }));
      listeners.get("homeio:desktop-preferences")?.();
      expect(getLanguage()).toBe("pt-BR");
      expect(changes).toBe(2);

      stop();
      unsubscribe();
    } finally {
      setLanguage("en-US");
      Object.assign(globalThis, { window: previous });
    }
  });
});
