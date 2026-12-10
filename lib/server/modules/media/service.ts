import "server-only";

import { readdir, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type {
  MediaClientCapabilities,
  MediaPlaybackInfo,
  MediaPlayRequest,
  MediaPlayResponse,
  MediaSubtitleTrack,
} from "@/lib/shared/contracts/media";
import { serverEnv } from "@/lib/server/env";
import { resolveReadableFileAbsolutePath } from "@/lib/server/modules/files/service";
import {
  convertedAudioPath,
  SIDECAR_SUBTITLE_EXTENSIONS,
  subtitleAsWebVtt,
  TEXT_SUBTITLE_CODECS,
} from "@/lib/server/modules/media/converted-cache";
import { detectMediaHardware } from "@/lib/server/modules/media/hardware";
import { containerOf, outputHeightFor, planPlayback } from "@/lib/server/modules/media/playback-plan";
import { audioStreams, defaultAudioStream, keyframeAtOrBefore, probeMedia, type ProbeResult } from "@/lib/server/modules/media/probe";
import { thumbnailOnOpen } from "@/lib/server/modules/media/thumbnails";
import { startMediaSession } from "@/lib/server/modules/media/transcode-sessions";

export class MediaError extends Error {
  constructor(
    message: string,
    readonly code: "ffmpeg_missing" | "probe_failed" | "no_video" | "unsupported" | "not_found",
    readonly statusCode: number,
  ) {
    super(message);
  }
}

function extensionOf(name: string) {
  const ext = path.extname(name).slice(1).toLowerCase();
  return ext || null;
}

export async function resolveMediaFile(filePath: string) {
  const resolved = await resolveReadableFileAbsolutePath({ path: filePath, includeHidden: serverEnv.FILES_ALLOW_HIDDEN });
  const info = await stat(resolved.absolutePath);
  return {
    path: resolved.path,
    absolutePath: resolved.absolutePath,
    extension: extensionOf(resolved.absolutePath),
    size: info.size,
    fingerprint: `${info.size}:${Math.floor(info.mtimeMs)}`,
  };
}

type MediaFile = Awaited<ReturnType<typeof resolveMediaFile>>;

async function probeOrThrow(file: MediaFile): Promise<ProbeResult> {
  const detected = await detectMediaHardware();
  if (!detected.ffmpeg) throw new MediaError("ffmpeg is not installed on the server", "ffmpeg_missing", 501);
  try {
    return await probeMedia(file.absolutePath, file.fingerprint);
  } catch {
    throw new MediaError("Could not read this media file", "probe_failed", 422);
  }
}

function sidecarLabel(videoBase: string, fileName: string) {
  // "Film.pt-BR.forced.srt" → "pt-BR forced"
  const middle = fileName.slice(videoBase.length, fileName.length - path.extname(fileName).length);
  const label = middle.replace(/^[.\-_ ]+/, "").replace(/[._]+/g, " ").trim();
  return label || null;
}

/** Text subtitles inside the file plus .srt/.vtt/.ass files that share its name. */
export async function listSubtitles(file: MediaFile, probe: ProbeResult): Promise<MediaSubtitleTrack[]> {
  const tracks: MediaSubtitleTrack[] = [];
  for (const stream of probe.streams) {
    if (stream.type !== "subtitle" || !TEXT_SUBTITLE_CODECS.has(stream.codec)) continue;
    tracks.push({
      id: `s${stream.index}`,
      language: stream.language,
      label: stream.title ?? stream.language ?? `#${stream.index}`,
      source: "embedded",
    });
  }
  const dir = path.dirname(file.absolutePath);
  const base = path.basename(file.absolutePath, path.extname(file.absolutePath));
  const names = await readdir(dir).catch(() => [] as string[]);
  for (const name of names.sort()) {
    if (name.startsWith(".") || !name.startsWith(base)) continue;
    const ext = extensionOf(name);
    if (!ext || !SIDECAR_SUBTITLE_EXTENSIONS.has(ext)) continue;
    const label = sidecarLabel(base, name);
    tracks.push({
      id: `f${name}`,
      language: label?.split(" ")[0] ?? null,
      label: label ?? name,
      source: "sidecar",
    });
  }
  return tracks;
}

export async function playMedia(userId: string, request: MediaPlayRequest): Promise<MediaPlayResponse> {
  const file = await resolveMediaFile(request.path);
  const probe = await probeOrThrow(file);
  void thumbnailOnOpen(file.absolutePath, file.fingerprint).catch(() => undefined);
  const capabilities: MediaClientCapabilities = request.capabilities;
  const plan = planPlayback({
    probe,
    extension: file.extension,
    capabilities,
    audioStream: request.audioStream,
    avoid: request.avoid,
  });
  if ("error" in plan) {
    throw plan.error === "no_video"
      ? new MediaError("This file has no video", "no_video", 422)
      : new MediaError("This browser can’t play streamed video", "unsupported", 415);
  }

  const detected = await detectMediaHardware();
  const transcoding = !plan.videoCopy;
  if (transcoding && !detected.encoderImpl) {
    throw new MediaError("No H.264 encoder in this ffmpeg", "ffmpeg_missing", 501);
  }
  const outputHeight = transcoding && detected.encoderImpl
    ? outputHeightFor(plan.video.height, detected.encoderImpl, os.arch())
    : null;

  const info: MediaPlaybackInfo = {
    container: containerOf(probe.formatName, file.extension),
    durationSeconds: probe.durationSeconds,
    video: {
      codec: plan.video.codec,
      width: plan.video.width,
      height: plan.video.height,
      bitDepth: plan.video.bitDepth,
    },
    audioTracks: audioStreams(probe).map((stream) => ({
      index: stream.index,
      codec: stream.codec,
      language: stream.language,
      title: stream.title,
      channels: stream.channels,
      default: stream.index === (plan.audio?.index ?? defaultAudioStream(probe)?.index),
    })),
    subtitles: await listSubtitles(file, probe),
    decision: plan.decision,
    encoder: transcoding ? detected.encoder : null,
    outputHeight,
  };

  if (plan.decision === "direct") {
    return {
      kind: "direct",
      url: `/api/v1/files/asset?${new URLSearchParams({ path: file.path }).toString()}`,
      info,
    };
  }

  const duration = probe.durationSeconds ?? 0;
  let start = Math.max(0, Math.min(request.start ?? 0, duration > 1 ? duration - 1 : 0));
  if (start > 0 && plan.videoCopy) {
    // Copied video starts on the keyframe before the requested time; the
    // player's timeline has to start there too.
    const keyframe = await keyframeAtOrBefore(file.absolutePath, plan.video.index, start);
    if (keyframe !== null) start = Math.max(0, keyframe);
  }
  const sessionId = await startMediaSession({
    userId,
    input: file.absolutePath,
    plan,
    start,
    encoder: detected.encoderImpl,
    outputHeight,
    maxTranscodes: detected.maxTranscodes,
    replaces: request.replaces,
  });
  return {
    kind: "hls",
    sessionId,
    url: `/api/v1/files/media/sessions/${sessionId}/index.m3u8`,
    offset: start,
    info,
  };
}

/** The song itself when the browser takes its codec, otherwise a cached AAC copy. */
export async function audioForPlayback(filePath: string, accepted: string[]) {
  const file = await resolveMediaFile(filePath);
  const detected = await detectMediaHardware();
  if (!detected.ffmpeg) return { file, converted: null };
  let probe: ProbeResult;
  try {
    probe = await probeMedia(file.absolutePath, file.fingerprint);
  } catch {
    return { file, converted: null };
  }
  const audio = defaultAudioStream(probe);
  if (!audio) throw new MediaError("This file has no audio", "unsupported", 422);
  const key = audio.codec.startsWith("pcm_") ? "pcm" : audio.codec;
  const container = containerOf(probe.formatName, file.extension);
  // WAV/AIFF hold PCM; only WAV plays everywhere.
  const containerOk = key !== "pcm" || container === "wav";
  if (accepted.includes(key) && containerOk) return { file, converted: null };
  return { file, converted: await convertedAudioPath(file.absolutePath, file.fingerprint, audio.index) };
}

export async function subtitleForPlayback(filePath: string, trackId: string) {
  const file = await resolveMediaFile(filePath);
  const detected = await detectMediaHardware();
  if (!detected.ffmpeg) throw new MediaError("ffmpeg is not installed on the server", "ffmpeg_missing", 501);
  if (trackId.startsWith("s")) {
    const index = Number.parseInt(trackId.slice(1), 10);
    const probe = await probeOrThrow(file);
    const stream = probe.streams.find((candidate) => candidate.index === index);
    if (!stream || stream.type !== "subtitle" || !TEXT_SUBTITLE_CODECS.has(stream.codec)) {
      throw new MediaError("Subtitle not found", "not_found", 404);
    }
    return subtitleAsWebVtt({ absolutePath: file.absolutePath, fingerprint: file.fingerprint, streamIndex: index });
  }
  if (trackId.startsWith("f")) {
    const name = trackId.slice(1);
    if (!name || name.includes("/") || name.includes("\\") || name.startsWith(".")) {
      throw new MediaError("Subtitle not found", "not_found", 404);
    }
    const ext = extensionOf(name);
    if (!ext || !SIDECAR_SUBTITLE_EXTENSIONS.has(ext)) throw new MediaError("Subtitle not found", "not_found", 404);
    const relative = path.posix.join(path.posix.dirname(file.path), name);
    const sidecar = await resolveMediaFile(relative);
    return subtitleAsWebVtt({
      absolutePath: file.absolutePath,
      fingerprint: sidecar.fingerprint,
      sidecarPath: sidecar.absolutePath,
    });
  }
  throw new MediaError("Subtitle not found", "not_found", 404);
}
