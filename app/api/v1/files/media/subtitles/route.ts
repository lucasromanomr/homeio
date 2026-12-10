import { type NextRequest, NextResponse } from "next/server";
import { requireApiSession } from "@/lib/server/modules/auth/api";
import { mediaErrorResponse } from "@/lib/server/modules/media/api-errors";
import { subtitleForPlayback } from "@/lib/server/modules/media/service";

export const runtime = "nodejs";

/** GET ?path=…&track=s3|fFilm.pt.srt: a subtitle track as WebVTT. */
export async function GET(request: NextRequest) {
  const apiSession = await requireApiSession(request);
  if (apiSession.response) return apiSession.response;
  const filePath = request.nextUrl.searchParams.get("path");
  const track = request.nextUrl.searchParams.get("track");
  if (!filePath || !track) {
    return NextResponse.json({ error: "Missing file path or track", code: "invalid_path" }, { status: 400 });
  }
  try {
    const vtt = await subtitleForPlayback(filePath, track);
    return new Response(vtt, { headers: { "Content-Type": "text/vtt; charset=utf-8", "Cache-Control": "no-store" } });
  } catch (error) {
    return mediaErrorResponse(error, "files.media.subtitles");
  }
}
