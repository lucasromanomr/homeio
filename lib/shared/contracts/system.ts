export type CpuLoad = {
  oneMinute: number;
  fiveMinute: number;
  fifteenMinute: number;
  normalizedPercent: number;
};

export type MemoryUsage = {
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
  usedPercent: number;
};

export type TemperatureMetrics = {
  mainCelsius: number | null;
  maxCelsius: number | null;
  coresCelsius: number[];
};

export type BatteryMetrics = {
  hasBattery: boolean;
  isCharging: boolean;
  percent: number | null;
  timeRemainingMinutes: number | null;
  acConnected: boolean | null;
  manufacturer: string | null;
  cycleCount: number | null;
  designedCapacityWh: number | null;
  maxCapacityWh: number | null;
  designToMaxCapacityPercent: number | null;
};

export type StorageMetrics = {
  mountPath: string;
  totalBytes: number;
  availableBytes: number;
  usedBytes: number;
  usedPercent: number;
  volumes?: StorageVolumeMetrics[];
  raid?: RaidMetrics | null;
  smart?: SmartHealthMetrics | null;
};

export type StorageVolumeMetrics = {
  id: string;
  label: string;
  mountPath: string;
  device: string;
  filesystem: string | null;
  mediaType: string | null;
  totalBytes: number;
  usedBytes: number;
  usedPercent: number;
};

export type RaidMetrics = {
  name: string;
  type: string;
  totalBytes: number | null;
  redundancy: string | null;
  status: "healthy" | "degraded" | "unknown";
};

export type SmartDiskInfo = {
  device: string;
  name: string | null;
  vendor: string | null;
  type: string | null;
  sizeBytes: number | null;
  status: "healthy" | "degraded" | "unknown";
  smartStatus: string;
  temperatureCelsius: number | null;
  powerOnHours: number | null;
  /**
   * Error counters from smartctl, null when the disk does not report one (or
   * smartctl is missing). ATA: reallocated, pending and offline-uncorrectable
   * sectors. NVMe: media errors.
   */
  reallocatedSectors?: number | null;
  pendingSectors?: number | null;
  uncorrectableSectors?: number | null;
  mediaErrors?: number | null;
};

export type SmartHealthMetrics = {
  status: "healthy" | "degraded" | "unknown";
  healthyDisks: number;
  failingDisks: number;
  checkedAt: string;
  message: string;
  disks: SmartDiskInfo[];
};

export type WifiAccessPoint = {
  ssid: string;
  channel: number | null;
  qualityPercent: number | null;
  security: string | null;
};

export type WifiMetrics = {
  connected: boolean;
  iface: string | null;
  ssid: string | null;
  bssid: string | null;
  signalPercent: number | null;
  txRateMbps: number | null;
  downloadMbps: number | null;
  uploadMbps: number | null;
  ipv4: string | null;
  ipv6: string | null;
  availableNetworks: WifiAccessPoint[];
};

export const SYSTEM_TIMEZONE_OPTIONS = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Europe/Kyiv",
  "Europe/Madrid",
  "Europe/Rome",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Shanghai",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
] as const;

export const SYSTEM_BACKUP_DAY_OPTIONS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

export const SYSTEM_BACKUP_FREQUENCY_OPTIONS = ["daily", "weekly"] as const;
export const SYSTEM_SECURITY_POLICY_OPTIONS = ["allow", "deny", "reject"] as const;

export const SYSTEM_SECURITY_MAX_RETRIES_MIN = 1;
export const SYSTEM_SECURITY_MAX_RETRIES_MAX = 20;
export const SYSTEM_SECURITY_BAN_DURATION_MIN = 60;
export const SYSTEM_SECURITY_BAN_DURATION_MAX = 2_592_000;

export type SystemBackupFrequency = (typeof SYSTEM_BACKUP_FREQUENCY_OPTIONS)[number];
export type SystemBackupDayOfWeek = (typeof SYSTEM_BACKUP_DAY_OPTIONS)[number];
export type SystemSecurityPolicy = (typeof SYSTEM_SECURITY_POLICY_OPTIONS)[number];

export type SystemPreferences = {
  hostname: string;
  timezone: string;
};

export type SystemUpdateChannel = "stable" | "beta";

export type SystemUpdateChannelSettings = {
  channel: SystemUpdateChannel;
  disabledReason: string | null;
  /**
   * The installed version is a pre-release. Leaving Beta then keeps it until a
   * newer stable release comes out; Homeio never installs an older version.
   */
  betaBuild: boolean;
};

export type SystemUpdateStatus = {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  checkedAt: string | null;
  /** False in the Docker image, where updating means pulling a new image. */
  canSelfUpdate: boolean;
};

export type SystemUpdateApplyAcceptedResponse = {
  action: "update";
  accepted: true;
};

