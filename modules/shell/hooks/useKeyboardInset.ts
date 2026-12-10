"use client";

import { useEffect, useState } from "react";

/**
 * How much of the bottom of the screen the on-screen keyboard covers, in px.
 * iOS Safari keeps the layout viewport when the keyboard opens and only
 * shrinks the visual viewport, so content pinned to the bottom (the sign-in
 * form) would sit under the keyboard without this. 0 with no keyboard, and
 * on browsers that resize the page instead.
 */
export function useKeyboardInset() {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const viewport = typeof window !== "undefined" ? window.visualViewport : null;
    if (!viewport) return;
    const measure = () => {
      const next = Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop));
      // Pinch zoom and toolbars move the viewport by a few px; a keyboard is far taller.
      setInset(next > 80 ? next : 0);
    };
    measure();
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    return () => {
      viewport.removeEventListener("resize", measure);
      viewport.removeEventListener("scroll", measure);
    };
  }, []);
  return inset;
}
