/* @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createPortal } from "react-dom";
import { useWindowHeaderSlots } from "@/components/ui/window-leading-slot";
import { opensMaximized, TASKBAR_CLEARANCE, Window } from "@/modules/shell/components/window";

function renderWindow(overrides: Partial<React.ComponentProps<typeof Window>> = {}) {
  const props = {
    id: "store",
    title: "App Store",
    icon: "app-store" as const,
    state: "open" as const,
    isFocused: true,
    zIndex: 100,
    onFocus: vi.fn(),
    onClose: vi.fn(),
    onMinimize: vi.fn(),
    onClosed: vi.fn(),
    ...overrides,
  };
  render(
    <Window {...props}>
      <div>content</div>
    </Window>,
  );
  return props;
}

describe("Window", () => {
  it("maximizes into the area above the floating taskbar", () => {
    renderWindow();

    fireEvent.click(screen.getByRole("button", { name: "Maximize" }));

    const style = screen.getByRole("dialog", { name: "App Store" }).getAttribute("style") ?? "";
    // 12px from the screen edges and above the taskbar on a computer, where
    // every safe-area inset is 0; clear of the notch and status bar on a phone.
    expect(style).toContain("top: calc(12px + var(--safe-top))");
    expect(style).toContain("left: max(12px, var(--safe-left))");
    expect(style).toContain("right: max(12px, var(--safe-right))");
    expect(style).toContain("bottom: var(--window-bottom)");
    expect(TASKBAR_CLEARANCE).toBe(84);
    expect(screen.getByRole("button", { name: "Restore" })).toBeTruthy();
  });

  it("wires the title bar buttons", () => {
    const props = renderWindow();

    fireEvent.click(screen.getByRole("button", { name: "Minimize" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(props.onMinimize).toHaveBeenCalledOnce();
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it("stays mounted but hidden from assistive tech while minimized", () => {
    renderWindow({ state: "minimized" });

    const frame = screen.getByText("content").closest("section");
    expect(frame?.getAttribute("aria-hidden")).toBe("true");
    expect(frame?.dataset.state).toBe("minimized");
  });

  it("reports the end of its close animation", () => {
    const props = renderWindow({ state: "closing" });

    const frame = screen.getByRole("dialog", { name: "App Store" });
    // jsdom has no AnimationEvent, so React may listen for the prefixed name.
    fireEvent.animationEnd(frame);
    if (vi.mocked(props.onClosed).mock.calls.length === 0) {
      fireEvent(frame, new Event("webkitAnimationEnd", { bubbles: true }));
    }

    expect(props.onClosed).toHaveBeenCalledOnce();
  });

  it("keeps a crash inside the window and reloads it", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    let broken = true;
    function Content() {
      if (broken) throw new TypeError("Cannot read properties of undefined (reading 'size')");
      return <div>content</div>;
    }
    render(
      <Window id="files" title="Files" subtitle="/DATA/media" icon="files" state="open" isFocused zIndex={1}
        onFocus={vi.fn()} onClose={vi.fn()} onMinimize={vi.fn()} onClosed={vi.fn()}>
        <Content />
      </Window>,
    );

    expect(screen.getByRole("heading", { name: "Files stopped working" })).toBeTruthy();
    expect(screen.getByText(/while showing \/DATA\/media/)).toBeTruthy();
    expect(screen.getByText("TypeError: Cannot read properties of undefined (reading 'size')")).toBeTruthy();
    // The title bar still works, so the window can be closed.
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();

    broken = false;
    fireEvent.click(screen.getByRole("button", { name: "Reload Files" }));
    expect(screen.getByText("content")).toBeTruthy();
    error.mockRestore();
  });

  describe("on a phone", () => {
    function Tabs() {
      const slots = useWindowHeaderSlots();
      const tabs = <div role="tablist" aria-label="Sections" />;
      return slots.center ? createPortal(tabs, slots.center) : null;
    }
    function renderAt(width: number, height: number) {
      const size = { width: window.innerWidth, height: window.innerHeight };
      window.innerWidth = width;
      window.innerHeight = height;
      render(
        <Window id="monitor" title="Monitor" icon="monitor" state="open" isFocused zIndex={1}
          onFocus={vi.fn()} onClose={vi.fn()} onMinimize={vi.fn()} onClosed={vi.fn()}>
          <Tabs />
        </Window>,
      );
      window.innerWidth = size.width;
      window.innerHeight = size.height;
      return screen.getByRole("dialog", { name: "Monitor" });
    }

    it("fills the screen below the status bar and puts the tabs under the title bar", () => {
      const frame = renderAt(393, 852);
      const style = frame.getAttribute("style") ?? "";
      expect(style).toContain("top: var(--safe-top)");
      // Clear of a notch held sideways: the wallpaper shows beside the window there.
      expect(style).toContain("left: var(--safe-left)");
      expect(style).toContain("right: var(--safe-right)");
      expect(style).not.toContain("padding-left");
      expect(screen.queryByRole("button", { name: "Maximize" })).toBeNull();
      const tabs = screen.getByRole("tablist", { name: "Sections" });
      expect(frame.querySelector("header")?.contains(tabs)).toBe(false);
    });

    it("fills the screen when held sideways", () => {
      renderAt(852, 393);
      expect(screen.queryByRole("button", { name: "Maximize" })).toBeNull();
    });

    it("keeps the tabs in the title bar of a floating window", () => {
      const frame = renderAt(1440, 900);
      expect(frame.querySelector("header")?.contains(screen.getByRole("tablist", { name: "Sections" }))).toBe(true);
    });
  });

  it("opens maximized on a phone, a tablet or a narrow screen", () => {
    const size = (width: number, height: number, coarse: boolean) => {
      Object.defineProperty(window, "innerWidth", { value: width, configurable: true });
      Object.defineProperty(window, "innerHeight", { value: height, configurable: true });
      window.matchMedia = ((query: string) => ({ matches: coarse && query === "(pointer: coarse)" })) as typeof window.matchMedia;
    };
    const original = window.matchMedia;
    try {
      size(820, 1180, true); // iPad portrait
      expect(opensMaximized()).toBe(true);
      size(1180, 820, true); // iPad landscape
      expect(opensMaximized()).toBe(true);
      size(1366, 1024, true); // iPad Pro 12.9 landscape
      expect(opensMaximized()).toBe(true);
      size(1440, 900, false); // computer
      expect(opensMaximized()).toBe(false);
      size(860, 900, false); // narrow browser window
      expect(opensMaximized()).toBe(true);
      size(1920, 1080, true); // touch monitor
      expect(opensMaximized()).toBe(false);

      size(1180, 820, true);
      renderWindow();
      expect(screen.getByRole("button", { name: "Restore" })).toBeTruthy();
    } finally {
      window.matchMedia = original;
      size(1024, 768, false);
      window.matchMedia = original;
    }
  });
});
