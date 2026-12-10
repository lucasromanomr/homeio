import { requireApiSession } from "@/lib/server/modules/auth/api";
import { mediaErrorResponse } from "@/lib/server/modules/media/api-errors";
import { readMediaSessionFile } from "@/lib/server/modules/media/transcode-sessions";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string; file: string }> };

/** GET: the stream's playlist, init segment or a media segment. */
export async function GET(request: Request, { params }: Context) {
  const apiSession = await requireApiSession(request);
  if (apiSession.response) return apiSession.response;
  const { id, file } = await params;
  try {
    const { body, contentType } = await readMediaSessionFile(id, apiSession.session.userId, file);
    return new Response(typeof body === "string" ? body : new Uint8Array(body), {
      headers: { "Content-Type": contentType, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    return mediaErrorResponse(error, "files.media.session.file");
  }
}
