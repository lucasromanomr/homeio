"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { HomeioIcon } from "@/components/icons/homeio-icon";
import {
  SYSTEM_BACKUP_MAX_EXCLUDED_PATHS,
  SYSTEM_BACKUP_SCOPE_OPTIONS,
  type SystemBackupScope,
  type SystemBackupSettings,
} from "@/lib/shared/contracts/system";
import { queryKeys } from "@/lib/shared/query-keys";
import { msg, t as translateNow, useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { FIELD, Notice, PRIMARY_BUTTON, SECONDARY_BUTTON, errorText } from "@/modules/settings/components/settings-parts";
import { formatSize } from "@/modules/settings/components/settings-model";
import { backupFoldersRequest } from "@/modules/settings/hooks/backend/api";

export const BACKUP_SCOPES: Record<SystemBackupScope, { label: string; sub: string }> = {
  full: {
    label: msg("Everything"),
    sub: msg("Apps and their data, machines, settings and the rest of the data folder, minus the folders you skip."),
  },
  apps: {
    label: msg("Apps and settings"),
    sub: msg("Apps and their data, with Homeio’s database and settings. No machines, nothing else from the data folder."),
  },
  settings: {
    label: msg("Settings only"),
    sub: msg("Homeio’s database, settings and how each app is set up, without the apps’ data. Small, so keeping many is cheap."),
  },
};

/** "Everything · 2 folders skipped", for the card and the progress card. */
export function describeContents(settings: Pick<SystemBackupSettings, "scope" | "excludedPaths">) {
  const skipped = settings.scope === "full" ? settings.excludedPaths.length : 0;
  const scope = translateNow(BACKUP_SCOPES[settings.scope].label);
  if (!skipped) return scope;
  return skipped === 1
    ? translateNow("{scope} · 1 folder skipped", { scope })
    : translateNow("{scope} · {count} folders skipped", { scope, count: skipped });
}

/** A folder typed by hand, as the server will accept it: relative to the data folder, no "..". */
export function normalizeFolderInput(value: string): string | null {
  const trimmed = value.trim().replace(/^\.?\/+/, "").replace(/\/+$/, "").replace(/\/{2,}/g, "/");
  if (!trimmed || trimmed.split("/").some((segment) => segment === "." || segment === "..")) return null;
  return trimmed;
}

type ContentsInput = Pick<SystemBackupSettings, "scope" | "excludedPaths">;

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
  const t = useT();
  const [scope, setScope] = useState<SystemBackupScope>(saved.scope);
  const [excluded, setExcluded] = useState<string[]>(saved.excludedPaths);
  const [typed, setTyped] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const folders = useQuery({ queryKey: queryKeys.systemBackupFolders, queryFn: backupFoldersRequest, enabled: scope === "full", staleTime: 5 * 60_000 });
  const listed = new Set(folders.data?.folders.map((folder) => folder.path) ?? []);
  const nested = excluded.filter((entry) => !listed.has(entry));
  const typedPath = normalizeFolderInput(typed);
  const full = excluded.length >= SYSTEM_BACKUP_MAX_EXCLUDED_PATHS;
  const skippedBytes = (folders.data?.folders ?? [])
    .filter((folder) => excluded.includes(folder.path))
    .reduce((sum, folder) => sum + (folder.sizeBytes ?? 0), 0);

  const toggle = (folder: string, skip: boolean) =>
    setExcluded((current) => (skip ? [...new Set([...current, folder])].sort() : current.filter((entry) => entry !== folder)));

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await onSave({ scope, excludedPaths: excluded });
      onOpenChange(false);
    } catch (reason) {
      setError(errorText(reason, translateNow("The contents couldn’t be saved.")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>{t("What’s backed up")}</DialogTitle>
          <DialogDescription>
            {t("Every backup has Homeio’s database and settings. Your files (Documents, Media, Pictures, Downloads) are never in it: copy them to another disk.")}
          </DialogDescription>
        </DialogHeader>

        <div role="radiogroup" aria-label={t("Contents")} className="flex flex-col gap-2">
          {SYSTEM_BACKUP_SCOPE_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={scope === option}
              onClick={() => setScope(option)}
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
                <span className="text-[15px] font-extrabold">{t(BACKUP_SCOPES[option].label)}</span>
                <span className="text-[13px] font-semibold text-fg-2">{t(BACKUP_SCOPES[option].sub)}</span>
              </span>
            </button>
          ))}
        </div>

        {scope === "full" ? (
          <section aria-label={t("Folders to skip")} className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-3 pt-1">
              <span className="text-[13px] font-bold text-fg-2">
                {folders.data?.dataRoot ? t("Skip folders of {folder}", { folder: folders.data.dataRoot }) : t("Skip folders of the data folder")}
              </span>
              {skippedBytes > 0 ? <span className="text-[12.5px] font-bold text-fg-2">{t("{size} left out", { size: formatSize(skippedBytes) })}</span> : null}
            </div>
            {folders.isLoading ? <p className="py-2 text-[13px] font-semibold text-fg-2">{t("Measuring the folders…")}</p> : null}
            {folders.error ? <Notice tone="bad">{errorText(folders.error)}</Notice> : null}
            {folders.data?.folders.map((folder) => {
              const skip = excluded.includes(folder.path);
              return (
                <label key={folder.path} className="flex min-h-12 cursor-pointer items-center gap-3 border-t border-line py-1.5">
                  <HomeioIcon name={folder.usedByApps ? "apps" : "files"} size={34} />
                  <span className="flex min-w-0 flex-1 flex-col gap-px">
                    <span className="truncate text-[14.5px] font-bold">{folder.path}</span>
                    <span className={cn("text-[12.5px] font-medium", folder.usedByApps && skip ? "text-warn-ink" : "text-fg-2")}>
                      {folder.usedByApps
                        ? skip
                          ? t("Apps keep their data here: a restore can’t bring them back whole.")
                          : t("{size} · apps keep their data here", { size: formatSize(folder.sizeBytes) })
                        : folder.sizeBytes === null
                          ? t("Too big to measure quickly")
                          : formatSize(folder.sizeBytes)}
                    </span>
                  </span>
                  <span className="text-[13px] font-bold text-fg-2">{t("Skip")}</span>
                  <input
                    type="checkbox"
                    className="size-5 accent-[var(--accent-fill)]"
                    checked={skip}
                    disabled={!skip && full}
                    onChange={(event) => toggle(folder.path, event.target.checked)}
                    aria-label={t("Skip {folder}", { folder: folder.path })}
                  />
                </label>
              );
            })}
            {nested.map((entry) => (
              <div key={entry} className="flex min-h-12 items-center gap-3 border-t border-line py-1.5">
                <HomeioIcon name="files" size={34} />
                <span className="min-w-0 flex-1 truncate text-[14.5px] font-bold">{entry}</span>
                <button type="button" className="text-[13px] font-bold text-link hover:underline" onClick={() => toggle(entry, false)}>
                  {t("Don’t skip")}
                </button>
              </div>
            ))}
            <form
              className="flex items-center gap-2 border-t border-line pt-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (!typedPath || full) return;
                toggle(typedPath, true);
                setTyped("");
              }}
            >
              <input
                className={FIELD}
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                placeholder={t("A folder inside, like {example}", { example: "AppData/jellyfin/cache" })}
                aria-label={t("Folder to skip")}
              />
              <button type="submit" className={SECONDARY_BUTTON} disabled={!typedPath || full}>
                {t("Skip")}
              </button>
            </form>
            {full ? <p className="text-[12.5px] font-semibold text-fg-2">{t("You can skip at most {count} folders.", { count: SYSTEM_BACKUP_MAX_EXCLUDED_PATHS })}</p> : null}
          </section>
        ) : null}

        {error ? <Notice tone="bad">{error}</Notice> : null}
        <DialogFooter>
          <button type="button" className={SECONDARY_BUTTON} onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </button>
          <button type="button" className={PRIMARY_BUTTON} disabled={saving} onClick={() => void save()}>
            {saving ? t("Saving…") : t("Save")}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
