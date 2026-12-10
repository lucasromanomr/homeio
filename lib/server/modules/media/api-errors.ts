import "server-only";

import { NextResponse } from "next/server";
import { logServerAction } from "@/lib/server/logging/logger";
import { FileServiceError } from "@/lib/server/modules/files/service";
import { MediaError } from "@/lib/server/modules/media/service";
import { MediaSessionError } from "@/lib/server/modules/media/transcode-sessions";

/** Maps file, media and session errors to JSON responses; anything else is a 500. */
export function mediaErrorResponse(error: unknown, action: string) {
  if (error instanceof FileServiceError || error instanceof MediaError || error instanceof MediaSessionError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.statusCode });
  }
  logServerAction({
    level: "error",
    layer: "api",
    action,
    status: "error",
    message: "Media request failed",
    error,
  });
  return NextResponse.json({ error: "Media request failed", code: "internal_error" }, { status: 500 });
}
