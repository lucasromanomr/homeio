"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { dispatchDesktopNotificationEvent } from "@/lib/desktop/notification-events";
import { msg } from "@/lib/i18n";
import type { SystemBackupListResponse, SystemBackupRunStatus } from "@/lib/shared/contracts/system";
import { queryKeys } from "@/lib/shared/query-keys";
import { cancelBackupRunRequest, fetchSystemBackupsRequest } from "@/modules/settings/hooks/backend/api";

/** Scheduled backups start by themselves; notice them without hammering the server. */
const IDLE_POLL_MS = 30_000;
const RUNNING_POLL_MS = 2_000;

/**
 * How a run that ended reads in a notification: English templates, translated
 * where the notification is shown. A server error stays as the server wrote it.
 */
export function backupResultNotice(result: NonNullable<SystemBackupRunStatus["lastResult"]>) {
  if (result.status === "completed") return { title: msg("Backup finished"), message: msg("The new backup is in Settings › Backup.") };
  if (result.status === "cancelled") return { title: msg("Backup cancelled"), message: msg("It stopped and nothing it wrote was kept.") };
  return { title: msg("Backup failed"), message: result.error ?? msg("The backup didn’t finish.") };
}

/**
 * Follows the backup run from anywhere on the desktop and reports how it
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

  // A result already there when the desktop loads is old news; a new one is
  // reported, even a run that started and ended between two polls.
  const seenFinishedAt = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!run) return;
    const finishedAt = run.lastResult?.finishedAt ?? null;
    const seen = seenFinishedAt.current;
    seenFinishedAt.current = finishedAt;
    if (seen === undefined || run.running || !run.lastResult || finishedAt === seen) return;
    dispatchDesktopNotificationEvent({
      id: `backup-run-${run.lastResult.finishedAt}`,
      ...backupResultNotice(run.lastResult),
      kind: "backup-report",
    });
  }, [run]);

  const cancel = useCancelBackupRun();
  return { run, ...cancel, isCancelling: cancel.isCancelling || Boolean(run?.cancelRequested) };
}

export function useCancelBackupRun() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (runId: string | null) => cancelBackupRunRequest(runId),
    onSuccess: async () => {
      queryClient.setQueryData<SystemBackupListResponse | undefined>(queryKeys.systemBackups, (current) =>
        current?.run ? { ...current, run: { ...current.run, cancelRequested: true } } : current,
      );
      await queryClient.invalidateQueries({ queryKey: queryKeys.systemBackups });
    },
  });

  return {
    cancel: (runId: string | null) => mutation.mutate(runId),
    isCancelling: mutation.isPending,
    cancelError: mutation.error instanceof Error ? mutation.error.message : null,
  };
}
