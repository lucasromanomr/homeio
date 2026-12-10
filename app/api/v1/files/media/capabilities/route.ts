import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/server/modules/auth/api";
import { detectMediaHardware, publicCapabilities } from "@/lib/server/modules/media/hardware";

export const runtime = "nodejs";

/** GET: ffmpeg version and the video encoder this server uses (GPU or CPU). */
export async function GET(request: Request) {
  const apiSession = await requireApiSession(request);
  if (apiSession.response) return apiSession.response;
  const data = publicCapabilities(await detectMediaHardware());
  return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
}
