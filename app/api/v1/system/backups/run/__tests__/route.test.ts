import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/modules/system/backup-service", () => {
  class BackupAlreadyRunningError extends Error {}
  class BackupNotRunningError extends Error {}
  return {
    BackupAlreadyRunningError,
    BackupNotRunningError,
    cancelSystemBackup: vi.fn(),
    startSystemBackup: vi.fn(),
  };
});

import { DELETE, POST } from "@/app/api/v1/system/backups/run/route";
import {
  BackupAlreadyRunningError,
  BackupNotRunningError,
  cancelSystemBackup,
  startSystemBackup,
} from "@/lib/server/modules/system/backup-service";

function runRequest(method = "POST") {
  return new NextRequest("http://localhost/api/v1/system/backups/run", {
    method,
    headers: {
      cookie: "homeio_session=session-token",
    },
  });
}

describe("POST /api/v1/system/backups/run", () => {
  it("starts a backup in the background and returns 202", async () => {
    vi.mocked(startSystemBackup).mockResolvedValueOnce({
      accepted: true,
      startedAt: "2026-03-08T09:00:00.000Z",
    });

    const response = await POST(runRequest());
    const json = (await response.json()) as { data: { accepted: boolean; startedAt: string } };

    expect(response.status).toBe(202);
    expect(json.data.accepted).toBe(true);
    expect(json.data.startedAt).toBe("2026-03-08T09:00:00.000Z");
  });

  it("returns 409 while another backup is running", async () => {
    vi.mocked(startSystemBackup).mockRejectedValueOnce(new BackupAlreadyRunningError());

    const response = await POST(runRequest());

    expect(response.status).toBe(409);
  });
});

describe("DELETE /api/v1/system/backups/run", () => {
  it("asks the running backup to stop", async () => {
    vi.mocked(cancelSystemBackup).mockResolvedValueOnce(undefined);

    const response = await DELETE(runRequest("DELETE"));

    expect(response.status).toBe(202);
    expect(cancelSystemBackup).toHaveBeenCalled();
  });

  it("returns 409 when nothing is running", async () => {
    vi.mocked(cancelSystemBackup).mockRejectedValueOnce(new BackupNotRunningError());

    const response = await DELETE(runRequest("DELETE"));

    expect(response.status).toBe(409);
  });
});
