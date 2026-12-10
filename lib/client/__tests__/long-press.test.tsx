/* @vitest-environment jsdom */

import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLongPress } from "@/lib/client/long-press";

function Row({ onLongPress, onClick }: { onLongPress: () => void; onClick: () => void }) {
  const press = useLongPress<string>(() => onLongPress());
  return (
    <button type="button" onClick={onClick} {...press("row")}>
      Row
    </button>
  );
}

describe("useLongPress", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("fires after a held touch and swallows the click that follows", () => {
    const onLongPress = vi.fn();
    const onClick = vi.fn();
    render(<Row onLongPress={onLongPress} onClick={onClick} />);
    const row = screen.getByRole("button", { name: "Row" });
    fireEvent.pointerDown(row, { pointerType: "touch", isPrimary: true, clientX: 10, clientY: 10 });
    act(() => vi.advanceTimersByTime(600));
    fireEvent.pointerUp(row, { pointerType: "touch" });
    fireEvent.click(row);
    expect(onLongPress).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("leaves a quick tap and the mouse alone", () => {
    const onLongPress = vi.fn();
    const onClick = vi.fn();
    render(<Row onLongPress={onLongPress} onClick={onClick} />);
    const row = screen.getByRole("button", { name: "Row" });
    fireEvent.pointerDown(row, { pointerType: "touch", isPrimary: true, clientX: 10, clientY: 10 });
    act(() => vi.advanceTimersByTime(100));
    fireEvent.pointerUp(row, { pointerType: "touch" });
    fireEvent.click(row);
    fireEvent.pointerDown(row, { pointerType: "mouse", clientX: 10, clientY: 10 });
    act(() => vi.advanceTimersByTime(600));
    expect(onLongPress).not.toHaveBeenCalled();
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
