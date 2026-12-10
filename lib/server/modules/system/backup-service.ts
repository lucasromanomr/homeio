import "server-only";

import { randomUUID } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { serverEnv } from "@/lib/server/env";
import { resolveStoreConfigDirectory } from "@/lib/server/modules/store/catalog-config";
import { resolveDataRootDirectory, resolveStoreAppDataRoot, resolveStoreStacksRoot } from "@/lib/server/storage/data-root";
import * as systemd from "@/lib/server/platform/systemd";
import * as backup from "@/lib/server/platform/backup";
import { MACHINES_DIR } from "@/lib/server/modules/machines/libvirt";
import { DEFAULT_USER_FOLDERS } from "@/lib/server/modules/files/path-resolver";
import { stageMachines } from "@/lib/server/modules/machines/backup";
import { stageApps, stageHost } from "@/lib/server/modules/system/backup-stages";
import {
  isAvailable as isBinaryAvailable,
  type AllowedBinary,
  type ScriptOnlyBinary,
} from "@/lib/server/platform/process";
import {
  SYSTEM_BACKUP_MAX_EXCLUDED_PATHS,
  SYSTEM_BACKUP_SCOPE_OPTIONS,
  type SystemBackupFoldersResponse,
  type SystemBackupRunAcceptedResponse,
  type SystemBackupRunResult,
  type SystemBackupRunStatus,
  type SystemBackupScope,
  type SystemBackupSettingsInput,
} from "@/lib/shared/contracts/system";
import type {
  SystemBackupDayOfWeek,
  SystemBackupListResponse,
  SystemBackupSettings,
  SystemBackupSummary,
  SystemFeatureAvailability,
  SystemRestoreOutcome,
  SystemRestoreStep,
} from "@/lib/shared/contracts/system";


const BACKUP_CONFIG_PATH = "/etc/homeio/backup-schedule.json";
const SYSTEMD_TIMER_PATH = "/etc/systemd/system/homeio-scheduled-backup.timer";
const SYSTEMD_SERVICE_PATH = "/etc/systemd/system/homeio-scheduled-backup.service";
const BACKUP_LOG_PATH = "/var/log/homeio-backup.log";
const RESTORE_LOG_PATH = "/var/log/homeio-restore.log";
// Outside the data root, which a restore empties, and on disk rather than
// under /run, because the success path ends in a reboot.
const RESTORE_STATUS_PATH = "/var/lib/homeio/restore-status.json";
// Beside the archives: who is running a backup, how the last one ended, and a
// request to stop. Files rather than memory because a run started by the API
// lives in its own systemd unit, and a scheduled one in the timer's.
const RUN_MARKER_FILE = ".backup-run.json";
const LAST_RESULT_FILE = ".backup-last-result.json";
const CANCEL_REQUEST_FILE = ".backup-cancel";
const PARTIAL_SUFFIX = ".partial";
/** A run the API queued whose process has not claimed it yet counts as running this long. */
const QUEUED_RUN_GRACE_MS = 2 * 60_000;
const RUN_CHECK_INTERVAL_MS = 2_000;
const MIN_FREE_BYTES = 1024 ** 3;
const MIN_FREE_RATIO = 0.02;
const FOLDER_SIZE_TIMEOUT_MS = 15_000;
const FOLDER_SIZE_CACHE_MS = 5 * 60_000;

/** A schedule or contents the owner can fix: answered with a 400. */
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

/** pg_dump or tar is not on this host (the Docker image): a fact about the host, not a fault. */
export class BackupUnavailableError extends Error {}

