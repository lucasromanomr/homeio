/* @vitest-environment jsdom */

import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DESKTOP_NOTIFICATION_EVENT } from "@/lib/desktop/notification-events";
import type { SystemBackupListResponse } from "@/lib/shared/contracts/system";
import { createTestQueryClient, createWrapper } from "@/test/query-client-wrapper";
import { backupResultNotice, useBackupRun } from "@/modules/system/hooks/useBackupRun";

function snapshot(run: SystemBackupListResponse["run"]): SystemBackupListResponse {
  return {
    settings: { enabled: false, frequency: "weekly", dayOfWeek: "sunday", time: "03:00", retentionCount: 7, scope: "full", excludedPaths: [] },
    backups: [],
    backupRoot: "/DATA/Backups/homeio",
    run,
    availability: { runNow: { available: true, reason: null }, restore: { available: true, reason: null } },
  };
}

describe("useBackupRun", () => {
  it("reports a run that ends after the desktop loaded, not one that ended before", async () => {
    const old = { status: "completed" as const, finishedAt: "2026-12-01T03:00:00.000Z", backupId: "b0", error: null };
    const responses = [
      snapshot({ running: true, runId: "r1", startedAt: "2026-12-02T03:00:00.000Z", scope: "full", bytesWritten: 1, cancelRequested: false, lastResult: old }),
      snapshot({ running: false, runId: null, startedAt: null, scope: null, bytesWritten: null, cancelRequested: false, lastResult: { status: "failed", finishedAt: "2026-12-02T03:05:00.000Z", backupId: null, error: "disk full" } }),
    ];
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: responses.shift() ?? responses.at(-1) }))));
    const notices: { title: string; message: string }[] = [];
    window.addEventListener(DESKTOP_NOTIFICATION_EVENT, (event) => notices.push((event as CustomEvent).detail));
    const client = createTestQueryClient();

    const { result } = renderHook(() => useBackupRun({ enabled: true }), { wrapper: createWrapper(client) });
    await waitFor(() => expect(result.current.run?.running).toBe(true));
    expect(notices).toEqual([]);

    await client.refetchQueries();
    await waitFor(() => expect(notices).toHaveLength(1));
    expect(notices[0]).toMatchObject({ title: "Backup failed", message: "disk full" });
  });

  it("words each ending", () => {
    expect(backupResultNotice({ status: "completed", finishedAt: "", backupId: "b", error: null }).title).toBe("Backup finished");
    expect(backupResultNotice({ status: "cancelled", finishedAt: "", backupId: null, error: null }).title).toBe("Backup cancelled");
  });
});
