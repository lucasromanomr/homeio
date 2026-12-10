"use client";

import type { CSSProperties } from "react";
import { HomeioIcon } from "@/components/icons/homeio-icon";
import { AlertTriangle, ChevronRight } from "@/components/icons/platform-icons";
import type { SystemMetricsSnapshot } from "@/lib/shared/contracts/system";
import { cn } from "@/lib/utils";
import { useSystemMetrics } from "@/modules/system/hooks/useSystemMetrics";

/** Disk use at which Home warns that storage is running out. */
export const STORAGE_WARNING_PERCENT = 85;
/** Disk use at which the warning turns into an error. */
export const STORAGE_CRITICAL_PERCENT = 95;

type Metric = { id: "cpu" | "memory" | "disk"; label: string; percent: number | null };

function clampPercent(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return Math.min(100, Math.max(0, value));
}

export function readSummaryMetrics(snapshot: SystemMetricsSnapshot | undefined): Metric[] {
  return [
    { id: "cpu", label: "CPU", percent: clampPercent(snapshot?.cpu.normalizedPercent) },
    { id: "memory", label: "Memory", percent: clampPercent(snapshot?.memory.usedPercent) },
    { id: "disk", label: "Disk", percent: clampPercent(snapshot?.storage?.usedPercent) },
  ];
}

export type StorageAlert = {
  level: "warning" | "critical";
  title: string;
  detail: string;
};

const GB = 1024 ** 3;

function formatGb(bytes: number) {
  return `${(bytes / GB).toFixed(1)} GB`;
}

export function readStorageAlert(snapshot: SystemMetricsSnapshot | undefined): StorageAlert | null {
  const storage = snapshot?.storage;
  if (!storage || !Number.isFinite(storage.usedPercent)) return null;
  if (storage.usedPercent < STORAGE_WARNING_PERCENT) return null;
  const critical = storage.usedPercent >= STORAGE_CRITICAL_PERCENT;
  return {
    level: critical ? "critical" : "warning",
    title: critical ? "Storage is full" : "Storage almost full",
    detail: `${formatGb(storage.availableBytes)} left of ${formatGb(storage.totalBytes)} on ${storage.mountPath}`,
  };
}

function formatPercent(value: number | null) {
  return value === null ? "--" : `${Math.round(value)}%`;
}

function ringColour(metric: Metric) {
  if (metric.id === "disk" && metric.percent !== null) {
    if (metric.percent >= STORAGE_CRITICAL_PERCENT) return "var(--danger)";
    if (metric.percent >= STORAGE_WARNING_PERCENT) return "var(--warn)";
  }
  return metric.id === "memory" ? "var(--violet)" : "var(--accent-fill)";
}

export function formatUptimeShort(seconds: number) {
  const days = Math.floor(seconds / 86_400);
  if (days >= 1) return days === 1 ? "Up 1 day" : `Up ${days} days`;
  const hours = Math.floor(seconds / 3_600);
  return hours >= 1 ? `Up ${hours} h` : `Up ${Math.max(1, Math.floor(seconds / 60))} min`;
}

type Props = {
  onOpenMonitor: () => void;
  onOpenStorage: () => void;
  /** Demo servers show a neutral name instead of the host's. */
  serverName?: string;
};

/**
 * The server at a glance on a phone's Home: name, uptime and temperature, and
 * CPU, memory and disk rings. A warning row appears below it once the main
 * disk passes 85%.
 */
export function MobileServerSummary({ onOpenMonitor, onOpenStorage, serverName }: Props) {
  const { data: snapshot } = useSystemMetrics();
  const metrics = readSummaryMetrics(snapshot);
  const alert = readStorageAlert(snapshot);
  const name = serverName ?? snapshot?.hostname ?? "Server";
  const temperature = snapshot?.temperature.mainCelsius;
  const details = [
    snapshot ? formatUptimeShort(snapshot.uptimeSeconds) : null,
    typeof temperature === "number" ? `${Math.round(temperature)} °C` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="grid min-w-0 gap-2.5">
      <button
        type="button"
        onClick={onOpenMonitor}
        aria-label={`${name} online. ${metrics.map((metric) => `${metric.label} ${formatPercent(metric.percent)}`).join(", ")}. Open Monitor`}
        className="springboard-widget glass-card flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2.5 rounded-[24px] px-4 py-3 text-left text-fg"
      >
        <span className="flex min-w-[9rem] flex-1 flex-col gap-1">
          <span className="flex min-w-0 items-center gap-2 text-[13px] font-bold text-fg-2">
            <HomeioIcon name="homeio-box" size={22} />
            <span className="min-w-0 truncate">{name}</span>
            <span className="flex shrink-0 items-center gap-1 text-ok-ink">
              <span aria-hidden className="size-[7px] rounded-full bg-ok" />
              Online
            </span>
          </span>
          {details ? <span className="truncate text-xs font-semibold text-fg-2">{details}</span> : null}
        </span>
        <span className="flex shrink-0 gap-2">
          {metrics.map((metric) => (
            <span key={metric.id} className="flex flex-col items-center gap-1">
              <span
                aria-hidden
                className="springboard-ring"
                style={{ "--ring-progress": (metric.percent ?? 0) / 100, "--ring-colour": ringColour(metric) } as CSSProperties}
              >
                <span>{formatPercent(metric.percent)}</span>
              </span>
              <span className="text-[11px] font-bold text-fg-2">{metric.id === "memory" ? "Mem" : metric.label}</span>
            </span>
          ))}
        </span>
      </button>
      {alert ? (
        <button
          type="button"
          onClick={onOpenStorage}
          className={cn(
            "flex min-h-[52px] w-full items-center gap-3 rounded-[18px] border px-3.5 py-2 text-left",
            alert.level === "critical" ? "border-danger-edge bg-danger-soft" : "border-warn/40 bg-warn-soft",
          )}
        >
          <span
            aria-hidden
            className={cn(
              "grid size-8 shrink-0 place-items-center rounded-[10px] text-white",
              alert.level === "critical" ? "bg-danger-fill" : "bg-warn",
            )}
          >
            <AlertTriangle className="size-4" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-[15px] font-bold text-fg">{alert.title}</span>
            <span className="text-[13px] font-semibold text-fg-2 [overflow-wrap:anywhere]">{alert.detail}</span>
          </span>
          <ChevronRight aria-hidden className="size-4 shrink-0 text-fg-3" />
        </button>
      ) : null}
    </div>
  );
}
