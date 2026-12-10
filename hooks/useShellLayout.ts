"use client";

import { useEffect, useSyncExternalStore } from "react";

/**
 * Which shell to draw. "phone" and "tablet" are both handheld: a springboard
 * Home with a glass Dock, and one tool filling the screen at a time. A tablet
 * has room for the widget column and more icons per page.
 *
 * Handheld is not only about width: a touch screen with no hover (an iPad, a
 * phone held sideways) is handheld at any size, and anything narrower than
 * 768px is handheld with a mouse too. An iPad window in Split View at about
 * 550pt, and a phone held sideways, are short or narrow enough to be a phone.
 */
export type ShellLayout = "desktop" | "phone" | "tablet";

/** Kept in step with the `handheld` variant in globals.css. */
export const HANDHELD_QUERY = "(width < 48rem), (pointer: coarse) and (hover: none)";
/** Room for tablet widgets. A phone held sideways is wide but short. */
export const TABLET_QUERY = "(width >= 40rem) and (height >= 37.5rem)";

function subscribeLayout(callback: () => void) {
  if (typeof window.matchMedia !== "function") return () => undefined;
  const queries = [HANDHELD_QUERY, TABLET_QUERY].map((query) => window.matchMedia(query));
  queries.forEach((media) => media.addEventListener?.("change", callback));
  return () => queries.forEach((media) => media.removeEventListener?.("change", callback));
}

export function readShellLayout(): ShellLayout {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "desktop";
  if (!window.matchMedia(HANDHELD_QUERY).matches) return "desktop";
  return window.matchMedia(TABLET_QUERY).matches ? "tablet" : "phone";
}

const getServerLayoutSnapshot = (): ShellLayout => "desktop";

export function useShellLayout(): ShellLayout {
  return useSyncExternalStore(subscribeLayout, readShellLayout, getServerLayoutSnapshot);
}

export function useIsHandheld() {
  return useShellLayout() !== "desktop";
}

/**
 * Marks <html data-handheld> while the handheld shell is drawn, so global CSS
 * (iOS menus, the system font, safe areas, no page scroll) applies only there.
 */
export function useHandheldDocument(layout: ShellLayout) {
  useEffect(() => {
    const root = document.documentElement;
    if (layout === "desktop") {
      delete root.dataset.handheld;
      return;
    }
    root.dataset.handheld = layout;
    return () => {
      delete root.dataset.handheld;
    };
  }, [layout]);
}
