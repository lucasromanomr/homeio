/**
 * Where a Home screen icon's menu opens.
 *
 * Radix opens a context menu at the pointer, on its right, and flips it to the
 * left when it does not fit; it never shifts it sideways. On a phone a 300 px
 * menu fits on neither side of an icon in the middle columns, so it would hang
 * off the screen. Like iOS, the menu opens under the icon instead, moved
 * sideways just enough to stay on screen.
 */

/** Matches `collisionPadding` of `ContextMenuContent`. */
const EDGE = 12;
/** Radix draws the menu 2 px from the point it opens at. */
const OFFSET = 2;
/** Icon menus are 300 px wide, narrowed on small phones by handheld.css. */
export const ICON_MENU_WIDTH = 300;

export function iconMenuWidth(viewportWidth: number): number {
  return Math.min(ICON_MENU_WIDTH, viewportWidth - 2 * 16);
}

export function iconMenuAnchor(
  icon: { left: number; right: number; bottom: number },
  viewportWidth: number,
): { x: number; y: number } {
  const width = iconMenuWidth(viewportWidth);
  const centred = (icon.left + icon.right) / 2 - width / 2 - OFFSET;
  const max = viewportWidth - EDGE - width - OFFSET;
  return { x: Math.max(EDGE, Math.min(centred, max)), y: icon.bottom + 4 };
}

/**
 * Moves the point a context menu or a long press opens at to the icon's
 * anchor. Runs before the Radix trigger's own handler, which reads `clientX`
 * and `clientY` from the same event.
 */
export function anchorIconMenu(event: { currentTarget: Element; clientX: number; clientY: number }) {
  const { x, y } = iconMenuAnchor(event.currentTarget.getBoundingClientRect(), window.innerWidth);
  Object.defineProperty(event, "clientX", { value: x, configurable: true });
  Object.defineProperty(event, "clientY", { value: y, configurable: true });
}
