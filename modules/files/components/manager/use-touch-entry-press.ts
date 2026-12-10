"use client";

import { useEffect, useRef, type RefObject } from "react";

/** How long a finger rests on an item before its menu opens, as on iOS and Android. */
export const LONG_PRESS_MS = 500;
/** Moving further than this is a scroll or a marquee, not a press. */
const MOVE_TOLERANCE = 10;

// Sidebar places that can be removed take the same long press (data-place-press).
const ENTRY_SELECTOR = "[data-entry-path] button, [data-place-press]";

/**
 * Touch for files and folders: a tap opens, touch and hold shows the menu that
 * a right-click shows with a mouse.
 *
 * iOS Safari never fires `contextmenu` for a long press, so a timer sends one to
 * the item instead; Android does fire it, and then the timer stands down. The tap
 * that ends a long press does not also click. Returns whether the last press came
 * from a finger or a pen, for the click handler to decide between opening and
 * selecting.
 */
export function useTouchEntryPress(rootRef: RefObject<HTMLElement | null>) {
  const lastPointerType = useRef<string>("mouse");

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let start: { x: number; y: number } | null = null;
    let fired = false;
    let sending = false;

    const cancel = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      start = null;
    };

    const onPointerDown = (event: PointerEvent) => {
      lastPointerType.current = event.pointerType || "mouse";
      cancel();
      fired = false;
      if (event.pointerType === "mouse" || !event.isPrimary) return;
      const target = (event.target as Element | null)?.closest?.(ENTRY_SELECTOR);
      if (!(target instanceof HTMLElement) || !root.contains(target)) return;
      const point = { x: event.clientX, y: event.clientY };
      start = point;
      timer = setTimeout(() => {
        timer = null;
        fired = true;
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(10);
        sending = true;
        target.dispatchEvent(
          new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: point.x, clientY: point.y }),
        );
        sending = false;
      }, LONG_PRESS_MS);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > MOVE_TOLERANCE) cancel();
    };

    // Android's own long-press contextmenu: let it through and drop the timer.
    const onContextMenu = () => {
      if (sending) return;
      if (timer) {
        cancel();
        fired = true;
      }
    };

    const onClick = (event: MouseEvent) => {
      if (!fired) return;
      fired = false;
      event.preventDefault();
      event.stopPropagation();
    };

    root.addEventListener("pointerdown", onPointerDown, true);
    root.addEventListener("pointermove", onPointerMove, true);
    root.addEventListener("pointerup", cancel, true);
    root.addEventListener("pointercancel", cancel, true);
    root.addEventListener("contextmenu", onContextMenu, true);
    root.addEventListener("click", onClick, true);
    return () => {
      cancel();
      root.removeEventListener("pointerdown", onPointerDown, true);
      root.removeEventListener("pointermove", onPointerMove, true);
      root.removeEventListener("pointerup", cancel, true);
      root.removeEventListener("pointercancel", cancel, true);
      root.removeEventListener("contextmenu", onContextMenu, true);
      root.removeEventListener("click", onClick, true);
    };
  }, [rootRef]);

  return lastPointerType;
}
