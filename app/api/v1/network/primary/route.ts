import { NextResponse } from "next/server";
import { requireElevatedSession } from "@/lib/server/modules/auth/api";
import { checkIface, setPrimaryConnection } from "@/lib/server/modules/network/connections";
import { connectionsErrorResponse, NO_STORE } from "@/lib/server/modules/network/connections-http";

export const runtime = "nodejs";

/**
 * PUT { iface: "eth0" | null } — needs the password again. null lets the
 * system decide (cable first). Answers with a change to confirm through
 * POST /api/v1/network/confirm, or it is undone.
 */
export async function PUT(request: Request) {
  const apiSession = await requireElevatedSession(request);
  if (apiSession.response) return apiSession.response;
  const body = (await request.json().catch(() => ({}))) as { iface?: unknown };
  try {
    return NextResponse.json({ data: await setPrimaryConnection(checkIface(body.iface)) }, { headers: NO_STORE });
  } catch (error) {
    return connectionsErrorResponse(error);
  }
}
