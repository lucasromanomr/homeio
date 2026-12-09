import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/modules/system/backup-service", () => {
  class BackupSettingsValidationError extends Error {}
  return {
    BackupSettingsValidationError,
    updateSystemBackupSettings: vi.fn(),
  };
});

import { PUT } from "@/app/api/v1/system/backups/settings/route";
import {
  BackupSettingsValidationError,
  updateSystemBackupSettings,
} from "@/lib/server/modules/system/backup-service";

function putRequest(body: unknown) {
  return new NextRequest("http://localhost/api/v1/system/backups/settings", {
    method: "PUT",
    headers: {
      cookie: "homeio_session=session-token",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("PUT /api/v1/system/backups/settings", () => {
  it("updates backup settings for authenticated users", async () => {
    vi.mocked(updateSystemBackupSettings).mockResolvedValueOnce({
      enabled: true,
      frequency: "daily",
      dayOfWeek: "monday",
      time: "02:30",
      retentionCount: 14,
      scope: "full",
      excludedPaths: [],
    });

    const response = await PUT(
      new NextRequest("http://localhost/api/v1/system/backups/settings", {
        method: "PUT",
        headers: {
          cookie: "homeio_session=session-token",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          enabled: true,
          frequency: "daily",
          dayOfWeek: "monday",
          time: "02:30",
          retentionCount: 14,
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(updateSystemBackupSettings).toHaveBeenCalledWith({
      enabled: true,
      frequency: "daily",
      dayOfWeek: "monday",
      time: "02:30",
      retentionCount: 14,
    });
  });

  it("returns 400 for invalid payloads", async () => {

    const response = await PUT(
      new NextRequest("http://localhost/api/v1/system/backups/settings", {
        method: "PUT",
        headers: {
          cookie: "homeio_session=session-token",
          "content-type": "application/json",
        },
        body: JSON.stringify({ enabled: true }),
      }),
    );

    expect(response.status).toBe(400);
  });

  it("passes backup contents through", async () => {
    vi.mocked(updateSystemBackupSettings).mockImplementationOnce(async (input) => ({
      ...input,
      scope: input.scope ?? "full",
      excludedPaths: input.excludedPaths ?? [],
    }));

    const body = {
      enabled: false,
      frequency: "weekly",
      dayOfWeek: "sunday",
      time: "03:00",
      retentionCount: 7,
      scope: "full",
      excludedPaths: ["Downloads"],
    };
    const response = await PUT(putRequest(body));

    expect(response.status).toBe(200);
    expect(updateSystemBackupSettings).toHaveBeenLastCalledWith(body);
  });

  it("returns 400 when the service rejects the settings", async () => {
    vi.mocked(updateSystemBackupSettings).mockRejectedValueOnce(
      new BackupSettingsValidationError("\"../etc\" is not a folder inside the data root"),
    );

    const response = await PUT(
      putRequest({
        enabled: false,
        frequency: "weekly",
        dayOfWeek: "sunday",
        time: "03:00",
        retentionCount: 7,
        scope: "full",
        excludedPaths: ["../etc"],
      }),
    );

    expect(response.status).toBe(400);
  });
});
