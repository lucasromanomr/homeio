"use client";

import { useEffect } from "react";

/** When Safari has usually finished turning the page, in ms after it starts. */
export const SETTLE_DELAYS = [80, 300, 700];

/**
 * Puts the desktop back in place after the phone or tablet turns.
 *
 * Safari on iOS sends `resize` while it is still turning the page, with the
 * old width, height and safe-area insets, and sometimes leaves the page
 * scrolled by the difference between the two sizes. Windows then kept a size
 * fitted to the old screen, and the whole desktop sat shifted under a
 * sideways notch or Dynamic Island until something else moved. So, once a
 * turn starts, the page is scrolled back to its origin and `resize` is sent
 * again after Safari settles, which every window and panel already listens
 * to. The page never scrolls on its own, so this changes nothing elsewhere.
 */
export function useViewportSettle() {
  useEffect(() => {
    const timers = new Set<number>();
    let replaying = false;
    let landscape = window.innerWidth > window.innerHeight;

    const resetScroll = () => {
      if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo(0, 0);
      const scroller = document.scrollingElement;
      if (scroller && (scroller.scrollLeft !== 0 || scroller.scrollTop !== 0)) {
        scroller.scrollLeft = 0;
        scroller.scrollTop = 0;
      }
    };

    const settle = () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
      resetScroll();
      for (const delay of SETTLE_DELAYS) {
        const timer = window.setTimeout(() => {
          timers.delete(timer);
          landscape = window.innerWidth > window.innerHeight;
          resetScroll();
          replaying = true;
          try {
            window.dispatchEvent(new Event("resize"));
          } finally {
            replaying = false;
          }
        }, delay);
        timers.add(timer);
      }
    };

    const onResize = () => {
      if (replaying) return;
      const now = window.innerWidth > window.innerHeight;
      if (now === landscape) return;
      landscape = now;
      settle();
    };

    const orientation = window.screen?.orientation;
    window.addEventListener("orientationchange", settle);
    window.addEventListener("resize", onResize);
    orientation?.addEventListener?.("change", settle);
    return () => {
      window.removeEventListener("orientationchange", settle);
      window.removeEventListener("resize", onResize);
      orientation?.removeEventListener?.("change", settle);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);
}
