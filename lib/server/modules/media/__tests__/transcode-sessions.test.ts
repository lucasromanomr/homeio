import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

function hasFfmpeg() {
  try {
    execFileSync("ffmpeg", ["-hide_banner", "-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

// Runs the real ffmpeg on a generated clip; skipped where ffmpeg is missing.
describe.skipIf(!hasFfmpeg())("media sessions with ffmpeg", () => {
  let dir = "";
  let input = "";

  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "homeio-media-"));
    process.env.MEDIA_CACHE_DIR = path.join(dir, "cache");
    input = path.join(dir, "clip.mkv");
    execFileSync("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=25",
      "-f", "lavfi", "-i", "sine=f=440", "-t", "12", "-c:v", "libx264", "-preset", "ultrafast", "-g", "50",
      "-c:a", "ac3", input,
    ]);
  }, 30_000);

  afterAll(async () => {
    const sessions = await import("@/lib/server/modules/media/transcode-sessions");
    await sessions.stopAllMediaSessions();
    delete process.env.MEDIA_CACHE_DIR;
    await rm(dir, { recursive: true, force: true });
  });

  it("probes, plans, streams HLS segments and cleans up on stop", async () => {
    const { probeMedia, keyframeAtOrBefore } = await import("@/lib/server/modules/media/probe");
    const { planPlayback } = await import("@/lib/server/modules/media/playback-plan");
    const sessions = await import("@/lib/server/modules/media/transcode-sessions");

    const probe = await probeMedia(input, "test");
    const plan = planPlayback({
      probe,
      extension: "mkv",
      capabilities: { direct: { containers: ["mp4"], video: ["h264"], audio: ["aac"] }, stream: { video: ["h264"] }, hls: "mse" },
    });
    if ("error" in plan) throw new Error(plan.error);
    expect(plan.decision).toBe("audio");
    expect(await keyframeAtOrBefore(input, plan.video.index, 5)).toBeCloseTo(4, 1);

    const id = await sessions.startMediaSession({
      userId: "user-1",
      input,
      plan,
      start: 0,
      encoder: null,
      outputHeight: null,
      maxTranscodes: 1,
    });
    const playlist = await sessions.readMediaSessionFile(id, "user-1", "index.m3u8");
    expect(String(playlist.body)).toContain("#EXT-X-START:TIME-OFFSET=0");
    const segment = await sessions.readMediaSessionFile(id, "user-1", "seg_00000.m4s");
    expect((segment.body as Buffer).byteLength).toBeGreaterThan(0);
    await expect(sessions.readMediaSessionFile(id, "someone-else", "index.m3u8")).rejects.toMatchObject({ code: "session_not_found" });
    await expect(sessions.readMediaSessionFile(id, "user-1", "../../etc/passwd")).rejects.toMatchObject({ code: "session_not_found" });

    const status = await sessions.mediaSessionStatus(id, "user-1");
    expect(status.producedUntil).toBeGreaterThan(0);

    expect(await sessions.stopMediaSession(id, "user-1")).toBe(true);
    expect(existsSync(path.join(process.env.MEDIA_CACHE_DIR!, "sessions", id))).toBe(false);
  }, 60_000);

  it("converts a song the browser can't play to AAC once", async () => {
    const { convertedAudioPath } = await import("@/lib/server/modules/media/converted-cache");
    const first = await convertedAudioPath(input, "test", 1);
    const second = await convertedAudioPath(input, "test", 1);
    expect(first).toBe(second);
    expect(first.endsWith(".m4a")).toBe(true);
    expect(existsSync(first)).toBe(true);
  }, 60_000);

  it("makes one thumbnail per video, at low priority, and remembers it", async () => {
    const { existingThumbnail, requestThumbnail, thumbnailSeekSeconds } = await import("@/lib/server/modules/media/thumbnails");
    expect(thumbnailSeekSeconds(null)).toBe(0);
    expect(thumbnailSeekSeconds(12)).toBeCloseTo(1.2);
    expect(thumbnailSeekSeconds(7200)).toBe(120);
    requestThumbnail(input, "thumb-test");
    const deadline = Date.now() + 20_000;
    while (!existingThumbnail(input, "thumb-test") && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const file = existingThumbnail(input, "thumb-test");
    expect(file).not.toBeNull();
    const { readFile } = await import("node:fs/promises");
    const bytes = await readFile(file!);
    expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8]);
  }, 30_000);
});
