/* @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readShellLayout } from "@/hooks/useShellLayout";

/** A matchMedia that answers the two layout queries for a given screen. */
function screen({ width, height, touch }: { width: number; height: number; touch: boolean }) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches:
      query.includes("pointer: coarse")
        ? width < 768 || touch
        : query.includes("width >= 40rem")
          ? width >= 640 && height >= 600
          : false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

afterEach(() => vi.unstubAllGlobals());

describe("readShellLayout", () => {
  it("draws the desktop on a computer", () => {
    screen({ width: 1440, height: 900, touch: false });
    expect(readShellLayout()).toBe("desktop");
  });

  it("draws a phone layout on an iPhone, upright or sideways", () => {
    screen({ width: 393, height: 852, touch: true });
    expect(readShellLayout()).toBe("phone");
    screen({ width: 852, height: 393, touch: true });
    expect(readShellLayout()).toBe("phone");
  });

  it("draws a tablet layout on an iPad either way round, even wider than a laptop", () => {
    screen({ width: 820, height: 1180, touch: true });
    expect(readShellLayout()).toBe("tablet");
    screen({ width: 1180, height: 820, touch: true });
    expect(readShellLayout()).toBe("tablet");
  });

  it("treats an iPad window in Split View as a phone", () => {
    screen({ width: 550, height: 1180, touch: true });
    expect(readShellLayout()).toBe("phone");
  });

  it("treats a narrow desktop window as handheld too", () => {
    screen({ width: 700, height: 900, touch: false });
    expect(readShellLayout()).toBe("tablet");
    screen({ width: 500, height: 900, touch: false });
    expect(readShellLayout()).toBe("phone");
  });
});
