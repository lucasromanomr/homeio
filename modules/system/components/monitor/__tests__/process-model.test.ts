import { describe, expect, it } from "vitest";
import type { InstalledApp } from "@/lib/shared/contracts/apps";
import type { HostProcess } from "@/lib/shared/contracts/system";
import type { MonitorRow } from "@/modules/system/components/monitor/monitor-model";
import {
  defaultSortDirection,
  filterProcesses,
  formatCpu,
  formatStarted,
  processOwners,
  sortProcesses,
} from "@/modules/system/components/monitor/process-model";

function proc(pid: number, patch: Partial<HostProcess> = {}): HostProcess {
  return {
    pid,
    ppid: 1,
    name: `p${pid}`,
    command: "",
    user: "root",
    state: "sleeping",
    cpu: 0,
    memoryBytes: 0,
    startedAt: null,
    threads: 1,
    containerId: null,
    containerName: null,
    kernelThread: false,
    ...patch,
  };
}

const jellyfin = { id: "jellyfin", stackName: "jellyfin", containerName: "jellyfin", logoUrl: "https://x/jellyfin.png" } as InstalledApp;
const appRow = { key: "app:jellyfin", name: "Jellyfin", logoUrl: "https://x/jellyfin.png", app: jellyfin, containerName: "jellyfin" } as MonitorRow;
const bareRow = { key: "container:bbb", name: "watchtower", logoUrl: null, app: null, containerName: "watchtower" } as MonitorRow;

describe("process model", () => {
  it("sorts numbers busiest first and words A–Z, ties by memory then pid", () => {
    const list = [proc(3, { cpu: 1, memoryBytes: 10 }), proc(1, { cpu: 1, memoryBytes: 50 }), proc(2, { cpu: 5 })];
    expect(sortProcesses(list, "cpu", defaultSortDirection("cpu")).map((p) => p.pid)).toEqual([2, 1, 3]);
    expect(sortProcesses(list, "pid", defaultSortDirection("pid")).map((p) => p.pid)).toEqual([1, 2, 3]);
    expect(defaultSortDirection("name")).toBe("asc");
    expect(defaultSortDirection("memory")).toBe("desc");
  });

  it("finds a process's app from Docker's list, or from the name the server sent", () => {
    const processes = [
      proc(1, { containerId: "aaa", containerName: "jellyfin" }),
      proc(2, { containerId: "bbb" }),
      proc(3, { containerId: "ccc" }),
    ];
    const owners = processOwners(processes, { apps: [appRow], containers: [bareRow] });
    expect(owners.get("aaa")).toEqual({ label: "Jellyfin", containerName: "jellyfin", logoUrl: "https://x/jellyfin.png" });
    expect(owners.get("bbb")).toEqual({ label: "watchtower", containerName: "watchtower", logoUrl: null });
    // An id Docker doesn't list and the server didn't name stays unattributed.
    expect(owners.has("ccc")).toBe(false);
  });

  it("hides kernel threads unless asked and searches name, command, user, pid and app", () => {
    const processes = [proc(1, { name: "ffmpeg", containerId: "aaa", containerName: "jellyfin" }), proc(2, { name: "kthreadd", kernelThread: true }), proc(30, { user: "postgres" })];
    const owners = processOwners(processes, { apps: [appRow], containers: [] });
    expect(filterProcesses(processes, { query: "", showKernelThreads: false }).map((p) => p.pid)).toEqual([1, 30]);
    expect(filterProcesses(processes, { query: "", showKernelThreads: true })).toHaveLength(3);
    expect(filterProcesses(processes, { query: "jelly", showKernelThreads: false, owners }).map((p) => p.pid)).toEqual([1]);
    expect(filterProcesses(processes, { query: "postgres", showKernelThreads: false }).map((p) => p.pid)).toEqual([30]);
    expect(filterProcesses(processes, { query: "30", showKernelThreads: false }).map((p) => p.pid)).toEqual([30]);
  });

  it("formats CPU and start times", () => {
    expect(formatCpu(0)).toBe("0.0%");
    expect(formatCpu(0.04)).toBe("<0.1%");
    expect(formatCpu(12.345)).toBe("12.3%");
    expect(formatStarted(null)).toBeNull();
    expect(formatStarted("2026-11-08 20:00:00")).toBe("2026-11-08 20:00:00");
    expect(formatStarted("2026-11-08T20:00:00.000Z")).toMatch(/2026/);
  });
});
