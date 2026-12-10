import "server-only";

import type { FfmpegProcess as ChildProcess } from "@/lib/server/platform/media";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, stat, unlink } from "node:fs/promises";
import path from "node:path";
import type { MediaSessionStatus } from "@/lib/shared/contracts/media";
import { logServerAction } from "@/lib/server/logging/logger";
import { mediaCacheRoot } from "@/lib/server/modules/media/cache-root";
import { SOFTWARE_ENCODER, type HardwareEncoder } from "@/lib/server/modules/media/hardware";
import { buildHlsArgs, SEGMENT_SECONDS, type PlaybackPlan } from "@/lib/server/modules/media/playback-plan";
import { spawnFfmpeg } from "@/lib/server/platform/media";

// One ffmpeg per open player, writing HLS (fMP4 segments) into its own
// folder. ffmpeg runs ahead of the player by a couple of minutes and is then
// paused (SIGSTOP) until the player catches up, so a Raspberry Pi is not kept
// busy converting a film nobody is watching yet. Segments far behind the
// playhead are deleted. A session ends when the player closes it, or when
// no request or heartbeat arrives for a minute (tab closed, phone asleep).

const AHEAD_PAUSE_SECONDS = 120;
const AHEAD_RESUME_SECONDS = 60;
const KEEP_BEHIND_SECONDS = 300;
const IDLE_TIMEOUT_MS = 60_000;
const MAX_SESSIONS = 6;
const TICK_MS = 2_000;

type Session = {
  id: string;
  userId: string;
  input: string;
  plan: PlaybackPlan;
  start: number;
  outputHeight: number | null;
  dir: string;
  encoder: HardwareEncoder | null;
  proc: ChildProcess | null;
  state: MediaSessionStatus["state"];
  error: string | null;
  stderr: string;
  lastSeen: number;
  lastSegment: number;
  paused: boolean;
  firstKept: number;
  triedSoftware: boolean;
};

const sessions = new Map<string, Session>();
let ticker: NodeJS.Timeout | null = null;
let preparedRoot: Promise<string> | null = null;

export class MediaSessionError extends Error {
  constructor(
    message: string,
    readonly code: "busy" | "session_not_found" | "transcode_failed",
    readonly statusCode: number,
  ) {
    super(message);
  }
}

function sessionsRoot() {
  // Folders left by a previous run are cleared once per process.
  preparedRoot ??= (async () => {
    const root = path.join(mediaCacheRoot(), "sessions");
    await rm(root, { recursive: true, force: true }).catch(() => undefined);
    await mkdir(root, { recursive: true });
    return root;
  })();
  return preparedRoot;
}

function killProcess(proc: ChildProcess | null) {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
  try {
    proc.kill("SIGCONT");
    proc.kill("SIGKILL");
  } catch {
    // Already gone.
  }
}

process.once("exit", () => {
  for (const session of sessions.values()) killProcess(session.proc);
});

function isTranscoding(session: Session) {
  return !session.plan.videoCopy;
}

function launch(session: Session) {
  const args = buildHlsArgs({
    input: session.input,
    outDir: session.dir,
    start: session.start,
    plan: session.plan,
    encoder: session.encoder,
    outputHeight: session.outputHeight,
  });
  const proc = spawnFfmpeg(args);
  session.proc = proc;
  session.state = "starting";
  session.stderr = "";
  proc.stderr?.on("data", (chunk: Buffer) => {
    session.stderr = (session.stderr + chunk.toString()).slice(-2_000);
  });
  proc.on("error", (error) => {
    session.state = "failed";
    session.error = error.message;
  });
  proc.on("exit", (code, signal) => {
    if (session.proc !== proc) return;
    session.proc = null;
    if (code === 0) {
      session.state = "done";
      return;
    }
    if (signal === "SIGKILL" && !sessions.has(session.id)) return;
    const produced = existsSync(path.join(session.dir, "seg_00000.m4s"));
    // A hardware encoder that chokes on this file before the first segment
    // gets one more try on the CPU.
    if (!produced && session.encoder?.hardware && !session.triedSoftware && sessions.has(session.id)) {
      logServerAction({
        level: "warn",
        layer: "service",
        action: "media.transcode.hardwareFallback",
        status: "error",
        message: `${session.encoder.name} failed, retrying on the CPU`,
        meta: { stderr: session.stderr.slice(-500) },
      });
      session.triedSoftware = true;
      session.encoder = SOFTWARE_ENCODER;
      void rm(session.dir, { recursive: true, force: true })
        .then(() => mkdir(session.dir, { recursive: true }))
        .then(() => launch(session))
        .catch(() => undefined);
      return;
    }
    session.state = "failed";
    session.error = session.stderr.trim().split("\n").pop() || `ffmpeg exited with ${code ?? signal}`;
    logServerAction({
      level: "warn",
      layer: "service",
      action: "media.transcode.failed",
      status: "error",
      message: session.error,
    });
  });
}

