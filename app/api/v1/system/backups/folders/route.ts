import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  createRequestId,
  logServerAction,
  withServerTiming,
} from "@/lib/server/logging/logger";
import { listSystemBackupFolders } from "@/lib/server/modules/system/backup-service";
import { requireApiSession } from "@/lib/server/modules/auth/api";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const apiSession = await requireApiSession(request);
  if (apiSession.response) return apiSession.response;
  const requestId = createRequestId();

  try {
    return await withServerTiming(
      {
        layer: "api",
        action: "system.backups.folders.get",
        requestId,
      },
      async () => {
        const session = apiSession.session;

        const folders = await listSystemBackupFolders();

        logServerAction({
          layer: "api",
          action: "system.backups.folders.get.read",
          status: "success",
          requestId,
          message: "Listed data root folders for backups",
          meta: {
            userId: session.userId,
            username: session.username,
            folderCount: folders.folders.length,
            sizesComplete: folders.sizesComplete,
          },
        });

        return NextResponse.json({ data: folders });
      },
    );
  } catch (error) {
    logServerAction({
      level: "error",
      layer: "api",
      action: "system.backups.folders.get.response",
      status: "error",
      requestId,
      message: "Failed to list backup folders",
      error,
    });

    return NextResponse.json({ error: "Failed to list folders" }, { status: 500 });
  }
}
