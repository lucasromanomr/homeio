import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/modules/system/backup-service", () => ({
  listSystemBackupFolders: vi.fn(),
}));

import { GET } from "@/app/api/v1/system/backups/folders/route";
import { listSystemBackupFolders } from "@/lib/server/modules/system/backup-service";

describe("GET /api/v1/system/backups/folders", () => {
  it("lists data root folders with their sizes", async () => {
    vi.mocked(listSystemBackupFolders).mockResolvedValueOnce({
      dataRoot: "/DATA",
      folders: [{ path: "Downloads", sizeBytes: 1024, usedByApps: false }],
      sizesComplete: true,
    });

    const response = await GET(
      new NextRequest("http://localhost/api/v1/system/backups/folders", {
        headers: { cookie: "homeio_session=session-token" },
      }),
    );
    const json = (await response.json()) as { data: { folders: { path: string }[] } };

    expect(response.status).toBe(200);
    expect(json.data.folders[0]?.path).toBe("Downloads");
  });
});
