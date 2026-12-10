// Pure decisions: which way a file plays, and the ffmpeg arguments for it.
// Kept free of I/O so it can be tested with plain probe results.

import type { MediaClientCapabilities, MediaPlaybackDecision } from "@/lib/shared/contracts/media";
import type { HardwareEncoder } from "@/lib/server/modules/media/hardware";
import { defaultAudioStream, mainVideoStream, type ProbedStream, type ProbeResult } from "@/lib/server/modules/media/probe";

export const SEGMENT_SECONDS = 4;

/** Container name the browser checks against ("mp4", "webm", …). */
export function containerOf(formatName: string | null, extension: string | null) {
  const format = (formatName ?? "").toLowerCase();
  const ext = (extension ?? "").toLowerCase();
  if (format.includes("mp4") || format.includes("mov")) return "mp4";
  if (format.includes("matroska") || format.includes("webm")) return ext === "webm" ? "webm" : "mkv";
  if (format === "ogg") return "ogg";
  if (format === "avi") return "avi";
  if (format === "mpegts") return "ts";
  if (format === "asf") return "asf";
  if (format === "flv") return "flv";
  if (format.startsWith("mpeg")) return "mpeg";
  return format || ext || null;
}

/** Codec key as the client reports it: "h264", "hevc10", "vp9"… or "<codec>-unsupported". */
export function videoKey(stream: ProbedStream) {
  const depth = stream.bitDepth ?? 8;
  const pix = stream.pixFmt ?? "";
  const is420 = pix === "" || pix.includes("420") || pix === "nv12";
  switch (stream.codec) {
    case "h264":
      // Browsers decode 8-bit 4:2:0 H.264 only (no Hi10P, no 4:2:2/4:4:4).
      return depth <= 8 && is420 ? "h264" : "h264-unsupported";
    case "hevc":
      if (!is420) return "hevc-unsupported";
      return depth > 8 ? "hevc10" : "hevc";
    case "vp8":
    case "vp9":
    case "av1":
    case "theora":
      return stream.codec;
    default:
      return stream.codec;
  }
}

export function audioKey(stream: ProbedStream) {
  if (stream.codec.startsWith("pcm_")) return "pcm";
  return stream.codec;
}

/** Codecs the HLS path can carry in fMP4 segments without converting them. */
const COPYABLE_VIDEO = new Set(["h264", "hevc", "hevc10"]);

export type PlaybackPlan = {
  decision: MediaPlaybackDecision;
  video: ProbedStream;
  audio: ProbedStream | null;
  videoCopy: boolean;
  audioCopy: boolean;
};

export type PlanError = { error: "no_video" | "unsupported" };

export function planPlayback(params: {
  probe: ProbeResult;
  extension: string | null;
  capabilities: MediaClientCapabilities;
  audioStream?: number;
  avoid?: "direct" | "copy";
}): PlaybackPlan | PlanError {
  const { probe, capabilities, avoid } = params;
  const video = mainVideoStream(probe);
  if (!video) return { error: "no_video" };

  const fallbackAudio = defaultAudioStream(probe);
  const chosenAudio =
    params.audioStream === undefined
      ? fallbackAudio
      : probe.streams.find((stream) => stream.type === "audio" && stream.index === params.audioStream) ?? fallbackAudio;
  const container = containerOf(probe.formatName, params.extension);
  const vKey = videoKey(video);

  const direct =
    avoid === undefined &&
    container !== null &&
    capabilities.direct.containers.includes(container) &&
    capabilities.direct.video.includes(vKey) &&
    (chosenAudio === null || capabilities.direct.audio.includes(audioKey(chosenAudio))) &&
    // A browser plays the file's default audio track; another one needs a stream.
    (chosenAudio === null || chosenAudio.index === fallbackAudio?.index);
  if (direct) {
    return { decision: "direct", video, audio: chosenAudio, videoCopy: true, audioCopy: true };
  }

  if (capabilities.hls === "none") return { error: "unsupported" };

  const videoCopy = avoid !== "copy" && COPYABLE_VIDEO.has(vKey) && capabilities.stream.video.includes(vKey);
  // AAC goes into the segments as is; anything else (AC-3, DTS, TrueHD,
  // FLAC, Opus…) becomes stereo AAC, which costs little CPU.
  const audioCopy = chosenAudio !== null && chosenAudio.codec === "aac";
  const decision: MediaPlaybackDecision = videoCopy ? (audioCopy || !chosenAudio ? "remux" : "audio") : "transcode";
  return { decision, video, audio: chosenAudio, videoCopy, audioCopy };
}

/** Height a converted video is limited to: lower on CPU-only ARM boards. */
export function outputHeightFor(sourceHeight: number | null, encoder: HardwareEncoder, arch: string) {
  const cap = encoder.hardware ? 1080 : arch === "arm64" || arch === "arm" ? 720 : 1080;
  if (!sourceHeight) return cap;
  return Math.min(cap, sourceHeight);
}

function evenHeight(height: number) {
  return Math.max(2, Math.round(height / 2) * 2);
}

export function buildHlsArgs(params: {
  input: string;
  outDir: string;
  start: number;
  plan: PlaybackPlan;
  encoder: HardwareEncoder | null;
  outputHeight: number | null;
}) {
  const { input, outDir, start, plan, encoder, outputHeight } = params;
  const args = ["-hide_banner", "-loglevel", "error", "-nostdin", "-y"];
  if (!plan.videoCopy && encoder) args.push(...encoder.inputArgs);
  // A hair past the keyframe, so a copied stream starts on it and not the one before.
  if (start > 0) args.push("-ss", (plan.videoCopy ? start + 0.05 : start).toFixed(3));
  args.push("-fflags", "+genpts", "-i", input);
  args.push("-map", `0:${plan.video.index}`);
  if (plan.audio) args.push("-map", `0:${plan.audio.index}`);

  if (plan.videoCopy) {
    args.push("-c:v", "copy");
    if (plan.video.codec === "hevc") args.push("-tag:v", "hvc1");
  } else {
    if (!encoder) throw new Error("No video encoder");
    const filters: string[] = [];
    const height = outputHeight ?? plan.video.height;
    if (height && plan.video.height && height < plan.video.height) filters.push(`scale=-2:${evenHeight(height)}`);
    filters.push(...encoder.filters);
    if (filters.length) args.push("-vf", filters.join(","));
    const maxrate = (height ?? 1080) > 720 ? 6_000_000 : 3_000_000;
    args.push("-c:v", encoder.name, ...encoder.outputArgs(maxrate));
    // Keyframes on segment boundaries keep every segment independently playable.
    args.push("-force_key_frames", `expr:gte(t,n_forced*${SEGMENT_SECONDS})`);
  }

  if (plan.audio) {
    if (plan.audioCopy) args.push("-c:a", "copy");
    else args.push("-c:a", "aac", "-ac", "2", "-b:a", "160k");
  }

  args.push(
    "-sn",
    "-dn",
    "-map_metadata",
    "-1",
    "-map_chapters",
    "-1",
    "-max_muxing_queue_size",
    "2048",
    "-avoid_negative_ts",
    "make_zero",
    "-f",
    "hls",
    "-hls_time",
    String(SEGMENT_SECONDS),
    "-hls_playlist_type",
    "event",
    "-hls_segment_type",
    "fmp4",
    "-hls_fmp4_init_filename",
    "init.mp4",
    "-hls_segment_filename",
    `${outDir}/seg_%05d.m4s`,
    "-hls_flags",
    "independent_segments+temp_file",
    `${outDir}/index.m3u8`,
  );
  return args;
}
