import "server-only";

import { logServerAction } from "@/lib/server/logging/logger";
import { createNotification } from "@/lib/server/modules/notifications/service";
import {
  evaluateDiskHealth,
  type DiskHealthAlertState,
} from "@/lib/server/modules/system/disk-health-rules";
import { getSystemMetricsSnapshot } from "@/lib/server/modules/system/service";

/** SMART changes slowly; ten minutes catches a failing disk long before it dies. */
export const DISK_HEALTH_CHECK_MS = 10 * 60 * 1000;
/** Let the server settle before the first check, so boot is not slowed by smartctl. */
const FIRST_CHECK_DELAY_MS = 60 * 1000;

declare global {
  var __homeioDiskHealthAlertsStarted: boolean | undefined;
  var __homeioDiskHealthAlertState: DiskHealthAlertState | undefined;
}

/**
 * Read SMART once and send a notification for each new problem: a failing
 * disk, a disk over its rated temperature, or a failing disk back to healthy.
 * Exported for tests and for a manual check; the timer calls it on its own.
 */
export async function checkDiskHealth(now = Date.now()) {
  const snapshot = await getSystemMetricsSnapshot();
  const disks = snapshot.storage?.smart?.disks ?? [];
  const { alerts, state } = evaluateDiskHealth(
    disks,
    globalThis.__homeioDiskHealthAlertState ?? new Map(),
    now,
  );
  globalThis.__homeioDiskHealthAlertState = state;

  for (const alert of alerts) {
    await createNotification({
      title: alert.title,
      body: alert.body,
      kind: alert.kind,
    });
    logServerAction({
      level: alert.kind === "success" ? "info" : "warn",
      layer: "service",
      action: "system.disk-health.alert",
      status: "success",
      message: alert.body,
      meta: { device: alert.device, issue: alert.issue },
    });
  }

  return alerts;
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

export function startDiskHealthAlerts() {
  if (globalThis.__homeioDiskHealthAlertsStarted) return;
  globalThis.__homeioDiskHealthAlertsStarted = true;
  setTimeout(() => void runCheck(), FIRST_CHECK_DELAY_MS).unref();
  setInterval(() => void runCheck(), DISK_HEALTH_CHECK_MS).unref();
}
