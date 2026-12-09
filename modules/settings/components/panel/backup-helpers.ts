import { msg } from "@/lib/i18n/core";
import type {
  SystemBackupFolder,
  SystemBackupScope,
} from "@/lib/shared/contracts/system";

export const BACKUP_SCOPE_LABELS: Record<SystemBackupScope, string> = {
  full: msg("Full system"),
  apps: msg("Apps & settings"),
  settings: msg("Settings only"),
};

export const BACKUP_SCOPE_DESCRIPTIONS: Record<SystemBackupScope, string> = {
  full: msg("Database, apps and every folder in the data root. Skip large folders below."),
  apps: msg("Database, app configuration and app data (AppData). Your own files are left out."),
  settings: msg("Database and app configuration only. Small and quick; files and app data are left out."),
};

/**
 * A folder at least this big, or this big a share of a data root that is
 * itself sizeable, gets a "consider skipping it" nudge.
 */
const LARGE_FOLDER_BYTES = 50 * 1024 ** 3;
const LARGE_FOLDER_SHARE = 0.25;
const LARGE_FOLDER_MIN_BYTES = 5 * 1024 ** 3;

/**
 * Turns what the user typed into a data-root-relative folder, or explains why
 * it cannot be one. An absolute path inside the data root is accepted and made
 * relative, since that is what people copy from the Files app.
 */
export function normalizeSkippedFolderInput(
  input: string,
  dataRoot: string,
): { path: string } | { error: string } {
  let value = input.trim().replace(/\/+$/, "");
  const root = dataRoot.replace(/\/+$/, "");

  if (value.startsWith("/")) {
    if (value !== root && !value.startsWith(`${root}/`)) {
      return { error: `Choose a folder inside ${root}` };
    }
    value = value.slice(root.length + 1);
  }

  value = value.replace(/^\.\/+/, "");
  if (!value) return { error: "Type a folder path" };

  const segments = value.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    return { error: "Use a plain folder path, like Downloads/torrents" };
  }

  return { path: segments.join("/") };
}

export function summarizeFolderSizes(folders: SystemBackupFolder[], excludedPaths: string[]) {
  const excluded = new Set(excludedPaths);
  let includedBytes = 0;
  let skippedBytes = 0;

  for (const folder of folders) {
    if (folder.sizeBytes === null) continue;
    if (excluded.has(folder.path)) skippedBytes += folder.sizeBytes;
    else includedBytes += folder.sizeBytes;
  }

  return { includedBytes, skippedBytes };
}

/** Big folders still in the backup, largest first: the ones worth skipping. */
export function findLargeIncludedFolders(folders: SystemBackupFolder[], excludedPaths: string[]) {
  const excluded = new Set(excludedPaths);
  const total = folders.reduce((sum, folder) => sum + (folder.sizeBytes ?? 0), 0);

  return folders
    .filter(
      (folder) =>
        !excluded.has(folder.path) &&
        // App folders are needed to restore apps; never suggest skipping them.
        !folder.usedByApps &&
        folder.sizeBytes !== null &&
        folder.sizeBytes >= LARGE_FOLDER_MIN_BYTES &&
        (folder.sizeBytes >= LARGE_FOLDER_BYTES || folder.sizeBytes / total >= LARGE_FOLDER_SHARE),
    )
    .sort((left, right) => (right.sizeBytes ?? 0) - (left.sizeBytes ?? 0));
}

export function formatElapsedSince(startedAt: string, now = Date.now()) {
  const seconds = Math.max(0, Math.round((now - Date.parse(startedAt)) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${minutes % 60} min ago`;
}
