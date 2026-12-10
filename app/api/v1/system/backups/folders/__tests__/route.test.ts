import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/modules/system/backup-service", () => ({
  listSystemBackupFolders: vi.fn(async () => ({
    dataRoot: "/DATA",
    folders: [
      { path: "AppData", sizeBytes: 2048, usedByApps: true },
      { path: "Downloads", sizeBytes: null, usedByApps: false },
    ],
    sizesComplete: false,
  })),
}));

import { GET } from "@/app/api/v1/system/backups/folders/route";

describe("GET /api/v1/system/backups/folders", () => {
  it("lists the data root's folders for a signed-in user", async () => {
    const response = await GET(new Request("http://localhost/api/v1/system/backups/folders", { headers: { cookie: "homeio_session=session-token" } }));
    const json = (await response.json()) as { data: { folders: { path: string }[]; sizesComplete: boolean } };

    expect(response.status).toBe(200);
    expect(json.data.folders.map((folder) => folder.path)).toEqual(["AppData", "Downloads"]);
    expect(json.data.sizesComplete).toBe(false);
  });

});
