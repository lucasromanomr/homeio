import "server-only";

import { execFile } from "node:child_process";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  statfs,
  writeFile,
} from "node:fs/promises";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { serverEnv } from "@/lib/server/env";
import { resolveStoreConfigDirectory } from "@/lib/server/modules/store/catalog-config";
import {
  resolveDataRootDirectory,
  resolveStoreAppDataRoot,
  resolveStoreStacksRoot,
} from "@/lib/server/storage/data-root";
import {
  SYSTEM_BACKUP_MAX_EXCLUDED_PATHS,
  SYSTEM_BACKUP_SCOPE_OPTIONS,
  type SystemBackupDayOfWeek,
  type SystemBackupFoldersResponse,
  type SystemBackupListResponse,
  type SystemBackupRunAcceptedResponse,
  type SystemBackupRunStatus,
  type SystemBackupScope,
  type SystemBackupSettings,
  type SystemBackupSummary,
} from "@/lib/shared/contracts/system";

const execFileAsync = promisify(execFile);

const BACKUP_CONFIG_PATH = "/etc/homeio/backup-schedule.json";
const SYSTEMD_TIMER_PATH = "/etc/systemd/system/homeio-scheduled-backup.timer";
const SYSTEMD_SERVICE_PATH = "/etc/systemd/system/homeio-scheduled-backup.service";
const BACKUP_LOG_PATH = "/var/log/homeio-backup.log";
const RESTORE_LOG_PATH = "/var/log/homeio-restore.log";
const RUN_MARKER_FILE = ".backup-run.json";
const LAST_RESULT_FILE = ".backup-last-result.json";
// Written by whoever cancels; the run (here or in its own unit) polls for it.
const CANCEL_REQUEST_FILE = ".backup-cancel";
const PARTIAL_SUFFIX = ".partial";
// A run the API queued has not written its pid yet; past this it never started.
const QUEUED_RUN_GRACE_MS = 2 * 60_000;
const RUN_CHECK_INTERVAL_MS = 2_000;
const MIN_FREE_BYTES = 1024 ** 3;
const MIN_FREE_RATIO = 0.02;
const FOLDER_SIZE_TIMEOUT_MS = 15_000;
const FOLDER_SIZE_CACHE_MS = 5 * 60_000;

export class BackupSettingsValidationError extends Error {}
export class BackupAlreadyRunningError extends Error {
  constructor() {
    super("A backup is already running");
  }
}
export class BackupNotRunningError extends Error {
  constructor() {
    super("No backup is running");
  }
}
export class BackupCancelledError extends Error {
  constructor() {
    super("Backup cancelled");
  }
}

const BACKUP_DAY_OPTIONS: SystemBackupDayOfWeek[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];

const DAY_TO_ON_CALENDAR: Record<SystemBackupDayOfWeek, string> = {
  monday: "Mon",
  tuesday: "Tue",
  wednesday: "Wed",
  thursday: "Thu",
  friday: "Fri",
  saturday: "Sat",
  sunday: "Sun",
};

const DEFAULT_SETTINGS: SystemBackupSettings = {
  enabled: false,
  frequency: "weekly",
  dayOfWeek: "sunday",
  time: "03:00",
  retentionCount: 7,
  scope: "full",
  excludedPaths: [],
};

function resolveConfiguredPath(inputPath: string) {
  return path.isAbsolute(inputPath)
    ? inputPath
    : path.resolve(process.cwd(), inputPath);
}

function shellEscape(value: string) {
  return `'${value.replace(/'/g, `'"'"'`)}'`;
}

function escapeTarTransformPattern(value: string) {
  return value.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
}

/** `find -name` takes a glob; a folder literally named "a*" must not match "abc". */
function escapeFindNamePattern(value: string) {
  return value.replace(/[*?[\]\\]/g, "\\$&");
}

function normalizeTarPath(value: string) {
  return value.split(path.sep).join("/");
}

/**
 * Directories under the data root ride along in its tar member; only the ones
 * outside it need to be archived separately.
 */
function isOutsideDataRoot(candidate: string, dataRoot: string) {
  const normalizedCandidate = normalizeTarPath(candidate);
  const normalizedDataRoot = normalizeTarPath(dataRoot);

  return (
    normalizedCandidate !== normalizedDataRoot &&
    !normalizedCandidate.startsWith(`${normalizedDataRoot}/`)
  );
}

async function directoryExists(target: string) {
  return stat(target)
    .then(() => true)
    .catch((error) => {
      const err = error as NodeJS.ErrnoException;
      if (err.code === "ENOENT") {
        return false;
      }

      throw error;
    });
}

/**
 * A data-root-relative folder, in a form that is safe to hand to tar and to the
 * restore script's `rm -rf`: no absolute paths, no "..", nothing that
 * normalizes to something else.
 */
function normalizeRelativeDataPath(value: string): string | null {
  const trimmed = value.trim().replace(/^\.\/+/, "").replace(/\/+$/, "");
  if (!trimmed || trimmed.length > 512 || /[\0\n\r]/.test(trimmed)) return null;
  if (path.posix.isAbsolute(trimmed)) return null;
  const normalized = path.posix.normalize(trimmed);
  if (normalized !== trimmed || normalized === "." || normalized === ".." || normalized.startsWith("../")) {
    return null;
  }
  return normalized;
}

export function normalizeExcludedPaths(input: unknown): string[] {
  if (!Array.isArray(input)) {
    throw new BackupSettingsValidationError("Excluded folders must be a list");
  }
  if (input.length > SYSTEM_BACKUP_MAX_EXCLUDED_PATHS) {
    throw new BackupSettingsValidationError(
      `You can skip at most ${SYSTEM_BACKUP_MAX_EXCLUDED_PATHS} folders`,
    );
  }

  const normalized = input.map((entry) => {
    const value = typeof entry === "string" ? normalizeRelativeDataPath(entry) : null;
    if (!value) {
      throw new BackupSettingsValidationError(
        `"${String(entry)}" is not a folder inside the data root`,
      );
    }
    return value;
  });

  return [...new Set(normalized)].sort();
}

