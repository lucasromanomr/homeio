import { type NextRequest, NextResponse } from "next/server";
import { stat } from "node:fs/promises";
import { requireApiSession } from "@/lib/server/modules/auth/api";
import { getMimeTypeForExtension } from "@/lib/server/modules/files/service";
import { mediaErrorResponse } from "@/lib/server/modules/media/api-errors";
import { rangedFileResponse } from "@/lib/server/modules/media/file-stream";
import { audioForPlayback } from "@/lib/server/modules/media/service";

export const runtime = "nodejs";

/** GET ?path=…&accept=aac,mp3,flac: the song, or an AAC copy when the browser can't decode it. */
export async function GET(request: NextRequest) {
  const apiSession = await requireApiSession(request);
  if (apiSession.response) return apiSession.response;
  const filePath = request.nextUrl.searchParams.get("path");
  if (!filePath) return NextResponse.json({ error: "Missing file path", code: "invalid_path" }, { status: 400 });
  const accepted = (request.nextUrl.searchParams.get("accept") ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 20);
  try {
    const { file, converted } = await audioForPlayback(filePath, accepted);
    if (converted) {
      const info = await stat(converted);
      return rangedFileResponse({
        absolutePath: converted,
        size: info.size,
        contentType: "audio/mp4",
        rangeHeader: request.headers.get("range"),
      });
    }
    return rangedFileResponse({
      absolutePath: file.absolutePath,
      size: file.size,
      contentType: getMimeTypeForExtension(file.extension) ?? "application/octet-stream",
      rangeHeader: request.headers.get("range"),
    });
  } catch (error) {
    return mediaErrorResponse(error, "files.media.audio");
  }
}
