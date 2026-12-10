import "server-only";

import { createHash } from "node:crypto";
import { readdir, readFile, mkdir, rename, rm, stat, utimes } from "node:fs/promises";
import path from "node:path";
import { mediaCacheRoot } from "@/lib/server/modules/media/cache-root";
import { run } from "@/lib/server/platform/process";

// Songs the browser cannot play (ALAC, WMA, APE, AIFF, DSD…) are converted to
// AAC once and kept, so the second play and every seek are instant. Embedded
// and side-by-side subtitles are converted to WebVTT the same way.

const AUDIO_CACHE_LIMIT_BYTES = 2 * 1024 * 1024 * 1024;
const inFlight = new Map<string, Promise<string>>();
// One conversion at a time: a playlist of FLACs must not start ten ffmpegs.
let queue: Promise<unknown> = Promise.resolve();

function cacheKey(parts: string[]) {
  return createHash("sha1").update(parts.join("\u0000")).digest("hex");
}

function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
}

export async function trimCache(dir: string, limit: number) {
  const names = await readdir(dir).catch(() => [] as string[]);
  const files = await Promise.all(
    names
      .filter((name) => !name.endsWith(".tmp"))
      .map(async (name) => {
        const info = await stat(path.join(dir, name)).catch(() => null);
        return info ? { name, size: info.size, used: info.mtimeMs } : null;
      }),
  );
  const present = files.filter((file): file is NonNullable<typeof file> => file !== null).sort((a, b) => a.used - b.used);
  let total = present.reduce((sum, file) => sum + file.size, 0);
  for (const file of present) {
    if (total <= limit) break;
    await rm(path.join(dir, file.name), { force: true });
    total -= file.size;
  }
}

async function cached(kind: string, key: string, extension: string, produce: (target: string) => Promise<void>) {
  const dir = path.join(mediaCacheRoot(), kind);
  const target = path.join(dir, `${key}.${extension}`);
  try {
    await stat(target);
    const now = new Date();
    await utimes(target, now, now).catch(() => undefined);
    return target;
  } catch {
    // Not converted yet.
  }
  const pending = inFlight.get(target);
  if (pending) return pending;
  const job = enqueue(async () => {
    await mkdir(dir, { recursive: true });
    const temp = `${target}.${process.pid}.tmp`;
    try {
      await produce(temp);
      await rename(temp, target);
    } finally {
      await rm(temp, { force: true }).catch(() => undefined);
    }
    if (kind === "audio") await trimCache(dir, AUDIO_CACHE_LIMIT_BYTES);
    return target;
  }).finally(() => inFlight.delete(target));
  inFlight.set(target, job);
  return job;
}

/** Path of an AAC (.m4a) copy of the song, converted on first use. */
export function convertedAudioPath(absolutePath: string, fingerprint: string, streamIndex: number) {
  return cached("audio", cacheKey([absolutePath, fingerprint, String(streamIndex)]), "m4a", async (temp) => {
    await run(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        "-y",
        "-i",
        absolutePath,
        "-map",
        `0:${streamIndex}`,
        "-vn",
        "-c:a",
        "aac",
        "-b:a",
        "256k",
        "-movflags",
        "+faststart",
        "-f",
        "mp4",
        temp,
      ],
      { timeoutMs: 10 * 60_000 },
    );
  });
}

export const TEXT_SUBTITLE_CODECS = new Set(["subrip", "srt", "ass", "ssa", "mov_text", "webvtt", "text"]);
export const SIDECAR_SUBTITLE_EXTENSIONS = new Set(["srt", "vtt", "ass", "ssa"]);

/** Subtitle files from Brazilian sites are often Windows-1252, not UTF-8. */
export function looksLikeUtf8(buffer: Buffer) {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    return true;
  } catch {
    return false;
  }
}

/** WebVTT text of an embedded subtitle stream or of a subtitle file. */
export async function subtitleAsWebVtt(params: {
  absolutePath: string;
  fingerprint: string;
  streamIndex?: number;
  sidecarPath?: string;
}) {
  const source = params.sidecarPath ?? params.absolutePath;
  const key = cacheKey([source, params.fingerprint, String(params.streamIndex ?? "file")]);
  const file = await cached("subtitles", key, "vtt", async (temp) => {
    const args = ["-hide_banner", "-loglevel", "error", "-nostdin", "-y"];
    if (params.sidecarPath) {
      const head = await readFile(params.sidecarPath);
      if (!looksLikeUtf8(head)) args.push("-sub_charenc", "CP1252");
      args.push("-i", params.sidecarPath, "-map", "0:s:0");
    } else {
      args.push("-i", params.absolutePath, "-map", `0:${params.streamIndex}`);
    }
    args.push("-c:s", "webvtt", "-f", "webvtt", temp);
    await run("ffmpeg", args, { timeoutMs: 2 * 60_000 });
  });
  return readFile(file, "utf8");
}