export type SystemUpdateLog = {
  /** Lines written since `offset`, oldest first. */
  lines: string[];
  /**
   * Byte position to ask from next time. The caller holds it, not the server:
   * the update restarts Homeio, so anything the server remembered about this
   * read would be gone by the time the caller comes back for more.
   */
  nextOffset: number;
  /** Whether a homeio-self-update unit is still activating or active. */
  running: boolean;
  /**
   * False when there is no log to read — in a container, where the in-app
   * updater is disabled outright, or before the first update has ever run.
   */
  available: boolean;
  /** Why there is nothing to show, when `available` is false. */
  unavailableReason: string | null;
};

export type SystemSecuritySettings = {
  firewallEnabled: boolean;
  firewallIncomingPolicy: SystemSecurityPolicy;
  firewallOutgoingPolicy: SystemSecurityPolicy;
  fail2banEnabled: boolean;
  fail2banMaxRetries: number;
  fail2banBanDurationSeconds: number;
};

/**
 * What a backup carries. Every scope has the database, the app stacks, the
 * store registry and the server's name and clock; they differ in how much of
 * the data root rides along:
 * - full: everything a system backup takes (apps' data, machines, the rest of
 *   the data root), minus `excludedPaths`
 * - apps: the apps and their data, nothing else from the data root
 * - settings: no app data and no machines, so it stays small
 * Your own files (Documents, Media…) are never in a backup, whatever the scope.
 */
export const SYSTEM_BACKUP_SCOPE_OPTIONS = ["full", "apps", "settings"] as const;
export type SystemBackupScope = (typeof SYSTEM_BACKUP_SCOPE_OPTIONS)[number];

export const SYSTEM_BACKUP_MAX_EXCLUDED_PATHS = 50;

export type SystemBackupSettings = {
  enabled: boolean;
  frequency: SystemBackupFrequency;
  dayOfWeek: SystemBackupDayOfWeek;
  time: string;
  retentionCount: number;
  /** Missing in files saved before 2.1: full. */
  scope: SystemBackupScope;
  /** Folders a full backup leaves out, relative to the data root (e.g. "Downloads" or "AppData/jellyfin/cache"). */
  excludedPaths: string[];
};

/** PUT /api/v1/system/backups/settings: clients that predate contents send only the schedule, which keeps the stored contents. */
export type SystemBackupSettingsInput = Omit<SystemBackupSettings, "scope" | "excludedPaths"> &
  Partial<Pick<SystemBackupSettings, "scope" | "excludedPaths">>;

export type SystemBackupSummary = {
  id: string;
  createdAt: string;
  sizeBytes: number;
  appVersion: string;
  hostname: string;
  backupPath: string;
  dbDumpIncluded: boolean;
  dataRootIncluded: boolean;
  stacksRootIncluded: boolean;
  storeConfigIncluded: boolean;
  status: "completed" | "failed";
  /** Manifests written before scopes existed: full. */
  scope: SystemBackupScope;
  /** Data-root folders the archive carries, relative to it; null when it carries the whole data root (minus the skipped ones). */
  dataRootPaths: string[] | null;
  /** Data-root folders the backup skipped; a restore leaves them as they are. */
  excludedPaths: string[];
};

export type SystemBackupRunResult = {
  status: "completed" | "failed" | "cancelled";
  finishedAt: string;
  backupId: string | null;
  error: string | null;
};

/** The backup running now, if any, and how the last one ended. */
export type SystemBackupRunStatus = {
  running: boolean;
  /** Identifies the run, so a cancel or a hidden progress card applies to this one only. */
  runId: string | null;
  startedAt: string | null;
  scope: SystemBackupScope | null;
  /** Bytes of the archive written so far. */
  bytesWritten: number | null;
  /** Someone asked to stop it; it stops within a few seconds. */
  cancelRequested: boolean;
  lastResult: SystemBackupRunResult | null;
};

export type SystemBackupRunAcceptedResponse = {
  accepted: true;
  runId: string;
  startedAt: string;
};

/** A top-level folder of the data root, to choose what a full backup skips. */
export type SystemBackupFolder = {
  /** Relative to the data root. */
  path: string;
  sizeBytes: number | null;
  /** Holds the apps' stacks, data or the store registry: skipping it breaks restoring apps. */
  usedByApps: boolean;
};

export type SystemBackupFoldersResponse = {
  dataRoot: string;
  folders: SystemBackupFolder[];
  /** False when measuring a folder took too long; the folders still list. */
  sizesComplete: boolean;
};

/** Whether an action can work on this host, and if not, why not. */
export type SystemFeatureAvailability = {
  available: boolean;
  reason: string | null;
};

export type SystemBackupListResponse = {
  settings: SystemBackupSettings;
  backups: SystemBackupSummary[];
  backupRoot: string;
  /** Missing from servers older than 2.1. */
  run?: SystemBackupRunStatus;
  availability: {
    runNow: SystemFeatureAvailability;
    restore: SystemFeatureAvailability;
  };
};

