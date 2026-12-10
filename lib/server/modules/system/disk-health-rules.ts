import "server-only";

import type { NotificationKind } from "@/lib/shared/contracts/notifications";
import type { SmartDiskInfo } from "@/lib/shared/contracts/system";

/**
 * Pure rules behind the disk health alerts: given the last SMART reading of
 * each disk and what was already reported, decide which notifications to send.
 * Kept free of I/O so the thresholds and the de-duplication are easy to test.
 */

export type DiskHealthIssue = "smart-failing" | "too-hot" | "bad-sectors";

export type DiskHealthAlert = {
  device: string;
  issue: DiskHealthIssue | "recovered";
  kind: NotificationKind;
  title: string;
  body: string;
};

/**
 * What has been reported for one disk, so an alert is not repeated every
 * sample. "smart-failing" and "too-hot" hold when the alert was sent;
 * "bad-sectors" holds the error count it reported.
 */
export type DiskHealthMemory = Partial<Record<DiskHealthIssue, number>>;
export type DiskHealthAlertState = Map<string, DiskHealthMemory>;

/** A problem still present is reported again once a day, so it is not forgotten. */
export const DISK_ALERT_REPEAT_MS = 24 * 60 * 60 * 1000;

/**
 * Spinning disks are rated to about 55–60 °C; SSDs and NVMe drives throttle at
 * about 70 °C. A disk must cool this many degrees below the limit before a new
 * alert can fire, so a disk hovering on the line does not flap.
 */
export const HDD_MAX_TEMPERATURE_C = 55;
export const SSD_MAX_TEMPERATURE_C = 70;
export const TEMPERATURE_HYSTERESIS_C = 5;

function isSolidState(disk: SmartDiskInfo) {
  const type = disk.type?.toUpperCase() ?? "";
  return type.includes("SSD") || type.includes("NVME");
}

export function maxTemperatureFor(disk: SmartDiskInfo) {
  return isSolidState(disk) ? SSD_MAX_TEMPERATURE_C : HDD_MAX_TEMPERATURE_C;
}

function describeDisk(disk: SmartDiskInfo) {
  const label = [disk.vendor, disk.name].filter(Boolean).join(" ").trim();
  return label.length > 0 ? `${label} (${disk.device})` : disk.device;
}

