import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/modules/system/backup-service", () => {
  class BackupAlreadyRunningError extends Error {}
  class BackupNotRunningError extends Error {}
  class BackupUnavailableError extends Error {}
  return {
    startSystemBackup: vi.fn(),
    cancelSystemBackup: vi.fn(),
    BackupAlreadyRunningError,
    BackupNotRunningError,
    BackupUnavailableError,
  };
});

import { DELETE, POST } from "@/app/api/v1/system/backups/run/route";
import {
  BackupAlreadyRunningError,
  BackupNotRunningError,
  BackupUnavailableError,
  cancelSystemBackup,
  startSystemBackup,
} from "@/lib/server/modules/system/backup-service";
import { ProcessError } from "@/lib/server/platform/process";

function post() {
  return POST(
    new NextRequest("http://localhost/api/v1/system/backups/run", {
      method: "POST",
      headers: { cookie: "homeio_session=session-token" },
    }),
  );
}

function cancel(query = "") {
  return DELETE(
    new NextRequest(`http://localhost/api/v1/system/backups/run${query}`, {
      method: "DELETE",
      headers: { cookie: "homeio_session=session-token" },
    }),
  );
}

describe("POST /api/v1/system/backups/run", () => {
  beforeEach(() => vi.mocked(startSystemBackup).mockReset());

  it("starts the backup in the background and answers 202 with the run", async () => {
    vi.mocked(startSystemBackup).mockResolvedValueOnce({ accepted: true, runId: "run-1", startedAt: "2026-03-08T09:00:00.000Z" });

    const response = await post();
    const json = (await response.json()) as { data: { accepted: boolean; runId: string } };

    expect(response.status).toBe(202);
    expect(json.data).toEqual({ accepted: true, runId: "run-1", startedAt: "2026-03-08T09:00:00.000Z" });
  });

  it("answers 409 while another backup runs", async () => {
    vi.mocked(startSystemBackup).mockRejectedValueOnce(new BackupAlreadyRunningError("A backup is already running"));

    const response = await post();

    expect(response.status).toBe(409);
    expect(((await response.json()) as { code: string }).code).toBe("already_running");
  });

  it("says which tool is missing, as a 409, when this host cannot back up", async () => {
    vi.mocked(startSystemBackup).mockRejectedValueOnce(new BackupUnavailableError("Backing up needs pg_dump, which is not installed on this host."));
    const response = await post();
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "Backing up needs pg_dump, which is not installed on this host.", code: "unavailable_on_host" });

    vi.mocked(startSystemBackup).mockRejectedValueOnce(
      new ProcessError("pg_dump", Object.assign(new Error("spawn pg_dump ENOENT"), { code: "ENOENT" })),
    );
    const missing = await post();
    expect(missing.status).toBe(409);
  });

  it("keeps a real failure a 500", async () => {
    vi.mocked(startSystemBackup).mockRejectedValueOnce(new Error("disk full"));

    const response = await post();

    expect(response.status).toBe(500);
  });
});

describe("DELETE /api/v1/system/backups/run", () => {
  beforeEach(() => vi.mocked(cancelSystemBackup).mockReset());

  it("asks the named run to stop", async () => {
    vi.mocked(cancelSystemBackup).mockResolvedValueOnce(undefined);

    const response = await cancel("?runId=run-1");

    expect(response.status).toBe(202);
    expect(cancelSystemBackup).toHaveBeenCalledWith("run-1");
  });

  it("answers 409 when nothing runs", async () => {
    vi.mocked(cancelSystemBackup).mockRejectedValueOnce(new BackupNotRunningError("No backup is running"));

    const response = await cancel();

    expect(response.status).toBe(409);
  });
});
