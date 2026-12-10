"use client";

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
  { key: "name", label: "Process" },
  { key: "state", label: "State", wideOnly: true },
  { key: "cpu", label: "CPU" },
  { key: "memory", label: "Memory" },
  { key: "threads", label: "Threads", wideOnly: true },
  { key: "user", label: "User", wideOnly: true },
  { key: "pid", label: "PID", wideOnly: true },
];

function ProcessLogo({ owner, size }: { owner: ProcessOwner | null; size: number }) {
  if (owner?.logoUrl) {
    return <AppTile src={owner.logoUrl} size={size} lift fallback={<HomeioIcon name="apps" size={Math.round(size * 0.65)} />} />;
  }
  return <HomeioIcon name={owner ? "containers" : "advanced"} size={size} lift={Boolean(owner)} />;
}

function Details({ process, owner }: { process: HostProcess; owner: ProcessOwner | null }) {
  const facts = [
    { k: "PID", v: String(process.pid) },
    { k: "Parent PID", v: process.ppid === null ? null : String(process.ppid) },
    { k: "App", v: owner ? (owner.label === owner.containerName ? null : owner.label) : null },
    { k: "Container", v: owner?.containerName ?? null },
    { k: "User", v: process.user },
    { k: "State", v: stateLabel(process.state) },
    { k: "CPU", v: formatCpu(process.cpu) },
    { k: "Memory", v: formatMemory(process.memoryBytes) },
    { k: "Threads", v: process.threads === null ? null : String(process.threads) },
    { k: "Started", v: formatStarted(process.startedAt) },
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
            {process.kernelThread ? "Kernel thread" : owner ? `Process ${process.pid} in ${owner.label}` : `Process ${process.pid}`}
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
  const busiest = data.processes.find((process) => !process.kernelThread) ?? null;
  const memoryShare = data.memoryTotalBytes > 0 ? (data.memoryBytes / data.memoryTotalBytes) * 100 : null;
  const userProcesses = data.total - data.kernelThreads;
  return (
    <div aria-label="Totals" role="group" className="grid shrink-0 grid-cols-2 gap-3 @4xl/monitor:grid-cols-4">
      <Total
        label="Processes"
        value={String(userProcesses)}
        sub={[`${data.running} running`, data.threads !== null ? `${data.threads} threads` : null, data.kernelThreads ? `${data.kernelThreads} kernel threads` : null]
          .filter(Boolean)
          .join(" · ")}
      />
      <Total label="CPU" value={formatCpu(data.cpu)} sub={`All processes · ${data.cpuCount} ${data.cpuCount === 1 ? "core" : "cores"}`} />
      <Total
        label="Memory"
        value={formatMemory(data.memoryBytes)}
        sub={memoryShare === null ? "Resident memory" : `${memoryShare.toFixed(0)}% of ${formatMemory(data.memoryTotalBytes)}`}
      />
      <Total label="Busiest" value={busiest?.name ?? "—"} sub={busiest ? `${formatCpu(busiest.cpu)} CPU · PID ${busiest.pid}` : "Nothing running"} />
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
        <article aria-label="System" className={cn(CARD, "flex min-h-[320px] min-w-0 flex-1 flex-col px-[18px] py-1")}>
          <div className={cn("grid h-[42px] shrink-0 items-center border-b border-line text-[13px] font-bold text-fg-2", COLUMNS)}>
            {HEADERS.map((header) => {
              const active = sort.key === header.key;
              return (
                <span key={header.key} className={header.wideOnly ? WIDE_ONLY : undefined}>
                  <button
                    type="button"
                    aria-pressed={active}
                    aria-label={`Sort by ${header.label}${active ? (sort.direction === "asc" ? ", ascending" : ", descending") : ""}`}
                    onClick={() => sortBy(header.key)}
                    className={cn("inline-flex items-center gap-1 rounded-md hover:text-fg", active && "text-fg")}
                  >
                    {header.label}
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
              Homeio runs in Docker here, so only its own processes are visible. Run it with <code className="font-mono">pid: host</code> to
              see every process on the server.
            </p>
          ) : null}
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-sm font-semibold text-fg-2">
              {error ? "Couldn’t read the processes." : !data ? "Reading processes…" : "Nothing matches that filter."}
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
                  Show all {filtered.length} processes
                </button>
              ) : null}
            </div>
          )}
          {data && data.kernelThreads > 0 ? (
            <label className="flex shrink-0 items-center justify-end gap-2.5 border-t border-line py-2 text-[13px] font-bold text-fg-2">
              Show kernel threads
              <Switch checked={showKernelThreads} onCheckedChange={onShowKernelThreads} aria-label="Show kernel threads" />
            </label>
          ) : null}
        </article>
        {selected ? <Details key={selected.pid} process={selected} owner={ownerOf(selected)} /> : null}
      </div>
    </>
  );
}
