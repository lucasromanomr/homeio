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
  BackupUnavailableError,
  cancelSystemBackup,
  startSystemBackup,
} from "@/lib/server/modules/system/backup-service";
import { isCommandMissing } from "@/lib/server/platform/process";
import { requireApiSession } from "@/lib/server/modules/auth/api";

export const runtime = "nodejs";

/**
 * POST /api/v1/system/backups/run — starts a backup and answers at once (202).
 * The run goes on in the background; GET /api/v1/system/backups says how far
 * it got (`run`) and how it ended (`run.lastResult`).
 */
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
        const accepted = await startSystemBackup();

        logServerAction({
          layer: "api",
          action: "system.backups.run.post.started",
          status: "success",
          requestId,
          message: "System backup started",
          meta: { userId: session.userId, username: session.username, runId: accepted.runId },
        });

        return NextResponse.json({ data: accepted }, { status: 202 });
      },
    );
  } catch (error) {
    if (error instanceof BackupAlreadyRunningError) {
      return NextResponse.json({ error: error.message, code: "already_running" }, { status: 409 });
    }
    // A missing tool is a fact about this host, not a server fault: say which
    // one, so the answer is "not here" rather than "try again".
    if (error instanceof BackupUnavailableError || isCommandMissing(error)) {
      return NextResponse.json(
        { error: (error as Error).message, code: "unavailable_on_host" },
        { status: 409 },
      );
    }

    logServerAction({
      level: "error",
      layer: "api",
      action: "system.backups.run.post.response",
      status: "error",
      requestId,
      message: "Failed to start system backup",
      error,
    });

    return NextResponse.json({ error: "Failed to run backup" }, { status: 500 });
  }
}

/**
 * DELETE /api/v1/system/backups/run[?runId=…] — asks the running backup to
 * stop. It removes what it wrote and reports "cancelled" within seconds.
 */
export async function DELETE(request: NextRequest) {
  const apiSession = await requireApiSession(request);
  if (apiSession.response) return apiSession.response;
  const requestId = createRequestId();
  const runId = request.nextUrl.searchParams.get("runId") ?? undefined;

  try {
    await cancelSystemBackup(runId);
    logServerAction({
      layer: "api",
      action: "system.backups.run.delete",
      status: "success",
      requestId,
      message: "Backup cancel requested",
      meta: { userId: apiSession.session.userId, runId },
    });
    return NextResponse.json({ data: { cancelRequested: true } }, { status: 202 });
  } catch (error) {
    if (error instanceof BackupNotRunningError) {
      return NextResponse.json({ error: error.message, code: "not_running" }, { status: 409 });
    }
    logServerAction({
      level: "error",
      layer: "api",
      action: "system.backups.run.delete",
      status: "error",
      requestId,
      message: "Failed to cancel the backup",
      error,
    });
    return NextResponse.json({ error: "Failed to cancel the backup" }, { status: 500 });
  }
}
