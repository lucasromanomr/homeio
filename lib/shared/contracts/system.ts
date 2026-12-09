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

export type SystemSecuritySettings = {
  firewallEnabled: boolean;
  firewallIncomingPolicy: SystemSecurityPolicy;
  firewallOutgoingPolicy: SystemSecurityPolicy;
  fail2banEnabled: boolean;
  fail2banMaxRetries: number;
  fail2banBanDurationSeconds: number;
};

/**
 * What a backup carries. Every scope includes the database, the app stacks
 * and the store registry; they differ in how much of the data root rides along:
 * - full: the whole data root, minus `excludedPaths`
 * - apps: only the apps' own data (AppData)
 * - settings: nothing from the data root, so it stays small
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
  scope: SystemBackupScope;
  /** Folders left out of a full backup, relative to the data root (e.g. "Downloads"). */
  excludedPaths: string[];
};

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
  scope: SystemBackupScope;
  /**
   * Data-root folders the archive carries, relative to the data root; null
   * when it carries the whole data root (minus `excludedPaths`).
   */
  dataRootPaths: string[] | null;
  excludedPaths: string[];
};

export type SystemBackupRunStatus = {
  running: boolean;
  startedAt: string | null;
  scope: SystemBackupScope | null;
  /** Bytes of the archive written so far while a run is in progress. */
  bytesWritten: number | null;
  /** Someone asked to cancel this run; it stops within a few seconds. */
  cancelRequested: boolean;
  lastResult: {
    status: "completed" | "failed" | "cancelled";
    finishedAt: string;
    backupId: string | null;
    error: string | null;
  } | null;
};

export type SystemBackupListResponse = {
  settings: SystemBackupSettings;
  backups: SystemBackupSummary[];
  backupRoot: string;
  dataRoot: string;
  run: SystemBackupRunStatus;
  freeBytes: number | null;
};

export type SystemBackupFolder = {
  /** Relative to the data root. */
  path: string;
  sizeBytes: number | null;
  /** Holds app stacks, app data or the store registry: skipping it breaks restoring apps. */
  usedByApps: boolean;
};

export type SystemBackupFoldersResponse = {
  dataRoot: string;
  folders: SystemBackupFolder[];
  /** False when measuring sizes took too long; folders still list. */
  sizesComplete: boolean;
};

export type SystemBackupRunAcceptedResponse = {
  accepted: true;
  startedAt: string;
};

export type SystemRestoreAcceptedResponse = {
  action: "restore";
  accepted: true;
  backupId: string;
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

export type SystemPowerAction = "reboot" | "shutdown" | "factory-reset" | "restore" | "update";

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
