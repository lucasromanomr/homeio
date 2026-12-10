import { msg, t as translateNow, uiLocale } from "@/lib/i18n";
import { findAppForContainer } from "@/lib/client/monitor-utils";
import type { HostProcess } from "@/lib/shared/contracts/system";
import type { MonitorRow } from "@/modules/system/components/monitor/monitor-model";

export type ProcessSortKey = "name" | "state" | "cpu" | "memory" | "threads" | "user" | "pid";
export type SortDirection = "asc" | "desc";

/** Numbers start high-to-low (the busiest first); words and the pid start low-to-high. */
export function defaultSortDirection(key: ProcessSortKey): SortDirection {
  return key === "cpu" || key === "memory" || key === "threads" ? "desc" : "asc";
}

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

function compare(a: HostProcess, b: HostProcess, key: ProcessSortKey): number {
  switch (key) {
    case "name":
      return collator.compare(a.name, b.name);
    case "state":
      return collator.compare(a.state ?? "", b.state ?? "");
    case "user":
      return collator.compare(a.user ?? "", b.user ?? "");
    case "pid":
      return a.pid - b.pid;
    case "cpu":
      return a.cpu - b.cpu;
    case "memory":
      return a.memoryBytes - b.memoryBytes;
    case "threads":
      return (a.threads ?? 0) - (b.threads ?? 0);
  }
}

/** Ties fall back to memory, then pid, so rows don't jump between readings. */
export function sortProcesses(processes: HostProcess[], key: ProcessSortKey, direction: SortDirection): HostProcess[] {
  const sign = direction === "asc" ? 1 : -1;
  return [...processes].sort((a, b) => sign * compare(a, b, key) || b.memoryBytes - a.memoryBytes || a.pid - b.pid);
}

/** The app (or bare container) a process runs in, as the Monitor shows it. */
export type ProcessOwner = { label: string; containerName: string; logoUrl: string | null };

/**
 * Container id → its app's name and logo. Docker's list gives the container's
 * name for an id; a name the server already sent (demo data) is matched to an
 * installed app directly.
 */
export function processOwners(processes: HostProcess[], rows: { apps: MonitorRow[]; containers: MonitorRow[] }): Map<string, ProcessOwner> {
  const containerById = new Map(rows.containers.map((row) => [row.key.replace(/^container:/, ""), row]));
  const appRows = new Map(rows.apps.flatMap((row) => (row.app ? [[row.app.id, row] as const] : [])));
  const apps = rows.apps.flatMap((row) => (row.app ? [row.app] : []));
  const owners = new Map<string, ProcessOwner>();
  for (const process of processes) {
    const id = process.containerId;
    if (!id || owners.has(id)) continue;
    const container = containerById.get(id);
    const containerName = container?.containerName ?? process.containerName;
    if (!containerName) continue;
    const appId = container?.app?.id ?? findAppForContainer(containerName, apps)?.id;
    const appRow = appId ? (appRows.get(appId) ?? null) : null;
    owners.set(id, { label: appRow?.name ?? containerName, containerName, logoUrl: appRow?.logoUrl ?? container?.logoUrl ?? null });
  }
  return owners;
}

export function filterProcesses(
  processes: HostProcess[],
  filter: { query: string; showKernelThreads: boolean; owners?: Map<string, ProcessOwner> },
): HostProcess[] {
  const needle = filter.query.trim().toLowerCase();
  return processes.filter((process) => {
    if (!filter.showKernelThreads && process.kernelThread) return false;
    if (!needle) return true;
    const owner = process.containerId ? filter.owners?.get(process.containerId) : undefined;
    return (
      process.name.toLowerCase().includes(needle) ||
      process.command.toLowerCase().includes(needle) ||
      (process.user?.toLowerCase().includes(needle) ?? false) ||
      String(process.pid) === needle ||
      (owner ? owner.label.toLowerCase().includes(needle) || owner.containerName.toLowerCase().includes(needle) : false)
    );
  });
}

export function formatCpu(value: number): string {
  if (value > 0 && value < 0.1) return "<0.1%";
  return `${value.toFixed(1)}%`;
}

/** The states systeminformation reports. */
const PROCESS_STATES: Record<string, string> = {
  running: msg("Running"),
  sleeping: msg("Sleeping"),
  blocked: msg("Blocked"),
  stopped: msg("Stopped"),
  zombie: msg("Zombie"),
  idle: msg("Idle"),
  unknown: msg("Unknown"),
};

export function stateLabel(state: string | null) {
  if (!state) return "—";
  const known = PROCESS_STATES[state.toLowerCase()];
  return known ? translateNow(known) : state.charAt(0).toUpperCase() + state.slice(1);
}

/** An ISO time as a local date and time; the OS's own "YYYY-MM-DD HH:mm:ss" from older servers passes through. */
export function formatStarted(startedAt: string | null): string | null {
  if (!startedAt) return null;
  if (!startedAt.includes("T")) return startedAt;
  const date = new Date(startedAt);
  if (Number.isNaN(date.getTime())) return startedAt;
  return date.toLocaleString(uiLocale(), { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
}
