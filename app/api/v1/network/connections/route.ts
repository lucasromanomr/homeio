import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/server/modules/auth/api";
import { getConnections } from "@/lib/server/modules/network/connections";
import { connectionsErrorResponse, NO_STORE } from "@/lib/server/modules/network/connections-http";

export const runtime = "nodejs";

/** GET — the wired and Wi-Fi connections, which one is the main one, and saved Wi-Fi networks. */
export async function GET(request: Request) {
  const apiSession = await requireApiSession(request);
  if (apiSession.response) return apiSession.response;
  try {
    return NextResponse.json({ data: await getConnections() }, { headers: NO_STORE });
  } catch (error) {
    return connectionsErrorResponse(error);
  }
}