function validateBackupSettings(input: SystemBackupSettings) {
  if (input.frequency !== "daily" && input.frequency !== "weekly") {
    throw new BackupSettingsValidationError("Backup frequency must be daily or weekly");
  }

  if (!BACKUP_DAY_OPTIONS.includes(input.dayOfWeek)) {
    throw new BackupSettingsValidationError("Backup day must be a valid weekday");
  }

  if (!/^\d{2}:\d{2}$/.test(input.time)) {
    throw new BackupSettingsValidationError("Backup time must use HH:MM format");
  }

  const [hour = Number.NaN, minute = Number.NaN] = input.time.split(":").map(Number);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new BackupSettingsValidationError("Backup time must use a valid 24-hour clock value");
  }

  if (!Number.isInteger(input.retentionCount) || input.retentionCount < 1 || input.retentionCount > 365) {
    throw new BackupSettingsValidationError("Retention count must be between 1 and 365");
  }

  if (!SYSTEM_BACKUP_SCOPE_OPTIONS.includes(input.scope)) {
    throw new BackupSettingsValidationError("Backup contents must be full, apps or settings");
  }

  normalizeExcludedPaths(input.excludedPaths);
}

function parseBackupSettings(rawValue: string | null): SystemBackupSettings {
  if (!rawValue) return DEFAULT_SETTINGS;

  try {
    const parsed = JSON.parse(rawValue) as Partial<SystemBackupSettings>;
    const settings: SystemBackupSettings = {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : DEFAULT_SETTINGS.enabled,
      frequency: parsed.frequency === "daily" || parsed.frequency === "weekly"
        ? parsed.frequency
        : DEFAULT_SETTINGS.frequency,
      dayOfWeek: parsed.dayOfWeek && BACKUP_DAY_OPTIONS.includes(parsed.dayOfWeek)
        ? parsed.dayOfWeek
        : DEFAULT_SETTINGS.dayOfWeek,
      time: typeof parsed.time === "string" ? parsed.time : DEFAULT_SETTINGS.time,
      retentionCount: typeof parsed.retentionCount === "number" ? parsed.retentionCount : DEFAULT_SETTINGS.retentionCount,
      scope: parsed.scope && SYSTEM_BACKUP_SCOPE_OPTIONS.includes(parsed.scope)
        ? parsed.scope
        : DEFAULT_SETTINGS.scope,
      excludedPaths: Array.isArray(parsed.excludedPaths)
        ? normalizeExcludedPaths(parsed.excludedPaths)
        : DEFAULT_SETTINGS.excludedPaths,
    };

    validateBackupSettings(settings);
    return { ...settings, excludedPaths: normalizeExcludedPaths(settings.excludedPaths) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function createBackupId(date = new Date()) {
  const iso = date.toISOString().replace(/[:]/g, "-").replace(/\.\d{3}Z$/, "Z");
  return `backup-${iso}`;
}

async function readPackageVersion() {
  try {
    const raw = await readFile(path.join(process.cwd(), "package.json"), "utf8");
    const parsed = JSON.parse(raw) as { version?: string };
    return parsed.version ?? "unknown";
  } catch {
    return "unknown";
  }
}

function getBackupManifestPath(backupRoot: string, backupId: string) {
  return path.join(backupRoot, `${backupId}.manifest.json`);
}

function getBackupArchivePath(backupRoot: string, backupId: string) {
  return path.join(backupRoot, `${backupId}.tar.gz`);
}

export function resolveManagedBackupRoot() {
  const backupBaseRoot =
    serverEnv.NODE_ENV === "production"
      ? "/DATA"
      : resolveDataRootDirectory();

  return path.join(backupBaseRoot, "Backups", "homeio");
}

function resolveManagedRestoreDataRoot() {
  const configuredAppDataRoot = serverEnv.STORE_APP_DATA_ROOT;

  if (typeof configuredAppDataRoot === "string" && configuredAppDataRoot.trim().length > 0) {
    return path.dirname(resolveConfiguredPath(configuredAppDataRoot));
  }

  const configuredFilesRoot = serverEnv.FILES_ROOT;

  if (typeof configuredFilesRoot === "string" && configuredFilesRoot.trim().length > 0) {
    return resolveConfiguredPath(configuredFilesRoot);
  }

  return resolveDataRootDirectory();
}

async function runSystemctl(...args: string[]) {
  await execFileAsync("systemctl", args);
}

/**
 * Run a shell command in a dedicated transient systemd unit so it outlives
 * the home-server.service process group (which is killed when the service stops).
 *
 * Using `spawn(..., { detached: true })` is NOT sufficient — detached only creates
 * a new process group, but the process still lives inside the same cgroup as the
 * calling service. systemd's default KillMode=control-group will terminate every
 * process in that cgroup when the service is stopped, including detached children.
 *
 * `systemd-run` launches the script as a fresh transient unit with its own isolated
 * cgroup, so it survives the service stop that happens inside the restore flow itself.
 */
async function scheduleDetachedShellCommand(command: string, unitSuffix: string) {
  const unitName = `homeio-${unitSuffix}-${Date.now()}`;
  await execFileAsync("systemd-run", [
    `--unit=${unitName}`,
    "--description=Homeio restore operation",
    "--no-block",
    "bash",
    "-c",
    command,
  ]);
}

function buildOnCalendar(settings: SystemBackupSettings) {
  const [hour, minute] = settings.time.split(":");
  if (!hour || !minute) {
    throw new Error("Backup time must use HH:MM format");
  }

  if (settings.frequency === "daily") {
    return `*-*-* ${hour}:${minute}:00`;
  }

  return `${DAY_TO_ON_CALENDAR[settings.dayOfWeek]} *-*-* ${hour}:${minute}:00`;
}

function resolveBackupRunnerPath() {
  return path.join(process.cwd(), "dist-server/lib/server/modules/system/backup-runner.js");
}

/**
 * The unit reads the install's own .env, like home-server.service does. It
 * used to export only NODE_ENV and DATABASE_URL (the latter in plain text in a
 * world-readable file), so the runner died on the first required variable it
 * lacked and no scheduled backup ever ran.
 */
function buildScheduledBackupServiceFile() {
  const workdir = process.cwd();
  return [
    "[Unit]",
    "Description=Homeio scheduled backup",
    "",
    "[Service]",
    "Type=oneshot",
    `WorkingDirectory=${workdir}`,
    "Environment=NODE_ENV=production",
    `EnvironmentFile=-${path.join(workdir, ".env")}`,
    `ExecStart=/usr/bin/env node ${resolveBackupRunnerPath()}`,
    `StandardOutput=append:${BACKUP_LOG_PATH}`,
    `StandardError=append:${BACKUP_LOG_PATH}`,
    "",
  ].join("\n");
}

function buildScheduledBackupTimerFile(settings: SystemBackupSettings) {
  return `[Unit]\nDescription=Homeio scheduled backup timer\n\n[Timer]\nOnCalendar=${buildOnCalendar(settings)}\nPersistent=true\nUnit=homeio-scheduled-backup.service\n\n[Install]\nWantedBy=timers.target\n`;
}

async function readStoredBackupSettings() {
  try {
    const raw = await readFile(BACKUP_CONFIG_PATH, "utf8");
    return parseBackupSettings(raw);
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === "ENOENT") {
      return DEFAULT_SETTINGS;
    }
    throw error;
  }
}

export async function getSystemBackupSettings(): Promise<SystemBackupSettings> {
  const stored = await readStoredBackupSettings();

  try {
    const { stdout } = await execFileAsync("systemctl", ["is-enabled", "homeio-scheduled-backup.timer"]);
    return {
      ...stored,
      enabled: stdout.trim() === "enabled",
    };
  } catch {
    return {
      ...stored,
      enabled: false,
    };
  }
}

export async function clearSystemBackupSchedule() {
  await execFileAsync("systemctl", ["disable", "--now", "homeio-scheduled-backup.timer"]).catch(
    () => undefined,
  );
  await rm(SYSTEMD_TIMER_PATH, { force: true }).catch(() => undefined);
  await rm(SYSTEMD_SERVICE_PATH, { force: true }).catch(() => undefined);
  await runSystemctl("daemon-reload").catch(() => undefined);
}

export type SystemBackupSettingsInput = Omit<SystemBackupSettings, "scope" | "excludedPaths"> &
  Partial<Pick<SystemBackupSettings, "scope" | "excludedPaths">>;

export async function updateSystemBackupSettings(input: SystemBackupSettingsInput) {
  // Clients that predate backup contents send only the schedule; keep what
  // was chosen rather than silently widening the backup back to everything.
  const stored = await readStoredBackupSettings();
  const merged: SystemBackupSettings = {
    ...input,
    scope: input.scope ?? stored.scope,
    excludedPaths: input.excludedPaths ?? stored.excludedPaths,
  };
  validateBackupSettings(merged);
  const settings: SystemBackupSettings = {
    enabled: merged.enabled,
    frequency: merged.frequency,
    dayOfWeek: merged.dayOfWeek,
    time: merged.time,
    retentionCount: merged.retentionCount,
    scope: merged.scope,
    excludedPaths: normalizeExcludedPaths(merged.excludedPaths),
  };

  await mkdir(path.dirname(BACKUP_CONFIG_PATH), { recursive: true });
  await writeFile(BACKUP_CONFIG_PATH, `${JSON.stringify(settings, null, 2)}\n`, "utf8");

  if (!settings.enabled) {
    await clearSystemBackupSchedule();
    await writeFile(
      BACKUP_CONFIG_PATH,
      `${JSON.stringify({ ...settings, enabled: false }, null, 2)}\n`,
      "utf8",
    );
    return {
      ...settings,
      enabled: false,
    };
  }

  await writeFile(SYSTEMD_SERVICE_PATH, buildScheduledBackupServiceFile(), "utf8");
  await writeFile(SYSTEMD_TIMER_PATH, buildScheduledBackupTimerFile(settings), "utf8");
  await runSystemctl("daemon-reload");
  await runSystemctl("enable", "--now", "homeio-scheduled-backup.timer");

  return settings;
}

async function parseBackupManifest(manifestPath: string): Promise<SystemBackupSummary | null> {
  try {
    const raw = await readFile(manifestPath, "utf8");
    const parsed = JSON.parse(raw) as Partial<SystemBackupSummary>;
    if (
      typeof parsed.id !== "string" ||
      typeof parsed.createdAt !== "string" ||
      typeof parsed.sizeBytes !== "number" ||
      typeof parsed.backupPath !== "string" ||
      typeof parsed.hostname !== "string" ||
      typeof parsed.appVersion !== "string"
    ) {
      return null;
    }

    // These paths reach the restore script's `rm -rf`; one that does not
    // normalize cleanly makes the whole manifest untrustworthy.
    let dataRootPaths: string[] | null = null;
    if (Array.isArray(parsed.dataRootPaths)) {
      const normalized = parsed.dataRootPaths.map((entry) =>
        typeof entry === "string" ? normalizeRelativeDataPath(entry) : null,
      );
      if (normalized.some((entry) => entry === null)) return null;
      dataRootPaths = normalized as string[];
    }
    let excludedPaths: string[] = [];
    if (Array.isArray(parsed.excludedPaths)) {
      try {
        excludedPaths = normalizeExcludedPaths(parsed.excludedPaths);
      } catch {
        return null;
      }
    }

    return {
      id: parsed.id,
      createdAt: parsed.createdAt,
      sizeBytes: parsed.sizeBytes,
      appVersion: parsed.appVersion,
      hostname: parsed.hostname,
      backupPath: parsed.backupPath,
      dbDumpIncluded: parsed.dbDumpIncluded !== false,
      dataRootIncluded: parsed.dataRootIncluded !== false,
      stacksRootIncluded: parsed.stacksRootIncluded !== false,
      // Backups taken before the store registry was archived genuinely lack
      // it, so absence means false here rather than the usual "assume true".
      storeConfigIncluded: parsed.storeConfigIncluded === true,
      status: parsed.status === "failed" ? "failed" : "completed",
      // Backups before contents existed always carried everything.
      scope: parsed.scope && SYSTEM_BACKUP_SCOPE_OPTIONS.includes(parsed.scope) ? parsed.scope : "full",
      dataRootPaths,
      excludedPaths,
    };
  } catch {
    return null;
  }
}

export async function listSystemBackups(): Promise<SystemBackupSummary[]> {
  const backupRoot = resolveManagedBackupRoot();

  try {
    const entries = await readdir(backupRoot);
    const manifests = await Promise.all(
      entries
        .filter((entry) => entry.endsWith(".manifest.json"))
        .map((entry) => parseBackupManifest(path.join(backupRoot, entry))),
    );

    return manifests
      .filter((entry): entry is SystemBackupSummary => entry !== null)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

type RunMarker = {
  /** Who owns the run: the API reserves it and hands it to the runner. */
  runId: string;
  startedAt: string;
  /** Null while the API has queued a run whose process has not started yet. */
  pid: number | null;
  scope: SystemBackupScope;
};

type LastRunResult = NonNullable<SystemBackupRunStatus["lastResult"]>;

function isProcessAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM still means the process exists.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

async function readJsonFile<T>(filePath: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(filePath, "utf8")) as T;
  } catch {
    return null;
  }
}

async function readRunMarker(backupRoot: string) {
  const marker = await readJsonFile<Partial<RunMarker>>(path.join(backupRoot, RUN_MARKER_FILE));
  if (!marker || typeof marker.startedAt !== "string") return null;
  return {
    runId: typeof marker.runId === "string" ? marker.runId : "legacy",
    startedAt: marker.startedAt,
    pid: typeof marker.pid === "number" ? marker.pid : null,
    scope: marker.scope && SYSTEM_BACKUP_SCOPE_OPTIONS.includes(marker.scope) ? marker.scope : "full",
  } satisfies RunMarker;
}

function isRunMarkerLive(marker: RunMarker) {
  if (marker.pid !== null) return isProcessAlive(marker.pid);
  return Date.now() - Date.parse(marker.startedAt) < QUEUED_RUN_GRACE_MS;
}

async function writeRunMarker(backupRoot: string, marker: RunMarker) {
  await writeFile(path.join(backupRoot, RUN_MARKER_FILE), `${JSON.stringify(marker)}\n`, "utf8");
}

/**
 * Creates the marker only if none exists (O_EXCL), so two callers can never
 * both own a run. A marker left by a dead run is cleared first.
 */
async function createRunMarker(backupRoot: string, marker: RunMarker) {
  const markerPath = path.join(backupRoot, RUN_MARKER_FILE);
  const content = `${JSON.stringify(marker)}\n`;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await writeFile(markerPath, content, { encoding: "utf8", flag: "wx" });
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    const existing = await readRunMarker(backupRoot);
    if (existing && isRunMarkerLive(existing)) throw new BackupAlreadyRunningError();
    // shortcut: two callers clearing the same stale marker at once can still
    // race here; the window is a few milliseconds on a single-user server.
    await rm(markerPath, { force: true });
  }
  throw new BackupAlreadyRunningError();
}

/**
 * One backup at a time. A run the API reserved is claimed by the runner it
 * launched (same runId); any other caller has to create a marker of its own.
 */
async function acquireRunLock(backupRoot: string, scope: SystemBackupScope, reservedRunId?: string) {
  if (reservedRunId) {
    const existing = await readRunMarker(backupRoot);
    if (existing?.runId === reservedRunId) {
      await writeRunMarker(backupRoot, { ...existing, pid: process.pid });
      return reservedRunId;
    }
    if (existing && isRunMarkerLive(existing)) throw new BackupAlreadyRunningError();
  }

  const runId = reservedRunId ?? randomUUID();
  await createRunMarker(backupRoot, { runId, startedAt: new Date().toISOString(), pid: process.pid, scope });
  return runId;
}

async function releaseRunLock(backupRoot: string, runId: string) {
  const marker = await readRunMarker(backupRoot);
  if (marker?.runId === runId) {
    await rm(path.join(backupRoot, RUN_MARKER_FILE), { force: true }).catch(() => undefined);
  }
}

async function writeLastResult(backupRoot: string, result: LastRunResult) {
  await writeFile(path.join(backupRoot, LAST_RESULT_FILE), `${JSON.stringify(result)}\n`, "utf8").catch(
    () => undefined,
  );
}

/**
 * Leftovers of runs that never finished: work folders, half-written archives
 * and archives that never got a manifest (which the list cannot show and a
 * restore cannot use). Only called while holding the run lock.
 */
async function removeAbandonedBackupFiles(backupRoot: string) {
  const entries = await readdir(backupRoot).catch(() => [] as string[]);
  const manifests = new Set(entries.filter((entry) => entry.endsWith(".manifest.json")));
  const abandoned = entries.filter(
    (entry) =>
      entry.startsWith(".tmp-") ||
      entry.endsWith(PARTIAL_SUFFIX) ||
      (entry.startsWith("backup-") &&
        entry.endsWith(".tar.gz") &&
        !manifests.has(entry.replace(/\.tar\.gz$/, ".manifest.json"))),
  );

  await Promise.all(
    abandoned.map((entry) =>
      rm(path.join(backupRoot, entry), { recursive: true, force: true }).catch(() => undefined),
    ),
  );
}

async function readFreeSpace(target: string) {
  try {
    const stats = await statfs(target);
    return {
      freeBytes: stats.bavail * stats.bsize,
      totalBytes: stats.blocks * stats.bsize,
    };
  } catch {
    return null;
  }
}

function minimumFreeBytes(totalBytes: number) {
  return Math.max(MIN_FREE_BYTES, totalBytes * MIN_FREE_RATIO);
}

async function isDiskNearlyFull(target: string) {
  const space = await readFreeSpace(target);
  return space !== null && space.freeBytes < minimumFreeBytes(space.totalBytes);
}

function getCancelRequestPath(backupRoot: string) {
  return path.join(backupRoot, CANCEL_REQUEST_FILE);
}

/** A request names the run it cancels, so one left by a killed run never stops the next. */
async function isCancelRequested(backupRoot: string, runId: string) {
  const requested = await readFile(getCancelRequestPath(backupRoot), "utf8").catch(() => null);
  return requested?.trim() === runId;
}

async function throwIfCancelRequested(backupRoot: string, runId: string) {
  if (await isCancelRequested(backupRoot, runId)) throw new BackupCancelledError();
}

const DISK_FULL_MESSAGE =
  "Backup stopped: the disk is almost full. Skip large folders or choose a smaller backup.";

/**
 * Runs a backup step (pg_dump, tar) while watching for a cancel request and
 * for the disk filling up, and stops the process on either: a full backup of
 * a data root with downloads in it used to fill the disk.
 * GNU tar exits 1 when a file changed while it was read, which is normal for
 * a live server; the archive is still usable.
 */
function runWatchedStep(
  command: "pg_dump" | "tar",
  args: string[],
  watchDirectory: string,
  runId: string,
) {
  return new Promise<void>((resolve, reject) => {
    let stopReason: Error | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    let settled = false;
    const child = execFile(command, args, { env: process.env, maxBuffer: 16 * 1024 * 1024 }, (error) => {
      settled = true;
      clearInterval(timer);
      if (stopReason) {
        reject(stopReason);
        return;
      }
      if (error && !(command === "tar" && (error as { code?: unknown }).code === 1)) {
        reject(error);
        return;
      }
      resolve();
    });
    timer = setInterval(() => {
      void Promise.all([isCancelRequested(watchDirectory, runId), isDiskNearlyFull(watchDirectory)]).then(
        ([cancelled, full]) => {
          if (stopReason || (!cancelled && !full)) return;
          stopReason = cancelled ? new BackupCancelledError() : new Error(DISK_FULL_MESSAGE);
          child?.kill("SIGTERM");
        },
      );
    }, RUN_CHECK_INTERVAL_MS);
    if (settled) clearInterval(timer);
  });
}

function relativeInsideDataRoot(target: string, dataRoot: string) {
  if (isOutsideDataRoot(target, dataRoot)) return null;
  const relative = normalizeTarPath(path.relative(dataRoot, target));
  return relative ? normalizeRelativeDataPath(relative) : null;
}

/**
 * The data-root folders a scope carries; null for the whole data root. Stacks
 * and the store registry ride along here when they live under the data root,
 * and as their own members otherwise.
 */
/**
 * Without the storage variables, stacks and app data share one folder; then
 * the stacks carry app data and a settings-only backup must leave them out.
 */
function stacksHoldAppData() {
  const stacksRoot = path.resolve(resolveStoreStacksRoot());
  const appDataRoot = path.resolve(resolveStoreAppDataRoot());
  return (
    stacksRoot === appDataRoot ||
    stacksRoot.startsWith(`${appDataRoot}${path.sep}`) ||
    appDataRoot.startsWith(`${stacksRoot}${path.sep}`)
  );
}

async function resolveScopeDataRootPaths(scope: SystemBackupScope, dataRoot: string) {
  if (scope === "full") return null;

  const candidates = [
    ...(scope === "settings" && stacksHoldAppData() ? [] : [resolveStoreStacksRoot()]),
    resolveStoreConfigDirectory(),
    ...(scope === "apps" ? [resolveStoreAppDataRoot()] : []),
  ];
  const paths: string[] = [];
  for (const candidate of candidates) {
    const relative = relativeInsideDataRoot(candidate, dataRoot);
    if (relative && (await directoryExists(candidate))) paths.push(relative);
  }

  // A folder already carried by a parent in the list would be archived twice.
  return [...new Set(paths)]
    .sort()
    .filter((entry, _index, all) => !all.some((other) => other !== entry && entry.startsWith(`${other}/`)));
}

function getBackupRunStatusFromFiles(
  marker: RunMarker | null,
  lastResult: LastRunResult | null,
  bytesWritten: number | null,
  cancelRequested: boolean,
): SystemBackupRunStatus {
  const running = marker !== null && isRunMarkerLive(marker);
  // A marker that outlived its process belongs to a run that was killed (or
  // never started); without this the previous run's result was shown.
  const interrupted =
    marker !== null &&
    !running &&
    (!lastResult || Date.parse(lastResult.finishedAt) < Date.parse(marker.startedAt));
  if (interrupted) {
    lastResult = {
      status: "failed",
      finishedAt: marker.startedAt,
      backupId: null,
      error: "The backup was interrupted before it finished.",
    };
  }
  return {
    running,
    startedAt: running ? marker.startedAt : null,
    scope: running ? marker.scope : null,
    bytesWritten: running ? bytesWritten : null,
    cancelRequested: running && cancelRequested,
    lastResult,
  };
}

async function readPartialArchiveBytes(backupRoot: string) {
  const entries = await readdir(backupRoot).catch(() => [] as string[]);
  const sizes = await Promise.all(
    entries
      .filter((entry) => entry.endsWith(PARTIAL_SUFFIX))
      .map((entry) => stat(path.join(backupRoot, entry)).then((info) => info.size).catch(() => 0)),
  );
  return sizes.length > 0 ? sizes.reduce((sum, size) => sum + size, 0) : null;
}

export async function getSystemBackupRunStatus(): Promise<SystemBackupRunStatus> {
  const backupRoot = resolveManagedBackupRoot();
  const [marker, lastResult, bytesWritten, cancelRequested] = await Promise.all([
    readRunMarker(backupRoot),
    readJsonFile<LastRunResult>(path.join(backupRoot, LAST_RESULT_FILE)),
    readPartialArchiveBytes(backupRoot),
    readFile(getCancelRequestPath(backupRoot), "utf8").catch(() => null),
  ]);
  return getBackupRunStatusFromFiles(
    marker,
    lastResult,
    bytesWritten,
    marker !== null && cancelRequested?.trim() === marker.runId,
  );
}

/** Before the first backup the folder does not exist; measure the disk it will be on. */
async function findExistingAncestor(target: string) {
  let current = target;
  while (!(await directoryExists(current).catch(() => false))) {
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return current;
}

function describeBackupError(error: unknown) {
  const err = error as NodeJS.ErrnoException & { path?: string };
  if (err?.code === "ENOENT" && typeof err.path === "string" && !err.path.includes("/")) {
    return `${err.path} is not installed on this server, so backups cannot run.`;
  }
  const message = error instanceof Error ? error.message : "Backup failed";
  // execFile puts the command line in the message, and pg_dump's carries the
  // database URL with its password; this text is stored and shown in the UI.
  return message
    .split(serverEnv.DATABASE_URL)
    .join("<database>")
    .replace(/\b(postgres(?:ql)?:\/\/)[^\s'"]+/gi, "$1<redacted>");
}

export async function getSystemBackupsSnapshot(): Promise<SystemBackupListResponse> {
  const backupRoot = resolveManagedBackupRoot();
  const [settings, backups, run, space] = await Promise.all([
    getSystemBackupSettings(),
    listSystemBackups(),
    getSystemBackupRunStatus(),
    readFreeSpace(await findExistingAncestor(backupRoot)),
  ]);

  return {
    settings,
    backups,
    backupRoot,
    dataRoot: resolveManagedRestoreDataRoot(),
    run,
    freeBytes: space?.freeBytes ?? null,
  };
}

let folderSizeCache: { at: number; value: SystemBackupFoldersResponse } | null = null;

async function measureFolderBytes(target: string) {
  try {
    // -k is the one unit both GNU and BSD du agree on.
    const { stdout } = await execFileAsync("du", ["-sk", "-x", target], {
      timeout: FOLDER_SIZE_TIMEOUT_MS,
    });
    const kilobytes = Number.parseInt(stdout.trim().split(/\s+/)[0] ?? "", 10);
    return Number.isFinite(kilobytes) ? kilobytes * 1024 : null;
  } catch {
    return null;
  }
}

/** Top-level folders of the data root, to choose what a full backup skips. */
export async function listSystemBackupFolders(): Promise<SystemBackupFoldersResponse> {
  if (folderSizeCache && Date.now() - folderSizeCache.at < FOLDER_SIZE_CACHE_MS) {
    return folderSizeCache.value;
  }

  const dataRoot = resolveManagedRestoreDataRoot();
  const backupsFolder = relativeInsideDataRoot(resolveManagedBackupRoot(), dataRoot)?.split("/")[0];
  const entries = await readdir(dataRoot, { withFileTypes: true }).catch(() => []);
  const appFolders = new Set(
    [resolveStoreStacksRoot(), resolveStoreConfigDirectory(), resolveStoreAppDataRoot()]
      .map((candidate) => relativeInsideDataRoot(candidate, dataRoot)?.split("/")[0])
      .filter(Boolean),
  );
  const names = entries
    .filter((entry) => entry.isDirectory() && entry.name !== backupsFolder && normalizeRelativeDataPath(entry.name))
    .map((entry) => entry.name)
    // Hidden system folders (.Trash, .Shared) after the user's own.
    .sort((left, right) =>
      Number(left.startsWith(".")) - Number(right.startsWith(".")) || left.localeCompare(right),
    );
  const sizes = await Promise.all(names.map((name) => measureFolderBytes(path.join(dataRoot, name))));

  const value: SystemBackupFoldersResponse = {
    dataRoot,
    folders: names.map((name, index) => ({
      path: name,
      sizeBytes: sizes[index] ?? null,
      usedByApps: appFolders.has(name),
    })),
    sizesComplete: sizes.every((size) => size !== null),
  };
  folderSizeCache = { at: Date.now(), value };
  return value;
}

async function pruneStoredBackups(retentionCount: number) {
  const backups = await listSystemBackups();
  const removals = backups.slice(Math.max(0, retentionCount));
  const backupRoot = resolveManagedBackupRoot();

  await Promise.all(
    removals.flatMap((backup) => [
      rm(backup.backupPath, { force: true }).catch(() => undefined),
      rm(getBackupManifestPath(backupRoot, backup.id), { force: true }).catch(() => undefined),
    ]),
  );
}

async function createBackupArchive(settings: SystemBackupSettings, backupRoot: string, runId: string) {
  const dataRoot = resolveManagedRestoreDataRoot();
  const stacksRoot = resolveStoreStacksRoot();
  const backupId = createBackupId();
  const archivePath = getBackupArchivePath(backupRoot, backupId);
  const partialPath = `${archivePath}${PARTIAL_SUFFIX}`;
  const manifestPath = getBackupManifestPath(backupRoot, backupId);
  const dataRootPaths = await resolveScopeDataRootPaths(settings.scope, dataRoot);
  const excludedPaths = settings.scope === "full" ? settings.excludedPaths : [];

  if (await isDiskNearlyFull(backupRoot)) {
    throw new Error("Not enough free disk space to start a backup.");
  }

  const workRoot = await mkdtemp(path.join(backupRoot, ".tmp-"));

  const dumpPath = path.join(workRoot, "database.sql");
  const dataRootBase = path.basename(dataRoot);
  const dataRootParent = path.dirname(dataRoot);
  const backupRootRelative = path.relative(dataRootParent, backupRoot);
  const tarArgs = [
    "-czf",
    partialPath,
    // Exclusions are literal paths from the archive's root, not patterns.
    "--anchored",
    "--no-wildcards",
    "--exclude",
    normalizeTarPath(backupRootRelative),
    ...excludedPaths.flatMap((excluded) => ["--exclude", `${dataRootBase}/${excluded}`]),
    "-C",
    workRoot,
    "--transform",
    "s,^database.sql,db/database.sql,",
    "database.sql",
    "-C",
    dataRootParent,
    "--transform",
    `s,^${escapeTarTransformPattern(dataRootBase)},data-root,`,
    ...(dataRootPaths === null
      ? [dataRootBase]
      : dataRootPaths.map((relative) => `${dataRootBase}/${relative}`)),
  ];
  const stacksRootOutsideDataRoot = isOutsideDataRoot(stacksRoot, dataRoot);
  const stacksRootExists = await directoryExists(stacksRoot);
  const stacksRootArchived =
    stacksRootOutsideDataRoot &&
    stacksRootExists &&
    !(settings.scope === "settings" && stacksHoldAppData());
  // The store registry (added catalog sources and their checkouts) lives
  // beside the stacks, not under the data root, so a restore used to bring
  // the files and the database back while silently dropping every app store
  // the user had added.
  const storeConfigRoot = resolveStoreConfigDirectory();
  const storeConfigOutsideDataRoot = isOutsideDataRoot(storeConfigRoot, dataRoot);
  const storeConfigExists = await directoryExists(storeConfigRoot);
  const storeConfigArchived = storeConfigOutsideDataRoot && storeConfigExists;

  try {
    await runWatchedStep("pg_dump", ["--file", dumpPath, serverEnv.DATABASE_URL], backupRoot, runId);
    await throwIfCancelRequested(backupRoot, runId);

    if (stacksRootArchived) {
      await cp(stacksRoot, path.join(workRoot, "stacks-root"), { recursive: true });
      tarArgs.push("-C", workRoot, "stacks-root");
    }

    if (storeConfigArchived) {
      await cp(storeConfigRoot, path.join(workRoot, "store-config"), { recursive: true });
      tarArgs.push("-C", workRoot, "store-config");
    }

    // Copies are not watched; a cancel sent meanwhile is honoured here.
    await throwIfCancelRequested(backupRoot, runId);
    await runWatchedStep("tar", tarArgs, backupRoot, runId);
    // Last chance: a cancel accepted while tar was finishing must not end as a backup.
    await throwIfCancelRequested(backupRoot, runId);
    // Only a finished archive gets the real name, so an interrupted run can
    // never leave something that looks like a backup.
    await rename(partialPath, archivePath);

    const archiveStats = await stat(archivePath);
    const summary: SystemBackupSummary = {
      id: backupId,
      createdAt: new Date().toISOString(),
      sizeBytes: archiveStats.size,
      appVersion: await readPackageVersion(),
      hostname: os.hostname(),
      backupPath: archivePath,
      dbDumpIncluded: true,
      dataRootIncluded: dataRootPaths === null,
      stacksRootIncluded: stacksRootArchived,
      storeConfigIncluded: storeConfigArchived,
      status: "completed",
      scope: settings.scope,
      dataRootPaths,
      excludedPaths,
    };

    await writeFile(manifestPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
    return summary;
  } catch (error) {
    await rm(partialPath, { force: true }).catch(() => undefined);
    throw error;
  } finally {
    await rm(workRoot, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function runSystemBackupNow(reservedRunId?: string): Promise<SystemBackupSummary> {
  const settings = await getSystemBackupSettings();
  validateBackupSettings(settings);

  const backupRoot = resolveManagedBackupRoot();
  await mkdir(backupRoot, { recursive: true });
  const runId = await acquireRunLock(backupRoot, settings.scope, reservedRunId);

  try {
    // Cancelled while still queued.
    await throwIfCancelRequested(backupRoot, runId);
    await removeAbandonedBackupFiles(backupRoot);
    const summary = await createBackupArchive(settings, backupRoot, runId);
    await pruneStoredBackups(settings.retentionCount);
    await writeLastResult(backupRoot, {
      status: "completed",
      finishedAt: new Date().toISOString(),
      backupId: summary.id,
      error: null,
    });
    return summary;
  } catch (error) {
    const cancelled = error instanceof BackupCancelledError;
    await writeLastResult(backupRoot, {
      status: cancelled ? "cancelled" : "failed",
      finishedAt: new Date().toISOString(),
      backupId: null,
      error: cancelled ? null : describeBackupError(error),
    });
    throw error;
  } finally {
    await rm(getCancelRequestPath(backupRoot), { force: true }).catch(() => undefined);
    await releaseRunLock(backupRoot, runId);
  }
}

/**
 * Asks the running backup to stop. The run removes what it wrote so far; no
 * half-made archive is left behind.
 */
export async function cancelSystemBackup() {
  const backupRoot = resolveManagedBackupRoot();
  const marker = await readRunMarker(backupRoot);
  if (!marker || !isRunMarkerLive(marker)) {
    throw new BackupNotRunningError();
  }
  await writeFile(getCancelRequestPath(backupRoot), `${marker.runId}\n`, "utf8");
}

/**
 * Starts a backup without waiting for it. On a systemd host it runs in its own
 * transient unit, so it survives the home-server restart an update triggers;
 * backups used to run inside the HTTP request and died with the service.
 */
export async function startSystemBackup(): Promise<SystemBackupRunAcceptedResponse> {
  const settings = await getSystemBackupSettings();
  validateBackupSettings(settings);

  const backupRoot = resolveManagedBackupRoot();
  await mkdir(backupRoot, { recursive: true });
  const startedAt = new Date().toISOString();
  const runId = randomUUID();
  await createRunMarker(backupRoot, { runId, startedAt, pid: null, scope: settings.scope });

  const launchedDetached =
    serverEnv.NODE_ENV === "production" &&
    (await execFileAsync("systemd-run", [
      `--unit=homeio-backup-${Date.now()}`,
      "--description=Homeio backup",
      "--no-block",
      "--collect",
      `--property=WorkingDirectory=${process.cwd()}`,
      "--setenv=NODE_ENV=production",
      `--setenv=HOMEIO_BACKUP_RUN_ID=${runId}`,
      `--property=StandardOutput=append:${BACKUP_LOG_PATH}`,
      `--property=StandardError=append:${BACKUP_LOG_PATH}`,
      "/usr/bin/env",
      "node",
      resolveBackupRunnerPath(),
    ])
      .then(() => true)
      .catch(() => false));

  if (!launchedDetached) {
    // No systemd (Docker, development): run in this process.
    void runSystemBackupNow(runId).catch(() => undefined);
  }

  return { accepted: true, startedAt };
}

/**
 * Aborts the restore (through its ERR trap, which brings Homeio back) when a
 * folder it is about to descend into is a symlink: deleting "inside" it would
 * reach files outside the data root.
 */
function refuseSymlink(target: string) {
  return `if [ -L ${shellEscape(target)} ]; then echo ${shellEscape(`Refusing to restore through symbolic link ${target}`)} >&2; false; fi`;
}

/** Guards for the folders between `root` and `relative`, not either end. */
function symlinkAncestorGuards(root: string, relative: string) {
  const segments = relative.split("/");
  return segments.slice(0, -1).map((_, index) => refuseSymlink(path.join(root, ...segments.slice(0, index + 1))));
}

/**
 * Empties `root` except for the kept paths (relative to it). A folder that
 * only holds a kept subfolder is pruned recursively, so files created in it
 * since the backup are removed too and only the kept subtree survives. Every
 * folder it descends into is checked first, before anything is deleted.
 */
export function buildPruneSteps(root: string, keptPaths: string[]): string[] {
  const guards: string[] = [];
  const steps: string[] = [];
  collectPruneSteps(root, keptPaths, guards, steps);
  return [...guards, ...steps];
}

function collectPruneSteps(root: string, keptPaths: string[], guards: string[], steps: string[]) {
  const byFirstSegment = new Map<string, string[]>();
  for (const kept of keptPaths) {
    const [first, ...rest] = kept.split("/");
    const remainders = byFirstSegment.get(first!) ?? [];
    remainders.push(rest.join("/"));
    byFirstSegment.set(first!, remainders);
  }
  const keepNames = [...byFirstSegment.keys()]
    .map((name) => `! -name ${shellEscape(escapeFindNamePattern(name))} `)
    .join("");
  // find does not follow symlinks (-P), and rm -rf on a link removes only the link.
  steps.push(
    `if [ -d ${shellEscape(root)} ]; then find ${shellEscape(root)} -mindepth 1 -maxdepth 1 ${keepNames}-exec rm -rf {} +; else rm -rf ${shellEscape(root)}; mkdir -p ${shellEscape(root)}; fi`,
  );
  for (const [name, remainders] of byFirstSegment) {
    // An empty remainder keeps the whole folder.
    if (remainders.includes("")) continue;
    const child = path.join(root, name);
    guards.push(refuseSymlink(child));
    collectPruneSteps(child, remainders, guards, steps);
  }
}

export function buildRestoreShellCommand(backup: SystemBackupSummary) {
  const dataRoot = resolveManagedRestoreDataRoot();
  const stacksRoot = resolveStoreStacksRoot();
  const restoreRoot = path.join("/var/tmp", `homeio-restore-${backup.id}`);
  const restoredDataRootContents = `${path.join(restoreRoot, "data-root")}/.`;
  const restoredExternalStacksRoot = path.join(restoreRoot, "stacks-root");
  const storeConfigRoot = resolveStoreConfigDirectory();
  const restoredStoreConfigRoot = path.join(restoreRoot, "store-config");
  const dumpFile = path.join(restoreRoot, "db", "database.sql");
  const combinedSqlFile = path.join(restoreRoot, "db", "restore.sql");
  // Kill all existing DB connections before dropping the schema.
  // Needed because Restart=always may have restarted home-server while the
  // restore is still in progress, leaving live pg connections that would
  // cause "DROP SCHEMA … CASCADE" to fail with "other sessions using schema".
  const terminateConnectionsSql =
    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()";

  // `drizzle` holds the migration journal and lives outside `public`, so
  // resetting only `public` left it standing — and the dump's own
  // `CREATE SCHEMA drizzle` then failed, aborting the restore 25 lines in with
  // the database already wiped.
  const resetSchemasSql = [
    "DROP SCHEMA IF EXISTS public CASCADE;",
    "DROP SCHEMA IF EXISTS drizzle CASCADE;",
    "CREATE SCHEMA public;",
    "GRANT ALL ON SCHEMA public TO CURRENT_USER;",
    "GRANT ALL ON SCHEMA public TO public;",
  ].join("\n");

  // Stored backups live under the data root but are deliberately excluded from
  // the archive, so wiping the data root wholesale destroyed every backup —
  // including the one being restored, leaving nothing to retry with.
  const backupRootRelativeToData = path.relative(dataRoot, resolveManagedBackupRoot());
  const backupDirName =
    backupRootRelativeToData &&
    !backupRootRelativeToData.startsWith("..") &&
    !path.isAbsolute(backupRootRelativeToData)
      ? backupRootRelativeToData.split(path.sep)[0]
      : null;
  // Folders a full backup skipped are not in the archive, so a restore must
  // leave them as they are; a folder holding a skipped subfolder is merged
  // rather than replaced. Nothing to spare when the backups live outside the
  // data root and nothing was skipped.
  const keptPaths = [...(backupDirName ? [backupDirName] : []), ...backup.excludedPaths];
  const restoredDataRoot = path.join(restoreRoot, "data-root");
  const dataRootSteps =
    backup.dataRootPaths === null
      ? [
          ...buildPruneSteps(dataRoot, keptPaths),
          `mkdir -p ${shellEscape(dataRoot)}`,
          `cp -a ${shellEscape(restoredDataRootContents)} ${shellEscape(`${dataRoot}/`)}`,
        ]
      : // Partial backups replace only the folders they carry; the rest of
        // the data root (the user's files) is never touched.
        [
          ...backup.dataRootPaths.flatMap((relative) => symlinkAncestorGuards(dataRoot, relative)),
          ...backup.dataRootPaths.map((relative) => {
            const source = path.join(restoredDataRoot, relative);
            const target = path.join(dataRoot, relative);
            return `if [ -e ${shellEscape(source)} ]; then rm -rf ${shellEscape(target)}; mkdir -p ${shellEscape(path.dirname(target))}; cp -a ${shellEscape(source)} ${shellEscape(target)}; fi`;
          }),
        ];

  return [
    `set -Eeuo pipefail`,
    `restart_existing_stacks() { if [ -d ${shellEscape(stacksRoot)} ]; then find ${shellEscape(stacksRoot)} -name docker-compose.yml -print0 | while IFS= read -r -d '' compose; do docker compose -f "$compose" up -d || true; done; fi; }`,
    `restore_failed() { status=$?; echo "[$(date -Is)] Restore failed with exit $status; attempting service recovery"; systemctl unmask home-server.service || true; systemctl start home-server.service || true; restart_existing_stacks; exit $status; }`,
    `trap restore_failed ERR`,
    `sleep 2`,
    `exec >> ${shellEscape(RESTORE_LOG_PATH)} 2>&1`,
    `echo \"[$(date -Is)] Starting Homeio restore for ${backup.id}\"`,
    `rm -rf ${shellEscape(restoreRoot)}`,
    `mkdir -p ${shellEscape(restoreRoot)}`,
    // Stop the service, then immediately mask it at runtime so systemd's
    // Restart=always cannot bring it back up while the restore is in progress.
    // --runtime means the mask lives only until the next reboot, which is fine
    // because the restore ends with `systemctl reboot`.
    `systemctl stop home-server.service || true`,
    `systemctl mask --runtime home-server.service || true`,
    `if [ -d ${shellEscape(stacksRoot)} ]; then find ${shellEscape(stacksRoot)} -name docker-compose.yml -print0 | while IFS= read -r -d '' compose; do docker compose -f \"$compose\" down || true; done; fi`,
    `tar -xzf ${shellEscape(backup.backupPath)} -C ${shellEscape(restoreRoot)}`,
    // Refuse to touch anything until the archive has proven it carries a
    // database dump. `set -e` sends a failure here to the recovery trap with
    // the server still intact.
    `test -s ${shellEscape(dumpFile)}`,
    ...dataRootSteps,
    `if [ -d ${shellEscape(restoredExternalStacksRoot)} ]; then rm -rf ${shellEscape(stacksRoot)}; mkdir -p ${shellEscape(path.dirname(stacksRoot))}; cp -a ${shellEscape(restoredExternalStacksRoot)} ${shellEscape(stacksRoot)}; fi`,
    // Archives predating the store registry carry no store-config member; the
    // guard leaves whatever is on disk alone rather than wiping the sources.
    `if [ -d ${shellEscape(restoredStoreConfigRoot)} ]; then rm -rf ${shellEscape(storeConfigRoot)}; mkdir -p ${shellEscape(path.dirname(storeConfigRoot))}; cp -a ${shellEscape(restoredStoreConfigRoot)} ${shellEscape(storeConfigRoot)}; fi`,
    // Terminate any stale DB connections (e.g. from an auto-restarted server)
    // before wiping the schema to avoid "other sessions using the schema" errors.
    `psql ${shellEscape(serverEnv.DATABASE_URL)} -v ON_ERROR_STOP=1 -c ${shellEscape(terminateConnectionsSql)} || true`,
    // One transaction: if any statement fails the whole thing rolls back and
    // the existing database survives. Previously the wipe was committed before
    // the dump ran, so a failure left nothing behind.
    `{ printf '%s\n' ${shellEscape(resetSchemasSql)}; cat ${shellEscape(dumpFile)}; } > ${shellEscape(combinedSqlFile)}`,
    `psql ${shellEscape(serverEnv.DATABASE_URL)} -v ON_ERROR_STOP=1 --single-transaction -f ${shellEscape(combinedSqlFile)}`,
    `rm -rf ${shellEscape(restoreRoot)}`,
    // `docker compose down` above removed the containers, so nothing is left
    // for a restart policy to bring back at boot: without this the restore
    // succeeds and every app is gone. Recreating them before the reboot both
    // restores them now and re-arms their restart policies for the reboot.
    `restart_existing_stacks`,
    `echo \"[$(date -Is)] Restore complete; rebooting\"`,
    `trap - ERR`,
    `systemctl reboot`,
  ].join("; ");
}

export async function scheduleSystemBackupRestore(backupId: string) {
  const backups = await listSystemBackups();
  const backup = backups.find((entry) => entry.id === backupId);

  if (!backup) {
    throw new Error("Backup not found");
  }

  await stat(backup.backupPath);
  await mkdir(path.dirname(RESTORE_LOG_PATH), { recursive: true });
  await scheduleDetachedShellCommand(buildRestoreShellCommand(backup), "restore");

  return {
    action: "restore" as const,
    accepted: true,
    backupId: backup.id,
  };
}
