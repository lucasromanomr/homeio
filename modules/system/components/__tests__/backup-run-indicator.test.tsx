/* @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SystemBackupRunStatus } from "@/lib/shared/contracts/system";

const state = vi.hoisted(() => ({
  run: null as SystemBackupRunStatus | null,
  cancel: vi.fn(),
  isCancelling: false,
}));

vi.mock("@/modules/system/hooks/useBackupRun", () => ({
  useBackupRun: () => ({ run: state.run, cancel: state.cancel, isCancelling: state.isCancelling, cancelError: null }),
}));

import { BackupRunIndicator, formatElapsed } from "@/modules/system/components/backup-run-indicator";

const running: SystemBackupRunStatus = {
  running: true,
  runId: "run-1",
  startedAt: new Date(Date.now() - 65_000).toISOString(),
  scope: "full",
  bytesWritten: 1.5e9,
  cancelRequested: false,
  lastResult: null,
};

describe("BackupRunIndicator", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    state.run = running;
    state.cancel.mockReset();
    state.isCancelling = false;
  });

  it("shows the running backup and stops it only after asking", () => {
    const onOpenDetails = vi.fn();
    render(<BackupRunIndicator enabled onOpenDetails={onOpenDetails} />);

    const card = screen.getByRole("status", { name: "Backup in progress" });
    expect(card.textContent).toContain("Everything · 1 min · 1.5 GB written");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(state.cancel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Keep going" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(state.cancel).toHaveBeenCalledWith("run-1");

    fireEvent.click(screen.getByRole("button", { name: "Open backup settings" }));
    expect(onOpenDetails).toHaveBeenCalled();
  });

  it("hides for this run only", () => {
    const { rerender } = render(<BackupRunIndicator enabled onOpenDetails={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByRole("status")).toBeNull();

    state.run = { ...running, runId: "run-2" };
    rerender(<BackupRunIndicator enabled onOpenDetails={() => undefined} />);
    expect(screen.getByRole("status", { name: "Backup in progress" })).toBeTruthy();
  });

  it("says when it is stopping, and shows nothing when idle or disabled", () => {
    state.isCancelling = true;
    const { rerender } = render(<BackupRunIndicator enabled onOpenDetails={() => undefined} />);
    expect(screen.getByText("Stopping the backup…")).toBeTruthy();

    state.run = { ...running, running: false, runId: null };
    rerender(<BackupRunIndicator enabled onOpenDetails={() => undefined} />);
    expect(screen.queryByRole("status")).toBeNull();

    state.run = running;
    rerender(<BackupRunIndicator enabled={false} onOpenDetails={() => undefined} />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("counts the elapsed time", () => {
    const start = "2026-12-01T03:00:00.000Z";
    expect(formatElapsed(start, Date.parse(start) + 42_000)).toBe("42 s");
    expect(formatElapsed(start, Date.parse(start) + 5 * 60_000)).toBe("5 min");
    expect(formatElapsed(start, Date.parse(start) + 65 * 60_000)).toBe("1 h 05 min");
  });
});
