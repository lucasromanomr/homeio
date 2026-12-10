import { type NextRequest, NextResponse } from "next/server";
import { handleApiAction } from "@/lib/server/http/api-route";
import { serverEnv } from "@/lib/server/env";
import { fileReadableStream, rangedFileResponse } from "@/lib/server/modules/media/file-stream";
import {
  FileServiceError,
  readFileForViewer,
  resolveReadableFileAbsolutePath,
} from "@/lib/server/modules/files/service";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  return handleApiAction(
    request,
    {
      action: "files.asset.get",
      failure: "Unable to stream file asset",
      failureCode: "internal_error",
      knownErrors: [FileServiceError],
    },
    async () => {
      const filePath = request.nextUrl.searchParams.get("path");
      if (!filePath) {
        return NextResponse.json(
          {
            error: "Missing file path",
            code: "invalid_path",
          },
          { status: 400 },
        );
      }

      const details = await readFileForViewer({
        path: filePath,
        includeHidden: serverEnv.FILES_ALLOW_HIDDEN,
      });
      if (
        details.mode !== "image" &&
        details.mode !== "pdf" &&
        details.mode !== "video" &&
        details.mode !== "audio"
      ) {
        return NextResponse.json(
          {
            error: "Unsupported asset preview type",
            code: "unsupported_file",
          },
          {
            status: 415,
          },
        );
      }

      const resolved = await resolveReadableFileAbsolutePath({
        path: filePath,
        includeHidden: serverEnv.FILES_ALLOW_HIDDEN,
      });

      // Video and audio answer Range requests so the browser can seek
      // without downloading the whole file first.
      if (details.mode === "video" || details.mode === "audio") {
        return rangedFileResponse({
          absolutePath: resolved.absolutePath,
          size: details.sizeBytes,
          contentType: details.mimeType ?? "application/octet-stream",
          rangeHeader: request.headers.get("range"),
        });
      }

      return new NextResponse(fileReadableStream(resolved.absolutePath), {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
          "Content-Type": details.mimeType ?? "application/octet-stream",
          "Content-Length": String(details.sizeBytes),
          "X-Content-Type-Options": "nosniff",
        },
      });
    },
  );
}
