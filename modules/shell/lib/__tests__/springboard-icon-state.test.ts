import { describe, expect, it } from "vitest";
import { paginate, springboardGrid, springboardIconState } from "@/modules/shell/lib/springboard-icon-state";
import type { AppItem } from "@/modules/apps/components/app-grid-presenters";

function app(status: AppItem["status"], condition?: string, busyAction?: string) {
  return {
    status,
    condition: condition ? { condition, exitCode: null } : null,
    busyAction: busyAction ?? null,
  } as Pick<AppItem, "status" | "condition" | "busyAction">;
}

describe("springboard icon states", () => {
  it("keeps running apps in colour with no mark, like the desktop", () => {
    expect(springboardIconState(app("running"))).toEqual({ grey: false, mark: null, dashed: false });
    expect(springboardIconState(app("running", "starting")).mark).toBeNull();
  });

  it("draws stopped apps in grey, with no green dot or other mark", () => {
    expect(springboardIconState(app("stopped"))).toEqual({ grey: true, mark: null, dashed: false });
  });

  it("puts a filled badge only on the states that need attention or are changing", () => {
    expect(springboardIconState(app("partial"))).toMatchObject({ grey: false, mark: "degraded" });
    expect(springboardIconState(app("running", "unhealthy"))).toMatchObject({ grey: false, mark: "unhealthy" });
    expect(springboardIconState(app("stopped", "crashed"))).toMatchObject({ grey: true, mark: "crashed" });
    expect(springboardIconState(app("stopped", "restarting"))).toMatchObject({ grey: true, mark: "restarting" });
    expect(springboardIconState(app("paused"))).toMatchObject({ grey: true, mark: "paused" });
    expect(springboardIconState(app("running", undefined, "update"))).toMatchObject({ mark: "processing" });
    expect(springboardIconState(app("updating"))).toMatchObject({ mark: "processing" });
  });

  it("outlines apps that never started and containers Homeio did not deploy", () => {
    expect(springboardIconState(app("stopped", "created"))).toEqual({ grey: true, mark: null, dashed: true });
    expect(springboardIconState(app("unmanaged"))).toMatchObject({ grey: false, dashed: true });
  });
});

describe("springboard pages", () => {
  it("fits four columns on a phone and more on a tablet, never fewer rows than one", () => {
    expect(springboardGrid(353, 500, 86, 96)).toEqual({ columns: 4, rows: 5 });
    expect(springboardGrid(280, 300, 86, 96)).toEqual({ columns: 4, rows: 3 });
    expect(springboardGrid(740, 800, 124, 118)).toEqual({ columns: 5, rows: 6 });
    expect(springboardGrid(353, 40, 86, 96).rows).toBe(1);
  });

  it("splits the icons into pages, and an empty Home still has one", () => {
    expect(paginate([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(paginate([], 8)).toEqual([[]]);
  });
});
