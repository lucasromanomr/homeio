import { NextResponse } from "next/server";
import { requireElevatedSession } from "@/lib/server/modules/auth/api";
import { checkSsid, forgetWifi } from "@/lib/server/modules/network/connections";
import { connectionsErrorResponse, NO_STORE } from "@/lib/server/modules/network/connections-http";

export const runtime = "nodejs";

/** POST { ssid } — forget a saved Wi-Fi network. Refused when the server is only online through it. */
export async function POST(request: Request) {
  const apiSession = await requireElevatedSession(request);
  if (apiSession.response) return apiSession.response;
  const body = (await request.json().catch(() => ({}))) as { ssid?: unknown };
  try {
    return NextResponse.json({ data: await forgetWifi(checkSsid(body.ssid)) }, { headers: NO_STORE });
  } catch (error) {
    return connectionsErrorResponse(error);
  }
}
