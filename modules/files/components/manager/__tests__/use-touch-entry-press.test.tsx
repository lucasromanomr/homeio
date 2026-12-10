/* @vitest-environment jsdom */
import { act, fireEvent, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LONG_PRESS_MS, useTouchEntryPress } from "@/modules/files/components/manager/use-touch-entry-press";

function Harness({ onClick, onMenu, onType }: { onClick: () => void; onMenu: () => void; onType: (type: string) => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const lastPointerType = useTouchEntryPress(rootRef);
  return (
    <div ref={rootRef}>
      <div data-entry-path="/DATA/a">
        <button
          type="button"
          onClick={() => {
            onType(lastPointerType.current);
            onClick();
          }}
          onContextMenu={onMenu}
        >
          a
        </button>
      </div>
    </div>
  );
}

function pointer(type: string, target: Element, name: "pointerDown" | "pointerUp" | "pointerMove", x = 10, y = 10) {
  fireEvent[name](target, { pointerType: type, isPrimary: true, clientX: x, clientY: y });
}

describe("useTouchEntryPress", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("reports a finger tap so the click can open the item", () => {
    const onClick = vi.fn();
    const onMenu = vi.fn();
    const onType = vi.fn();
    const { getByRole } = render(<Harness onClick={onClick} onMenu={onMenu} onType={onType} />);
    const button = getByRole("button");
    pointer("touch", button, "pointerDown");
    pointer("touch", button, "pointerUp");
    fireEvent.click(button);
    expect(onType).toHaveBeenCalledWith("touch");
    expect(onMenu).not.toHaveBeenCalled();
  });

  it("opens the menu after a long press and swallows the click that ends it", () => {
    const onClick = vi.fn();
    const onMenu = vi.fn();
    const { getByRole } = render(<Harness onClick={onClick} onMenu={onMenu} onType={vi.fn()} />);
    const button = getByRole("button");
    pointer("touch", button, "pointerDown");
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    expect(onMenu).toHaveBeenCalledTimes(1);
    pointer("touch", button, "pointerUp");
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("does not open the menu when the finger moves (a scroll)", () => {
    const onMenu = vi.fn();
    const { getByRole } = render(<Harness onClick={vi.fn()} onMenu={onMenu} onType={vi.fn()} />);
    const button = getByRole("button");
    pointer("touch", button, "pointerDown");
    pointer("touch", button, "pointerMove", 10, 40);
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    expect(onMenu).not.toHaveBeenCalled();
  });

  it("leaves the mouse alone", () => {
    const onMenu = vi.fn();
    const onType = vi.fn();
    const { getByRole } = render(<Harness onClick={vi.fn()} onMenu={onMenu} onType={onType} />);
    const button = getByRole("button");
    pointer("mouse", button, "pointerDown");
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    expect(onMenu).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(onType).toHaveBeenCalledWith("mouse");
  });
});
