import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/server/modules/auth/api";
import { mediaErrorResponse } from "@/lib/server/modules/media/api-errors";
import { mediaSessionStatus, stopMediaSession } from "@/lib/server/modules/media/transcode-sessions";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

/** GET: heartbeat + how much of the stream is ready (the player polls it while open). */
export async function GET(request: Request, { params }: Context) {
  const apiSession = await requireApiSession(request);
  if (apiSession.response) return apiSession.response;
  try {
    const data = await mediaSessionStatus((await params).id, apiSession.session.userId);
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return mediaErrorResponse(error, "files.media.session.status");
  }
}

async function stop(request: Request, { params }: Context) {
  const apiSession = await requireApiSession(request);
  if (apiSession.response) return apiSession.response;
  await stopMediaSession((await params).id, apiSession.session.userId);
  return new NextResponse(null, { status: 204 });
}

/** DELETE: the player closed; ffmpeg is stopped and its files removed. */
export const DELETE = stop;
/** POST: same as DELETE, for navigator.sendBeacon when the page goes away. */
export const POST = stop;