async function stopSession(session: Session) {
  sessions.delete(session.id);
  killProcess(session.proc);
  session.proc = null;
  await rm(session.dir, { recursive: true, force: true }).catch(() => undefined);
  if (sessions.size === 0 && ticker) {
    clearInterval(ticker);
    ticker = null;
  }
}

export async function stopMediaSession(id: string, userId: string) {
  const session = sessions.get(id);
  if (!session || session.userId !== userId) return false;
  await stopSession(session);
  return true;
}

/** EXTINF durations of the segments in the playlist, in order. */
export function parsePlaylistDurations(playlist: string) {
  const durations: number[] = [];
  for (const line of playlist.split("\n")) {
    const match = /^#EXTINF:([\d.]+)/.exec(line.trim());
    if (match) durations.push(Number.parseFloat(match[1]!));
  }
  return durations;
}

async function readDurations(session: Session) {
  try {
    return parsePlaylistDurations(await readFile(path.join(session.dir, "index.m3u8"), "utf8"));
  } catch {
    return [];
  }
}

async function tick() {
  const now = Date.now();
  for (const session of [...sessions.values()]) {
    if (now - session.lastSeen > IDLE_TIMEOUT_MS) {
      await stopSession(session);
      continue;
    }
    const durations = await readDurations(session);
    const produced = durations.length;
    const ahead = durations.slice(Math.max(session.lastSegment + 1, 0)).reduce((sum, value) => sum + value, 0);
    const proc = session.proc;
    if (proc && proc.exitCode === null) {
      if (!session.paused && ahead > AHEAD_PAUSE_SECONDS) {
        session.paused = proc.kill("SIGSTOP");
      } else if (session.paused && ahead < AHEAD_RESUME_SECONDS) {
        proc.kill("SIGCONT");
        session.paused = false;
      }
    }
    // Drop segments far behind the playhead; seeking back there restarts the stream.
    const keepFrom = session.lastSegment - Math.ceil(KEEP_BEHIND_SECONDS / SEGMENT_SECONDS);
    while (session.firstKept < keepFrom && session.firstKept < produced) {
      await unlink(segmentPath(session, session.firstKept)).catch(() => undefined);
      session.firstKept += 1;
    }
  }
}

function segmentPath(session: Session, index: number) {
  return path.join(session.dir, `seg_${String(index).padStart(5, "0")}.m4s`);
}

function ensureTicker() {
  if (ticker) return;
  ticker = setInterval(() => void tick(), TICK_MS);
  ticker.unref();
}

