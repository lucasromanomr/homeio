"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { dispatchDesktopNotificationEvent } from "@/lib/desktop/notification-events";
import type { SystemBackupListResponse } from "@/lib/shared/contracts/system";
import { queryKeys } from "@/lib/shared/query-keys";
import { cancelBackupRunRequest, fetchSystemBackupsRequest } from "@/modules/settings/hooks/backend/api";

// Scheduled backups start on their own; notice them without hammering the server.
const IDLE_POLL_MS = 30_000;
const RUNNING_POLL_MS = 3_000;

/**
 * Follows the backup run from anywhere on the desktop, and reports how it
 * ended. Shares its cache with Settings, so both show the same run.
 */
export function useBackupRun({ enabled }: { enabled: boolean }) {
  const query = useQuery({
    queryKey: queryKeys.systemBackups,
    queryFn: fetchSystemBackupsRequest,
    enabled,
    staleTime: 60_000,
    refetchInterval: (current) => (current.state.data?.run?.running ? RUNNING_POLL_MS : IDLE_POLL_MS),
  });
  const run = query.data?.run ?? null;

  // Results already there when the desktop loads are old news; any new one is
  // reported, even a quick run that started and ended between two polls.
  const seenFinishedAtRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!run) return;
    const finishedAt = run.lastResult?.finishedAt ?? null;
    const seen = seenFinishedAtRef.current;
    seenFinishedAtRef.current = finishedAt;
    if (seen === undefined || run.running || !run.lastResult || finishedAt === seen) return;

    const result = run.lastResult;
    if (result.status === "completed") {
      dispatchDesktopNotificationEvent({
        id: `backup-run-${result.backupId ?? result.finishedAt}`,
        title: "Backup Completed",
        message: result.backupId ? `Backup ${result.backupId} finished successfully.` : "Backup finished successfully.",
        kind: "backup-report",
      });
    } else if (result.status === "cancelled") {
      dispatchDesktopNotificationEvent({
        id: `backup-run-cancelled-${result.finishedAt}`,
        title: "Backup Cancelled",
        message: "The backup was stopped and nothing was kept.",
        kind: "backup-report",
      });
    } else {
      dispatchDesktopNotificationEvent({
        id: `backup-run-error-${result.finishedAt}`,
        title: "Backup Failed",
        message: result.error ?? "Backup run failed.",
        kind: "backup-report",
      });
    }
  }, [run]);

  const cancel = useCancelBackupRun();
  return { run, ...cancel, isCancelling: cancel.isCancelling || Boolean(run?.cancelRequested) };
}

export function useCancelBackupRun() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: cancelBackupRunRequest,
    onSuccess: async () => {
      queryClient.setQueryData<SystemBackupListResponse | undefined>(queryKeys.systemBackups, (current) =>
        current ? { ...current, run: { ...current.run, cancelRequested: true } } : current,
      );
      await queryClient.invalidateQueries({ queryKey: queryKeys.systemBackups });
    },
  });

  return {
    cancel: () => mutation.mutate(),
    isCancelling: mutation.isPending,
    cancelError: mutation.error instanceof Error ? mutation.error.message : null,
  };
}
