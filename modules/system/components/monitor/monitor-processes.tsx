"use client";

import { useT, msg, withNodes } from "@/lib/i18n";
import { AppTile, HomeioIcon } from "@/components/icons/homeio-icon";
import { ArrowDown, ArrowUp } from "@/components/icons/platform-icons";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import type { HostProcess, HostProcessList } from "@/lib/shared/contracts/system";
import { formatMemory, type MonitorRow } from "@/modules/system/components/monitor/monitor-model";
import { CARD } from "@/modules/system/components/monitor/monitor-parts";
import {
  defaultSortDirection,
  filterProcesses,
  formatCpu,
  formatStarted,
  processOwners,
  sortProcesses,
  stateLabel,
  type ProcessOwner,
  type ProcessSortKey,
  type SortDirection,
} from "@/modules/system/components/monitor/process-model";
import { useMemo, useState } from "react";

/** Narrow windows keep the name, CPU and memory; the rest is in the details. */
const COLUMNS =
  "grid-cols-[minmax(0,2fr)_0.8fr_0.9fr] @2xl/monitor:grid-cols-[minmax(0,2fr)_0.9fr_0.8fr_0.9fr_0.6fr_0.9fr_0.7fr] gap-x-3";
const WIDE_ONLY = "hidden @2xl/monitor:block";
/** Rows drawn before "Show all"; a server has a few hundred processes, most of them idle. */
const ROW_LIMIT = 200;

const HEADERS: { key: ProcessSortKey; label: string; wideOnly?: boolean }[] = [
  { key: "name", label: msg("Process") },
  { key: "state", label: msg("State"), wideOnly: true },
  { key: "cpu", label: msg("CPU") },
  { key: "memory", label: msg("Memory") },
  { key: "threads", label: msg("Threads"), wideOnly: true },
  { key: "user", label: msg("User"), wideOnly: true },
  { key: "pid", label: msg("PID"), wideOnly: true },
];

function ProcessLogo({ owner, size }: { owner: ProcessOwner | null; size: number }) {
  if (owner?.logoUrl) {
    return <AppTile src={owner.logoUrl} size={size} lift fallback={<HomeioIcon name="apps" size={Math.round(size * 0.65)} />} />;
  }
  return <HomeioIcon name={owner ? "containers" : "advanced"} size={size} lift={Boolean(owner)} />;
}

function Details({ process, owner }: { process: HostProcess; owner: ProcessOwner | null }) {
  const t = useT();
  const facts = [
    { k: t("PID"), v: String(process.pid) },
    { k: t("Parent PID"), v: process.ppid === null ? null : String(process.ppid) },
    { k: t("App"), v: owner ? (owner.label === owner.containerName ? null : owner.label) : null },
    { k: t("Container"), v: owner?.containerName ?? null },
    { k: t("User"), v: process.user },
    { k: t("State"), v: stateLabel(process.state) },
    { k: t("CPU"), v: formatCpu(process.cpu) },
    { k: t("Memory"), v: formatMemory(process.memoryBytes) },
    { k: t("Threads"), v: process.threads === null ? null : String(process.threads) },
    { k: t("Started"), v: formatStarted(process.startedAt) },
  ].filter((fact): fact is { k: string; v: string } => Boolean(fact.v));

  return (
    <aside
      aria-label={process.name}
      className={cn(CARD, "flex w-full shrink-0 flex-col gap-3.5 p-5 @4xl/monitor:max-h-full @4xl/monitor:w-[330px] @4xl/monitor:overflow-y-auto")}
    >
      <div className="flex shrink-0 items-center gap-3">
        <ProcessLogo owner={owner} size={48} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[19px] font-extrabold">{process.name}</span>
          <span className="truncate text-[13px] font-bold text-fg-2">
            {process.kernelThread
              ? t("Kernel thread")
              : owner
                ? t("Process {pid} in {name}", { pid: process.pid, name: owner.label })
                : t("Process {pid}", { pid: process.pid })}
          </span>
        </span>
      </div>
      {process.command ? (
        <code className="max-h-28 shrink-0 overflow-auto rounded-2xl bg-surface-2 px-3.5 py-3 font-mono text-[12.5px] break-all text-fg-2">
          {process.command}
        </code>
      ) : null}
      {facts.map((fact) => (
        <div key={fact.k} className="flex shrink-0 justify-between gap-3 border-t border-line pt-2.5 text-sm">
          <span className="font-semibold text-fg-2">{fact.k}</span>
          <span className="min-w-0 truncate text-right font-bold">{fact.v}</span>
        </div>
      ))}
    </aside>
  );
}

