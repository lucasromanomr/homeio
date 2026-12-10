/** The notch, status bar and home indicator areas (env(safe-area-inset-*)), in px; all 0 on a computer. */
export type SafeAreaInsets = { top: number; right: number; bottom: number; left: number };

function readInset(name: string): number {
  const value = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
  return Number.isFinite(value) ? value : 0;
}

/** Read from the --safe-* variables in app/globals.css, so it follows the device's current orientation. */
export function safeAreaInsets(): SafeAreaInsets {
  if (typeof document === "undefined") return { top: 0, right: 0, bottom: 0, left: 0 };
  return {
    top: readInset("--safe-top"),
    right: readInset("--safe-right"),
    bottom: readInset("--safe-bottom"),
    left: readInset("--safe-left"),
  };
}

/**
 * A floating menu's collision padding grown by the safe areas, so a menu
 * opened near a phone's notch held sideways stays clear of it.
 */
export function collisionPaddingWithSafeArea(padding: SafeAreaInsets): SafeAreaInsets {
  const inset = safeAreaInsets();
  return {
    top: padding.top + inset.top,
    right: padding.right + inset.right,
    bottom: padding.bottom + inset.bottom,
    left: padding.left + inset.left,
  };
}