export class BackupCancelledError extends Error {
  constructor() {
    super("The backup was cancelled");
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
 * A data-root-relative folder, in a form that is safe to hand to tar and to
 * the restore script's `rm -rf`: no absolute paths, no "..", nothing that
 * normalizes to something else.
 */
export function normalizeRelativeDataPath(value: string): string | null {
  const trimmed = value.trim().replace(/^\.\/+/, "").replace(/\/+$/, "");
  if (!trimmed || trimmed.length > 512 || /[\0\n\r]/.test(trimmed)) return null;
  if (path.posix.isAbsolute(trimmed)) return null;
  const normalized = path.posix.normalize(trimmed);
  if (normalized !== trimmed || normalized === "." || normalized === ".." || normalized.startsWith("../")) {
    return null;
  }
  return normalized;
}

/** Skipped folders, checked, sorted and without duplicates; throws on the first bad one. */
export function normalizeExcludedPaths(input: unknown): string[] {
  if (!Array.isArray(input)) {
    throw new BackupSettingsValidationError("Skipped folders must be a list");
  }
  if (input.length > SYSTEM_BACKUP_MAX_EXCLUDED_PATHS) {
    throw new BackupSettingsValidationError(`You can skip at most ${SYSTEM_BACKUP_MAX_EXCLUDED_PATHS} folders`);
  }
  const normalized = input.map((entry) => {
    const value = typeof entry === "string" ? normalizeRelativeDataPath(entry) : null;
    if (!value) throw new BackupSettingsValidationError(`"${String(entry)}" is not a folder inside the data root`);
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

  const [hour, minute] = input.time.split(":").map(Number);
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
      // Files from 2.0 have neither; the fork's 1.12.1 betas wrote both under
      // these names, so a choice made there carries over. One bad folder
      // drops that folder, not the whole schedule.
      scope: parsed.scope && SYSTEM_BACKUP_SCOPE_OPTIONS.includes(parsed.scope) ? parsed.scope : DEFAULT_SETTINGS.scope,
      excludedPaths: Array.isArray(parsed.excludedPaths)
        ? [
            ...new Set(
              parsed.excludedPaths
                .map((entry) => (typeof entry === "string" ? normalizeRelativeDataPath(entry) : null))
                .filter((entry): entry is string => entry !== null),
            ),
          ]
            .sort()
            .slice(0, SYSTEM_BACKUP_MAX_EXCLUDED_PATHS)
        : DEFAULT_SETTINGS.excludedPaths,
    };

    validateBackupSettings(settings);
    return settings;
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

/**
 * The user's own files: the Files folders, USB drives and network shares mounted
 * there, shared files and the trash. A system backup leaves them out (QA 2.0 #7):
 * seven full copies of photos and videos on the same disk filled it, and a
 * restore must not delete them either.
 */
function resolveUserFileFolders(dataRoot: string) {
  const filesRoot = resolveConfiguredPath(serverEnv.FILES_ROOT);
  return [...DEFAULT_USER_FOLDERS, "Removable", ".Shared", ".Network", ".Trash"]
    .map((name) => path.join(filesRoot, name))
    .filter((dir) => !isOutsideDataRoot(dir, dataRoot));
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
  await systemd.runDetachedCommand(command, {
    unit: unitName,
    description: "Homeio restore operation",
    // DATABASE_URL comes from the .env, not the command: a transient unit's
    // command line is readable by every user (systemctl show).
    properties: [`EnvironmentFile=-${path.join(process.cwd(), ".env")}`],
  });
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

export function buildScheduledBackupServiceFile() {
  const workdir = process.cwd();
  const runnerPath = path.join(workdir, "dist-server/lib/server/modules/system/backup-runner.js");
  const command = [
    `cd ${shellEscape(workdir)}`,
    `export NODE_ENV=production`,
    `exec /usr/bin/env node ${shellEscape(runnerPath)} >> ${shellEscape(BACKUP_LOG_PATH)} 2>&1`,
  ].join("; ");

  // The install's .env, like homeio.service: without it the runner has no
  // AUTH_SESSION_SECRET and env.ts refuses to start. It also carries
  // DATABASE_URL: never write it into the unit, which every user can read.
  return `[Unit]\nDescription=Homeio scheduled backup\n\n[Service]\nType=oneshot\nEnvironmentFile=-${path.join(workdir, ".env")}\nExecStart=/usr/bin/env bash -lc ${shellEscape(command)}\n`;
}

/** Rewrites the service of an enabled schedule, so units written by older versions get fixes. */
export async function refreshScheduledBackupService() {
  const settings = await getSystemBackupSettings();
  if (!settings.enabled) return;
  await writeFile(SYSTEMD_SERVICE_PATH, buildScheduledBackupServiceFile(), "utf8");
  await systemd.reload();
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
    const stdout = await systemd.isEnabled("homeio-scheduled-backup.timer");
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
  await systemd.disable("homeio-scheduled-backup.timer", { now: true }).catch(
    () => undefined,
  );
  await rm(SYSTEMD_TIMER_PATH, { force: true }).catch(() => undefined);
  await rm(SYSTEMD_SERVICE_PATH, { force: true }).catch(() => undefined);
  await systemd.reload().catch(() => undefined);
}

export async function updateSystemBackupSettings(input: SystemBackupSettingsInput) {
  // Clients that predate backup contents send only the schedule: keep what was
  // chosen rather than widening the backup back to everything.
  const stored = await readStoredBackupSettings();
  const settings: SystemBackupSettings = {
    enabled: input.enabled,
    frequency: input.frequency,
    dayOfWeek: input.dayOfWeek,
    time: input.time,
    retentionCount: input.retentionCount,
    scope: input.scope ?? stored.scope,
    excludedPaths: normalizeExcludedPaths(input.excludedPaths ?? stored.excludedPaths),
  };
  validateBackupSettings(settings);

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
  await systemd.reload();
  await systemd.enable("homeio-scheduled-backup.timer", { now: true });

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
      // Older manifests: a full backup of the whole data root, nothing skipped.
      scope: parsed.scope && SYSTEM_BACKUP_SCOPE_OPTIONS.includes(parsed.scope) ? parsed.scope : "full",
      dataRootPaths: Array.isArray(parsed.dataRootPaths)
        ? parsed.dataRootPaths.filter((entry): entry is string => typeof entry === "string" && normalizeRelativeDataPath(entry) === entry)
        : null,
      excludedPaths: Array.isArray(parsed.excludedPaths)
        ? parsed.excludedPaths.filter((entry): entry is string => typeof entry === "string" && normalizeRelativeDataPath(entry) === entry)
        : [],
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

// What each action runs on the host. The Docker image carries none of pg_dump,
// psql or systemd-run, so both buttons were offered there and failed every
// time with a 500 that said nothing about why.
const RUN_NOW_BINARIES = ["pg_dump", "tar"] as const;
const RESTORE_BINARIES = ["systemd-run", "psql", "tar"] as const;

async function describeAvailability(
  binaries: readonly (AllowedBinary | ScriptOnlyBinary)[],
  action: string,
): Promise<SystemFeatureAvailability> {
  const present = await Promise.all(binaries.map((binary) => isBinaryAvailable(binary)));
  const missing = binaries.filter((_, index) => !present[index]);

  if (missing.length === 0) return { available: true, reason: null };

  const list = missing.join(" and ");
  return {
    available: false,
    reason: `${action} needs ${list}, which ${missing.length === 1 ? "is" : "are"} not installed on this host.`,
  };
}

export async function getSystemBackupAvailability(): Promise<SystemBackupListResponse["availability"]> {
  const [runNow, restore] = await Promise.all([
    describeAvailability(RUN_NOW_BINARIES, "Backing up"),
    describeAvailability(RESTORE_BINARIES, "Restoring"),
  ]);
  return { runNow, restore };
}

type RunMarker = {
  /** Who owns the run: the API reserves it and hands it to the process it starts. */
  runId: string;
  startedAt: string;
  /** Null while the API has queued a run whose process has not started yet. */
  pid: number | null;
  scope: SystemBackupScope;
};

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

async function readRunMarker(backupRoot: string): Promise<RunMarker | null> {
  const marker = await readJsonFile<Partial<RunMarker>>(path.join(backupRoot, RUN_MARKER_FILE));
  if (!marker || typeof marker.startedAt !== "string" || typeof marker.runId !== "string") return null;
  return {
    runId: marker.runId,
    startedAt: marker.startedAt,
    pid: typeof marker.pid === "number" ? marker.pid : null,
    scope: marker.scope && SYSTEM_BACKUP_SCOPE_OPTIONS.includes(marker.scope) ? marker.scope : "full",
  };
}

function isRunMarkerLive(marker: RunMarker) {
  if (marker.pid !== null) return isProcessAlive(marker.pid);
  return Date.now() - Date.parse(marker.startedAt) < QUEUED_RUN_GRACE_MS;
}

/**
 * Creates the marker only if none exists (O_EXCL), so two callers never both
 * own a run. A marker left by a dead run is cleared first.
 */
async function createRunMarker(backupRoot: string, marker: RunMarker) {
  const markerPath = path.join(backupRoot, RUN_MARKER_FILE);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await writeFile(markerPath, `${JSON.stringify(marker)}\n`, { encoding: "utf8", flag: "wx" });
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    const existing = await readRunMarker(backupRoot);
    if (existing && isRunMarkerLive(existing)) throw new BackupAlreadyRunningError();
    await rm(markerPath, { force: true });
  }
  throw new BackupAlreadyRunningError();
}

/** One backup at a time. A run the API reserved is claimed by the process it started (same runId). */
async function acquireRunLock(backupRoot: string, scope: SystemBackupScope, reservedRunId?: string) {
  if (reservedRunId) {
    const existing = await readRunMarker(backupRoot);
    if (existing?.runId === reservedRunId) {
      await writeFile(path.join(backupRoot, RUN_MARKER_FILE), `${JSON.stringify({ ...existing, pid: process.pid })}\n`, "utf8");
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
  if (marker?.runId === runId) await rm(path.join(backupRoot, RUN_MARKER_FILE), { force: true }).catch(() => undefined);
}

async function writeLastResult(backupRoot: string, result: SystemBackupRunResult) {
  await writeFile(path.join(backupRoot, LAST_RESULT_FILE), `${JSON.stringify(result)}\n`, "utf8").catch(() => undefined);
}

/**
 * Leftovers of runs that never finished (killed with the server, a power cut):
 * work folders, half-written archives and archives without a manifest, which
 * the list cannot show and a restore cannot use. Only called holding the lock.
 */
async function removeAbandonedBackupFiles(backupRoot: string) {
  const entries = await readdir(backupRoot).catch(() => [] as string[]);
  const manifests = new Set(entries.filter((entry) => entry.endsWith(".manifest.json")));
  const abandoned = entries.filter(
    (entry) =>
      entry.startsWith(".tmp-") ||
      entry.endsWith(PARTIAL_SUFFIX) ||
      (entry.startsWith("backup-") && entry.endsWith(".tar.gz") && !manifests.has(entry.replace(/\.tar\.gz$/, ".manifest.json"))),
  );
  await Promise.all(abandoned.map((entry) => rm(path.join(backupRoot, entry), { recursive: true, force: true }).catch(() => undefined)));
}

async function readFreeSpace(target: string) {
  try {
    const stats = await statfs(target);
    return { freeBytes: stats.bavail * stats.bsize, totalBytes: stats.blocks * stats.bsize };
  } catch {
    return null;
  }
}

async function isDiskNearlyFull(target: string) {
  const space = await readFreeSpace(target);
  return space !== null && space.freeBytes < Math.max(MIN_FREE_BYTES, space.totalBytes * MIN_FREE_RATIO);
}

function getCancelRequestPath(backupRoot: string) {
  return path.join(backupRoot, CANCEL_REQUEST_FILE);
}

/** A request names the run it cancels, so one left by a killed run never stops the next. */
async function isCancelRequested(backupRoot: string, runId: string) {
  const requested = await readFile(getCancelRequestPath(backupRoot), "utf8").catch(() => null);
  return requested?.trim() === runId;
}

const DISK_FULL_MESSAGE = "Backup stopped: the disk is almost full. Skip large folders or back up less.";

/**
 * Watches a run while it works: a cancel request or a disk about to fill aborts
 * `signal`, which stops pg_dump or tar mid-way. `check()` throws the reason
 * between steps.
 */
function watchRun(backupRoot: string, runId: string) {
  const controller = new AbortController();
  let reason: Error | null = null;
  const stop = (error: Error) => {
    if (reason) return;
    reason = error;
    controller.abort(error);
  };
  const poll = async () => {
    const [cancelled, full] = await Promise.all([isCancelRequested(backupRoot, runId), isDiskNearlyFull(backupRoot)]);
    if (cancelled) stop(new BackupCancelledError());
    else if (full) stop(new Error(DISK_FULL_MESSAGE));
  };
  const timer = setInterval(() => void poll().catch(() => undefined), RUN_CHECK_INTERVAL_MS);
  timer.unref?.();
  return {
    signal: controller.signal,
    /** Throws why the run must stop, if it must; reads the cancel file again so a fresh request counts. */
    async check() {
      await poll().catch(() => undefined);
      if (reason) throw reason;
    },
    /** The reason a step died, when it died because the run was stopped. */
    reason: () => reason,
    dispose: () => clearInterval(timer),
  };
}

export async function getSystemBackupRunStatus(): Promise<SystemBackupRunStatus> {
  const backupRoot = resolveManagedBackupRoot();
  const [marker, storedResult, entries, cancelRequest] = await Promise.all([
    readRunMarker(backupRoot),
    readJsonFile<SystemBackupRunResult>(path.join(backupRoot, LAST_RESULT_FILE)),
    readdir(backupRoot).catch(() => [] as string[]),
    readFile(getCancelRequestPath(backupRoot), "utf8").catch(() => null),
  ]);
  let lastResult = storedResult && typeof storedResult.finishedAt === "string" ? storedResult : null;
  const running = marker !== null && isRunMarkerLive(marker);
  // A marker that outlived its process is a run that was killed (or never
  // started): say so rather than showing the run before it as the last one.
  if (marker && !running && (!lastResult || Date.parse(lastResult.finishedAt) < Date.parse(marker.startedAt))) {
    lastResult = { status: "failed", finishedAt: marker.startedAt, backupId: null, error: "The backup was interrupted before it finished." };
  }
  let bytesWritten: number | null = null;
  if (running) {
    const sizes = await Promise.all(
      entries.filter((entry) => entry.endsWith(PARTIAL_SUFFIX)).map((entry) => stat(path.join(backupRoot, entry)).then((info) => info.size, () => 0)),
    );
    bytesWritten = sizes.length > 0 ? sizes.reduce((sum, size) => sum + size, 0) : null;
  }
  return {
    running,
    runId: running ? marker.runId : null,
    startedAt: running ? marker.startedAt : null,
    scope: running ? marker.scope : null,
    bytesWritten,
    cancelRequested: running && cancelRequest?.trim() === marker.runId,
    lastResult,
  };
}

/** A stored error is shown in the UI: never with the database URL and its password in it. */
export function describeBackupError(error: unknown) {
  const message = error instanceof Error ? error.message : "Backup failed";
  return message
    .split(serverEnv.DATABASE_URL)
    .join("<database>")
    .replace(/\b(postgres(?:ql)?:\/\/)[^\s'"]+/gi, "$1<redacted>");
}

export async function getSystemBackupsSnapshot(): Promise<SystemBackupListResponse> {
  const [settings, backups, availability, run] = await Promise.all([
    getSystemBackupSettings(),
    listSystemBackups(),
    getSystemBackupAvailability(),
    getSystemBackupRunStatus(),
  ]);

  return {
    settings,
    backups,
    backupRoot: resolveManagedBackupRoot(),
    run,
    availability,
  };
}

function relativeInsideDataRoot(target: string, dataRoot: string) {
  if (isOutsideDataRoot(target, dataRoot)) return null;
  const relative = normalizeTarPath(path.relative(dataRoot, target));
  return relative ? normalizeRelativeDataPath(relative) : null;
}

/** Without the storage variables stacks and app data can share a folder; then a settings backup leaves the stacks to their own member. */
function stacksHoldAppData() {
  const stacksRoot = path.resolve(resolveStoreStacksRoot());
  const appDataRoot = path.resolve(resolveStoreAppDataRoot());
  return stacksRoot === appDataRoot || stacksRoot.startsWith(`${appDataRoot}${path.sep}`) || appDataRoot.startsWith(`${stacksRoot}${path.sep}`);
}

/**
 * The data-root folders a scope carries, relative to it; null for the whole
 * data root. Stacks and the store registry ride along here when they live
 * under the data root, and as members of their own otherwise.
 */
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
  return [...new Set(paths)].sort().filter((entry, _index, all) => !all.some((other) => other !== entry && entry.startsWith(`${other}/`)));
}

/** Whether `dir` is one of the skipped data-root folders, or inside one. */
function isSkipped(dir: string, dataRoot: string, excludedPaths: string[]) {
  const relative = relativeInsideDataRoot(dir, dataRoot);
  return relative !== null && excludedPaths.some((excluded) => relative === excluded || relative.startsWith(`${excluded}/`));
}

let folderSizeCache: { at: number; value: SystemBackupFoldersResponse } | null = null;

/** Top-level folders of the data root a full backup carries, with their sizes, to choose which to skip. */
export async function listSystemBackupFolders(): Promise<SystemBackupFoldersResponse> {
  if (folderSizeCache && Date.now() - folderSizeCache.at < FOLDER_SIZE_CACHE_MS) return folderSizeCache.value;

  const dataRoot = resolveManagedRestoreDataRoot();
  const backupsFolder = relativeInsideDataRoot(resolveManagedBackupRoot(), dataRoot)?.split("/")[0];
  // Your own files are never in a backup; they need no switch.
  const userFolders = new Set(resolveUserFileFolders(dataRoot).map((dir) => relativeInsideDataRoot(dir, dataRoot)));
  const appFolders = new Set(
    [resolveStoreStacksRoot(), resolveStoreConfigDirectory(), resolveStoreAppDataRoot()]
      .map((candidate) => relativeInsideDataRoot(candidate, dataRoot)?.split("/")[0])
      .filter(Boolean),
  );
  const entries = await readdir(dataRoot, { withFileTypes: true }).catch(() => []);
  const names = entries
    .filter((entry) => entry.isDirectory() && entry.name !== backupsFolder && !userFolders.has(entry.name) && normalizeRelativeDataPath(entry.name))
    .map((entry) => entry.name)
    // Hidden folders after the others.
    .sort((left, right) => Number(left.startsWith(".")) - Number(right.startsWith(".")) || left.localeCompare(right));
  const sizes = await Promise.all(names.map((name) => backup.measureFolder(path.join(dataRoot, name), FOLDER_SIZE_TIMEOUT_MS)));

  const value: SystemBackupFoldersResponse = {
    dataRoot,
    folders: names.map((name, index) => ({ path: name, sizeBytes: sizes[index] ?? null, usedByApps: appFolders.has(name) })),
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

async function createBackupArchive(settings: SystemBackupSettings, backupRoot: string, watch: ReturnType<typeof watchRun>) {
  const dataRoot = resolveManagedRestoreDataRoot();
  const stacksRoot = resolveStoreStacksRoot();
  const backupId = createBackupId();
  const archivePath = getBackupArchivePath(backupRoot, backupId);
  // Written under another name and renamed when whole, so a run that is
  // stopped or killed never leaves something that looks like a backup.
  const partialPath = `${archivePath}${PARTIAL_SUFFIX}`;
  const manifestPath = getBackupManifestPath(backupRoot, backupId);
  const scope = settings.scope;
  const dataRootPaths = await resolveScopeDataRootPaths(scope, dataRoot);
  const excludedPaths = scope === "full" ? settings.excludedPaths : [];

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
    "--exclude",
    normalizeTarPath(backupRootRelative),
    "-C",
    workRoot,
    "--transform",
    "s,^database.sql,db/database.sql,",
    "database.sql",
    "-C",
    dataRootParent,
    "--transform",
    `s,^${escapeTarTransformPattern(dataRootBase)},data-root,`,
    ...(dataRootPaths === null ? [dataRootBase] : dataRootPaths.map((relative) => `${dataRootBase}/${relative}`)),
  ];
  const stacksRootOutsideDataRoot = isOutsideDataRoot(stacksRoot, dataRoot);
  const stacksRootExists = await directoryExists(stacksRoot);
  const stacksRootArchived = stacksRootOutsideDataRoot && stacksRootExists && !(scope === "settings" && stacksHoldAppData());
  // The store registry (added catalog sources and their checkouts) lives
  // beside the stacks, not under the data root, so a restore used to bring
  // the files and the database back while silently dropping every app store
  // the user had added.
  const storeConfigRoot = resolveStoreConfigDirectory();
  const storeConfigOutsideDataRoot = isOutsideDataRoot(storeConfigRoot, dataRoot);
  const storeConfigExists = await directoryExists(storeConfigRoot);
  const storeConfigArchived = storeConfigOutsideDataRoot && storeConfigExists;

  try {
    await backup.dumpDatabase(serverEnv.DATABASE_URL, dumpPath, watch.signal).catch((error: unknown) => {
      throw watch.reason() ?? error;
    });
    await watch.check();

    if (stacksRootArchived) {
      await cp(stacksRoot, path.join(workRoot, "stacks-root"), { recursive: true });
      tarArgs.push("-C", workRoot, "stacks-root");
    }

    if (storeConfigArchived) {
      await cp(storeConfigRoot, path.join(workRoot, "store-config"), { recursive: true });
      tarArgs.push("-C", workRoot, "store-config");
    }
    await watch.check();

    // Apps stopped one at a time, machines copied live, the server's name and
    // clock: staged first, then left out of the data-root member so each is in
    // the archive once, in its consistent form. A settings backup has no app
    // data and no machines; an apps backup no machines; a skipped folder skips
    // the apps and machines in it too.
    const skip = (dir: string) => isSkipped(dir, dataRoot, excludedPaths);
    const appDirs = scope === "settings" ? [] : await stageApps(path.join(workRoot, "apps"), { skip, check: watch.check, signal: watch.signal }).catch((error: unknown) => {
            throw watch.reason() ?? error;
          });
    const machineIds = scope === "full" && !skip(MACHINES_DIR) ? await stageMachines(path.join(workRoot, "machines")) : [];
    await stageHost(path.join(workRoot, "host"));
    await watch.check();
    const skipped = [
      ...appDirs,
      ...machineIds.map((id) => path.join(MACHINES_DIR, id)),
      path.join(MACHINES_DIR, ".downloads"),
      // An apps backup carries AppData, but never the machines kept in it.
      ...(scope === "apps" ? [MACHINES_DIR] : []),
      ...resolveUserFileFolders(dataRoot),
      ...excludedPaths.map((relative) => path.join(dataRoot, relative)),
    ]
      .filter((dir) => !isOutsideDataRoot(dir, dataRoot))
      .map((dir) => normalizeTarPath(path.relative(dataRootParent, dir)));
    tarArgs.splice(2, 0, ...skipped.flatMap((dir) => ["--exclude", dir]));
    for (const member of ["apps", "machines", "host"]) {
      if (await directoryExists(path.join(workRoot, member))) tarArgs.push("-C", workRoot, member);
    }

    await backup.createArchive(tarArgs, { archivePath, signal: watch.signal }).catch((error: unknown) => {
      throw watch.reason() ?? error;
    });
    // Last chance to stop: after this the archive is a backup.
    await watch.check();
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
      scope,
      dataRootPaths,
      excludedPaths,
    };

    await writeFile(manifestPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
    return summary;
  } catch (error) {
    // A failed or cancelled run leaves nothing behind: no partial archive, no
    // archive without a manifest (gigabytes nobody sees or prunes).
    await rm(partialPath, { force: true }).catch(() => undefined);
    await rm(archivePath, { force: true }).catch(() => undefined);
    throw error;
  } finally {
    await rm(workRoot, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * Makes a backup now and waits for it. Callers that can't wait use
 * startSystemBackup. One at a time: a second caller gets
 * BackupAlreadyRunningError. `reservedRunId` is the run the API reserved for
 * the process it started.
 */
export async function runSystemBackupNow(reservedRunId?: string): Promise<SystemBackupSummary> {
  const settings = await getSystemBackupSettings();
  validateBackupSettings(settings);

  const backupRoot = resolveManagedBackupRoot();
  await mkdir(backupRoot, { recursive: true });
  const runId = await acquireRunLock(backupRoot, settings.scope, reservedRunId);
  const watch = watchRun(backupRoot, runId);

  try {
    // Cancelled while still queued.
    await watch.check();
    await removeAbandonedBackupFiles(backupRoot);
    const summary = await createBackupArchive(settings, backupRoot, watch);
    watch.dispose();
    await pruneStoredBackups(settings.retentionCount);
    await writeLastResult(backupRoot, { status: "completed", finishedAt: new Date().toISOString(), backupId: summary.id, error: null });
    // Off-site copy, if set up: of the finished archive, so whatever the
    // backup skipped is not in the copy either. Awaited so a scheduled run's
    // process stays until it is done; it never throws (a failure is an alert).
    const { copyAfterBackup } = await import("@/lib/server/modules/system/offsite-backup");
    await copyAfterBackup(summary.backupPath);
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
    watch.dispose();
    await rm(getCancelRequestPath(backupRoot), { force: true }).catch(() => undefined);
    await releaseRunLock(backupRoot, runId);
  }
}

/** Asks the running backup to stop; it removes what it wrote and reports "cancelled". */
export async function cancelSystemBackup(runId?: string) {
  const backupRoot = resolveManagedBackupRoot();
  const marker = await readRunMarker(backupRoot);
  if (!marker || !isRunMarkerLive(marker) || (runId && marker.runId !== runId)) throw new BackupNotRunningError();
  await writeFile(getCancelRequestPath(backupRoot), `${marker.runId}\n`, "utf8");
}

function resolveBackupRunnerPath() {
  return path.join(process.cwd(), "dist-server/lib/server/modules/system/backup-runner.js");
}

/**
 * Starts a backup without waiting for it. Where systemd is, it runs in a unit
 * of its own, so it outlives a restart of Homeio (an update, a crash); in the
 * Docker image and in development, in this process.
 */
export async function startSystemBackup(): Promise<SystemBackupRunAcceptedResponse> {
  const settings = await getSystemBackupSettings();
  validateBackupSettings(settings);

  // Checked here, not in the background run, so the owner hears why at once.
  const { runNow } = await getSystemBackupAvailability();
  if (!runNow.available) throw new BackupUnavailableError(runNow.reason ?? "Backups can't run on this host.");

  const backupRoot = resolveManagedBackupRoot();
  await mkdir(backupRoot, { recursive: true });
  const startedAt = new Date().toISOString();
  const runId = randomUUID();
  await createRunMarker(backupRoot, { runId, startedAt, pid: null, scope: settings.scope });

  const detached =
    serverEnv.NODE_ENV === "production" &&
    (await systemd
      .runDetachedCommand(
        [`cd ${shellEscape(process.cwd())}`, `exec /usr/bin/env node ${shellEscape(resolveBackupRunnerPath())} >> ${shellEscape(BACKUP_LOG_PATH)} 2>&1`].join("; "),
        {
          unit: `homeio-backup-${Date.now()}`,
          description: "Homeio backup",
          env: { NODE_ENV: "production", HOMEIO_BACKUP_RUN_ID: runId },
          // Like the scheduled unit: the install's .env, never DATABASE_URL on a command line.
          properties: [`EnvironmentFile=-${path.join(process.cwd(), ".env")}`, `WorkingDirectory=${process.cwd()}`],
        },
      )
      .then(() => true)
      .catch(() => false));

  if (!detached) {
    void runSystemBackupNow(runId).catch(() => undefined);
  }

  return { accepted: true, runId, startedAt };
}

function escapeFindNamePattern(value: string) {
  return value.replace(/[*?[\]\\]/g, "\\$&");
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
 * since the backup go too and only the kept subtree survives. Every folder it
 * descends into is checked first, before anything is deleted.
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
    const [first = "", ...rest] = kept.split("/");
    if (!first) continue;
    byFirstSegment.set(first, [...(byFirstSegment.get(first) ?? []), rest.join("/")]);
  }
  const keepNames = [...byFirstSegment.keys()].map((name) => `! -name ${shellEscape(escapeFindNamePattern(name))} `).join("");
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

export function buildRestoreShellCommand(
  backup: SystemBackupSummary,
  restoreId: string = randomUUID(),
) {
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
  // Nothing to spare when the backups live outside the data root. The user's
  // files are not in a system backup, so wiping them here would lose them.
  const kept = new Set([
    ...(backupDirName ? [backupDirName] : []),
    ...resolveUserFileFolders(dataRoot).map((dir) => path.relative(dataRoot, dir).split(path.sep)[0]),
  ]);
  // Folders the backup skipped are not in the archive, so the restore leaves
  // them as they are; a folder holding a skipped subfolder is pruned around it.
  // A summary from before scopes (or built by hand) may lack these: a full backup that skipped nothing.
  const excludedPaths: string[] = backup.excludedPaths ?? [];
  const dataRootPaths: string[] | null = backup.dataRootPaths ?? null;
  const keptPaths = [...[...kept].filter((entry): entry is string => Boolean(entry)), ...excludedPaths];
  const restoredDataRoot = path.join(restoreRoot, "data-root");
  const machinesRelative = relativeInsideDataRoot(MACHINES_DIR, dataRoot);
  const dataRootSteps =
    dataRootPaths === null
      ? [
          ...buildPruneSteps(dataRoot, keptPaths),
          `mkdir -p ${shellEscape(dataRoot)}`,
          `cp -a ${shellEscape(restoredDataRootContents)} ${shellEscape(`${dataRoot}/`)}`,
        ]
      : // A backup of the apps or the settings replaces only the folders it
        // carries; the rest of the data root is never touched. Machines live
        // inside the apps' data but are never in such a backup: kept.
        [
          ...dataRootPaths.flatMap((relative) => symlinkAncestorGuards(dataRoot, relative)),
          ...dataRootPaths.map((relative) => {
            const source = path.join(restoredDataRoot, relative);
            const target = path.join(dataRoot, relative);
            const keepInside = [...keptPaths, ...(machinesRelative ? [machinesRelative] : [])]
              .filter((entry) => entry.startsWith(`${relative}/`))
              .map((entry) => entry.slice(relative.length + 1));
            return `if [ -e ${shellEscape(source)} ]; then ${[
              refuseSymlink(target),
              ...buildPruneSteps(target, keepInside),
              `cp -a ${shellEscape(`${source}/.`)} ${shellEscape(`${target}/`)}`,
            ].join("; ")}; fi`;
          }),
        ];

  // Homeio runs every stack as `-p <stack_name>`, and that name is not always
  // the one compose derives from the file: an app whose file says
  // `name: uptimekuma` runs as project `uptime-kuma`. Deriving it from the file
  // made `down` find nothing and `up` collide with the container still
  // running, so the restore replaced an app's data underneath it. The names
  // are read from the database each time rather than once, because after the
  // load it is the restored database that says which stacks exist. A stack
  // with no row, or a database that cannot answer, falls back to the file.
  const stackProjectsSql = "SELECT compose_path, stack_name FROM app_stacks";
  const rehearsalSqlFile = path.join(restoreRoot, "db", "rehearsal.sql");

  // The browser cannot tell a restore that failed from one that worked: both
  // end with the server answering again, and the screen used to clear itself
  // in silence either way. Only this script knows, so it writes down how it
  // ended, and which step it was in, where the server can read it back after
  // the reboot. The part that comes from outside (the backup id, from a
  // manifest) is encoded here; the shell only fills in values it owns.
  const statusFields = JSON.stringify({ restoreId, backupId: backup.id }).slice(0, -1);
  const statusTmp = `${RESTORE_STATUS_PATH}.tmp`;

  return [
    `set -Eeuo pipefail`,
    `step=starting`,
    `write_restore_status() { mkdir -p ${shellEscape(path.dirname(RESTORE_STATUS_PATH))} && printf '%s,"status":"%s","step":"%s","exitCode":%s,"at":"%s"}\\n' ${shellEscape(statusFields)} "$1" "$step" "$2" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > ${shellEscape(statusTmp)} && mv ${shellEscape(statusTmp)} ${shellEscape(RESTORE_STATUS_PATH)}; }`,
    `compose_stacks() { if [ -d ${shellEscape(stacksRoot)} ]; then known=$(psql \"$DATABASE_URL\" -At -F '|' -c ${shellEscape(stackProjectsSql)} 2>/dev/null || true); find ${shellEscape(stacksRoot)} -name docker-compose.yml -print0 | while IFS= read -r -d '' compose; do project=$(printf '%s\\n' "$known" | awk -F'|' -v f="$compose" '$1 == f { print $2; exit }'); if [ -n "$project" ]; then docker compose -p "$project" -f "$compose" "$@" || true; else docker compose -f "$compose" "$@" || true; fi; done; fi; }`,
    `restart_existing_stacks() { compose_stacks up -d; }`,
    `restore_failed() { status=$?; trap - ERR; write_restore_status failed "$status" || true; echo "[$(date -Is)] Restore failed with exit $status during $step; attempting service recovery"; systemctl unmask home-server.service || true; systemctl start home-server.service || true; restart_existing_stacks; exit $status; }`,
    `trap restore_failed ERR`,
    `sleep 2`,
    `exec >> ${shellEscape(RESTORE_LOG_PATH)} 2>&1`,
    `echo \"[$(date -Is)] Starting Homeio restore for ${backup.id}\"`,
    `write_restore_status running null`,
    `rm -rf ${shellEscape(restoreRoot)}`,
    `mkdir -p ${shellEscape(restoreRoot)}`,
    `step=stopping`,
    // Stop the service, then immediately mask it at runtime so systemd's
    // Restart=always cannot bring it back up while the restore is in progress.
    // --runtime means the mask lives only until the next reboot, which is fine
    // because the restore ends with `systemctl reboot`.
    `systemctl stop home-server.service || true`,
    `systemctl mask --runtime home-server.service || true`,
    `compose_stacks down`,
    `step=extracting`,
    `tar -xzf ${shellEscape(backup.backupPath)} -C ${shellEscape(restoreRoot)}`,
    `step=checking-dump`,
    // Refuse to touch anything until the archive has proven it carries a
    // database dump. `set -e` sends a failure here to the recovery trap with
    // the server still intact.
    `test -s ${shellEscape(dumpFile)}`,
    `step=rehearsing`,
    `{ printf '%s\n' ${shellEscape(resetSchemasSql)}; cat ${shellEscape(dumpFile)}; } > ${shellEscape(combinedSqlFile)}`,
    `psql \"$DATABASE_URL\" -v ON_ERROR_STOP=1 -c ${shellEscape(terminateConnectionsSql)} || true`,
    // A dump that is present is not a dump that loads. The load below rolls
    // itself back on failure, but by then the data root, the stacks and the
    // store registry have already been replaced, so a broken dump left the
    // files of the archive under the database of today. Play the whole load
    // once and throw it away before anything on disk is touched.
    `{ printf '%s\n' 'BEGIN;'; cat ${shellEscape(combinedSqlFile)}; printf '\n%s\n' 'ROLLBACK;'; } > ${shellEscape(rehearsalSqlFile)}`,
    `psql \"$DATABASE_URL\" -v ON_ERROR_STOP=1 -f ${shellEscape(rehearsalSqlFile)}`,
    `step=replacing-files`,
    ...dataRootSteps,
    `if [ -d ${shellEscape(restoredExternalStacksRoot)} ]; then rm -rf ${shellEscape(stacksRoot)}; mkdir -p ${shellEscape(path.dirname(stacksRoot))}; cp -a ${shellEscape(restoredExternalStacksRoot)} ${shellEscape(stacksRoot)}; fi`,
    // Archives predating the store registry carry no store-config member; the
    // guard leaves whatever is on disk alone rather than wiping the sources.
    `if [ -d ${shellEscape(restoredStoreConfigRoot)} ]; then rm -rf ${shellEscape(storeConfigRoot)}; mkdir -p ${shellEscape(path.dirname(storeConfigRoot))}; cp -a ${shellEscape(restoredStoreConfigRoot)} ${shellEscape(storeConfigRoot)}; fi`,
    // Apps archived while stopped, machines copied live: back into their folders.
    // A machine is defined again by Homeio at its next start (adoptRestoredMachines),
    // on this server's network card.
    "for t in " + shellEscape(path.join(restoreRoot, "apps")) + "/*.tar; do [ -e \"$t\" ] || continue; d=$(cat \"$(dirname \"$t\")/$(basename \"$t\" .tar).path\"); rm -rf \"$d\"; mkdir -p \"$(dirname \"$d\")\"; tar -xf \"$t\" -C \"$(dirname \"$d\")\"; done",
    "if [ -d " + shellEscape(path.join(restoreRoot, "machines")) + " ]; then mkdir -p " + shellEscape(MACHINES_DIR) + "; for m in " + shellEscape(path.join(restoreRoot, "machines")) + "/*/; do id=$(basename \"$m\"); rm -rf " + shellEscape(MACHINES_DIR) + "/\"$id\"; cp -a \"$m\" " + shellEscape(MACHINES_DIR) + "/\"$id\"; done; fi",
    // The server's name and clock; a name the network already uses elsewhere is the owner's call, as on the old server.
    "if [ -s " + shellEscape(path.join(restoreRoot, "host", "hostname")) + " ]; then hostnamectl set-hostname \"$(cat " + shellEscape(path.join(restoreRoot, "host", "hostname")) + ")\" || true; fi",
    "if [ -s " + shellEscape(path.join(restoreRoot, "host", "timezone")) + " ]; then timedatectl set-timezone \"$(cat " + shellEscape(path.join(restoreRoot, "host", "timezone")) + ")\" || true; fi",
    `step=loading-database`,
    // Terminate any stale DB connections (e.g. from an auto-restarted server)
    // before wiping the schema to avoid "other sessions using the schema" errors.
    `psql \"$DATABASE_URL\" -v ON_ERROR_STOP=1 -c ${shellEscape(terminateConnectionsSql)} || true`,
    // One transaction: if any statement fails the whole thing rolls back and
    // the existing database survives. Previously the wipe was committed before
    // the dump ran, so a failure left nothing behind.
    `psql \"$DATABASE_URL\" -v ON_ERROR_STOP=1 --single-transaction -f ${shellEscape(combinedSqlFile)}`,
    `rm -rf ${shellEscape(restoreRoot)}`,
    // `docker compose down` above removed the containers, so nothing is left
    // for a restart policy to bring back at boot: without this the restore
    // succeeds and every app is gone. Recreating them before the reboot both
    // restores them now and re-arms their restart policies for the reboot.
    `step=restarting-apps`,
    `restart_existing_stacks`,
    `write_restore_status completed 0`,
    `echo \"[$(date -Is)] Restore complete; rebooting\"`,
    `trap - ERR`,
    `systemctl reboot`,
  ].join("; ");
}

const RESTORE_STEPS: readonly SystemRestoreStep[] = [
  "starting",
  "stopping",
  "extracting",
  "checking-dump",
  "rehearsing",
  "replacing-files",
  "loading-database",
  "restarting-apps",
];

// Up to and including the rehearsal, nothing on disk or in the database has
// been touched: the apps were stopped and the recovery trap starts them again.
const STEP_BEFORE_ANY_CHANGE: Partial<Record<SystemRestoreStep, string>> = {
  starting: "while starting",
  stopping: "while stopping Homeio and the apps",
  extracting: "while reading the archive",
  "checking-dump": "because the archive has no database dump",
  rehearsing: "because the database dump in the archive does not load",
};

function describeRestoreOutcome(
  outcome: Omit<SystemRestoreOutcome, "message">,
): string {
  const from = `from ${outcome.backupId}`;
  const log = `The details are in ${RESTORE_LOG_PATH}.`;

  if (outcome.status === "completed") {
    return `Restored ${from}.`;
  }

  if (outcome.status === "running") {
    // The server only answers once the script has stopped it and started it
    // again, so a restore still marked running did not get to say how it ended.
    return `The restore ${from} did not finish: Homeio came back while it was still marked as running, at the step "${outcome.step}". ${log}`;
  }

  const beforeAnyChange = STEP_BEFORE_ANY_CHANGE[outcome.step];
  if (beforeAnyChange) {
    return `The restore ${from} failed ${beforeAnyChange}. Nothing was changed: your files and your database are as they were. ${log}`;
  }

  if (outcome.step === "replacing-files") {
    return `The restore ${from} failed while replacing your files. Some of them may already be from the backup; the database was not changed. ${log}`;
  }

  if (outcome.step === "loading-database") {
    return `The restore ${from} failed while loading the database, after your files had been replaced. Your files are from the backup and your database is not. ${log}`;
  }

  return `The restore ${from} failed while restarting the apps, after your files and your database had been restored. ${log}`;
}

export async function readSystemRestoreOutcome(): Promise<SystemRestoreOutcome | null> {
  let raw: string;
  try {
    raw = await readFile(RESTORE_STATUS_PATH, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }

  return parseSystemRestoreOutcome(raw);
}

/** Reads what the restore script wrote; anything else reads as no record. */
export function parseSystemRestoreOutcome(raw: string): SystemRestoreOutcome | null {
  try {
    const parsed = JSON.parse(raw) as Partial<SystemRestoreOutcome>;
    if (
      typeof parsed.restoreId !== "string" ||
      typeof parsed.backupId !== "string" ||
      (parsed.status !== "running" && parsed.status !== "failed" && parsed.status !== "completed") ||
      !RESTORE_STEPS.includes(parsed.step as SystemRestoreStep) ||
      typeof parsed.at !== "string"
    ) {
      return null;
    }

    const outcome = {
      restoreId: parsed.restoreId,
      backupId: parsed.backupId,
      status: parsed.status,
      step: parsed.step as SystemRestoreStep,
      exitCode: typeof parsed.exitCode === "number" ? parsed.exitCode : null,
      at: parsed.at,
    };

    return { ...outcome, message: describeRestoreOutcome(outcome) };
  } catch {
    return null;
  }
}

/**
 * Backups kept in some other folder, like a USB disk's Backups/homeio. The
 * archive is looked for next to its manifest, never where the manifest says:
 * a disk carried from another server names paths on that server.
 */
export async function listBackupsInDirectory(directory: string): Promise<SystemBackupSummary[]> {
  let entries: string[];
  try {
    entries = await readdir(directory);
  } catch {
    return [];
  }
  const manifests = await Promise.all(
    entries
      .filter((entry) => entry.endsWith(".manifest.json"))
      .map((entry) => parseBackupManifest(path.join(directory, entry))),
  );
  return manifests
    .filter((entry): entry is SystemBackupSummary => entry !== null && /^backup-[0-9A-Za-z-]+$/.test(entry.id))
    .map((entry) => ({ ...entry, backupPath: getBackupArchivePath(directory, entry.id) }))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

export async function scheduleSystemBackupRestore(backupId: string) {
  const backups = await listSystemBackups();
  const backup = backups.find((entry) => entry.id === backupId);

  if (!backup) {
    throw new Error("Backup not found");
  }

  return scheduleRestoreOf(backup);
}

/** Starts the restore script for a backup already found and checked by the caller. */
export async function scheduleRestoreOf(backup: SystemBackupSummary) {
  await stat(backup.backupPath);
  await mkdir(path.dirname(RESTORE_LOG_PATH), { recursive: true });
  const restoreId = randomUUID();
  await scheduleDetachedShellCommand(buildRestoreShellCommand(backup, restoreId), "restore");

  return {
    action: "restore" as const,
    accepted: true as const,
    backupId: backup.id,
    restoreId,
  };
}
