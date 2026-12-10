import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/server/modules/auth/api";
import { confirmConnectionsChange } from "@/lib/server/modules/network/connections";
import { connectionsErrorResponse, NO_STORE } from "@/lib/server/modules/network/connections-http";

export const runtime = "nodejs";

/** POST { token } — the browser reached the server after a change: keep it. */
export async function POST(request: Request) {
  const apiSession = await requireApiSession(request);
  if (apiSession.response) return apiSession.response;
  const body = (await request.json().catch(() => ({}))) as { token?: unknown };
  const token = typeof body.token === "string" ? body.token : "";
  if (!/^[0-9a-f-]{36}$/i.test(token)) return NextResponse.json({ error: "Invalid token", code: "invalid_request" }, { status: 400 });
  try {
    return NextResponse.json({ data: await confirmConnectionsChange(token) }, { headers: NO_STORE });
  } catch (error) {
    return connectionsErrorResponse(error);
  }
}
