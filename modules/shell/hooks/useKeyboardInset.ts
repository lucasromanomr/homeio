"use client";

import { useEffect, useState } from "react";

/** Below this, the visual viewport moved for a toolbar or a pinch, not a keyboard. */
const MIN_KEYBOARD_HEIGHT = 80;

/** The height the on-screen keyboard covers, from the visual viewport. */
export function measureKeyboardInset(
  layoutHeight: number,
  viewport: { height: number; offsetTop: number; scale?: number },
): number {
  if (viewport.scale !== undefined && viewport.scale > 1.01) return 0;
  const covered = Math.round(layoutHeight - viewport.height - viewport.offsetTop);
  return covered > MIN_KEYBOARD_HEIGHT ? covered : 0;
}

/**
 * How much of the bottom of the screen the on-screen keyboard covers, in px,
 * also written to `--keyboard-inset` on the root element for CSS. Safari on
 * iOS, and Chrome on Android since 108, keep the page's size when the keyboard
 * opens and only shrink the visual viewport, so a field low on the screen, a
 * centred dialog or the terminal's prompt would sit under the keyboard. 0
 * with no keyboard, and always on a computer.
 */
export function useKeyboardInset() {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const measure = () => {
      const next = measureKeyboardInset(window.innerHeight, viewport);
      setInset(next);
      if (next > 0) root.style.setProperty("--keyboard-inset", `${next}px`);
      else root.style.removeProperty("--keyboard-inset");
    };
    measure();
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    return () => {
      viewport.removeEventListener("resize", measure);
      viewport.removeEventListener("scroll", measure);
      root.style.removeProperty("--keyboard-inset");
    };
  }, []);
  return inset;
}
