import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/modules/system/backup-service", () => ({
  updateSystemBackupSettings: vi.fn(),
  BackupSettingsValidationError: class BackupSettingsValidationError extends Error {},
}));

import { PUT } from "@/app/api/v1/system/backups/settings/route";
import { BackupSettingsValidationError, updateSystemBackupSettings } from "@/lib/server/modules/system/backup-service";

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

  it("passes the contents on, and answers 400 for a folder outside the data root", async () => {
    const body = { enabled: false, frequency: "weekly", dayOfWeek: "sunday", time: "03:00", retentionCount: 7, scope: "full", excludedPaths: ["Downloads"] };
    vi.mocked(updateSystemBackupSettings).mockResolvedValueOnce({ ...body, frequency: "weekly", dayOfWeek: "sunday", scope: "full" });
    const request = (payload: unknown) =>
      PUT(
        new NextRequest("http://localhost/api/v1/system/backups/settings", {
          method: "PUT",
          headers: { cookie: "homeio_session=session-token", "content-type": "application/json" },
          body: JSON.stringify(payload),
        }),
      );

    expect((await request(body)).status).toBe(200);
    expect(updateSystemBackupSettings).toHaveBeenLastCalledWith(body);

    vi.mocked(updateSystemBackupSettings).mockRejectedValueOnce(new BackupSettingsValidationError('"../etc" is not a folder inside the data root'));
    const refused = await request({ ...body, excludedPaths: ["../etc"] });
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toContain("not a folder inside the data root");

    expect((await request({ ...body, excludedPaths: "Downloads" })).status).toBe(400);
  });
});
