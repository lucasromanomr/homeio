import { beforeEach, describe, expect, it, vi } from "vitest";

const { processesMock, readProcMock, env } = vi.hoisted(() => ({
  processesMock: vi.fn(),
  readProcMock: vi.fn(),
  env: { DEMO_MODE: false },
}));

vi.mock("server-only", () => ({}));
vi.mock("systeminformation", () => ({ default: { processes: processesMock } }));
vi.mock("@/lib/server/env", () => ({ serverEnv: env }));
vi.mock("@/lib/server/modules/system/update-service", () => ({ isContainerRuntime: () => false }));
vi.mock("@/lib/server/modules/system/process-proc", () => ({ readProcProcesses: readProcMock }));

import { listHostProcesses } from "@/lib/server/modules/system/process-service";
import type { HostProcess, HostProcessList } from "@/lib/shared/contracts/system";

function siProc(pid: number, cpu: number, memRss: number, extra: Record<string, unknown> = {}) {
  return { pid, parentPid: 1, name: `p${pid}`, command: `p${pid}`, params: "", path: "", user: "root", state: "sleeping", cpu, memRss, started: "2026-11-08 20:00:00", ...extra };
}

function row(pid: number, cpu: number, memoryBytes: number, extra: Partial<HostProcess> = {}): HostProcess {
  return {
    pid,
    ppid: 1,
    name: `p${pid}`,
    command: "",
    user: "root",
    state: "sleeping",
    cpu,
    memoryBytes,
    startedAt: null,
    threads: 1,
    containerId: null,
    containerName: null,
    kernelThread: false,
    ...extra,
  };
}

describe("listHostProcesses", () => {
  beforeEach(() => {
    processesMock.mockReset();
    readProcMock.mockReset();
    env.DEMO_MODE = false;
  });

  it("reads /proc and sorts busiest first, keeping every row", async () => {
    const processes = [row(1, 0, 10), row(2, 4, 5), row(3, 4, 50), row(4, 0, 10, { kernelThread: true })];
    readProcMock.mockResolvedValue({
      total: 4,
      running: 0,
      kernelThreads: 1,
      threads: 4,
      cpu: 8,
      memoryBytes: 75,
      memoryTotalBytes: 1000,
      cpuCount: 2,
      processes,
      containerOnly: false,
    } satisfies HostProcessList);

    const result = await listHostProcesses();

    expect(result.processes.map((p) => p.pid)).toEqual([3, 2, 1, 4]);
    expect(result.kernelThreads).toBe(1);
    expect(processesMock).not.toHaveBeenCalled();
  });

  it("falls back to systeminformation where /proc can't be read", async () => {
    readProcMock.mockResolvedValue(null);
    const list = Array.from({ length: 200 }, (_, i) => siProc(i + 1, 0, i));
    list.push(siProc(999, 42.5, 2048, { command: "/usr/bin/node", params: "server.js" }));
    processesMock.mockResolvedValue({ all: 201, running: 3, list });

    const result = await listHostProcesses();

    expect(result.total).toBe(201);
    expect(result.processes).toHaveLength(201);
    expect(result.processes[0]).toMatchObject({ pid: 999, cpu: 42.5, memoryBytes: 2048 * 1024, command: "/usr/bin/node server.js", threads: null, kernelThread: false });
    // Same CPU: more memory first.
    expect(result.processes[1]!.pid).toBe(200);
    expect(result.containerOnly).toBe(false);
    expect(result.threads).toBeNull();
  });

  it("never reads the host in demo mode", async () => {
    env.DEMO_MODE = true;

    const result = await listHostProcesses();

    expect(readProcMock).not.toHaveBeenCalled();
    expect(processesMock).not.toHaveBeenCalled();
    expect(result.total).toBe(result.processes.length);
    expect(result.memoryBytes).toBe(result.processes.reduce((sum, p) => sum + p.memoryBytes, 0));
    expect(new Set(result.processes.map((p) => p.pid)).size).toBe(result.processes.length);
    expect(result.kernelThreads).toBe(result.processes.filter((p) => p.kernelThread).length);
    // Some rows belong to the demo apps' containers, so the Monitor shows their icons.
    expect(result.processes.some((p) => p.containerName === "jellyfin" && p.containerId?.length === 64)).toBe(true);
  });
});
