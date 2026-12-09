/**
 * A light tap of feedback, like iOS gives when a context menu opens. Uses the
 * Capacitor Haptics plugin inside the iOS/Android shell when it is installed,
 * and the Vibration API where a browser has one. Safari has neither, so the
 * web app on an iPhone stays silent rather than faking it.
 */
type HapticsPlugin = { impact?: (options: { style: "LIGHT" | "MEDIUM" | "HEAVY" }) => Promise<void> };

export function tapFeedback(style: "LIGHT" | "MEDIUM" = "LIGHT") {
  if (typeof window === "undefined") return;
  const haptics = (window as unknown as { Capacitor?: { Plugins?: { Haptics?: HapticsPlugin } } }).Capacitor?.Plugins?.Haptics;
  if (haptics?.impact) {
    void haptics.impact({ style }).catch(() => undefined);
    return;
  }
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    navigator.vibrate(style === "LIGHT" ? 8 : 14);
  }
}