function isTooHot(disk: SmartDiskInfo, alreadyHot: boolean) {
  if (disk.temperatureCelsius === null) return false;
  const limit = maxTemperatureFor(disk);
  // Once reported, the disk stays "hot" until it is clearly below the limit.
  const threshold = alreadyHot ? limit - TEMPERATURE_HYSTERESIS_C : limit;
  return disk.temperatureCelsius >= threshold;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const listOf = (parts: string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

/** The error counters this disk reports, worded; null when it reports none. */
function errorCounters(disk: SmartDiskInfo): { total: number; parts: string[]; mediaOnly: boolean } | null {
  const counters: [number | null | undefined, string, string][] = [
    [disk.reallocatedSectors, "reallocated sector", "reallocated sectors"],
    [disk.pendingSectors, "pending sector", "pending sectors"],
    [disk.uncorrectableSectors, "uncorrectable sector", "uncorrectable sectors"],
    [disk.mediaErrors, "media error", "media errors"],
  ];
  const known = counters.filter((entry): entry is [number, string, string] => typeof entry[0] === "number");
  if (known.length === 0) return null;
  const nonZero = known.filter(([value]) => value > 0);
  return {
    total: known.reduce((sum, [value]) => sum + value, 0),
    parts: nonZero.map(([value, one, many]) => plural(value, one, many)),
    // NVMe drives count media errors, not sectors.
    mediaOnly: nonZero.every(([, one]) => one === "media error"),
  };
}

type DiskCheck = {
  disk: SmartDiskInfo;
  label: string;
  previous: DiskHealthMemory;
  current: DiskHealthMemory;
  alerts: DiskHealthAlert[];
  now: number;
};

/**
 * An unreadable sample says nothing either way: keep what was reported, so
 * failing → unknown → failing does not alert twice, and failing → unknown →
 * healthy still says the disk recovered.
 */
function keepWhatAnUnreadableSampleCannotTell(check: DiskCheck, errors: ReturnType<typeof errorCounters>) {
  const { disk, previous, current } = check;
  if (disk.status === "unknown" && previous["smart-failing"] !== undefined) {
    current["smart-failing"] = previous["smart-failing"];
  }
  if (disk.temperatureCelsius === null && previous["too-hot"] !== undefined) {
    current["too-hot"] = previous["too-hot"];
  }
  if (errors === null && previous["bad-sectors"] !== undefined) {
    current["bad-sectors"] = previous["bad-sectors"];
  }
}

function checkFailing({ disk, label, previous, current, alerts, now }: DiskCheck) {
  const lastSent = previous["smart-failing"];
  if (lastSent !== undefined && now - lastSent < DISK_ALERT_REPEAT_MS) {
    current["smart-failing"] = lastSent;
    return;
  }
  alerts.push({
    device: disk.device,
    issue: "smart-failing",
    kind: "error",
    title: "A disk is failing",
    body: `${label} reports SMART status "${disk.smartStatus}". Back up its data and plan to replace it.`,
  });
  current["smart-failing"] = now;
}

function checkHot({ disk, label, previous, current, alerts, now }: DiskCheck) {
  const lastSent = previous["too-hot"];
  // Inside the hysteresis band the disk is still "hot" (no new alert when
  // it crosses the limit again), but it is not over its rating, so the
  // daily reminder waits until it is: the message says "above".
  const overLimit = (disk.temperatureCelsius ?? 0) >= maxTemperatureFor(disk);
  if (lastSent !== undefined && !(now - lastSent >= DISK_ALERT_REPEAT_MS && overLimit)) {
    current["too-hot"] = lastSent;
    return;
  }
  alerts.push({
    device: disk.device,
    issue: "too-hot",
    kind: "warning",
    title: "A disk is running hot",
    body: `${label} is at ${disk.temperatureCelsius} °C, above the ${maxTemperatureFor(disk)} °C it is rated for. Check its cooling and airflow.`,
  });
  current["too-hot"] = now;
}

/**
 * Bad sectors are reported when they first appear and each time the count
 * grows, not on a timer: a stable count on an old disk is not news, a rising
 * one is. A count that went down (pending sectors rewritten) becomes the new
 * baseline.
 */
function checkBadSectors(
  { disk, label, previous, current, alerts }: DiskCheck,
  errors: NonNullable<ReturnType<typeof errorCounters>>,
) {
  const reported = previous["bad-sectors"] ?? 0;
  if (errors.total > reported) {
    const growing = reported > 0 ? ` (up from ${reported})` : "";
    alerts.push({
      device: disk.device,
      issue: "bad-sectors",
      kind: "warning",
      title: errors.mediaOnly ? "A disk reports media errors" : "A disk has bad sectors",
      body: `${label} reports ${listOf(errors.parts)}${growing}. A growing count means the disk is wearing out: keep a backup of its data.`,
    });
  }
  current["bad-sectors"] = errors.total;
}

function evaluateDisk(disk: SmartDiskInfo, previous: DiskHealthMemory, now: number, alerts: DiskHealthAlert[]) {
  const check: DiskCheck = { disk, label: describeDisk(disk), previous, current: {}, alerts, now };
  const failing = disk.status === "degraded";
  const errors = errorCounters(disk);

  keepWhatAnUnreadableSampleCannotTell(check, errors);
  if (failing) checkFailing(check);
  if (isTooHot(disk, previous["too-hot"] !== undefined)) checkHot(check);
  if (errors !== null && errors.total > 0) checkBadSectors(check, errors);

  // Only a SMART failure that cleared is worth a message; a disk cooling down is not.
  if (previous["smart-failing"] !== undefined && !failing && disk.status === "healthy") {
    alerts.push({
      device: disk.device,
      issue: "recovered",
      kind: "success",
      title: "A disk is healthy again",
      body: `${check.label} reports a healthy SMART status again.`,
    });
  }
  return check.current;
}

export function evaluateDiskHealth(
  disks: SmartDiskInfo[],
  state: DiskHealthAlertState,
  now: number,
): { alerts: DiskHealthAlert[]; state: DiskHealthAlertState } {
  const alerts: DiskHealthAlert[] = [];
  const next: DiskHealthAlertState = new Map();

  for (const disk of disks) {
    const current = evaluateDisk(disk, state.get(disk.device) ?? {}, now, alerts);
    if (Object.keys(current).length > 0) {
      next.set(disk.device, current);
    }
  }

  // A disk that went away (unplugged, or SMART no longer readable) keeps its
  // history, so plugging it back in does not repeat an alert sent minutes ago.
  for (const [device, issues] of state) {
    if (!disks.some((disk) => disk.device === device)) {
      next.set(device, issues);
    }
  }

  return { alerts, state: next };
}