function Total({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className={cn(CARD, "flex min-w-0 flex-col gap-0.5 px-[18px] py-3")}>
      <span className="text-[13px] font-bold text-fg-2">{label}</span>
      <span className="truncate text-[22px] leading-tight font-extrabold tracking-[-0.01em] tabular-nums" title={value}>
        {value}
      </span>
      <span className="truncate text-xs font-semibold text-fg-2" title={sub}>
        {sub}
      </span>
    </div>
  );
}

function Totals({ data }: { data: HostProcessList }) {
  const t = useT();
  const busiest = data.processes.find((process) => !process.kernelThread) ?? null;
  const memoryShare = data.memoryTotalBytes > 0 ? (data.memoryBytes / data.memoryTotalBytes) * 100 : null;
  const userProcesses = data.total - data.kernelThreads;
  return (
    <div aria-label={t("Totals")} role="group" className="grid shrink-0 grid-cols-2 gap-3 @4xl/monitor:grid-cols-4">
      <Total
        label={t("Processes")}
        value={String(userProcesses)}
        sub={[
          t("{count} running", { count: data.running }),
          data.threads !== null ? t("{count} threads", { count: data.threads }) : null,
          data.kernelThreads ? t("{count} kernel threads", { count: data.kernelThreads }) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      />
      <Total
        label={t("CPU")}
        value={formatCpu(data.cpu)}
        sub={data.cpuCount === 1 ? t("All processes · 1 core") : t("All processes · {count} cores", { count: data.cpuCount })}
      />
      <Total
        label={t("Memory")}
        value={formatMemory(data.memoryBytes)}
        sub={
          memoryShare === null
            ? t("Resident memory")
            : t("{percent}% of {total}", { percent: memoryShare.toFixed(0), total: formatMemory(data.memoryTotalBytes) })
        }
      />
      <Total
        label={t("Busiest")}
        value={busiest?.name ?? "—"}
        sub={busiest ? t("{cpu} CPU · PID {pid}", { cpu: formatCpu(busiest.cpu), pid: busiest.pid }) : t("Nothing running")}
      />
    </div>
  );
}

export function MonitorProcesses({
  query,
  data,
  error,
  rows,
  showKernelThreads,
  onShowKernelThreads,
}: {
  query: string;
  data?: HostProcessList;
  error: boolean;
  /** The Monitor's apps and containers, to name the app a process runs in and show its icon. */
  rows: { apps: MonitorRow[]; containers: MonitorRow[] };
  showKernelThreads: boolean;
  onShowKernelThreads: (show: boolean) => void;
}) {
  const t = useT();
  const [selectedPid, setSelectedPid] = useState<number | null>(null);
  const [sort, setSort] = useState<{ key: ProcessSortKey; direction: SortDirection }>({ key: "cpu", direction: "desc" });
  const [showAll, setShowAll] = useState(false);

  const owners = useMemo(() => processOwners(data?.processes ?? [], rows), [data?.processes, rows]);
  const filtered = useMemo(
    () => sortProcesses(filterProcesses(data?.processes ?? [], { query, showKernelThreads, owners }), sort.key, sort.direction),
    [data?.processes, owners, query, showKernelThreads, sort],
  );
  const visible = showAll ? filtered : filtered.slice(0, ROW_LIMIT);
  const selected = filtered.find((process) => process.pid === selectedPid) ?? filtered[0] ?? null;
  const ownerOf = (process: HostProcess) => (process.containerId ? (owners.get(process.containerId) ?? null) : null);

  const sortBy = (key: ProcessSortKey) =>
    setSort((current) =>
      current.key === key ? { key, direction: current.direction === "asc" ? "desc" : "asc" } : { key, direction: defaultSortDirection(key) },
    );

  return (
    <>
      {data ? <Totals data={data} /> : null}
      <div className="flex min-h-0 flex-1 flex-col gap-3.5 @4xl/monitor:flex-row">
        <article aria-label={t("System")} className={cn(CARD, "flex min-h-[320px] min-w-0 flex-1 flex-col px-[18px] py-1")}>
          <div className={cn("grid h-[42px] shrink-0 items-center border-b border-line text-[13px] font-bold text-fg-2", COLUMNS)}>
            {HEADERS.map((header) => {
              const active = sort.key === header.key;
              return (
                <span key={header.key} className={header.wideOnly ? WIDE_ONLY : undefined}>
                  <button
                    type="button"
                    aria-pressed={active}
                    aria-label={
                      active
                        ? sort.direction === "asc"
                          ? t("Sort by {column}, ascending", { column: t(header.label) })
                          : t("Sort by {column}, descending", { column: t(header.label) })
                        : t("Sort by {column}", { column: t(header.label) })
                    }
                    onClick={() => sortBy(header.key)}
                    className={cn("inline-flex items-center gap-1 rounded-md hover:text-fg", active && "text-fg")}
                  >
                    {t(header.label)}
                    {active ? (
                      sort.direction === "asc" ? (
                        <ArrowUp aria-hidden className="size-3.5" strokeWidth={2.6} />
                      ) : (
                        <ArrowDown aria-hidden className="size-3.5" strokeWidth={2.6} />
                      )
                    ) : null}
                  </button>
                </span>
              );
            })}
          </div>
          {data?.containerOnly ? (
            <p className="mt-2 rounded-2xl bg-surface-2 px-3.5 py-2.5 text-[13px] font-semibold text-fg-2">
              {withNodes(t("Homeio runs in Docker here, so only its own processes are visible. Run it with {setting} to see every process on the server."), {
                setting: <code className="font-mono">pid: host</code>,
              })}
            </p>
          ) : null}
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-sm font-semibold text-fg-2">
              {error ? t("Couldn’t read the processes.") : !data ? t("Reading processes…") : t("Nothing matches that filter.")}
            </p>
          ) : (
            <div className="-mx-2.5 flex min-h-0 flex-1 flex-col overflow-y-auto py-1">
              {visible.map((process) => {
                const owner = ownerOf(process);
                return (
                  <button
                    key={process.pid}
                    type="button"
                    aria-pressed={selected?.pid === process.pid}
                    onClick={() => setSelectedPid(process.pid)}
                    className={cn(
                      "grid h-[46px] shrink-0 items-center rounded-[14px] px-2.5 text-left text-[15px] transition-colors",
                      COLUMNS,
                      selected?.pid === process.pid ? "bg-accent-soft" : "hover:bg-hover",
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      {owner ? <ProcessLogo owner={owner} size={26} /> : null}
                      <span className="truncate font-bold">{process.name}</span>
                      {owner ? <span className="hidden min-w-0 shrink truncate text-[13px] font-semibold text-fg-2 @xl/monitor:inline">{owner.label}</span> : null}
                    </span>
                    <span className={cn("truncate font-semibold text-fg-2", WIDE_ONLY)}>{stateLabel(process.state)}</span>
                    <span className="font-semibold tabular-nums">{formatCpu(process.cpu)}</span>
                    <span className="font-semibold tabular-nums">{formatMemory(process.memoryBytes)}</span>
                    <span className={cn("font-semibold text-fg-2 tabular-nums", WIDE_ONLY)}>{process.threads ?? "—"}</span>
                    <span className={cn("truncate font-semibold text-fg-2", WIDE_ONLY)}>{process.user ?? "—"}</span>
                    <span className={cn("font-semibold text-fg-2 tabular-nums", WIDE_ONLY)}>{process.pid}</span>
                  </button>
                );
              })}
              {filtered.length > visible.length ? (
                <button type="button" onClick={() => setShowAll(true)} className="mx-auto my-2 h-9 rounded-full bg-surface-2 px-4 text-[13px] font-bold hover:bg-surface-3">
                  {t("Show all {count} processes", { count: filtered.length })}
                </button>
              ) : null}
            </div>
          )}
          {data && data.kernelThreads > 0 ? (
            <label className="flex shrink-0 items-center justify-end gap-2.5 border-t border-line py-2 text-[13px] font-bold text-fg-2">
              {t("Show kernel threads")}
              <Switch checked={showKernelThreads} onCheckedChange={onShowKernelThreads} aria-label={t("Show kernel threads")} />
            </label>
          ) : null}
        </article>
        {selected ? <Details key={selected.pid} process={selected} owner={ownerOf(selected)} /> : null}
      </div>
    </>
  );
}
