import { NextResponse } from "next/server";
import { handleApiAction } from "@/lib/server/http/api-route";
import { listSystemBackupFolders } from "@/lib/server/modules/system/backup-service";

export const runtime = "nodejs";

/** GET /api/v1/system/backups/folders — top-level folders of the data root with their sizes, to choose what a full backup skips. */
export async function GET(request: Request) {
  return handleApiAction(
    request,
    { action: "system.backups.folders.get", failure: "Failed to list the folders" },
    async () =>
      NextResponse.json({ data: await listSystemBackupFolders() }, { headers: { "Cache-Control": "no-store" } }),
  );
}
