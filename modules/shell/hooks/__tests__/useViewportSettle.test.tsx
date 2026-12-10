/* @vitest-environment jsdom */

import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETTLE_DELAYS, useViewportSettle } from "@/modules/shell/hooks/useViewportSettle";

function setSize(width: number, height: number) {
  Object.defineProperty(window, "innerWidth", { value: width, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: height, configurable: true });
}

describe("useViewportSettle", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setSize(393, 852);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("scrolls back and sends resize again once a turn settles", () => {
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    Object.defineProperty(window, "scrollX", { value: 40, configurable: true });
    const resizes = vi.fn();
    window.addEventListener("resize", resizes);
    const { unmount } = renderHook(() => useViewportSettle());

    window.dispatchEvent(new Event("orientationchange"));
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    setSize(852, 393);
    vi.advanceTimersByTime(Math.max(...SETTLE_DELAYS));
    expect(resizes).toHaveBeenCalledTimes(SETTLE_DELAYS.length);

    unmount();
    window.removeEventListener("resize", resizes);
    Object.defineProperty(window, "scrollX", { value: 0, configurable: true });
    vi.unstubAllGlobals();
  });

  it("treats a resize that flips the orientation as a turn, and ignores other resizes", () => {
    const resizes = vi.fn();
    const { unmount } = renderHook(() => useViewportSettle());
    window.addEventListener("resize", resizes);

    setSize(393, 700);
    window.dispatchEvent(new Event("resize"));
    vi.advanceTimersByTime(1000);
    expect(resizes).toHaveBeenCalledTimes(1);

    setSize(852, 393);
    window.dispatchEvent(new Event("resize"));
    vi.advanceTimersByTime(1000);
    expect(resizes).toHaveBeenCalledTimes(2 + SETTLE_DELAYS.length);

    unmount();
    window.removeEventListener("resize", resizes);
  });
});
