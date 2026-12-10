import "server-only";

import { createHash } from "node:crypto";
import { existsSync, type Dirent } from "node:fs";
import { mkdir, readdir, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import type { MediaThumbnailMode } from "@/lib/shared/contracts/media";
import { db } from "@/lib/server/db/drizzle";
import { settings } from "@/lib/server/db/schema";
import { logServerAction } from "@/lib/server/logging/logger";
import { ensureFilesRootDirectories } from "@/lib/server/modules/files/path-resolver";
import { mediaCacheRoot } from "@/lib/server/modules/media/cache-root";
import { trimCache } from "@/lib/server/modules/media/converted-cache";
import { detectMediaHardware } from "@/lib/server/modules/media/hardware";
import { probeMedia } from "@/lib/server/modules/media/probe";
import { activeMediaSessionCount } from "@/lib/server/modules/media/transcode-sessions";
import { runFfmpegLowPriority } from "@/lib/server/platform/media";

// Video thumbnails in Files. One frame per video, 480 px wide, made by a
// single-threaded ffmpeg at low priority, one at a time. Settings › Storage
// chooses when: never, for the videos that were played ("opened", the
// default: one frame when a video opens costs nothing next to playing it), or
// for every video, found by a slow pass over the files every six hours
// ("background"), which steps aside while a video plays or the machine is busy.

export const THUMBNAIL_EXTENSIONS = new Set([
  "mp4", "webm", "mov", "m4v", "mkv", "ogv", "avi", "wmv", "flv", "m2ts", "mts", "mpg", "mpeg", "3gp", "vob",
]);

const THUMBNAIL_CACHE_LIMIT_BYTES = 512 * 1024 * 1024;
const SCAN_EVERY_MS = 6 * 60 * 60_000;
const FIRST_SCAN_DELAY_MS = 3 * 60_000;
const SCAN_MAX_FILES = 20_000;
const BACKGROUND_PAUSE_MS = 1_500;
const BUSY_RETRY_MS = 30_000;
const QUEUE_LIMIT = 5_000;

const MODES = new Set<MediaThumbnailMode>(["off", "opened", "background"]);

export async function readThumbnailMode(): Promise<MediaThumbnailMode> {
  try {
    const [row] = await db
      .select({ mode: settings.mediaThumbnails })
      .from(settings)
      .where(eq(settings.id, "singleton"))
      .limit(1);
    return row && MODES.has(row.mode) ? row.mode : "opened";
  } catch {
    return "opened";
  }
}

export async function writeThumbnailMode(mode: MediaThumbnailMode) {
  await db.execute(sql`
    INSERT INTO settings (id, appearance_json, media_thumbnails, updated_at)
    VALUES ('singleton', '{}', ${mode}, NOW())
    ON CONFLICT (id) DO UPDATE SET media_thumbnails = ${mode}, updated_at = NOW()
  `);
  if (mode === "background") scheduleScan(5_000);
}

function thumbnailsDir() {
  return path.join(mediaCacheRoot(), "thumbnails");
}

export function thumbnailKey(absolutePath: string, fingerprint: string) {
  return createHash("sha1").update(`${absolutePath}\u0000${fingerprint}`).digest("hex");
}

function thumbnailFile(absolutePath: string, fingerprint: string) {
  return path.join(thumbnailsDir(), `${thumbnailKey(absolutePath, fingerprint)}.jpg`);
}

/** A file that never gives a frame is remembered, so the scan doesn't retry it forever. */
function failedMarker(file: string) {
  return file.replace(/\.jpg$/, ".none");
}

export function existingThumbnail(absolutePath: string, fingerprint: string) {
  const file = thumbnailFile(absolutePath, fingerprint);
  return existsSync(file) ? file : null;
}

/** Seconds into the video for its frame: past the opening titles, not too far to seek. */
export function thumbnailSeekSeconds(duration: number | null) {
  if (!duration || duration < 2) return 0;
  return Math.min(Math.max(duration * 0.1, 1), 120);
}

async function generate(absolutePath: string, fingerprint: string) {
  const target = thumbnailFile(absolutePath, fingerprint);
  if (existsSync(target) || existsSync(failedMarker(target))) return;
  await mkdir(thumbnailsDir(), { recursive: true });
  let duration: number | null = null;
  try {
    duration = (await probeMedia(absolutePath, fingerprint)).durationSeconds;
  } catch {
    duration = null;
  }
  const temp = `${target}.${process.pid}.tmp.jpg`;
  const attempt = (seconds: number) =>
    runFfmpegLowPriority(
      [
        "-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-threads", "1",
        ...(seconds > 0 ? ["-ss", seconds.toFixed(2)] : []),
        "-i", absolutePath,
        "-map", "0:v:0", "-frames:v", "1", "-an", "-sn", "-dn",
        "-vf", "scale=480:-2:flags=fast_bilinear,format=yuvj420p",
        "-q:v", "5", "-f", "image2", temp,
      ],
      60_000,
    );
  try {
    const seek = thumbnailSeekSeconds(duration);
    try {
      await attempt(seek);
      if (!existsSync(temp)) throw new Error("no frame");
    } catch (error) {
      if (seek === 0) throw error;
      await attempt(0);
    }
    if (!existsSync(temp)) throw new Error("no frame");
    await rename(temp, target);
  } catch (error) {
    await writeFile(failedMarker(target), "").catch(() => undefined);
    logServerAction({
      level: "debug",
      layer: "service",
      action: "media.thumbnail.failed",
      status: "error",
      message: error instanceof Error ? error.message : String(error),
    });
  } finally {
    await rm(temp, { force: true }).catch(() => undefined);
  }
}

type Job = { absolutePath: string; fingerprint: string; background: boolean };
const queue: Job[] = [];
const queued = new Set<string>();
let working = false;
let generatedSinceTrim = 0;

function isBusy() {
  const cores = os.availableParallelism?.() ?? os.cpus().length;
  return activeMediaSessionCount() > 0 || os.loadavg()[0]! > cores * 0.75;
}

async function work() {
  if (working) return;
  working = true;
  try {
    while (queue.length > 0) {
      const job = queue[0]!;
      // The background pass waits for a quiet machine; an opened video doesn't.
      if (job.background && isBusy()) {
        await new Promise((resolve) => setTimeout(resolve, BUSY_RETRY_MS));
        continue;
      }
      queue.shift();
      queued.delete(job.absolutePath);
      await generate(job.absolutePath, job.fingerprint);
      generatedSinceTrim += 1;
      if (generatedSinceTrim >= 50) {
        generatedSinceTrim = 0;
        await trimCache(thumbnailsDir(), THUMBNAIL_CACHE_LIMIT_BYTES);
      }
      if (job.background) await new Promise((resolve) => setTimeout(resolve, BACKGROUND_PAUSE_MS));
    }
  } finally {
    working = false;
  }
}

/** Queues a thumbnail; an opened video goes to the front. */
export function requestThumbnail(absolutePath: string, fingerprint: string, options: { background?: boolean } = {}) {
  if (queued.has(absolutePath) || existingThumbnail(absolutePath, fingerprint)) return;
  if (queue.length >= QUEUE_LIMIT) return;
  const job = { absolutePath, fingerprint, background: Boolean(options.background) };
  queued.add(absolutePath);
  if (job.background) queue.push(job);
  else queue.unshift(job);
  void work();
}

/** Called when a video is played: makes its thumbnail unless thumbnails are off. */
export async function thumbnailOnOpen(absolutePath: string, fingerprint: string) {
  if ((await readThumbnailMode()) === "off") return;
  requestThumbnail(absolutePath, fingerprint);
}

async function scanFolder(dir: string, depth: number, budget: { left: number }) {
  if (depth > 12 || budget.left <= 0) return;
  let entries: Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (budget.left <= 0) return;
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await scanFolder(full, depth + 1, budget);
    } else if (entry.isFile()) {
      budget.left -= 1;
      const ext = path.extname(entry.name).slice(1).toLowerCase();
      if (!THUMBNAIL_EXTENSIONS.has(ext)) continue;
      const info = await stat(full).catch(() => null);
      if (!info) continue;
      requestThumbnail(full, `${info.size}:${Math.floor(info.mtimeMs)}`, { background: true });
    }
  }
}

/** One pass over the files for videos without a thumbnail (mode "background"). */
export async function scanForThumbnails() {
  if ((await readThumbnailMode()) !== "background") return;
  if (!(await detectMediaHardware()).ffmpeg) return;
  const configured = await ensureFilesRootDirectories();
  // Same spelling as the paths Files resolves, so the keys match.
  const root = await realpath(configured).catch(() => configured);
  await scanFolder(root, 0, { left: SCAN_MAX_FILES });
}

let scanTimer: NodeJS.Timeout | null = null;

function scheduleScan(delay: number) {
  if (scanTimer) clearTimeout(scanTimer);
  scanTimer = setTimeout(() => {
    void scanForThumbnails()
      .catch((error: unknown) => {
        logServerAction({
          level: "warn",
          layer: "service",
          action: "media.thumbnail.scan",
          status: "error",
          message: error instanceof Error ? error.message : String(error),
        });
      })
      .finally(() => scheduleScan(SCAN_EVERY_MS));
  }, delay);
  scanTimer.unref();
}

/** Started once with the server; does nothing until the mode is "background". */
export function startVideoThumbnailScanner() {
  if (scanTimer) return;
  scheduleScan(FIRST_SCAN_DELAY_MS);
}
