import { interpolate, msg, type Translate } from "@/lib/i18n/core";

/**
 * The wording of the disk health alerts. The server fills these English
 * templates (the text that goes to webhooks, email and the phone); the desktop
 * matches a stored body back to its template and shows it in the viewer's
 * language, with the disk's name and readings as they are.
 */
export const DISK_ALERT_BODIES = {
  failing: msg('{disk} reports SMART status "{status}". Back up its data and plan to replace it.'),
  hot: msg("{disk} is at {temperature} °C, above the {limit} °C it is rated for. Check its cooling and airflow."),
  sectorsGrowing: msg(
    "{disk} reports {counts} (up from {previous}). A growing count means the disk is wearing out: keep a backup of its data.",
  ),
  sectors: msg("{disk} reports {counts}. A growing count means the disk is wearing out: keep a backup of its data."),
  recovered: msg("{disk} reports a healthy SMART status again."),
} as const;

export const DISK_COUNTERS = {
  reallocated: [msg("1 reallocated sector"), msg("{count} reallocated sectors")],
  pending: [msg("1 pending sector"), msg("{count} pending sectors")],
  uncorrectable: [msg("1 uncorrectable sector"), msg("{count} uncorrectable sectors")],
  media: [msg("1 media error"), msg("{count} media errors")],
} as const;

export type DiskCounter = keyof typeof DISK_COUNTERS;

const english: Translate = ((text: unknown, vars?: Record<string, string | number>) =>
  typeof text === "string" ? interpolate(text, vars) : text) as Translate;

/** "8 reallocated sectors", in English unless a translator is given. */
export function diskCounterText(counter: DiskCounter, count: number, t: Translate = english): string {
  const [one, many] = DISK_COUNTERS[counter];
  return count === 1 ? t(one) : t(many, { count });
}

/** "a, b and c". */
export function diskCounterList(parts: string[], t: Translate = english): string {
  if (parts.length < 2) return parts.join("");
  return `${parts.slice(0, -1).join(", ")}${t(" and ")}${parts.at(-1)}`;
}

function templatePattern(template: string) {
  const names: string[] = [];
  const source = template
    .split(/(\{\w+\})/)
    .map((part) => {
      const name = /^\{(\w+)\}$/.exec(part)?.[1];
      if (name) {
        names.push(name);
        return "(.+?)";
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("");
  return { pattern: new RegExp(`^${source}$`, "s"), names };
}

const PATTERNS = Object.values(DISK_ALERT_BODIES).map((template) => ({ template, ...templatePattern(template) }));
const COUNTER_PATTERNS = (Object.keys(DISK_COUNTERS) as DiskCounter[]).flatMap((counter) => {
  const [one, many] = DISK_COUNTERS[counter];
  return [
    { counter, pattern: new RegExp(`^(1) ${one.slice(2)}$`) },
    { counter, pattern: new RegExp(`^(\\d+) ${many.replace("{count} ", "")}$`) },
  ];
});

/** "8 reallocated sectors and 2 pending sectors", translated; null when it isn't such a list. */
function translateCounts(counts: string, t: Translate): string | null {
  const parts = counts.split(/, | and /);
  const translated: string[] = [];
  for (const part of parts) {
    const found = COUNTER_PATTERNS.map(({ counter, pattern }) => ({ counter, match: pattern.exec(part) })).find((entry) => entry.match);
    if (!found?.match) return null;
    translated.push(diskCounterText(found.counter, Number(found.match[1]), t));
  }
  return diskCounterList(translated, t);
}

/**
 * A disk health alert's body in the viewer's language, or null when the text is
 * not one (any other notification, or a wording from another version).
 */
export function translateDiskAlertBody(body: string, t: Translate): string | null {
  for (const { template, pattern, names } of PATTERNS) {
    const match = pattern.exec(body);
    if (!match) continue;
    const vars: Record<string, string> = {};
    names.forEach((name, index) => {
      vars[name] = match[index + 1] ?? "";
    });
    if (vars.counts !== undefined) {
      const counts = translateCounts(vars.counts, t);
      if (counts === null) return null;
      vars.counts = counts;
    }
    return t(template, vars);
  }
  return null;
}
