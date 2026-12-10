"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { HomeioIcon } from "@/components/icons/homeio-icon";
import {
  SYSTEM_BACKUP_MAX_EXCLUDED_PATHS,
  SYSTEM_BACKUP_SCOPE_OPTIONS,
  type SystemBackupFoldersResponse,
  type SystemBackupScope,
  type SystemBackupSettings,
} from "@/lib/shared/contracts/system";
import { queryKeys } from "@/lib/shared/query-keys";
import { cn } from "@/lib/utils";
import { FIELD, Notice, PRIMARY_BUTTON, SECONDARY_BUTTON, errorText } from "@/modules/settings/components/settings-parts";
import { formatSize } from "@/modules/settings/components/settings-model";
import { backupFoldersRequest } from "@/modules/settings/hooks/backend/api";

export const BACKUP_SCOPES: Record<SystemBackupScope, { label: string; sub: string }> = {
  full: {
    label: "Everything",
    sub: "Apps and their data, machines, settings and the rest of the data folder, minus the folders you skip.",
  },
  apps: {
    label: "Apps and settings",
    sub: "Apps and their data, with Homeio’s database and settings. No machines, nothing else from the data folder.",
  },
  settings: {
    label: "Settings only",
    sub: "Homeio’s database, settings and how each app is set up, without the apps’ data. Small, so keeping many is cheap.",
  },
};

/** "Everything · 2 folders skipped", for the card and the progress card. */
export function describeContents(settings: Pick<SystemBackupSettings, "scope" | "excludedPaths">) {
  const skipped = settings.scope === "full" ? settings.excludedPaths.length : 0;
  return [BACKUP_SCOPES[settings.scope].label, skipped ? `${skipped} ${skipped === 1 ? "folder" : "folders"} skipped` : null]
    .filter(Boolean)
    .join(" · ");
}

/** A folder typed by hand, as the server will accept it: relative to the data folder, no "..". */
export function normalizeFolderInput(value: string): string | null {
  const trimmed = value.trim().replace(/^\.?\/+/, "").replace(/\/+$/, "").replace(/\/{2,}/g, "/");
  if (!trimmed || trimmed.split("/").some((segment) => segment === "." || segment === "..")) return null;
  return trimmed;
}

type ContentsInput = Pick<SystemBackupSettings, "scope" | "excludedPaths">;

