export type FileServiceErrorCode =
  | "invalid_path"
  | "path_outside_root"
  | "not_found"
  | "not_a_file"
  | "not_a_directory"
  | "hidden_blocked"
  | "symlink_blocked"
  | "permission_denied"
  | "operation_conflict"
  | "container_not_found"
  | "unsupported_file"
  | "payload_too_large"
  | "write_conflict"
  | "share_exists"
  | "share_not_found"
  | "mount_failed"
  | "unmount_failed"
  | "trash_meta_missing"
  | "destination_exists"
  | "internal_error";

export type FileEntryType = "folder" | "file";

export type FileReadMode =
  | "text"
  | "image"
  | "pdf"
  | "video"
  | "audio"
  | "binary_unsupported"
  | "too_large";

export type FileListEntry = {
  name: string;
  path: string;
  type: FileEntryType;
  ext: string | null;
  sizeBytes: number | null;
  modifiedAt: string;
  mtimeMs: number;
  starred?: boolean;
  /** Only present for entries inside Trash */
  trashOriginalPath?: string;
  /** Only present for entries inside Trash (ISO string) */
  trashDeletedAt?: string;
};

export type FileListResponse = {
  root: string;
  cwd: string;
  entries: FileListEntry[];
  /**
   * Set by searchFiles when traversal stopped early because the
   * configured deadline was hit. Results may be incomplete.
   */
  truncated?: boolean;
};

export type FileRootResponse = {
  rootPath: string;
  effectiveUid: number | null;
  effectiveGid: number | null;
  writable: boolean;
};

export type FileReadResponse = {
  root: string;
  path: string;
  name: string;
  ext: string | null;
  mode: FileReadMode;
  mimeType: string | null;
  sizeBytes: number;
  modifiedAt: string;
  mtimeMs: number;
  content: string | null;
};

export type FileWriteRequest = {
  path: string;
  content: string;
  expectedMtimeMs?: number;
};

export type FileWriteResponse = {
  root: string;
  path: string;
  sizeBytes: number;
  modifiedAt: string;
  mtimeMs: number;
};

export type FileUploadResult = {
  name: string;
  path: string;
  sizeBytes: number;
};

export type FileUploadResponse = {
  uploaded: FileUploadResult[];
  skipped: string[];
};

export type FileCreateRequest = {
  parentPath: string;
  name: string;
};

export type FileCreateResponse = {
  root: string;
  path: string;
  type: FileEntryType;
};

export type FileRenameRequest = {
  path: string;
  newName: string;
};

export type FileRenameResponse = {
  root: string;
  oldPath: string;
  path: string;
  type: FileEntryType;
};

export type FileInfoResponse = {
  root: string;
  path: string;
  absolutePath: string;
  name: string;
  type: FileEntryType;
  ext: string | null;
  sizeBytes: number;
  modifiedAt: string;
  createdAt: string;
  permissions: string;
  starred: boolean;
};

export type FileToggleStarResponse = {
  path: string;
  starred: boolean;
};

export type FilePasteOperation = "copy" | "move";

export type FilePasteCollision = "replace" | "keep-both" | "skip";

export type FilePasteRequest = {
  sourcePath: string;
  destinationPath: string;
  operation: FilePasteOperation;
  collision?: FilePasteCollision;
};

export type FilePasteResponse = {
  root: string;
  path: string;
  type: FileEntryType;
};

export type NetworkShare = {
  id: string;
  host: string;
  share: string;
  username: string;
  mountPath: string;
};

export type NetworkShareStatus = NetworkShare & {
  isMounted: boolean;
};

export type CreateNetworkShareRequest = {
  host: string;
  share: string;
  username: string;
  password: string;
};

export type LocalFolderShareStatus = {
  id: string;
  shareName: string;
  sourcePath: string;
  sharedPath: string;
  isMounted: boolean;
  isExported: boolean;
};

export type CreateLocalFolderShareRequest = {
  path: string;
  name?: string;
};

export type DiscoverServersResponse = {
  servers: string[];
};

export type DiscoverSharesRequest = {
  host: string;
  username: string;
  password: string;
};

export type DiscoverSharesResponse = {
  shares: string[];
};

