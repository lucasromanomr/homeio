import { NextResponse } from "next/server";
import { requireElevatedSession } from "@/lib/server/modules/auth/api";
import { checkPassword, checkSsid, joinWifi } from "@/lib/server/modules/network/connections";
import { connectionsErrorResponse, NO_STORE } from "@/lib/server/modules/network/connections-http";

export const runtime = "nodejs";

/** POST { ssid, password? } — join a Wi-Fi network; answers once the server is on it, with a change to confirm. */
export async function POST(request: Request) {
  const apiSession = await requireElevatedSession(request);
  if (apiSession.response) return apiSession.response;
  const body = (await request.json().catch(() => ({}))) as { ssid?: unknown; password?: unknown };
  try {
    return NextResponse.json({ data: await joinWifi(checkSsid(body.ssid), checkPassword(body.password)) }, { headers: NO_STORE });
  } catch (error) {
    return connectionsErrorResponse(error);
  }
}