/** Starts a stream; waits until the first segment exists so the player can begin. */
export async function startMediaSession(params: {
  userId: string;
  input: string;
  plan: PlaybackPlan;
  start: number;
  encoder: HardwareEncoder | null;
  outputHeight: number | null;
  maxTranscodes: number;
  replaces?: string;
}) {
  if (params.replaces) await stopMediaSession(params.replaces, params.userId);

  const transcoding = !params.plan.videoCopy;
  const byAge = () => [...sessions.values()].sort((left, right) => left.lastSeen - right.lastSeen);
  if (transcoding) {
    // A player the same person left open is the one to give way.
    let running = [...sessions.values()].filter(isTranscoding);
    while (running.length >= params.maxTranscodes) {
      const oldest = byAge().find((session) => isTranscoding(session) && session.userId === params.userId);
      if (!oldest) {
        throw new MediaSessionError("Another video is being converted right now", "busy", 503);
      }
      await stopSession(oldest);
      running = [...sessions.values()].filter(isTranscoding);
    }
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldest = byAge()[0];
    if (!oldest) break;
    await stopSession(oldest);
  }

  const id = randomUUID();
  const dir = path.join(await sessionsRoot(), id);
  await mkdir(dir, { recursive: true });
  const session: Session = {
    id,
    userId: params.userId,
    input: params.input,
    plan: params.plan,
    start: params.start,
    outputHeight: params.outputHeight,
    dir,
    encoder: transcoding ? params.encoder : null,
    proc: null,
    state: "starting",
    error: null,
    stderr: "",
    lastSeen: Date.now(),
    lastSegment: -1,
    paused: false,
    firstKept: 0,
    triedSoftware: false,
  };
  sessions.set(id, session);
  ensureTicker();
  launch(session);

  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (session.state === "failed") break;
    if ((await readDurations(session)).length > 0 || session.state === "done") {
      if (session.state === "starting") session.state = "running";
      return session.id;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  const message = session.error ?? "The video did not start in time";
  await stopSession(session);
  throw new MediaSessionError(message, "transcode_failed", 500);
}

function ownedSession(id: string, userId: string) {
  const session = sessions.get(id);
  if (!session || session.userId !== userId) {
    throw new MediaSessionError("Playback session not found", "session_not_found", 404);
  }
  session.lastSeen = Date.now();
  return session;
}

export async function mediaSessionStatus(id: string, userId: string): Promise<MediaSessionStatus> {
  const session = ownedSession(id, userId);
  const durations = await readDurations(session);
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  return {
    sessionId: session.id,
    state: session.state === "starting" && durations.length > 0 ? "running" : session.state,
    availableFrom: sum(durations.slice(0, session.firstKept)),
    producedUntil: sum(durations),
    error: session.error,
  };
}

const FILE_PATTERN = /^(index\.m3u8|init\.mp4|seg_(\d{5})\.m4s)$/;

/** Reads a playlist or segment, waiting for a segment ffmpeg has not written yet. */
export async function readMediaSessionFile(id: string, userId: string, name: string) {
  const session = ownedSession(id, userId);
  const match = FILE_PATTERN.exec(name);
  if (!match) throw new MediaSessionError("Playback session not found", "session_not_found", 404);
  const file = path.join(session.dir, name);

  if (name === "index.m3u8") {
    const playlist = await readFile(file, "utf8");
    // Event playlists would otherwise start near the live edge.
    return {
      body: playlist.replace("#EXTM3U\n", "#EXTM3U\n#EXT-X-START:TIME-OFFSET=0,PRECISE=YES\n"),
      contentType: "application/vnd.apple.mpegurl",
    };
  }

  if (match[2]) {
    const index = Number.parseInt(match[2], 10);
    session.lastSegment = index;
    if (index < session.firstKept) {
      throw new MediaSessionError("Segment no longer kept", "session_not_found", 404);
    }
    const deadline = Date.now() + 45_000;
    while (!existsSync(file)) {
      if (session.paused && session.proc) {
        session.proc.kill("SIGCONT");
        session.paused = false;
      }
      if (session.state === "failed" || session.state === "done" || Date.now() > deadline || !sessions.has(id)) {
        throw new MediaSessionError("Segment not available", "session_not_found", 404);
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
      session.lastSeen = Date.now();
    }
  }

  const info = await stat(file);
  return { body: await readFile(file), contentType: name.endsWith(".mp4") || name.endsWith(".m4s") ? "video/mp4" : "application/octet-stream", size: info.size };
}

/** For tests. */
export async function stopAllMediaSessions() {
  await Promise.all([...sessions.values()].map((session) => stopSession(session)));
}

/** How many players are streaming now; background work waits while any is. */
export function activeMediaSessionCount() {
  return sessions.size;
}
