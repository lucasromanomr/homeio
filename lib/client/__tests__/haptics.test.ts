/* @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";
import { haptic } from "@/lib/client/haptics";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("haptic", () => {
  it("uses the native Haptics plugin when a wrapper provides one", () => {
    const impact = vi.fn(() => Promise.resolve());
    const selectionChanged = vi.fn(() => Promise.resolve());
    vi.stubGlobal("Capacitor", { Plugins: { Haptics: { impact, selectionChanged } } });
    haptic("medium");
    haptic("selection");
    expect(impact).toHaveBeenCalledWith({ style: "MEDIUM" });
    expect(selectionChanged).toHaveBeenCalled();
  });

  it("falls back to the Vibration API, and does nothing without it", () => {
    const vibrate = vi.fn();
    Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
    haptic("light");
    expect(vibrate).toHaveBeenCalledWith(8);
    Object.defineProperty(navigator, "vibrate", { value: undefined, configurable: true });
    expect(() => haptic("success")).not.toThrow();
  });
});
