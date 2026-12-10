import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fileReadableStream, parseByteRange, rangedFileResponse } from "@/lib/server/modules/media/file-stream";
import { parsePlaylistDurations } from "@/lib/server/modules/media/transcode-sessions";
import { looksLikeUtf8 } from "@/lib/server/modules/media/converted-cache";

describe("parseByteRange", () => {
  it("reads open, closed and suffix ranges", () => {
    expect(parseByteRange("bytes=0-", 1000)).toEqual({ start: 0, end: 999 });
    expect(parseByteRange("bytes=0-1", 1000)).toEqual({ start: 0, end: 1 });
    expect(parseByteRange("bytes=-100", 1000)).toEqual({ start: 900, end: 999 });
    expect(parseByteRange("bytes=500-5000", 1000)).toEqual({ start: 500, end: 999 });
  });

  it("rejects ranges outside the file and ignores garbage", () => {
    expect(parseByteRange("bytes=1000-", 1000)).toBe("unsatisfiable");
    expect(parseByteRange("bytes=9-3", 1000)).toBe("unsatisfiable");
    expect(parseByteRange("items=0-1", 1000)).toBeNull();
    expect(parseByteRange(null, 1000)).toBeNull();
  });
});

describe("fileReadableStream / rangedFileResponse", () => {
  let dir = "";
  let file = "";
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "homeio-stream-"));
    file = path.join(dir, "data.bin");
    await writeFile(file, Buffer.from(Array.from({ length: 600_000 }, (_, index) => index % 251)));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("serves a range as 206 with the exact bytes", async () => {
    const response = rangedFileResponse({ absolutePath: file, size: 600_000, contentType: "video/mp4", rangeHeader: "bytes=300000-300009" });
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 300000-300009/600000");
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect([...bytes]).toEqual(Array.from({ length: 10 }, (_, index) => (300_000 + index) % 251));
  });

  it("answers 416 past the end", () => {
    const response = rangedFileResponse({ absolutePath: file, size: 600_000, contentType: "video/mp4", rangeHeader: "bytes=700000-" });
    expect(response.status).toBe(416);
  });

  it("can be cancelled half way without throwing", async () => {
    const reader = fileReadableStream(file).getReader();
    const first = await reader.read();
    expect(first.value?.byteLength).toBeGreaterThan(0);
    await reader.cancel();
    await expect(reader.closed).resolves.toBeUndefined();
  });
});

describe("parsePlaylistDurations", () => {
  it("sums what ffmpeg has written", () => {
    const playlist = "#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4.000000,\nseg_00000.m4s\n#EXTINF:3.5,\nseg_00001.m4s\n";
    expect(parsePlaylistDurations(playlist)).toEqual([4, 3.5]);
  });
});

describe("looksLikeUtf8", () => {
  it("spots Windows-1252 subtitle files", () => {
    expect(looksLikeUtf8(Buffer.from("Ação", "utf8"))).toBe(true);
    expect(looksLikeUtf8(Buffer.from([0x41, 0xe7, 0xe3, 0x6f]))).toBe(false);
  });
});
