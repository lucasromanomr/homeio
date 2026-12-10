import type { AppItem } from "@/modules/apps/components/app-grid-presenters";

/** The filled badge on an icon's corner, for the states that need attention. */
export type SpringboardMark = "degraded" | "unhealthy" | "crashed" | "restarting" | "processing" | "paused";

export type SpringboardIconState = {
  /** Running apps keep their colours; anything else is drawn in grey, as on the desktop. */
  grey: boolean;
  mark: SpringboardMark | null;
  /** Never started, or a container Homeio did not deploy: a dashed outline. */
  dashed: boolean;
};

/**
 * How an app icon looks on the handheld Home. The same rules as the desktop:
 * colour means running and grey means stopped. No green dot for "running";
 * a glyph only where something needs attention or is changing, so colour is
 * never the only signal.
 */
export function springboardIconState(app: Pick<AppItem, "status" | "condition" | "busyAction">): SpringboardIconState {
  if (app.busyAction || app.status === "updating") return { grey: true, mark: "processing", dashed: false };
  const condition = app.condition?.condition ?? app.status;
  switch (condition) {
    case "running":
    case "starting":
      return { grey: false, mark: null, dashed: false };
    case "partial":
      return { grey: false, mark: "degraded", dashed: false };
    case "unhealthy":
      return { grey: false, mark: "unhealthy", dashed: false };
    case "crashed":
      return { grey: true, mark: "crashed", dashed: false };
    case "restarting":
      return { grey: true, mark: "restarting", dashed: false };
    case "paused":
      return { grey: true, mark: "paused", dashed: false };
    case "created":
      return { grey: true, mark: null, dashed: true };
    case "unmanaged":
      return { grey: false, mark: null, dashed: true };
    default:
      return { grey: true, mark: null, dashed: false };
  }
}

/**
 * Icons per page: as many columns of `minColumn` px as fit (4 on a phone, up
 * to 8 on a tablet), and as many rows of `minRow` px. Home never scrolls, so
 * whatever does not fit goes to the next page.
 */
export function springboardGrid(width: number, height: number, minColumn: number, minRow: number) {
  const columns = width >= 432 ? Math.max(4, Math.min(8, Math.floor(width / minColumn))) : Math.max(3, Math.min(4, Math.floor(width / 68)));
  const rows = Math.max(1, Math.min(6, Math.floor(height / minRow)));
  return { columns, rows };
}

/** Splits the tiles into pages of `size`. An empty Home still has one page. */
export function paginate<T>(items: T[], size: number): T[][] {
  if (size <= 0 || items.length === 0) return [items];
  const pages: T[][] = [];
  for (let start = 0; start < items.length; start += size) pages.push(items.slice(start, start + size));
  return pages;
}
