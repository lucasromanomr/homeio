import { msg } from "@/lib/i18n";

/** Keys a phone keyboard lacks, shown in a bar above it in the Terminal. */
export type TerminalKey =
  | { id: string; label: string; ariaLabel: string; kind: "send"; data: string }
  | { id: "ctrl" | "alt"; label: string; ariaLabel: string; kind: "modifier" };

export const TERMINAL_KEYS: readonly TerminalKey[] = [
  { id: "esc", label: "esc", ariaLabel: msg("Escape"), kind: "send", data: "\x1b" },
  { id: "tab", label: "tab", ariaLabel: msg("Tab"), kind: "send", data: "\t" },
  { id: "ctrl", label: "ctrl", ariaLabel: msg("Control"), kind: "modifier" },
  { id: "alt", label: "alt", ariaLabel: msg("Alt"), kind: "modifier" },
  { id: "left", label: "←", ariaLabel: msg("Left arrow"), kind: "send", data: "\x1b[D" },
  { id: "up", label: "↑", ariaLabel: msg("Up arrow"), kind: "send", data: "\x1b[A" },
  { id: "down", label: "↓", ariaLabel: msg("Down arrow"), kind: "send", data: "\x1b[B" },
  { id: "right", label: "→", ariaLabel: msg("Right arrow"), kind: "send", data: "\x1b[C" },
  { id: "pipe", label: "|", ariaLabel: msg("Pipe"), kind: "send", data: "|" },
  { id: "tilde", label: "~", ariaLabel: msg("Tilde"), kind: "send", data: "~" },
  { id: "slash", label: "/", ariaLabel: msg("Slash"), kind: "send", data: "/" },
  { id: "dash", label: "-", ariaLabel: msg("Dash"), kind: "send", data: "-" },
];

export type TerminalModifiers = { ctrl: boolean; alt: boolean };

/**
 * The bytes for one keystroke typed while Ctrl or Alt on the key bar is on.
 * Ctrl turns a letter or one of @ [ \ ] ^ _ ? into its control character, as a
 * hardware keyboard would; Alt sends Escape first.
 */
export function applyTerminalModifiers(data: string, modifiers: TerminalModifiers): string {
  let result = data;
  if (modifiers.ctrl && result.length === 1) {
    const char = result.toUpperCase();
    const code = char.charCodeAt(0);
    if (code >= 64 && code <= 95) result = String.fromCharCode(code - 64);
    else if (char === "?") result = "\x7f";
    else if (char === " ") result = "\x00";
  }
  if (modifiers.alt) result = `\x1b${result}`;
  return result;
}

/**
 * Arrow keys as the running program expects them: CSI (ESC [) normally, SS3
 * (ESC O) once it turns on application cursor mode, as vim and less do.
 */
export function cursorKeyData(data: string, applicationCursorMode: boolean): string {
  if (!applicationCursorMode) return data;
  const match = /^\x1b\[([ABCD])$/.exec(data);
  return match ? `\x1bO${match[1]}` : data;
}
