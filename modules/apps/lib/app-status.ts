import { t as translateNow, msg } from "@/lib/i18n";
import type { InstalledApp, StoreOperationAction } from "@/lib/shared/contracts/apps";

export type AppStatusTone = "ok" | "neutral" | "info" | "warn" | "danger";

export type AppStatusView = {
  tone: AppStatusTone;
  label: string;
  /** Counts toward "running" in the launcher filter and the Apps widget. */
  running: boolean;
  /** Belongs in the launcher's "Needs attention" filter. */
  attention: boolean;
};

const OPERATION_LABELS: Record<StoreOperationAction, string> = {
  install: msg("Installing…"),
  update: msg("Updating…"),
  redeploy: msg("Redeploying…"),
  uninstall: msg("Removing…"),
  start: msg("Starting…"),
  stop: msg("Stopping…"),
  restart: msg("Restarting…"),
  "check-updates": msg("Checking for updates…"),
  adopt: msg("Taking over…"),
};

/**
 * One status per app for the launcher, the widgets and the taskbar, using the
 * Kit's chip colours: green running, grey stopped on purpose, blue busy,
 * amber restarting, red crashed or unhealthy.
 */
export function appStatusView(
  app: Pick<InstalledApp, "status" | "condition"> & {
    activeOperation?: Pick<NonNullable<InstalledApp["activeOperation"]>, "action" | "status"> | null;
  },
): AppStatusView {
  const operation = app.activeOperation;
  if (operation && (operation.status === "queued" || operation.status === "running")) {
    return { tone: "info", label: translateNow(OPERATION_LABELS[operation.action] ?? "Working…"), running: false, attention: false };
  }

  const condition = app.condition?.condition ?? app.status;
  const exitCode = app.condition?.exitCode ?? null;

  switch (condition) {
    case "running":
      return { tone: "ok", label: translateNow("Running"), running: true, attention: false };
    case "starting":
      return { tone: "info", label: translateNow("Starting"), running: true, attention: false };
    case "unhealthy":
      return { tone: "danger", label: translateNow("Unhealthy"), running: true, attention: true };
    case "restarting":
      return { tone: "warn", label: translateNow("Restarting"), running: false, attention: true };
    case "partial":
      return { tone: "warn", label: translateNow("Partly running"), running: true, attention: true };
    case "paused":
      return { tone: "neutral", label: translateNow("Paused"), running: false, attention: false };
    case "crashed":
      return {
        tone: "danger",
        label: exitCode === null ? translateNow("Crashed") : translateNow("Crashed ({exitCode})", { exitCode }),
        running: false,
        attention: true,
      };
    case "created":
      return { tone: "neutral", label: translateNow("Never started"), running: false, attention: false };
    case "stopped":
      return { tone: "neutral", label: translateNow("Stopped"), running: false, attention: false };
    default:
      return { tone: "neutral", label: translateNow("Unknown"), running: false, attention: false };
  }
}
