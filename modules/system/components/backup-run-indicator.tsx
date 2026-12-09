"use client";

import { HardDrive, Loader2 } from "@/components/icons/platform-icons";
import { useEffect, useState } from "react";
import type { SystemBackupRunStatus } from "@/lib/shared/contracts/system";
import { BACKUP_SCOPE_LABELS, formatElapsedSince } from "@/modules/settings/components/panel/backup-helpers";
import { formatStorageSize } from "@/modules/settings/components/panel/controls";
import { useBackupRun } from "@/modules/settings/hooks/useBackupRun";
import { useT } from "@/lib/i18n";

const HIDDEN_RUN_KEY = "homeio:backup-run-hidden";

const BUTTON =
  "h-8 rounded-[var(--system-radius-control)] border border-glass-border/60 bg-white/5 px-3 text-xs font-medium text-foreground/70 transition-colors hover:bg-white/8 hover:text-foreground disabled:opacity-50";
const DANGER_BUTTON =
  "h-8 rounded-[var(--system-radius-control)] border border-status-red/30 bg-status-red/15 px-3 text-xs font-medium text-status-red transition-colors hover:bg-status-red/25 disabled:opacity-50";

type BackupRunCardProps = {
  run: SystemBackupRunStatus;
  isCancelling: boolean;
  error: string | null;
  onHide: () => void;
  onCancel: () => void;
  onOpenDetails: () => void;
};

/** Floating card while a backup runs, so it is visible outside Settings. */
export function BackupRunCard({ run, isCancelling, error, onHide, onCancel, onOpenDetails }: BackupRunCardProps) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const details = [
    run.startedAt ? `Started ${formatElapsedSince(run.startedAt)}` : null,
    run.bytesWritten !== null ? `${formatStorageSize(run.bytesWritten)} written` : null,
  ].filter(Boolean);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={t("Backup in progress")}
      className="fixed right-4 bottom-24 z-[140] w-[min(92vw,24rem)] animate-in fade-in slide-in-from-bottom-2 duration-200 md:right-5 md:bottom-5"
    >
      <div className="overflow-hidden rounded-[var(--system-radius-control)] border border-glass-border/50 bg-popover/90 shadow-[0_8px_32px_rgba(0,0,0,0.28)] backdrop-blur-2xl">
        <button
          type="button"
          onClick={onOpenDetails}
          className="flex w-full items-center gap-3 px-4 pt-3 text-left"
          aria-label={t("Open backup settings")}
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/12 text-primary">
            {isCancelling ? <Loader2 className="size-4 animate-spin" /> : <HardDrive className="size-4" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm text-foreground">
              {isCancelling ? t("Cancelling backup…") : t("Backing up")}
              {run.scope && !isCancelling ? (
                <span className="text-foreground/60"> · {t(BACKUP_SCOPE_LABELS[run.scope])}</span>
              ) : null}
            </span>
            <span className="block truncate text-xs text-muted-foreground/75">
              {isCancelling ? t("Removing what was written so far") : details.join(" · ")}
            </span>
          </span>
        </button>

        <div className="mx-4 mt-2.5 h-1 overflow-hidden rounded-full bg-background/65">
          <div className="h-full w-1/3 animate-pulse rounded-full bg-primary/60" />
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3">
          {confirming && !isCancelling ? (
            <>
              <span className="mr-auto text-xs text-foreground/70">{t("Stop and discard this backup?")}</span>
              <button type="button" className={BUTTON} onClick={() => setConfirming(false)}>
                {t("Keep going")}</button>
              <button type="button" className={DANGER_BUTTON} onClick={onCancel}>
                {t("Stop backup")}</button>
            </>
          ) : (
            <>
              <span className="mr-auto text-[11px] text-muted-foreground/70">{t("Keeps running if you hide it")}</span>
              <button type="button" className={BUTTON} onClick={onHide}>
                {t("Hide")}</button>
              <button type="button" className={DANGER_BUTTON} disabled={isCancelling} onClick={() => setConfirming(true)}>
                {t("Cancel")}</button>
            </>
          )}
        </div>

        {error ? (
          <div className="border-t border-glass-border/40 px-4 py-2 text-xs text-status-red/92">{error}</div>
        ) : null}
      </div>
    </div>
  );
}

type BackupRunIndicatorProps = {
  /** False while the desktop is locked or in demo mode. */
  enabled: boolean;
  onOpenDetails: () => void;
};

export function BackupRunIndicator({ enabled, onOpenDetails }: BackupRunIndicatorProps) {
  const { run, cancel, isCancelling, cancelError } = useBackupRun({ enabled });
  // Hiding is per run: the next backup shows up again.
  const [hiddenRun, setHiddenRun] = useState<string | null>(null);
  useEffect(() => {
    setHiddenRun(window.localStorage.getItem(HIDDEN_RUN_KEY));
  }, []);

  if (!enabled || !run?.running || !run.startedAt || hiddenRun === run.startedAt) return null;
  const startedAt = run.startedAt;

  return (
    <BackupRunCard
      run={run}
      isCancelling={isCancelling}
      error={cancelError}
      onHide={() => {
        window.localStorage.setItem(HIDDEN_RUN_KEY, startedAt);
        setHiddenRun(startedAt);
      }}
      onCancel={cancel}
      onOpenDetails={onOpenDetails}
    />
  );
}
