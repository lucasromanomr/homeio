import { NextResponse } from "next/server";
import { createRequestId, logServerAction, withServerTiming } from "@/lib/server/logging/logger";
import { requireApiSession } from "@/lib/server/modules/auth/api";
import { listSystemBackupFolders } from "@/lib/server/modules/system/backup-service";

export const runtime = "nodejs";

/** GET /api/v1/system/backups/folders — top-level folders of the data root with their sizes, to choose what a full backup skips. */
export async function GET(request: Request) {
  const apiSession = await requireApiSession(request);
  if (apiSession.response) return apiSession.response;
  const requestId = createRequestId();

  try {
    return await withServerTiming({ layer: "api", action: "system.backups.folders.get", requestId }, async () =>
      NextResponse.json({ data: await listSystemBackupFolders() }, { headers: { "Cache-Control": "no-store" } }),
    );
  } catch (error) {
    logServerAction({ level: "error", layer: "api", action: "system.backups.folders.get", status: "error", requestId, message: "Failed to list backup folders", error });
    return NextResponse.json({ error: "Failed to list the folders" }, { status: 500 });
  }
}
