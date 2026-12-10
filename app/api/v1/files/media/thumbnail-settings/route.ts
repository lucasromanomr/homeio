import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/server/modules/auth/api";
import { readThumbnailMode, writeThumbnailMode } from "@/lib/server/modules/media/thumbnails";

export const runtime = "nodejs";

const bodySchema = z.object({ mode: z.enum(["off", "opened", "background"]) });

/** Settings › Storage › Video thumbnails in Files. */
export async function GET(request: Request) {
  const apiSession = await requireApiSession(request);
  if (apiSession.response) return apiSession.response;
  return NextResponse.json({ data: { mode: await readThumbnailMode() } }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: Request) {
  const apiSession = await requireApiSession(request);
  if (apiSession.response) return apiSession.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Expected { mode: off | opened | background }", code: "validation_error" }, { status: 400 });
  }
  await writeThumbnailMode(parsed.data.mode);
  return NextResponse.json({ data: { mode: parsed.data.mode } });
}
