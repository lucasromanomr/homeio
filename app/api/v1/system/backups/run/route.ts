import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  createRequestId,
  logServerAction,
  withServerTiming,
} from "@/lib/server/logging/logger";
import {
  BackupAlreadyRunningError,
  BackupNotRunningError,
  cancelSystemBackup,
  startSystemBackup,
} from "@/lib/server/modules/system/backup-service";
import { requireApiSession } from "@/lib/server/modules/auth/api";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const apiSession = await requireApiSession(request);
  if (apiSession.response) return apiSession.response;
  const requestId = createRequestId();

  try {
    return await withServerTiming(
      {
        layer: "api",
        action: "system.backups.run.post",
        requestId,
      },
      async () => {
        const session = apiSession.session;

        try {
          // The backup runs on its own; the client follows it through the
          // snapshot's run status instead of holding this request open.
          const accepted = await startSystemBackup();

          logServerAction({
            layer: "api",
            action: "system.backups.run.post.started",
            status: "success",
            requestId,
            message: "System backup started",
            meta: {
              userId: session.userId,
              username: session.username,
              startedAt: accepted.startedAt,
            },
          });

          return NextResponse.json({ data: accepted }, { status: 202 });
        } catch (error) {
          if (error instanceof BackupAlreadyRunningError) {
            return NextResponse.json({ error: error.message }, { status: 409 });
          }
          throw error;
        }
      },
    );
  } catch (error) {
    logServerAction({
      level: "error",
      layer: "api",
      action: "system.backups.run.post.response",
      status: "error",
      requestId,
      message: "Failed to run system backup",
      error,
    });

    return NextResponse.json({ error: "Failed to run backup" }, { status: 500 });
  }
}

/** Cancels the running backup; it stops within a few seconds and keeps nothing. */
export async function DELETE(request: NextRequest) {
  const apiSession = await requireApiSession(request);
  if (apiSession.response) return apiSession.response;
  const requestId = createRequestId();

  try {
    await cancelSystemBackup();
    logServerAction({
      layer: "api",
      action: "system.backups.run.delete",
      status: "success",
      requestId,
      message: "System backup cancel requested",
      meta: { userId: apiSession.session.userId, username: apiSession.session.username },
    });
    return NextResponse.json({ data: { cancelRequested: true } }, { status: 202 });
  } catch (error) {
    if (error instanceof BackupNotRunningError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    logServerAction({
      level: "error",
      layer: "api",
      action: "system.backups.run.delete",
      status: "error",
      requestId,
      message: "Failed to cancel system backup",
      error,
    });
    return NextResponse.json({ error: "Failed to cancel backup" }, { status: 500 });
  }
}
