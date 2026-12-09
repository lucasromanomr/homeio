/* @vitest-environment jsdom */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SystemBackupRunStatus } from "@/lib/shared/contracts/system";
import { queryKeys } from "@/lib/shared/query-keys";

const { fetchMock, cancelMock, notifyMock } = vi.hoisted(() => ({
  fetchMock: vi.fn(),
  cancelMock: vi.fn(),
  notifyMock: vi.fn(),
}));

vi.mock("@/lib/desktop/notification-events", () => ({
  dispatchDesktopNotificationEvent: notifyMock,
}));

vi.mock("@/modules/settings/hooks/backend/api", () => ({
  fetchSystemBackupsRequest: fetchMock,
  cancelBackupRunRequest: cancelMock,
}));

import { BackupRunIndicator } from "@/modules/system/components/backup-run-indicator";

const STARTED_AT = new Date(Date.now() - 2 * 60_000).toISOString();

function snapshot(run: Partial<SystemBackupRunStatus>) {
  return {
    run: {
      running: true,
      startedAt: STARTED_AT,
      scope: "full",
      bytesWritten: 5 * 1024 ** 2,
      cancelRequested: false,
      lastResult: null,
      ...run,
    },
  };
}

function renderIndicator(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<BackupRunIndicator enabled onOpenDetails={() => {}} />, { wrapper });
}

describe("BackupRunIndicator", () => {
  beforeEach(() => {
    window.localStorage.clear();
    fetchMock.mockReset();
    cancelMock.mockReset();
    notifyMock.mockReset();
  });
  afterEach(() => vi.restoreAllMocks());

  it("shows a running backup and hides it for this run only", async () => {
    fetchMock.mockResolvedValue(snapshot({}));
    renderIndicator();

    const card = await screen.findByRole("status", { name: "Backup in progress" });
    expect(card.textContent).toContain("Backing up · Full system");
    expect(card.textContent).toContain("5.0 MB written");

    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByRole("status", { name: "Backup in progress" })).toBeNull();
    expect(window.localStorage.getItem("homeio:backup-run-hidden")).toBe(STARTED_AT);
  });

  it("cancels only after confirming", async () => {
    fetchMock.mockResolvedValue(snapshot({}));
    cancelMock.mockResolvedValue({ cancelRequested: true });
    renderIndicator();

    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(cancelMock).not.toHaveBeenCalled();
    // The server reports the request on the next poll.
    fetchMock.mockResolvedValue(snapshot({ cancelRequested: true }));
    fireEvent.click(screen.getByRole("button", { name: "Stop backup" }));

    await waitFor(() => expect(cancelMock).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByRole("status", { name: "Backup in progress" }).textContent).toContain("Cancelling backup"),
    );
  });

  it("stays out of the way when nothing is running", async () => {
    fetchMock.mockResolvedValue(snapshot({ running: false, startedAt: null }));
    renderIndicator();

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByRole("status", { name: "Backup in progress" })).toBeNull();
  });

  it("reports a backup that ran entirely between two polls", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const old = { status: "completed" as const, finishedAt: "2026-01-01T00:00:00.000Z", backupId: "old", error: null };
    fetchMock.mockResolvedValue(snapshot({ running: false, startedAt: null, lastResult: old }));
    renderIndicator(client);
    await waitFor(() => expect(client.getQueryData(queryKeys.systemBackups)).toBeTruthy());
    expect(notifyMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValue(
      snapshot({
        running: false,
        startedAt: null,
        lastResult: { status: "completed", finishedAt: "2026-01-01T03:00:01.000Z", backupId: "quick", error: null },
      }),
    );
    await client.refetchQueries();

    await waitFor(() =>
      expect(notifyMock).toHaveBeenCalledWith(expect.objectContaining({ title: "Backup Completed" })),
    );
    expect(notifyMock).toHaveBeenCalledTimes(1);
  });
});
