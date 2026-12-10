import "server-only";

import { interpolate, msg } from "@/lib/i18n/core";
import { DISK_ALERT_BODIES, diskCounterList, diskCounterText, type DiskCounter } from "@/lib/shared/disk-health-text";
import type { NotificationKind } from "@/lib/shared/contracts/notifications";
import type { SmartDiskInfo } from "@/lib/shared/contracts/system";

/**
 * Pure rules behind the disk health alerts: given the last SMART reading of
 * each disk and what was already reported, decide which notifications to send.
 * Kept free of I/O so the thresholds and the de-duplication are easy to test.
 */

export type DiskHealthIssue = "smart-failing" | "too-hot" | "bad-sectors";

/**
 * Titles and bodies are English (webhooks, email and the phone get them as
 * they are); the desktop shows them in the viewer's language: titles are
 * msg() keys, bodies are matched back to their template in
 * lib/shared/disk-health-text.
 */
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



/** The error counters this disk reports, worded; null when it reports none. */
function errorCounters(disk: SmartDiskInfo): { total: number; parts: string[]; mediaOnly: boolean } | null {
  const counters: [number | null | undefined, DiskCounter][] = [
    [disk.reallocatedSectors, "reallocated"],
    [disk.pendingSectors, "pending"],
    [disk.uncorrectableSectors, "uncorrectable"],
    [disk.mediaErrors, "media"],
  ];
  const known = counters.filter((entry): entry is [number, DiskCounter] => typeof entry[0] === "number");
  if (known.length === 0) return null;
  const nonZero = known.filter(([value]) => value > 0);
  return {
    total: known.reduce((sum, [value]) => sum + value, 0),
    parts: nonZero.map(([value, counter]) => diskCounterText(counter, value)),
    // NVMe drives count media errors, not sectors.
    mediaOnly: nonZero.every(([, counter]) => counter === "media"),
  };
}

export function evaluateDiskHealth(
  disks: SmartDiskInfo[],
  state: DiskHealthAlertState,
  now: number,
): { alerts: DiskHealthAlert[]; state: DiskHealthAlertState } {
  const alerts: DiskHealthAlert[] = [];
  const next: DiskHealthAlertState = new Map();

  for (const disk of disks) {
    const previous = state.get(disk.device) ?? {};
    const current: DiskHealthMemory = {};
    const label = describeDisk(disk);

    const failing = disk.status === "degraded";
    const hot = isTooHot(disk, previous["too-hot"] !== undefined);
    const errors = errorCounters(disk);

    // An unreadable sample says nothing either way: keep what was reported,
    // so failing → unknown → failing does not alert twice, and failing →
    // unknown → healthy still says the disk recovered.
    if (disk.status === "unknown" && previous["smart-failing"] !== undefined) {
      current["smart-failing"] = previous["smart-failing"];
    }
    if (disk.temperatureCelsius === null && previous["too-hot"] !== undefined) {
      current["too-hot"] = previous["too-hot"];
    }
    if (errors === null && previous["bad-sectors"] !== undefined) {
      current["bad-sectors"] = previous["bad-sectors"];
    }

    if (failing) {
      const lastSent = previous["smart-failing"];
      if (lastSent === undefined || now - lastSent >= DISK_ALERT_REPEAT_MS) {
        alerts.push({
          device: disk.device,
          issue: "smart-failing",
          kind: "error",
          title: msg("A disk is failing"),
          body: interpolate(DISK_ALERT_BODIES.failing, { disk: label, status: disk.smartStatus }),
        });
        current["smart-failing"] = now;
      } else {
        current["smart-failing"] = lastSent;
      }
    }

    if (hot) {
      const lastSent = previous["too-hot"];
      // Inside the hysteresis band the disk is still "hot" (no new alert when
      // it crosses the limit again), but it is not over its rating, so the
      // daily reminder waits until it is: the message says "above".
      const overLimit = (disk.temperatureCelsius ?? 0) >= maxTemperatureFor(disk);
      if (lastSent === undefined || (now - lastSent >= DISK_ALERT_REPEAT_MS && overLimit)) {
        alerts.push({
          device: disk.device,
          issue: "too-hot",
          kind: "warning",
          title: msg("A disk is running hot"),
          body: interpolate(DISK_ALERT_BODIES.hot, { disk: label, temperature: disk.temperatureCelsius ?? "", limit: maxTemperatureFor(disk) }),
        });
        current["too-hot"] = now;
      } else {
        current["too-hot"] = lastSent;
      }
    }

    // Bad sectors are reported when they first appear and each time the count
    // grows, not on a timer: a stable count on an old disk is not news, a
    // rising one is. A count that went down (pending sectors rewritten) becomes
    // the new baseline.
    if (errors !== null && errors.total > 0) {
      const reported = previous["bad-sectors"] ?? 0;
      if (errors.total > reported) {

        alerts.push({
          device: disk.device,
          issue: "bad-sectors",
          kind: "warning",
          title: errors.mediaOnly ? msg("A disk reports media errors") : msg("A disk has bad sectors"),
          body:
            reported > 0
              ? interpolate(DISK_ALERT_BODIES.sectorsGrowing, { disk: label, counts: diskCounterList(errors.parts), previous: reported })
              : interpolate(DISK_ALERT_BODIES.sectors, { disk: label, counts: diskCounterList(errors.parts) }),
        });
      }
      current["bad-sectors"] = errors.total;
    }

    // Only a SMART failure that cleared is worth a message; a disk cooling down is not.
    if (previous["smart-failing"] !== undefined && !failing && disk.status === "healthy") {
      alerts.push({
        device: disk.device,
        issue: "recovered",
        kind: "success",
        title: msg("A disk is healthy again"),
        body: interpolate(DISK_ALERT_BODIES.recovered, { disk: label }),
      });
    }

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
