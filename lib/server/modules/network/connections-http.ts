import "server-only";

import { NextResponse } from "next/server";
import { ConnectionsError } from "@/lib/server/modules/network/connections";
import { isNetworkHelperUnavailableError } from "@/lib/server/modules/network/helper-client";

export const NO_STORE = { "Cache-Control": "no-store" } as const;

/** The JSON answer for a failed Settings › Network › Connections call. */
export function connectionsErrorResponse(error: unknown) {
  if (error instanceof ConnectionsError) {
    return NextResponse.json({ error: error.message, code: "invalid_request" }, { status: error.statusCode, headers: NO_STORE });
  }
  if (isNetworkHelperUnavailableError(error)) {
    return NextResponse.json({ error: "Homeio cannot change the network here (no NetworkManager helper)", code: "helper_unavailable" }, { status: 503, headers: NO_STORE });
  }
  const helper = error as { name?: string; statusCode?: number; code?: string; message?: string };
  if (helper?.name === "NetworkHelperError" && typeof helper.statusCode === "number") {
    return NextResponse.json({ error: helper.message ?? "The network could not be changed", code: helper.code ?? "internal_error" }, { status: helper.statusCode, headers: NO_STORE });
  }
  return NextResponse.json({ error: error instanceof Error ? error.message : "The network could not be changed", code: "network_error" }, { status: 500, headers: NO_STORE });
}
