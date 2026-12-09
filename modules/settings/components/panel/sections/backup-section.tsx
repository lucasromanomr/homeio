"use client";

import { useQuery } from "@tanstack/react-query";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  InfoBanner,
  SectionDivider,
  Toggle,
  formatStorageSize,
} from "@/modules/settings/components/panel/controls";
import { SETTINGS_PANEL_INSET } from "@/modules/settings/components/panel/surface";
import {
  DAY_OF_WEEK_OPTIONS,
  SCHEDULE_TIME_OPTIONS,
  type BackupSettingsDraft,
  type SettingsBackend,
} from "@/modules/settings/components/panel/types";
import {
  BACKUP_SCOPE_DESCRIPTIONS,
  BACKUP_SCOPE_LABELS,
  findLargeIncludedFolders,
  formatElapsedSince,
  normalizeSkippedFolderInput,
  summarizeFolderSizes,
} from "@/modules/settings/components/panel/backup-helpers";
import { fetchSystemBackupFoldersRequest } from "@/modules/settings/hooks/backend/api";
import { useCancelBackupRun } from "@/modules/settings/hooks/useBackupRun";
import { queryKeys } from "@/lib/shared/query-keys";
import {
  SYSTEM_BACKUP_MAX_EXCLUDED_PATHS,
  SYSTEM_BACKUP_SCOPE_OPTIONS,
  type SystemBackupScope,
  type SystemBackupSummary,
} from "@/lib/shared/contracts/system";
import {
  Download,
  Folder,
  HardDrive,
  Loader2,
  Package,
  Plus,
  Settings,
  Upload,
  X,
} from "@/components/icons/platform-icons";
import { useEffect, useId, useMemo, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";
import { getLanguage, t as translateNow, useT } from "@/lib/i18n";

type BackupSectionProps = {
  data: SettingsBackend["backup"];
  capabilities: SettingsBackend["capabilities"]["backup"];
  settingsDraft: BackupSettingsDraft;
  onSettingsChange: (patch: Partial<BackupSettingsDraft>) => void;
  onRunBackupNow: () => Promise<void>;
  onRestoreBackup: (backupId: string) => Promise<void>;
};

const selectCls = "h-8 w-full cursor-pointer appearance-none rounded-lg border border-glass-border bg-background/55 px-3 text-xs text-foreground focus:border-primary/40 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50";

const SCOPE_ICONS: Record<SystemBackupScope, typeof HardDrive> = {
  full: HardDrive,
  apps: Package,
  settings: Settings,
};

function formatBackupDate(value: string) {
  return new Intl.DateTimeFormat(getLanguage(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function PreferenceRow({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: React.ReactNode;
}) {
  const t = useT();
  return (
    <div className={cn(SETTINGS_PANEL_INSET, "flex items-center justify-between gap-4 px-4 py-3")}>
      <div className="min-w-0">
        <div className="text-sm text-foreground">{t(label)}</div>
        {description && (
          <div className="mt-0.5 text-[11px] text-muted-foreground/70">{t(description)}</div>
        )}
      </div>
      {children}
    </div>
  );
}

function ScopePicker({
  value,
  onChange,
}: {
  value: SystemBackupScope;
  onChange: (scope: SystemBackupScope) => void;
}) {
  const t = useT();
  const labelId = useId();

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const offset = event.key === "ArrowDown" || event.key === "ArrowRight"
      ? 1
      : event.key === "ArrowUp" || event.key === "ArrowLeft"
        ? -1
        : 0;
    if (!offset) return;
    event.preventDefault();
    const index = SYSTEM_BACKUP_SCOPE_OPTIONS.indexOf(value);
    const next = SYSTEM_BACKUP_SCOPE_OPTIONS[
      (index + offset + SYSTEM_BACKUP_SCOPE_OPTIONS.length) % SYSTEM_BACKUP_SCOPE_OPTIONS.length
    ]!;
    onChange(next);
    const group = event.currentTarget.parentElement;
    group?.querySelector<HTMLButtonElement>(`[data-scope="${next}"]`)?.focus();
  }

  return (
    <div role="radiogroup" aria-labelledby={labelId} className="grid gap-1.5 sm:grid-cols-3">
      <span id={labelId} className="sr-only">{t("What to back up")}</span>
      {SYSTEM_BACKUP_SCOPE_OPTIONS.map((scope) => {
        const Icon = SCOPE_ICONS[scope];
        const selected = scope === value;
        return (
          <button
            key={scope}
            type="button"
            role="radio"
            aria-checked={selected}
            data-scope={scope}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(scope)}
            onKeyDown={handleKeyDown}
            className={cn(
              SETTINGS_PANEL_INSET,
              "flex cursor-pointer flex-col gap-1.5 px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
              selected ? "!border-primary/50 bg-primary/8" : "hover:bg-background/40",
            )}
          >
            <span className="flex items-center gap-2">
              <Icon className={cn("size-4", selected ? "text-primary" : "text-muted-foreground")} />
              <span className="text-sm font-medium text-foreground">{t(BACKUP_SCOPE_LABELS[scope])}</span>
            </span>
            <span className="text-[11px] leading-snug text-muted-foreground/80">
              {t(BACKUP_SCOPE_DESCRIPTIONS[scope])}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function SkippedFolders({
  dataRoot,
  excludedPaths,
  onChange,
}: {
  dataRoot: string;
  excludedPaths: string[];
  onChange: (excludedPaths: string[]) => void;
}) {
  const t = useT();
  const inputId = useId();
  const [customPath, setCustomPath] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);
  const foldersQuery = useQuery({
    queryKey: queryKeys.systemBackupFolders,
    queryFn: fetchSystemBackupFoldersRequest,
    staleTime: 5 * 60_000,
  });

  const folders = useMemo(() => foldersQuery.data?.folders ?? [], [foldersQuery.data]);
  const topLevel = useMemo(() => new Set(folders.map((folder) => folder.path)), [folders]);
  const excluded = useMemo(() => new Set(excludedPaths), [excludedPaths]);
  // Nested paths, and skipped folders that no longer exist, get a chip.
  const customSkipped = excludedPaths.filter((entry) => !topLevel.has(entry));
  const { includedBytes, skippedBytes } = summarizeFolderSizes(folders, excludedPaths);
  const largeFolders = findLargeIncludedFolders(folders, excludedPaths);
  const atLimit = excludedPaths.length >= SYSTEM_BACKUP_MAX_EXCLUDED_PATHS;

  function toggleFolder(folderPath: string) {
    onChange(
      excluded.has(folderPath)
        ? excludedPaths.filter((entry) => entry !== folderPath)
        : [...excludedPaths, folderPath],
    );
  }

  function addCustomPath() {
    const result = normalizeSkippedFolderInput(customPath, dataRoot);
    if ("error" in result) {
      setCustomError(result.error);
      return;
    }
    if (!excluded.has(result.path)) {
      onChange([...excludedPaths, result.path]);
    }
    setCustomPath("");
    setCustomError(null);
  }

  return (
    <div className="flex flex-col gap-1.5">
      {largeFolders[0] && (
        <InfoBanner
          variant="warning"
          text={`${largeFolders[0].path} takes ${formatStorageSize(largeFolders[0].sizeBytes)}. Skip it if it holds things you can download again, or the backup may not fit on the disk.`}
        />
      )}

      <div className={cn(SETTINGS_PANEL_INSET, "overflow-hidden")}>
        <div className="flex items-center justify-between gap-3 border-b border-glass-border/50 px-4 py-2.5">
          <span className="text-xs text-muted-foreground">
            {t("Folders in")}{" "}<span className="font-mono">{dataRoot}</span>
          </span>
          {foldersQuery.data && (
            <span className="text-[11px] text-muted-foreground/80">
              {foldersQuery.data.sizesComplete ? "" : "≥ "}
              {/* Sizes are per top-level folder; a skipped subfolder is still counted. */}
              {excludedPaths.some((excluded) => excluded.includes("/")) ? t("Up to ") : ""}
              {formatStorageSize(includedBytes)} {t("included")}{skippedBytes > 0 ? ` · ${formatStorageSize(skippedBytes)} skipped` : ""}
            </span>
          )}
        </div>

        {foldersQuery.isLoading ? (
          <div className="flex items-center gap-2 px-4 py-3 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            {t("Measuring folders…")}</div>
        ) : foldersQuery.error ? (
          <div className="px-4 py-3 text-xs text-status-amber">
            {t("Could not list the folders. You can still skip one by typing its path below.")}</div>
        ) : folders.length === 0 ? (
          <div className="px-4 py-3 text-xs text-muted-foreground">{t("No folders yet.")}</div>
        ) : (
          <ul className="divide-y divide-glass-border/50">
            {folders.map((folder) => {
              const included = !excluded.has(folder.path);
              return (
                <li key={folder.path}>
                  <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors hover:bg-background/40">
                    <Folder className={cn("size-4 shrink-0", included ? "text-primary" : "text-muted-foreground/50")} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className={cn("truncate text-xs", included ? "text-foreground" : "text-muted-foreground line-through")}>
                          {folder.path}
                        </span>
                        {folder.usedByApps && (
                          <span className="shrink-0 rounded bg-primary/10 px-1.5 py-px text-[10px] font-medium text-primary">
                            {t("Apps")}</span>
                        )}
                      </span>
                      {folder.usedByApps && !included && (
                        <span className="text-[11px] text-status-amber">
                          {t("Apps cannot be restored from a backup without this folder.")}</span>
                      )}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground/80">
                      {folder.sizeBytes === null ? "—" : formatStorageSize(folder.sizeBytes)}
                    </span>
                    <input
                      type="checkbox"
                      checked={included}
                      disabled={included && atLimit}
                      onChange={() => toggleFolder(folder.path)}
                      aria-label={t("Include {path} in backups", { path: folder.path })}
                      className="size-4 shrink-0 cursor-pointer accent-primary disabled:cursor-not-allowed"
                    />
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className={cn(SETTINGS_PANEL_INSET, "flex flex-col gap-2 px-4 py-3")}>
        <label htmlFor={inputId} className="text-xs text-foreground">{t("Skip a folder inside another one")}</label>
        <div className="flex gap-2">
          <input
            id={inputId}
            value={customPath}
            onChange={(event) => {
              setCustomPath(event.target.value);
              setCustomError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addCustomPath();
              }
            }}
            placeholder={t("Downloads/torrents")}
            disabled={atLimit}
            aria-invalid={customError ? true : undefined}
            aria-describedby={customError ? `${inputId}-error` : undefined}
            className="h-8 min-w-0 flex-1 rounded-lg border border-glass-border bg-background/55 px-3 font-mono text-xs text-foreground focus:border-primary/40 focus:outline-none disabled:opacity-50"
          />
          <button
            type="button"
            onClick={addCustomPath}
            disabled={atLimit || !customPath.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary/15 px-3 text-xs font-medium text-primary transition-colors hover:bg-primary/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="size-3" />
            {t("Skip")}</button>
        </div>
        {customError && (
          <span id={`${inputId}-error`} className="text-[11px] text-status-amber">{customError}</span>
        )}
        {customSkipped.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label={t("Skipped folders")}>
            {customSkipped.map((entry) => (
              <li
                key={entry}
                className="inline-flex items-center gap-1 rounded-md border border-glass-border bg-background/55 py-0.5 pr-0.5 pl-2 font-mono text-[11px] text-muted-foreground"
              >
                {entry}
                <button
                  type="button"
                  onClick={() => onChange(excludedPaths.filter((item) => item !== entry))}
                  aria-label={t("Stop skipping {path}", { path: entry })}
                  className="rounded p-0.5 hover:bg-background/75 hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <span className="text-[11px] text-muted-foreground/70">
          {t("Skipped folders are not saved, and a restore leaves them as they are.")}</span>
      </div>
    </div>
  );
}

function RunStatusCard({ run }: { run: SettingsBackend["backup"]["run"] }) {
  const t = useT();
  const { cancel, isCancelling: cancelPending, cancelError } = useCancelBackupRun();
  const [confirming, setConfirming] = useState(false);
  if (!run.running || !run.startedAt) return null;
  const isCancelling = cancelPending || run.cancelRequested;
  const details = [
    `Started ${formatElapsedSince(run.startedAt)}`,
    run.bytesWritten !== null ? `${formatStorageSize(run.bytesWritten)} written` : null,
  ].filter(Boolean);

  return (
    <div
      role="status"
      className={cn(SETTINGS_PANEL_INSET, "flex flex-col gap-2 px-4 py-3")}
    >
      <div className="flex items-center gap-2">
        <Loader2 className="size-4 animate-spin text-primary" />
        <span className="min-w-0 flex-1 text-sm text-foreground">
          {isCancelling
            ? t("Cancelling backup…")
            : `${t("Backing up")}${run.scope ? ` · ${t(BACKUP_SCOPE_LABELS[run.scope])}` : ""}`}
        </span>
        {isCancelling ? null : confirming ? (
          <span className="flex items-center gap-1.5">
            <button type="button" onClick={() => setConfirming(false)} className="rounded-md px-2 py-1 text-xs text-foreground/70 hover:bg-background/40">
              {t("Keep going")}</button>
            <button type="button" onClick={cancel} className="rounded-md bg-status-red/15 px-2 py-1 text-xs font-medium text-status-red hover:bg-status-red/25">
              {t("Stop and discard")}</button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} className="rounded-md px-2 py-1 text-xs text-status-red hover:bg-status-red/10">
            {t("Cancel")}</button>
        )}
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-background/65">
        <div className="h-full w-1/3 animate-pulse rounded-full bg-primary/60" />
      </div>
      <span className="text-[11px] text-muted-foreground/80">
        {isCancelling
          ? t("Stopping and removing what was written so far.")
          : `${details.join(" · ")}. You can close Settings; it keeps going even if Homeio restarts.`}
      </span>
      {cancelError ? <span className="text-[11px] text-status-red">{cancelError}</span> : null}
    </div>
  );
}

function describeBackupContents(backup: SystemBackupSummary) {
  if (backup.scope === "full" && backup.excludedPaths.length > 0) {
    const count = backup.excludedPaths.length;
    return count === 1
      ? translateNow("{scope} · 1 folder skipped", { scope: translateNow(BACKUP_SCOPE_LABELS.full) })
      : translateNow("{scope} · {count} folders skipped", { scope: translateNow(BACKUP_SCOPE_LABELS.full), count });
  }
  return translateNow(BACKUP_SCOPE_LABELS[backup.scope]);
}

function describeRestore(backup: SystemBackupSummary, dataRoot: string) {
  const base = translateNow("Homeio will restore {date} ({contents}), then reboot the server.", {
    date: formatBackupDate(backup.createdAt),
    contents: describeBackupContents(backup),
  });
  if (backup.scope === "full") {
    const skipped = backup.excludedPaths.length > 0
      ? ` ${translateNow("Folders that were skipped are left as they are.")}`
      : "";
    return `${base} ${translateNow("The database and the contents of {path} are replaced.", { path: dataRoot })}${skipped}`;
  }
  if (backup.scope === "apps") {
    return `${base} ${translateNow("The database, app configuration and app data are replaced. Your own files are not touched.")}`;
  }
  return `${base} ${translateNow("The database and app configuration are replaced. Your files and app data are not touched.")}`;
}

export function BackupSection({
  data,
  capabilities,
  settingsDraft,
  onSettingsChange,
  onRunBackupNow,
  onRestoreBackup,
}: BackupSectionProps) {
  const t = useT();
  const [restoreBackupId, setRestoreBackupId] = useState<string | null>(null);

  useEffect(() => {
    if (!restoreBackupId && data.backups[0]) {
      setRestoreBackupId(data.backups[0].id);
    }
  }, [data.backups, restoreBackupId]);

  const selectedBackup =
    data.backups.find((b) => b.id === restoreBackupId) ?? data.backups[0] ?? null;
  const isRunning = data.run.running;
  // "Back up now" uses the saved settings; say so when the screen shows others.
  const contentsChanged =
    settingsDraft.scope !== data.settings.scope ||
    settingsDraft.excludedPaths.length !== data.settings.excludedPaths.length ||
    settingsDraft.excludedPaths.some((entry) => !data.settings.excludedPaths.includes(entry));
  const lastResult = data.run.lastResult;
  const showLastFailure = !isRunning && lastResult?.status === "failed";

  return (
    <div className="flex flex-col gap-1">
      {data.settings.error && <InfoBanner text={data.settings.error} variant="warning" />}
      {data.runNow.error && <InfoBanner text={data.runNow.error} variant="warning" />}
      {data.restore.error && <InfoBanner text={data.restore.error} variant="warning" />}
      {showLastFailure && (
        <InfoBanner
          variant="warning"
          text={`The last backup failed (${formatBackupDate(lastResult.finishedAt)}): ${lastResult.error ?? "unknown error"}`}
        />
      )}
      <RunStatusCard run={data.run} />

      {/* ── Contents ── */}
      <SectionDivider title={t("What to back up")} />
      <ScopePicker
        value={settingsDraft.scope}
        onChange={(scope) => onSettingsChange({ scope })}
      />
      {settingsDraft.scope === "full" ? (
        <>
          <SectionDivider title={t("Skipped folders")} />
          <SkippedFolders
            dataRoot={data.dataRoot}
            excludedPaths={settingsDraft.excludedPaths}
            onChange={(excludedPaths) => onSettingsChange({ excludedPaths })}
          />
        </>
      ) : settingsDraft.excludedPaths.length > 0 ? (
        <div className="px-1 pt-1 text-[11px] text-muted-foreground/70">
          {t("Your skipped folders are kept for when you switch back to a full backup.")}</div>
      ) : null}

      {/* ── Schedule ── */}
      <SectionDivider title={t("Schedule")} />
      <div className="flex flex-col gap-1.5">
        <div className={cn(SETTINGS_PANEL_INSET, "px-4 py-1")}>
          <Toggle
            label={t("Automatic backups")}
            description={t("Run a \"{scope}\" backup on the schedule below.", { scope: t(BACKUP_SCOPE_LABELS[settingsDraft.scope]) })}
            enabled={settingsDraft.enabled}
            onToggle={() => onSettingsChange({ enabled: !settingsDraft.enabled })}
            disabled={capabilities.schedule.disabled}
            disabledReason={capabilities.schedule.disabledReason}
          />
        </div>

        <PreferenceRow label={t("Frequency")}>
          <select
            value={settingsDraft.frequency}
            onChange={(e) => onSettingsChange({ frequency: e.target.value as "daily" | "weekly" })}
            className={cn(selectCls, "w-36")}
          >
            <option value="daily">{t("Daily")}</option>
            <option value="weekly">{t("Weekly")}</option>
          </select>
        </PreferenceRow>

        {settingsDraft.frequency === "weekly" && (
          <PreferenceRow label={t("Day of week")}>
            <select
              value={settingsDraft.dayOfWeek}
              onChange={(e) => onSettingsChange({ dayOfWeek: e.target.value as BackupSettingsDraft["dayOfWeek"] })}
              className={cn(selectCls, "w-36")}
            >
              {DAY_OF_WEEK_OPTIONS.map((d) => (
                <option key={d} value={d}>{d.charAt(0).toUpperCase() + d.slice(1)}</option>
              ))}
            </select>
          </PreferenceRow>
        )}

        <PreferenceRow label={t("Time")} description={t("24-hour format")}>
          <select
            value={settingsDraft.time}
            onChange={(e) => onSettingsChange({ time: e.target.value })}
            className={cn(selectCls, "w-36 font-mono")}
          >
            {SCHEDULE_TIME_OPTIONS.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </PreferenceRow>

        <PreferenceRow label={t("Retention")} description={t("Backups to keep; older ones are deleted")}>
          <input
            value={settingsDraft.retentionCount}
            onChange={(e) => onSettingsChange({ retentionCount: e.target.value })}
            type="number"
            min={1}
            className="h-8 w-36 rounded-lg border border-glass-border bg-background/55 px-3 text-xs text-foreground focus:border-primary/40 focus:outline-none"
          />
        </PreferenceRow>

        <PreferenceRow
          label={t("Local path")}
          description={data.freeBytes !== null ? t("{size} free on this disk", { size: formatStorageSize(data.freeBytes) }) : t("Backups are stored locally only")}
        >
          <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">{data.backupRoot}</span>
        </PreferenceRow>
      </div>

      {/* ── Actions ── */}
      <SectionDivider title={t("Backup & Restore")} />
      <div className="flex flex-col gap-1.5">
        <div className={cn(SETTINGS_PANEL_INSET, "flex items-center justify-between gap-4 px-4 py-3")}>
          <div className="min-w-0">
            <div className="text-sm text-foreground">{t("Back up now")}</div>
            <div className="mt-0.5 text-[11px] text-muted-foreground/70">
              {contentsChanged
                ? t("Uses the saved contents. Save your changes first to use the new ones.")
                : t("Creates a \"{scope}\" backup in the background", { scope: t(BACKUP_SCOPE_LABELS[data.settings.scope]) })}
            </div>
          </div>
          <button
            onClick={() => void onRunBackupNow()}
            disabled={capabilities.runNow.disabled || data.runNow.isPending || isRunning}
            title={capabilities.runNow.disabledReason}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-primary/15 px-3 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isRunning || data.runNow.isPending
              ? <Loader2 className="size-3 animate-spin" />
              : <Upload className="size-3" />}
            {isRunning ? t("Running…") : data.runNow.isPending ? t("Starting…") : t("Back up now")}
          </button>
        </div>

        <div className={cn(SETTINGS_PANEL_INSET, "flex items-center justify-between gap-4 px-4 py-3")}>
          <div className="min-w-0">
            <div className="text-sm text-foreground">{t("Restore from backup")}</div>
            <div className="mt-0.5 text-[11px] text-muted-foreground/70">
              {selectedBackup
                ? `Selected: ${formatBackupDate(selectedBackup.createdAt)} · ${describeBackupContents(selectedBackup)}`
                : t("No backup selected")}
            </div>
          </div>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <button
                disabled={capabilities.restore.disabled || !selectedBackup || data.restore.isPending || isRunning}
                title={isRunning ? t("Wait for the running backup to finish") : capabilities.restore.disabledReason}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-glass-border bg-background/55 px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="size-3" />
                {data.restore.isPending ? t("Restoring…") : t("Restore")}
              </button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t("Restore this backup?")}</AlertDialogTitle>
                <AlertDialogDescription>
                  {selectedBackup ? describeRestore(selectedBackup, data.dataRoot) : t("Select a backup first.")}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
                <AlertDialogAction
                  onClick={(e) => {
                    e.preventDefault();
                    if (!selectedBackup) return;
                    void onRestoreBackup(selectedBackup.id);
                  }}
                  disabled={!selectedBackup || data.restore.isPending}
                >
                  {data.restore.isPending ? t("Restoring…") : t("Restore Backup")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>

      {/* ── Recent Backups ── */}
      <SectionDivider title={t("Recent Backups")} />
      {data.backups.length === 0 ? (
        <div className={cn(SETTINGS_PANEL_INSET, "px-4 py-3 text-xs text-muted-foreground")}>
          {t("No completed backups yet.")}</div>
      ) : (
        <div
          role="listbox"
          aria-label={t("Backups")}
          className={cn(SETTINGS_PANEL_INSET, "divide-y divide-glass-border/50 overflow-hidden")}
        >
          {data.backups.map((backup) => {
            const isSelected = selectedBackup?.id === backup.id;
            const Icon = SCOPE_ICONS[backup.scope];
            return (
              <button
                key={backup.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => setRestoreBackupId(backup.id)}
                className={cn(
                  "flex w-full items-center gap-3 px-4 py-3 text-left transition-colors",
                  isSelected ? "bg-primary/8" : "hover:bg-background/40",
                )}
              >
                <Icon className={cn(
                  "size-4 shrink-0",
                  backup.status === "completed" ? "text-status-green" : "text-status-red",
                )} />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-foreground">
                    {formatBackupDate(backup.createdAt)}
                  </div>
                  <div className="truncate text-[11px] text-muted-foreground/70">
                    {describeBackupContents(backup)} · {formatStorageSize(backup.sizeBytes)} {t("· v")}{backup.appVersion}
                  </div>
                </div>
                {isSelected && (
                  <span className="text-[11px] font-medium text-primary">{t("Selected")}</span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
