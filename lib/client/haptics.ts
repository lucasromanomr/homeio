import { plugins, quiet } from "@/lib/client/native";

function vibrate(pattern: number | number[]) {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(pattern);
}

export type HapticKind = "light" | "medium" | "selection" | "success" | "warning" | "error";

/**
 * Haptic feedback for touch gestures (a page change, a long press, a pull).
 * Uses the native Haptics plugin when a wrapper provides one, otherwise the
 * Vibration API where the browser has it (Android); Safari has neither and
 * stays silent.
 *
 * A short tap of feedback, matched to what happened.
 */
export function haptic(kind: HapticKind = "light") {
  const haptics = plugins().Haptics;
  if (haptics) {
    if (kind === "selection") quiet(haptics.selectionChanged?.());
    else if (kind === "success" || kind === "warning" || kind === "error") quiet(haptics.notification?.({ type: kind.toUpperCase() as "SUCCESS" }));
    else quiet(haptics.impact?.({ style: kind === "medium" ? "MEDIUM" : "LIGHT" }));
    return;
  }
  vibrate({ light: 8, medium: 14, selection: 4, success: [8, 40, 8], warning: [14, 60, 14], error: [20, 50, 20, 50, 20] }[kind]);
}

