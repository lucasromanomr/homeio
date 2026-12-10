/* @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import { anchorIconMenu, iconMenuAnchor, iconMenuWidth } from "@/modules/shell/lib/menu-anchor";

describe("icon menu anchor", () => {
  it("narrows the menu on a small phone", () => {
    expect(iconMenuWidth(393)).toBe(300);
    expect(iconMenuWidth(320)).toBe(288);
  });

  it("opens under the icon, centred when it fits", () => {
    expect(iconMenuAnchor({ left: 500, right: 564, bottom: 300 }, 1180)).toEqual({ x: 380, y: 304 });
  });

  it("keeps the menu on screen for icons in the middle of a phone", () => {
    const { x } = iconMenuAnchor({ left: 208, right: 272, bottom: 260 }, 393);
    expect(x).toBeGreaterThanOrEqual(12);
    expect(x + 2 + 300).toBeLessThanOrEqual(393 - 12);
  });

  it("keeps the menu on screen at the edges of a 320 px phone", () => {
    for (const left of [8, 240]) {
      const { x } = iconMenuAnchor({ left, right: left + 64, bottom: 100 }, 320);
      expect(x).toBeGreaterThanOrEqual(12);
      expect(x + 2 + 288).toBeLessThanOrEqual(320 - 12);
    }
  });

  it("rewrites the event's point before Radix reads it", () => {
    const target = document.createElement("button");
    target.getBoundingClientRect = () => ({ left: 20, right: 84, bottom: 200 }) as DOMRect;
    const event = { currentTarget: target, clientX: 50, clientY: 150 };
    anchorIconMenu(event);
    expect(event.clientY).toBe(204);
    expect(event.clientX).toBeGreaterThanOrEqual(12);
  });
});