export type SystemRestoreAcceptedResponse = {
  action: "restore";
  accepted: true;
  backupId: string;
  /** Names this attempt, so the outcome read back later is this one's. */
  restoreId: string;
};

/** The last step the restore script entered before it stopped. */
export type SystemRestoreStep =
  | "starting"
  | "stopping"
  | "extracting"
  | "checking-dump"
  | "rehearsing"
  | "replacing-files"
  | "loading-database"
  | "restarting-apps";

export type SystemRestoreOutcome = {
  restoreId: string;
  backupId: string;
  status: "running" | "failed" | "completed";
  step: SystemRestoreStep;
  exitCode: number | null;
  at: string;
  /** What happened and what it touched, in words for the person. */
  message: string;
};

export type MetricsHistoryRange = "15m" | "1h" | "24h";

/** One sample of the Monitor's history charts; null when the host has no reading. */
export type MetricsHistoryPoint = {
  /** Unix time in milliseconds. */
  t: number;
  cpuPercent: number | null;
  memoryPercent: number | null;
  temperatureCelsius: number | null;
  downloadMbps: number | null;
  uploadMbps: number | null;
  /** Read and written by all disks, in MB/s. */
  diskReadMBps: number | null;
  diskWriteMBps: number | null;
};

export type MetricsHistory = {
  range: MetricsHistoryRange;
  /** Spacing between points: 5 s for 15m and 1h, 60 s (averages) for 24h. */
  intervalSeconds: number;
  points: MetricsHistoryPoint[];
};

export type SystemMetricsSnapshot = {
  timestamp: string;
  hostname: string;
  platform: string;
  architecture: string;
  uptimeSeconds: number;
  cpu: CpuLoad;
  memory: MemoryUsage;
  temperature: TemperatureMetrics;
  /** All disks together, in MB/s; null until two readings exist or off Linux. */
  diskIo?: { readMBps: number | null; writeMBps: number | null };
  battery: BatteryMetrics;
  storage?: StorageMetrics;
  wifi: WifiMetrics;
  process: {
    pid: number;
    uptimeSeconds: number;
    nodeVersion: string;
    // How Homeio runs, so the desktop can name the right restart command once
    // the server stops answering. Missing from servers older than 1.10.
    runtime?: "docker" | "host";
  };
};

export type SystemPowerAction = "reboot" | "restart" | "shutdown" | "factory-reset" | "restore" | "update";

// Sent to every open desktop when one session starts an action that takes
// Homeio down, so they all switch to the recovery screen instead of just
// losing the connection.
export type SystemPowerActionEvent = {
  action: SystemPowerAction;
  startedAt: string;
};

export type SystemStreamEvent = {
  type: "metrics.updated" | "heartbeat" | "system.power-action";
  data: SystemMetricsSnapshot | { timestamp: string } | SystemPowerActionEvent;
};

export type HostProcess = {
  pid: number;
  /** Parent process id; null where the platform doesn't say. */
  ppid: number | null;
  name: string;
  /** Full command line, cut to a readable length; empty for kernel threads. */
  command: string;
  user: string | null;
  /** running, sleeping, blocked, idle… as the OS reports it. */
  state: string | null;
  /**
   * Share of the whole machine's CPU time between two readings, 0–100, so the
   * rows add up to the server's load.
   */
  cpu: number;
  /** Resident memory (RSS). */
  memoryBytes: number;
  /** ISO 8601 where known; older servers sent the OS's own "YYYY-MM-DD HH:mm:ss". */
  startedAt: string | null;
  /** null where the platform doesn't say. */
  threads: number | null;
  /** Full id of the Docker container the process runs in. */
  containerId: string | null;
  /** The container's name when the server knows it; otherwise the Monitor matches the id against Docker's list. */
  containerName: string | null;
  /** A kernel thread: no command line, no memory of its own. The Monitor hides them unless asked. */
  kernelThread: boolean;
};

export type HostProcessList = {
  /** Every process, kernel threads included. */
  total: number;
  running: number;
  /** Kernel threads among `total`. */
  kernelThreads: number;
  /** Threads over every process; null where the platform doesn't say. */
  threads: number | null;
  /** Sum of every process's CPU share, 0–100. */
  cpu: number;
  /** Sum of resident memory; pages shared between processes count once per process, as in `top`. */
  memoryBytes: number;
  memoryTotalBytes: number;
  cpuCount: number;
  processes: HostProcess[];
  /** Inside the Docker image only Homeio's own processes are visible (unless it runs with `pid: host`). */
  containerOnly: boolean;
};

/** A computer "Wake PC" can wake, saved in Settings › Power. */
export type WakeDevice = { id: string; name: string; mac: string };

/** Settings › Backup › Copy backups elsewhere: a copy of each backup on a network share. */
export type OffsiteBackup = {
  enabled: boolean;
  shareId: string | null;
  folder: string;
  encrypt: boolean;
  hasPassword: boolean;
  keep: number;
  lastCopyAt: string | null;
  lastError: string | null;
};
