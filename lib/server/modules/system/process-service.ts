import "server-only";
import os from "node:os";
import si from "systeminformation";
import { serverEnv } from "@/lib/server/env";
import { createDemoProcessList } from "@/lib/server/modules/system/process-demo";
import { readProcProcesses } from "@/lib/server/modules/system/process-proc";
import { isContainerRuntime } from "@/lib/server/modules/system/update-service";
import type { HostProcess, HostProcessList } from "@/lib/shared/contracts/system";

/**
 * A guard, not a page size: the Monitor sorts and filters on its side, so it
 * needs the whole list (a home server has a few hundred processes, half of
 * them kernel threads it hides by default).
 */
const MAX_ROWS = 2_000;

function busiestFirst(a: HostProcess, b: HostProcess) {
  return b.cpu - a.cpu || b.memoryBytes - a.memoryBytes || a.pid - b.pid;
}

/** Where /proc can't be read (a Mac running the dev server), `ps` through systeminformation. */
async function listWithSystemInformation(): Promise<HostProcessList> {
  const data = await si.processes();
  const processes = data.list.map(
    (process): HostProcess => ({
      pid: process.pid,
      ppid: Number.isFinite(process.parentPid) ? process.parentPid : null,
      name: process.name,
      command: [process.path && !process.command.startsWith("/") ? `${process.path}/${process.command}` : process.command, process.params]
        .filter(Boolean)
        .join(" ")
        .trim(),
      user: process.user || null,
      state: process.state || null,
      cpu: Number.isFinite(process.cpu) ? Math.max(0, process.cpu) : 0,
      memoryBytes: Number.isFinite(process.memRss) ? process.memRss * 1024 : 0,
      startedAt: process.started || null,
      threads: null,
      containerId: null,
      containerName: null,
      kernelThread: false,
    }),
  );
  return {
    total: data.all,
    running: data.running,
    kernelThreads: 0,
    threads: null,
    cpu: Math.min(100, Math.round(processes.reduce((sum, p) => sum + p.cpu, 0) * 100) / 100),
    memoryBytes: processes.reduce((sum, p) => sum + p.memoryBytes, 0),
    memoryTotalBytes: os.totalmem(),
    cpuCount: os.cpus().length,
    processes,
    containerOnly: isContainerRuntime(),
  };
}

/**
 * Processes on the server, busiest first. In demo mode a made-up list, so a
 * public demo never shows its host's processes. On Linux /proc is read
 * directly: no `ps` to spawn (the Alpine image's BusyBox `ps` has no CPU
 * column), and CPU is measured between two readings.
 */
export async function listHostProcesses(): Promise<HostProcessList> {
  const list = serverEnv.DEMO_MODE ? createDemoProcessList() : ((await readProcProcesses()) ?? (await listWithSystemInformation()));
  return { ...list, processes: [...list.processes].sort(busiestFirst).slice(0, MAX_ROWS) };
}
