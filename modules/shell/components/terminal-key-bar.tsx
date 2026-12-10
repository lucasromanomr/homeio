"use client";

import { useEffect, useState, type RefObject } from "react";
import { cn } from "@/lib/utils";
import { TERMINAL_KEYS, type TerminalKey, type TerminalModifiers } from "@/modules/shell/lib/terminal-keys";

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
  return (
    <div role="toolbar" aria-label="Terminal keys" className="flex shrink-0 gap-1.5 overflow-x-auto overscroll-x-contain px-0.5 pb-0.5">
      {TERMINAL_KEYS.map((key) => {
        const pressed = key.kind === "modifier" ? modifiers[key.id] : undefined;
        return (
          <button
            key={key.id}
            type="button"
            aria-label={key.ariaLabel}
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

/**
 * How far the on-screen keyboard covers the bottom of an element. iOS Safari
 * keeps the layout viewport (and 100dvh) when the keyboard opens and only
 * shrinks the visual viewport, so the overlap is measured against that.
 */
export function useKeyboardOverlap(ref: RefObject<HTMLElement | null>, enabled: boolean) {
  const [overlap, setOverlap] = useState(0);
  useEffect(() => {
    const viewport = typeof window !== "undefined" ? window.visualViewport : null;
    if (!viewport || !enabled) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const element = ref.current;
        if (!element) return;
        const bottom = element.getBoundingClientRect().bottom;
        const visibleBottom = viewport.offsetTop + viewport.height;
        setOverlap((current) => {
          const next = Math.max(0, Math.round(bottom - visibleBottom));
          return Math.abs(next - current) < 2 ? current : next;
        });
      });
    };
    measure();
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", measure);
      viewport.removeEventListener("scroll", measure);
    };
  }, [ref, enabled]);
  return overlap;
}
