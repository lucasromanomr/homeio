import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/server/modules/auth/api";
import { mediaErrorResponse } from "@/lib/server/modules/media/api-errors";
import { playMedia } from "@/lib/server/modules/media/service";

export const runtime = "nodejs";

const codecList = z.array(z.string().max(32)).max(40);
const bodySchema = z.object({
  path: z.string().min(1).max(4096),
  capabilities: z.object({
    direct: z.object({ containers: codecList, video: codecList, audio: codecList }),
    stream: z.object({ video: codecList }),
    hls: z.enum(["native", "mse", "none"]),
  }),
  start: z.number().min(0).max(1e7).optional(),
  audioStream: z.number().int().min(0).max(1000).optional(),
  avoid: z.enum(["direct", "copy"]).optional(),
  replaces: z.string().uuid().optional(),
});

/** POST: how to play a video (the file itself or a stream), starting the stream if needed. */
export async function POST(request: Request) {
  const apiSession = await requireApiSession(request);
  if (apiSession.response) return apiSession.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid playback request", code: "validation_error" }, { status: 400 });
  }
  try {
    const data = await playMedia(apiSession.session.userId, parsed.data);
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return mediaErrorResponse(error, "files.media.play");
  }
}
