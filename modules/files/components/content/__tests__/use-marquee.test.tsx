/* @vitest-environment jsdom */

import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useMarquee } from "@/modules/files/components/content/use-marquee";

function Area(props: { onStart: () => void; onChange: () => void; onBackgroundClick: () => void }) {
  const { containerRef, onPointerDown } = useMarquee<HTMLDivElement>({ enabled: true, ...props });
  return (
    <div ref={containerRef} data-testid="area" onPointerDown={onPointerDown}>
      <div data-entry-path="a">a</div>
    </div>
  );
}

function pointer(type: string, init: Record<string, unknown>) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { button: 0, pointerId: 1, clientX: 0, clientY: 0, ...init });
  return event;
}

describe("useMarquee", () => {
  it("leaves a finger on the background to scroll", () => {
    const props = { onStart: vi.fn(), onChange: vi.fn(), onBackgroundClick: vi.fn() };
    const { getByTestId } = render(<Area {...props} />);
    fireEvent(getByTestId("area"), pointer("pointerdown", { pointerType: "touch" }));
    window.dispatchEvent(pointer("pointermove", { pointerType: "touch", clientX: 40, clientY: 80 }));
    window.dispatchEvent(pointer("pointerup", { pointerType: "touch", clientX: 40, clientY: 80 }));
    expect(props.onStart).not.toHaveBeenCalled();
    expect(props.onBackgroundClick).not.toHaveBeenCalled();
  });

  it("does not take a cancelled press for a click on the background", () => {
    const props = { onStart: vi.fn(), onChange: vi.fn(), onBackgroundClick: vi.fn() };
    const { getByTestId } = render(<Area {...props} />);
    fireEvent(getByTestId("area"), pointer("pointerdown", { pointerType: "pen" }));
    window.dispatchEvent(pointer("pointercancel", { pointerType: "pen" }));
    expect(props.onBackgroundClick).not.toHaveBeenCalled();

    fireEvent(getByTestId("area"), pointer("pointerdown", { pointerType: "mouse" }));
    window.dispatchEvent(pointer("pointerup", { pointerType: "mouse" }));
    expect(props.onBackgroundClick).toHaveBeenCalledOnce();
  });
});
