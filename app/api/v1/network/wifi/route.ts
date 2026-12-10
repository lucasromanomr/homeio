import { NextResponse } from "next/server";
import { requireElevatedSession } from "@/lib/server/modules/auth/api";
import { setWifiEnabled } from "@/lib/server/modules/network/connections";
import { connectionsErrorResponse, NO_STORE } from "@/lib/server/modules/network/connections-http";

export const runtime = "nodejs";

/** PUT { enabled } — turns the Wi-Fi radio on or off. Off is refused when Wi-Fi is the only connection, and undone unless confirmed. */
export async function PUT(request: Request) {
  const apiSession = await requireElevatedSession(request);
  if (apiSession.response) return apiSession.response;
  const body = (await request.json().catch(() => ({}))) as { enabled?: unknown };
  if (typeof body.enabled !== "boolean") {
    return NextResponse.json({ error: "enabled must be true or false", code: "invalid_request" }, { status: 400 });
  }
  try {
    return NextResponse.json({ data: await setWifiEnabled(body.enabled) }, { headers: NO_STORE });
  } catch (error) {
    return connectionsErrorResponse(error);
  }
}
