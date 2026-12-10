"use client";

import type { MediaClientCapabilities } from "@/lib/shared/contracts/media";

// What this browser can decode, asked once. The server compares it with what
// ffprobe finds in the file and only converts what the browser can't play.

const DIRECT_CONTAINERS: Record<string, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
  ogg: "video/ogg",
};

const VIDEO_TYPES: Record<string, string[]> = {
  h264: ['video/mp4; codecs="avc1.640028"'],
  hevc: ['video/mp4; codecs="hvc1.1.6.L120.90"', 'video/mp4; codecs="hev1.1.6.L120.90"'],
  hevc10: ['video/mp4; codecs="hvc1.2.4.L120.90"'],
  vp8: ['video/webm; codecs="vp8"'],
  vp9: ['video/webm; codecs="vp9"', 'video/mp4; codecs="vp09.00.10.08"'],
  av1: ['video/mp4; codecs="av01.0.08M.08"', 'video/webm; codecs="av01.0.08M.08"'],
  theora: ['video/ogg; codecs="theora"'],
};

const AUDIO_TYPES: Record<string, string[]> = {
  aac: ['audio/mp4; codecs="mp4a.40.2"'],
  mp3: ["audio/mpeg", 'audio/mp4; codecs="mp3"'],
  opus: ['audio/ogg; codecs="opus"', 'audio/webm; codecs="opus"'],
  vorbis: ['audio/ogg; codecs="vorbis"', 'audio/webm; codecs="vorbis"'],
  flac: ["audio/flac", 'audio/mp4; codecs="flac"'],
  alac: ['audio/mp4; codecs="alac"'],
  ac3: ['audio/mp4; codecs="ac-3"'],
  eac3: ['audio/mp4; codecs="ec-3"'],
  pcm: ['audio/wav; codecs="1"'],
};

const STREAM_VIDEO = ["h264", "hevc", "hevc10"] as const;

type MediaSourceLike = { isTypeSupported(type: string): boolean };

function mediaSource(): MediaSourceLike | null {
  const scope = globalThis as unknown as { MediaSource?: MediaSourceLike; ManagedMediaSource?: MediaSourceLike };
  return scope.ManagedMediaSource ?? scope.MediaSource ?? null;
}

function isAppleBrowser() {
  return typeof navigator !== "undefined" && /apple/i.test(navigator.vendor ?? "");
}

let cached: MediaClientCapabilities | null = null;

export function detectMediaCapabilities(): MediaClientCapabilities {
  if (cached) return cached;
  if (typeof document === "undefined") {
    return { direct: { containers: [], video: [], audio: [] }, stream: { video: [] }, hls: "none" };
  }
  const video = document.createElement("video");
  const audio = document.createElement("audio");
  const can = (element: HTMLMediaElement, types: string[]) => types.some((type) => element.canPlayType(type) !== "");

  const containers = Object.entries(DIRECT_CONTAINERS)
    .filter(([, type]) => video.canPlayType(type) !== "")
    .map(([name]) => name);
  const directVideo = Object.entries(VIDEO_TYPES)
    .filter(([, types]) => can(video, types))
    .map(([name]) => name);
  const directAudio = Object.entries(AUDIO_TYPES)
    .filter(([, types]) => can(audio, types))
    .map(([name]) => name);

  const nativeHls = video.canPlayType("application/vnd.apple.mpegurl") !== "";
  const source = mediaSource();
  const hls: MediaClientCapabilities["hls"] =
    nativeHls && (isAppleBrowser() || !source) ? "native" : source ? "mse" : nativeHls ? "native" : "none";

  const streamVideo = STREAM_VIDEO.filter((name) => {
    const types = VIDEO_TYPES[name]!;
    if (hls === "mse" && source) return types.some((type) => source.isTypeSupported(type));
    return can(video, types);
  });

  cached = {
    direct: { containers, video: directVideo, audio: directAudio },
    stream: { video: [...streamVideo] },
    hls,
  };
  return cached;
}

/** URL a song plays from: the file, or a converted copy when this browser can't decode it. */
export function playableAudioUrl(path: string) {
  const params = new URLSearchParams({ path });
  const accepted = detectMediaCapabilities().direct.audio;
  if (accepted.length) params.set("accept", accepted.join(","));
  return `/api/v1/files/media/audio?${params.toString()}`;
}

export type SubtitleCue = { start: number; end: number; text: string };

function parseTimestamp(value: string) {
  const parts = value.trim().replace(",", ".").split(":");
  let seconds = 0;
  for (const part of parts) seconds = seconds * 60 + Number.parseFloat(part);
  return Number.isFinite(seconds) ? seconds : Number.NaN;
}

/** Minimal WebVTT reader: cue times and plain text (tags removed). */
export function parseWebVtt(text: string): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  const blocks = text.replace(/\r\n?/g, "\n").split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split("\n");
    const timing = lines.findIndex((line) => line.includes("-->"));
    if (timing < 0) continue;
    const [rawStart = "", rest = ""] = lines[timing]!.split("-->");
    const rawEnd = rest.trim().split(/\s+/)[0] ?? "";
    const start = parseTimestamp(rawStart);
    const end = parseTimestamp(rawEnd);
    if (Number.isNaN(start) || Number.isNaN(end)) continue;
    const body = lines
      .slice(timing + 1)
      .join("\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&nbsp;/g, " ")
      .trim();
    if (body) cues.push({ start, end, text: body });
  }
  return cues.sort((left, right) => left.start - right.start);
}

export function activeCues(cues: SubtitleCue[], time: number) {
  return cues.filter((cue) => cue.start <= time && cue.end > time);
}
