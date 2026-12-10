import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/server/modules/auth/api";
import { createRequestId, logServerAction } from "@/lib/server/logging/logger";
import {
  getFilesSidebarPlaces,
  saveFilesSidebarPlaces,
} from "@/lib/server/modules/files/sidebar-places-repository";

export const runtime = "nodejs";

/** The signed-in person's Files sidebar: places they hid and folders they added. */
export async function GET(request: Request) {
  const apiSession = await requireApiSession(request);
  if (apiSession.response) return apiSession.response;
  const requestId = createRequestId();

  try {
    const data = await getFilesSidebarPlaces(apiSession.session.userId);
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logServerAction({
      level: "error",
      layer: "api",
      action: "files.places.get",
      status: "error",
      requestId,
      message: "Failed to load the Files sidebar",
      error,
    });
    return NextResponse.json({ error: "Failed to load the Files sidebar" }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const apiSession = await requireApiSession(request);
  if (apiSession.response) return apiSession.response;
  const requestId = createRequestId();

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid sidebar payload" }, { status: 400 });
  }

  try {
    const data = await saveFilesSidebarPlaces(apiSession.session.userId, body);
    return NextResponse.json({ data });
  } catch (error) {
    logServerAction({
      level: "error",
      layer: "api",
      action: "files.places.put",
      status: "error",
      requestId,
      message: "Failed to save the Files sidebar",
      error,
    });
    return NextResponse.json({ error: "Failed to save the Files sidebar" }, { status: 500 });
  }
}
