import "server-only";

import { open } from "node:fs/promises";

export type ByteRange = { start: number; end: number };

/**
 * Parses a `Range: bytes=…` header for a file of `size` bytes. Returns null
 * when there is no usable header (send the whole file) and "unsatisfiable"
 * for a range outside the file (answer 416). Only the first range of a
 * multi-range request is honoured, as browsers never send more for media.
 */
export function parseByteRange(header: string | null, size: number): ByteRange | null | "unsatisfiable" {
  if (!header) return null;
  const match = /^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*(?:,.*)?$/i.exec(header);
  if (!match) return null;
  const [, rawStart = "", rawEnd = ""] = match;
  if (rawStart === "" && rawEnd === "") return null;
  if (size <= 0) return "unsatisfiable";

  if (rawStart === "") {
    // bytes=-500: the last 500 bytes.
    const suffix = Number.parseInt(rawEnd, 10);
    if (suffix <= 0) return "unsatisfiable";
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }

  const start = Number.parseInt(rawStart, 10);
  if (start >= size) return "unsatisfiable";
  const end = rawEnd === "" ? size - 1 : Math.min(Number.parseInt(rawEnd, 10), size - 1);
  if (end < start) return "unsatisfiable";
  return { start, end };
}

const CHUNK = 256 * 1024;

/**
 * A pull-based web stream over part of a file. It reads only when the client
 * asks for more and closes the file when the client goes away (seeking makes
 * the browser drop requests constantly). `Readable.toWeb(createReadStream())`
 * pushes regardless and can throw "Controller is already closed" after an
 * abort, which the custom server treats as fatal.
 */
export function fileReadableStream(absolutePath: string, range?: ByteRange): ReadableStream<Uint8Array> {
  let handle: Awaited<ReturnType<typeof open>> | null = null;
  let position = range?.start ?? 0;
  const last = range?.end ?? Number.POSITIVE_INFINITY;
  let closed = false;

  async function close() {
    if (closed) return;
    closed = true;
    const current = handle;
    handle = null;
    await current?.close().catch(() => undefined);
  }

  return new ReadableStream<Uint8Array>(
    {
      async start() {
        handle = await open(absolutePath, "r");
      },
      async pull(controller) {
        if (!handle) return;
        const remaining = last - position + 1;
        if (remaining <= 0) {
          await close();
          controller.close();
          return;
        }
        const length = Math.min(CHUNK, remaining);
        const buffer = new Uint8Array(length);
        try {
          const { bytesRead } = await handle.read(buffer, 0, length, position);
          if (closed) return;
          if (bytesRead === 0) {
            await close();
            controller.close();
            return;
          }
          position += bytesRead;
          controller.enqueue(bytesRead === length ? buffer : buffer.subarray(0, bytesRead));
        } catch (error) {
          await close();
          try {
            controller.error(error);
          } catch {
            // Already cancelled by the client.
          }
        }
      },
      async cancel() {
        await close();
      },
    },
    { highWaterMark: 2 },
  );
}

/** Builds the 200/206/416 response pieces for a ranged file download. */
export function rangedFileResponse(params: {
  absolutePath: string;
  size: number;
  contentType: string;
  rangeHeader: string | null;
  cacheControl?: string;
}) {
  const { absolutePath, size, contentType, rangeHeader } = params;
  const cacheControl = params.cacheControl ?? "no-store";
  const range = parseByteRange(rangeHeader, size);
  if (range === "unsatisfiable") {
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${size}`, "Accept-Ranges": "bytes" },
    });
  }
  if (range) {
    return new Response(fileReadableStream(absolutePath, range), {
      status: 206,
      headers: {
        "Content-Range": `bytes ${range.start}-${range.end}/${size}`,
        "Accept-Ranges": "bytes",
        "Content-Length": String(range.end - range.start + 1),
        "Content-Type": contentType,
        "Cache-Control": cacheControl,
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  return new Response(fileReadableStream(absolutePath), {
    status: 200,
    headers: {
      "Accept-Ranges": "bytes",
      "Content-Length": String(size),
      "Content-Type": contentType,
      "Cache-Control": cacheControl,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
