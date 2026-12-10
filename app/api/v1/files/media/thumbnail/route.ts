import { type NextRequest, NextResponse } from "next/server";
import { stat } from "node:fs/promises";
import { requireApiSession } from "@/lib/server/modules/auth/api";
import { mediaErrorResponse } from "@/lib/server/modules/media/api-errors";
import { fileReadableStream } from "@/lib/server/modules/media/file-stream";
import { resolveMediaFile } from "@/lib/server/modules/media/service";
import { existingThumbnail, readThumbnailMode, requestThumbnail } from "@/lib/server/modules/media/thumbnails";

export const runtime = "nodejs";

/**
 * GET ?path=…: a video's thumbnail (JPEG), or 204 when there is none yet.
 * With thumbnails for every video, a missing one is queued for the background pass.
 */
export async function GET(request: NextRequest) {
  const apiSession = await requireApiSession(request);
  if (apiSession.response) return apiSession.response;
  const filePath = request.nextUrl.searchParams.get("path");
  if (!filePath) return NextResponse.json({ error: "Missing file path", code: "invalid_path" }, { status: 400 });
  try {
    const mode = await readThumbnailMode();
    if (mode === "off") return new Response(null, { status: 204 });
    const file = await resolveMediaFile(filePath);
    const thumbnail = existingThumbnail(file.absolutePath, file.fingerprint);
    if (!thumbnail) {
      if (mode === "background") requestThumbnail(file.absolutePath, file.fingerprint, { background: true });
      return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    }
    const info = await stat(thumbnail);
    return new Response(fileReadableStream(thumbnail), {
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Length": String(info.size),
        // The URL carries the file's modification time, so a cached copy is never stale.
        "Cache-Control": "private, max-age=604800",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return mediaErrorResponse(error, "files.media.thumbnail");
  }
}