export type TrashMoveRequest = {
  path: string;
};

export type TrashMoveResponse = {
  trashPath: string;
  originalPath: string;
};

export type TrashRestoreRequest = {
  path: string;
  collision?: "keep-both" | "replace" | "fail";
};

export type TrashRestoreResponse = {
  restoredPath: string;
  sourceTrashPath: string;
};

export type TrashDeleteRequest = {
  path: string;
};

/** "Free up space": what can go safely, and the biggest files for the owner to judge. */
export type CleanupSummary = {
  trash: { count: number; bytes: number | null };
  /** Files in Downloads not changed for 30 days. */
  oldDownloads: { count: number; bytes: number };
  /** Docker images no container uses; null when Docker can't be asked. */
  unusedImages: { bytes: number } | null;
  biggest: { path: string; bytes: number }[];
};

export type CleanupRequest = { trash?: boolean; oldDownloads?: boolean; unusedImages?: boolean };

export type CleanupResult = { done: ("trash" | "oldDownloads" | "unusedImages")[] };

export type TrashSummaryResponse = {
  /** Items at the top of the Trash, as listed. */
  itemCount: number;
  /** Total size, or null when the Trash is too large to add up quickly. */
  totalBytes: number | null;
};

export type TrashEmptyResponse = {
  deletedCount: number;
};

export type FileUnzipResponse = {
  destinationPath: string;
};

/** A public link to one file, as its owner sees it. */
export type FileShareLink = {
  token: string;
  path: string;
  expiresAt: string | null;
  hasPassword: boolean;
  allowDownload: boolean;
  createdAt: string;
};

export type SaveFileShareLinkRequest = {
  path: string;
  /** null: never expires; undefined keeps the current end. */
  expiresInDays?: number | null;
  /** undefined keeps the password, null removes it. */
  password?: string | null;
  allowDownload: boolean;
};

/** A folder someone added to the Files sidebar. `path` is the entry path ("Media/Movies"). */
export type FilesSidebarCustomPlace = {
  path: string;
  name: string;
};

/**
 * Each person's Files sidebar: built-in places they took out (by id, see
 * FILES_BUILTIN_PLACE_IDS) and the folders they added, in order.
 */
export type FilesSidebarPlaces = {
  hidden: string[];
  custom: FilesSidebarCustomPlace[];
};

export const FILES_BUILTIN_PLACE_IDS = [
  "data",
  "media",
  "pictures",
  "documents",
  "downloads",
  "backups",
] as const;

export const FILES_SIDEBAR_MAX_CUSTOM = 50;

export const EMPTY_FILES_SIDEBAR_PLACES: FilesSidebarPlaces = { hidden: [], custom: [] };

/** Keeps only what the sidebar understands; anything else in the payload is dropped. */
export function sanitizeFilesSidebarPlaces(value: unknown): FilesSidebarPlaces {
  if (!value || typeof value !== "object") return { hidden: [], custom: [] };
  const raw = value as { hidden?: unknown; custom?: unknown };
  const builtins = new Set<string>(FILES_BUILTIN_PLACE_IDS);
  const hidden = Array.isArray(raw.hidden)
    ? [...new Set(raw.hidden.filter((id): id is string => typeof id === "string" && builtins.has(id)))]
    : [];
  const seen = new Set<string>();
  const custom: FilesSidebarCustomPlace[] = [];
  if (Array.isArray(raw.custom)) {
    for (const item of raw.custom) {
      if (!item || typeof item !== "object") continue;
      const { path, name } = item as { path?: unknown; name?: unknown };
      if (typeof path !== "string") continue;
      const segments = path.split("/").filter((segment) => segment && segment !== ".");
      if (segments.includes("..")) continue;
      const cleanPath = segments.join("/");
      if (!cleanPath || cleanPath.length > 1024 || seen.has(cleanPath)) continue;
      const cleanName =
        typeof name === "string" && name.trim() ? name.trim().slice(0, 120) : cleanPath.split("/").at(-1)!;
      seen.add(cleanPath);
      custom.push({ path: cleanPath, name: cleanName });
      if (custom.length >= FILES_SIDEBAR_MAX_CUSTOM) break;
    }
  }
  return { hidden, custom };
}