function ScopeOptions({ scope, onChange }: { scope: SystemBackupScope; onChange: (scope: SystemBackupScope) => void }) {
  return (
    <div role="radiogroup" aria-label="Contents" className="flex flex-col gap-2">
      {SYSTEM_BACKUP_SCOPE_OPTIONS.map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={scope === option}
          onClick={() => onChange(option)}
          className={cn(
            "flex items-start gap-3 rounded-2xl border px-4 py-3 text-left transition-colors",
            scope === option ? "border-accent-fill bg-accent-soft" : "border-line-strong hover:bg-hover",
          )}
        >
          <span
            aria-hidden
            className={cn(
              "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2",
              scope === option ? "border-accent-fill" : "border-line-strong",
            )}
          >
            {scope === option ? <span className="size-2.5 rounded-full bg-accent-fill" /> : null}
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[15px] font-extrabold">{BACKUP_SCOPES[option].label}</span>
            <span className="text-[13px] font-semibold text-fg-2">{BACKUP_SCOPES[option].sub}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

type BackupFolder = SystemBackupFoldersResponse["folders"][number];

function folderDescription(folder: BackupFolder, skip: boolean): string {
  if (folder.usedByApps) {
    return skip
      ? "Apps keep their data here: a restore can’t bring them back whole."
      : `${formatSize(folder.sizeBytes)} · apps keep their data here`;
  }
  return folder.sizeBytes === null ? "Too big to measure quickly" : formatSize(folder.sizeBytes);
}

/** For Everything: the data folder's folders to skip, listed and typed by hand. */
function SkipFolders({
  excluded,
  onToggle,
}: {
  excluded: string[];
  onToggle: (folder: string, skip: boolean) => void;
}) {
  const [typed, setTyped] = useState("");
  const folders = useQuery({ queryKey: queryKeys.systemBackupFolders, queryFn: backupFoldersRequest, staleTime: 5 * 60_000 });
  const listed = new Set(folders.data?.folders.map((folder) => folder.path) ?? []);
  const nested = excluded.filter((entry) => !listed.has(entry));
  const typedPath = normalizeFolderInput(typed);
  const full = excluded.length >= SYSTEM_BACKUP_MAX_EXCLUDED_PATHS;
  const skippedBytes = (folders.data?.folders ?? [])
    .filter((folder) => excluded.includes(folder.path))
    .reduce((sum, folder) => sum + (folder.sizeBytes ?? 0), 0);

  return (
    <section aria-label="Folders to skip" className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3 pt-1">
        <span className="text-[13px] font-bold text-fg-2">Skip folders of {folders.data?.dataRoot ?? "the data folder"}</span>
        {skippedBytes > 0 ? <span className="text-[12.5px] font-bold text-fg-2">{formatSize(skippedBytes)} left out</span> : null}
      </div>
      {folders.isLoading ? <p className="py-2 text-[13px] font-semibold text-fg-2">Measuring the folders…</p> : null}
      {folders.error ? <Notice tone="bad">{errorText(folders.error)}</Notice> : null}
      {folders.data?.folders.map((folder) => {
        const skip = excluded.includes(folder.path);
        return (
          <label key={folder.path} className="flex min-h-12 cursor-pointer items-center gap-3 border-t border-line py-1.5">
            <HomeioIcon name={folder.usedByApps ? "apps" : "files"} size={34} />
            <span className="flex min-w-0 flex-1 flex-col gap-px">
              <span className="truncate text-[14.5px] font-bold">{folder.path}</span>
              <span className={cn("text-[12.5px] font-medium", folder.usedByApps && skip ? "text-warn-ink" : "text-fg-2")}>
                {folderDescription(folder, skip)}
              </span>
            </span>
            <span className="text-[13px] font-bold text-fg-2">Skip</span>
            <input
              type="checkbox"
              className="size-5 accent-[var(--accent-fill)]"
              checked={skip}
              disabled={!skip && full}
              onChange={(event) => onToggle(folder.path, event.target.checked)}
              aria-label={`Skip ${folder.path}`}
            />
          </label>
        );
      })}
      {nested.map((entry) => (
        <div key={entry} className="flex min-h-12 items-center gap-3 border-t border-line py-1.5">
          <HomeioIcon name="files" size={34} />
          <span className="min-w-0 flex-1 truncate text-[14.5px] font-bold">{entry}</span>
          <button type="button" className="text-[13px] font-bold text-link hover:underline" onClick={() => onToggle(entry, false)}>
            Don’t skip
          </button>
        </div>
      ))}
      <form
        className="flex items-center gap-2 border-t border-line pt-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!typedPath || full) return;
          onToggle(typedPath, true);
          setTyped("");
        }}
      >
        <input
          className={FIELD}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          placeholder="A folder inside, like AppData/jellyfin/cache"
          aria-label="Folder to skip"
        />
        <button type="submit" className={SECONDARY_BUTTON} disabled={!typedPath || full}>
          Skip
        </button>
      </form>
      {full ? <p className="text-[12.5px] font-semibold text-fg-2">You can skip at most {SYSTEM_BACKUP_MAX_EXCLUDED_PATHS} folders.</p> : null}
    </section>
  );
}

/** Settings › Backup › What’s backed up: the scope, and for Everything the folders to skip. */
export function ContentsDialog({
  saved,
  onSave,
  onOpenChange,
}: {
  saved: ContentsInput;
  onSave: (input: ContentsInput) => Promise<void>;
  onOpenChange: (open: boolean) => void;
}) {
  const [scope, setScope] = useState<SystemBackupScope>(saved.scope);
  const [excluded, setExcluded] = useState<string[]>(saved.excludedPaths);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (folder: string, skip: boolean) =>
    setExcluded((current) => (skip ? [...new Set([...current, folder])].sort() : current.filter((entry) => entry !== folder)));

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await onSave({ scope, excludedPaths: excluded });
      onOpenChange(false);
    } catch (reason) {
      setError(errorText(reason, "The contents couldn’t be saved."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>What’s backed up</DialogTitle>
          <DialogDescription>
            Every backup has Homeio’s database and settings. Your files (Documents, Media, Pictures, Downloads) are never in it: copy them to another disk.
          </DialogDescription>
        </DialogHeader>

        <ScopeOptions scope={scope} onChange={setScope} />
        {scope === "full" ? <SkipFolders excluded={excluded} onToggle={toggle} /> : null}

        {error ? <Notice tone="bad">{error}</Notice> : null}
        <DialogFooter>
          <button type="button" className={SECONDARY_BUTTON} onClick={() => onOpenChange(false)}>
            Cancel
          </button>
          <button type="button" className={PRIMARY_BUTTON} disabled={saving} onClick={() => void save()}>
            {saving ? "Saving…" : "Save"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
