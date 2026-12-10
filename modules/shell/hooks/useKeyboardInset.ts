"use client";

import { useEffect, useState } from "react";

/** Below this, the visual viewport moved for a toolbar or a pinch, not a keyboard. */
const MIN_KEYBOARD_HEIGHT = 80;

/** True while a field that brings up the on-screen keyboard has focus. */
export function editableHasFocus(doc: Document = document): boolean {
  const active = doc.activeElement as HTMLElement | null;
  if (!active || active === doc.body) return false;
  if (active.isContentEditable) return true;
  if (active.tagName === "TEXTAREA" || active.tagName === "SELECT") return true;
  if (active.tagName !== "INPUT") return false;
  const type = (active as HTMLInputElement).type;
  return !["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"].includes(type);
}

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
 *
 * While the phone turns, Safari resizes the visual viewport and the layout
 * viewport at different moments, so for a frame they disagree by hundreds of
 * pixels. Taken for a keyboard, that gap used to shrink the whole desktop
 * until the next resize. So a keyboard only counts while a field has focus,
 * and the measure is taken again once the rotation has settled.
 */
export function useKeyboardInset() {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const timers = new Set<number>();
    const measure = () => {
      const next = editableHasFocus() ? measureKeyboardInset(window.innerHeight, viewport) : 0;
      setInset(next);
      if (next > 0) root.style.setProperty("--keyboard-inset", `${next}px`);
      else root.style.removeProperty("--keyboard-inset");
    };
    const later = () => {
      for (const delay of [120, 400, 800]) {
        const timer = window.setTimeout(() => {
          timers.delete(timer);
          measure();
        }, delay);
        timers.add(timer);
      }
    };
    const settle = () => {
      measure();
      later();
    };
    measure();
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    window.addEventListener("orientationchange", settle);
    // Closing the keyboard by leaving the field does not always resize the
    // visual viewport right away on iOS. Not measured at once: moving to the
    // next field passes through no focus for a moment.
    document.addEventListener("focusout", later);
    return () => {
      viewport.removeEventListener("resize", measure);
      viewport.removeEventListener("scroll", measure);
      window.removeEventListener("orientationchange", settle);
      document.removeEventListener("focusout", later);
      timers.forEach((timer) => window.clearTimeout(timer));
      root.style.removeProperty("--keyboard-inset");
    };
  }, []);
  return inset;
}
