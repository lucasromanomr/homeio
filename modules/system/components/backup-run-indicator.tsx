"use client";

import { useEffect, useState } from "react";
import { HomeioIcon } from "@/components/icons/homeio-icon";
import { useT } from "@/lib/i18n";
import type { SystemBackupRunStatus } from "@/lib/shared/contracts/system";
import { BACKUP_SCOPES } from "@/modules/settings/components/sections/backup-contents";
import { formatSize } from "@/modules/settings/components/settings-model";
import { useBackupRun } from "@/modules/system/hooks/useBackupRun";

const HIDDEN_RUN_KEY = "homeio:backup-run-hidden";

/** "12 s", "4 min", "1 h 05 min" since `startedAt`. */
export function formatElapsed(startedAt: string, now = Date.now()) {
  const seconds = Math.max(0, Math.round((now - Date.parse(startedAt)) / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

const GHOST = "h-[34px] rounded-full px-3.5 text-[13px] font-bold text-fg-2 transition-colors hover:bg-hover hover:text-fg disabled:opacity-50";
const DANGER = "h-[34px] rounded-full bg-danger-soft px-3.5 text-[13px] font-extrabold text-danger-ink transition-colors hover:brightness-95 disabled:opacity-50";

/** Floating card above the taskbar while a backup runs, so it shows outside Settings too. */
export function BackupRunCard({
  run,
  isCancelling,
  error,
  now,
  onHide,
  onCancel,
  onOpenDetails,
}: {
  run: SystemBackupRunStatus;
  isCancelling: boolean;
  error: string | null;
  now: number;
  onHide: () => void;
  onCancel: () => void;
  onOpenDetails: () => void;
}) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const details = [
    run.scope ? t(BACKUP_SCOPES[run.scope].label) : null,
    run.startedAt ? formatElapsed(run.startedAt, now) : null,
    run.bytesWritten !== null ? t("{size} written", { size: formatSize(run.bytesWritten) }) : null,
  ].filter(Boolean);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={t("Backup in progress")}
      className="animate-homeio-in fixed right-[max(0.75rem,var(--safe-right))] bottom-[calc(80px+var(--taskbar-bottom))] z-[330] w-[min(calc(100vw-24px-var(--safe-left)-var(--safe-right)),22rem)] font-sans text-fg"
    >
      <div className="overflow-hidden rounded-[22px] border border-glass-edge bg-glass-strong shadow-[var(--shadow-float)] backdrop-blur-[30px] backdrop-saturate-[1.8]">
        <button type="button" onClick={onOpenDetails} className="flex w-full items-center gap-3 px-3.5 pt-3.5 text-left" aria-label={t("Open backup settings")}>
          <HomeioIcon name="backup" size={42} />
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-[15px] font-extrabold">{isCancelling ? t("Stopping the backup…") : t("Backing up")}</span>
            <span className="truncate text-[13px] font-semibold text-fg-2">
              {isCancelling ? t("Removing what it wrote so far") : details.join(" · ")}
            </span>
          </span>
        </button>
        <div className="mx-3.5 mt-3 h-1.5 overflow-hidden rounded-full bg-surface-2">
          {/* No percentage: the archive's final size isn't known until it is written. */}
          <div className="h-full w-1/3 animate-pulse rounded-full bg-accent-fill" />
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1.5 p-3">
          {confirming && !isCancelling ? (
            <>
              <span className="basis-full pb-1 pl-0.5 text-[13px] font-bold">{t("Stop and throw this backup away?")}</span>
              <button type="button" className={GHOST} onClick={() => setConfirming(false)}>
                {t("Keep going")}
              </button>
              <button type="button" className={DANGER} onClick={onCancel}>
                {t("Stop")}
              </button>
            </>
          ) : (
            <>
              <span className="mr-auto pl-0.5 text-[12.5px] font-semibold text-fg-2">{t("Keeps going if you hide this")}</span>
              <button type="button" className={GHOST} onClick={onHide}>
                {t("Hide")}
              </button>
              <button type="button" className={DANGER} disabled={isCancelling} onClick={() => setConfirming(true)}>
                {t("Cancel")}
              </button>
            </>
          )}
        </div>
        {error ? (
          <div className="border-t border-hairline px-4 py-2.5">
            <p className="text-[13px] font-bold text-danger-ink">{error}</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Ticks once a second while shown, for the elapsed time. */
function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}

export function BackupRunIndicator({
  enabled,
  onOpenDetails,
}: {
  /** False while the desktop is locked or in demo mode. */
  enabled: boolean;
  onOpenDetails: () => void;
}) {
  const { run, cancel, isCancelling, cancelError } = useBackupRun({ enabled });
  // Hiding is per run: the next backup shows again.
  const [hiddenRun, setHiddenRun] = useState<string | null>(null);
  useEffect(() => {
    setHiddenRun(window.sessionStorage.getItem(HIDDEN_RUN_KEY));
  }, []);
  const visible = Boolean(enabled && run?.running && run.runId && hiddenRun !== run.runId);
  const now = useNow(visible);

  if (!visible || !run?.runId) return null;
  const runId = run.runId;

  return (
    <BackupRunCard
      run={run}
      now={now}
      isCancelling={isCancelling}
      error={cancelError}
      onHide={() => {
        window.sessionStorage.setItem(HIDDEN_RUN_KEY, runId);
        setHiddenRun(runId);
      }}
      onCancel={() => cancel(runId)}
      onOpenDetails={onOpenDetails}
    />
  );
}
