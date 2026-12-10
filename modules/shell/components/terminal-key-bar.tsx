"use client";

import { useSyncExternalStore } from "react";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { TERMINAL_KEYS, type TerminalKey, type TerminalModifiers } from "@/modules/shell/lib/terminal-keys";

/** A touch screen with no mouse: a phone or a tablet. */
const TOUCH_ONLY_QUERY = "(pointer: coarse) and (hover: none)";

function subscribeTouchOnly(callback: () => void) {
  if (typeof window.matchMedia !== "function") return () => undefined;
  const media = window.matchMedia(TOUCH_ONLY_QUERY);
  media.addEventListener?.("change", callback);
  return () => media.removeEventListener?.("change", callback);
}

/** True on a phone or tablet, whose on-screen keyboard has no Esc, Tab, Ctrl or arrows. */
export function useTouchOnly() {
  return useSyncExternalStore(
    subscribeTouchOnly,
    () => typeof window.matchMedia === "function" && window.matchMedia(TOUCH_ONLY_QUERY).matches,
    () => false,
  );
}

/**
 * The keys a phone keyboard lacks (Esc, Tab, Ctrl, Alt, arrows and a few
 * symbols), in a bar under the Terminal on phones and tablets. Ctrl and Alt
 * stay on for the next keystroke.
 */
export function TerminalKeyBar({
  modifiers,
  onKey,
}: {
  modifiers: TerminalModifiers;
  onKey: (key: TerminalKey) => void;
}) {
  const t = useT();
  return (
    <div role="toolbar" aria-label={t("Terminal keys")} className="flex shrink-0 gap-1.5 overflow-x-auto overscroll-x-contain px-0.5 pb-0.5">
      {TERMINAL_KEYS.map((key) => {
        const pressed = key.kind === "modifier" ? modifiers[key.id] : undefined;
        return (
          <button
            key={key.id}
            type="button"
            aria-label={t(key.ariaLabel)}
            aria-pressed={pressed}
            // Keep focus, and with it the on-screen keyboard, in the terminal.
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => onKey(key)}
            className={cn(
              "grid h-11 min-w-11 shrink-0 place-items-center rounded-[12px] px-2.5 font-mono text-sm font-semibold",
              pressed ? "bg-accent-fill text-white" : "bg-surface-2 text-fg active:bg-surface-3",
            )}
          >
            {key.label}
          </button>
        );
      })}
    </div>
  );
}
