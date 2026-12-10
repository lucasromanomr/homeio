import "server-only";

import { logServerAction } from "@/lib/server/logging/logger";
import { createNotification } from "@/lib/server/modules/notifications/service";
import {
  evaluateDiskHealth,
  type DiskHealthAlert,
  type DiskHealthAlertState,
  type DiskHealthIssue,
} from "@/lib/server/modules/system/disk-health-rules";
import { getSystemMetricsSnapshot } from "@/lib/server/modules/system/service";
import type { SmartDiskInfo } from "@/lib/shared/contracts/system";

/** SMART changes slowly; ten minutes catches a failing disk long before it dies. */
export const DISK_HEALTH_CHECK_MS = 10 * 60 * 1000;
/** Let the server settle before the first check, so boot is not slowed by smartctl. */
const FIRST_CHECK_DELAY_MS = 60 * 1000;

declare global {
  var __homeioDiskHealthAlertsStarted: boolean | undefined;
  var __homeioDiskHealthAlertState: DiskHealthAlertState | undefined;
}

/** The SMART reading the Monitor's Disks tab shows, from the cached metrics snapshot. */
async function readSmartDisks(): Promise<SmartDiskInfo[]> {
  const snapshot = await getSystemMetricsSnapshot();
  return snapshot.storage?.smart?.disks ?? [];
}

const memoryKey = (issue: DiskHealthAlert["issue"]): DiskHealthIssue =>
  issue === "recovered" ? "smart-failing" : issue;

/**
 * Read SMART once and send a notification for each new problem: a failing
 * disk, a disk over its rated temperature, bad sectors that appeared or grew,
 * or a failing disk back to healthy. Exported for tests; the timer calls it on
 * its own.
 */
export async function checkDiskHealth(now = Date.now(), readDisks = readSmartDisks) {
  const disks = await readDisks();
  const previous = globalThis.__homeioDiskHealthAlertState ?? new Map();
  const { alerts, state } = evaluateDiskHealth(disks, previous, now);
  const sent: DiskHealthAlert[] = [];

  for (const alert of alerts) {
    try {
      await createNotification({
        title: alert.title,
        body: alert.body,
        kind: alert.kind,
        category: "hardware",
      });
    } catch (error) {
      // Not sent: put that issue back as it was, so the next check tries again.
      const key = memoryKey(alert.issue);
      const entry = { ...(state.get(alert.device) ?? {}) };
      const before = previous.get(alert.device)?.[key];
      if (before === undefined) delete entry[key];
      else entry[key] = before;
      if (Object.keys(entry).length > 0) state.set(alert.device, entry);
      else state.delete(alert.device);
      logServerAction({
        level: "warn",
        layer: "service",
        action: "system.disk-health.alert",
        status: "error",
        message: "Could not send a disk health notification",
        error,
        meta: { device: alert.device, issue: alert.issue },
      });
      continue;
    }
    sent.push(alert);
    logServerAction({
      level: alert.kind === "success" ? "info" : "warn",
      layer: "service",
      action: "system.disk-health.alert",
      status: "success",
      message: alert.body,
      meta: { device: alert.device, issue: alert.issue },
    });
  }

  globalThis.__homeioDiskHealthAlertState = state;
  return sent;
}

async function runCheck() {
  try {
    await checkDiskHealth();
  } catch (error) {
    logServerAction({
      level: "warn",
      layer: "service",
      action: "system.disk-health.check",
      status: "error",
      message: "Could not check disk health",
      error,
    });
  }
}

/** Started once from instrumentation.ts: a first check a minute after boot, then every 10 minutes. */
export function startDiskHealthAlerts() {
  if (globalThis.__homeioDiskHealthAlertsStarted) return;
  globalThis.__homeioDiskHealthAlertsStarted = true;
  setTimeout(() => void runCheck(), FIRST_CHECK_DELAY_MS).unref();
  setInterval(() => void runCheck(), DISK_HEALTH_CHECK_MS).unref();
}
