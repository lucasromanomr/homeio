import { useEffect, useRef, type MouseEvent, type PointerEvent } from "react";
import { haptic } from "@/lib/client/haptics";

/** How long a finger rests on an item before its menu opens, as on iOS. */
export const LONG_PRESS_MS = 500;
/** Moving further than this is a scroll, not a press. */
const MOVE_TOLERANCE = 10;

type Point = { clientX: number; clientY: number };

/**
 * Touch and hold for a context menu. iOS Safari never fires `contextmenu`
 * for a long press, so the menu a right-click opens on the desktop is opened
 * from a timer here instead. Only touch and pen start it; a mouse keeps the
 * right-click. The tap that ends a long press does not also click.
 *
 * Returns props to spread on each item's element, keyed by the item.
 */
export function useLongPress<T>(onLongPress: (event: MouseEvent, item: T) => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<Point | null>(null);
  const fired = useRef(false);
  const callback = useRef(onLongPress);
  useEffect(() => {
    callback.current = onLongPress;
  }, [onLongPress]);

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => cancel, []);

  return (item: T) => ({
    onPointerDown(event: PointerEvent<HTMLElement>) {
      cancel();
      fired.current = false;
      if (event.pointerType === "mouse" || event.isPrimary === false) return;
      const point = { clientX: event.clientX, clientY: event.clientY };
      start.current = point;
      const target = event.currentTarget;
      timer.current = setTimeout(() => {
        timer.current = null;
        fired.current = true;
        haptic("medium");
        callback.current(
          {
            ...point,
            currentTarget: target,
            target,
            preventDefault: () => undefined,
            stopPropagation: () => undefined,
          } as unknown as MouseEvent,
          item,
        );
      }, LONG_PRESS_MS);
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const from = start.current;
      if (from && Math.hypot(event.clientX - from.clientX, event.clientY - from.clientY) > MOVE_TOLERANCE) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onClickCapture(event: MouseEvent<HTMLElement>) {
      if (!fired.current) return;
      fired.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  });
}
