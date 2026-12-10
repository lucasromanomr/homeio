import "server-only";

import { run } from "@/lib/server/platform/process";

export type ProbedStream = {
  index: number;
  type: "video" | "audio" | "subtitle" | "other";
  codec: string;
  profile: string | null;
  pixFmt: string | null;
  bitDepth: number | null;
  width: number | null;
  height: number | null;
  channels: number | null;
  language: string | null;
  title: string | null;
  isDefault: boolean;
  /** Cover art travels as a one-frame video stream; it is not the video. */
  attachedPic: boolean;
};

export type ProbeResult = {
  formatName: string | null;
  durationSeconds: number | null;
  streams: ProbedStream[];
};

type RawStream = {
  index?: number;
  codec_type?: string;
  codec_name?: string;
  profile?: string;
  pix_fmt?: string;
  bits_per_raw_sample?: string;
  width?: number;
  height?: number;
  channels?: number;
  tags?: Record<string, string>;
  disposition?: Record<string, number>;
};

function bitDepthOf(stream: RawStream) {
  const raw = Number.parseInt(stream.bits_per_raw_sample ?? "", 10);
  if (Number.isFinite(raw) && raw > 0) return raw;
  const fmt = stream.pix_fmt ?? "";
  const match = /p(\d{2})(le|be)?$/.exec(fmt);
  if (match) return Number.parseInt(match[1]!, 10);
  if (fmt) return 8;
  return null;
}

function tag(tags: Record<string, string> | undefined, key: string) {
  if (!tags) return null;
  const found = Object.entries(tags).find(([name]) => name.toLowerCase() === key);
  const value = found?.[1]?.trim();
  if (!value || (key === "language" && value.toLowerCase() === "und")) return null;
  return value;
}

/** Turns `ffprobe -print_format json -show_format -show_streams` output into what playback needs. */
export function parseProbeOutput(json: string): ProbeResult {
  const data = JSON.parse(json) as { format?: { format_name?: string; duration?: string }; streams?: RawStream[] };
  const duration = Number.parseFloat(data.format?.duration ?? "");
  const streams = (data.streams ?? []).map((stream, position): ProbedStream => {
    const type =
      stream.codec_type === "video" || stream.codec_type === "audio" || stream.codec_type === "subtitle"
        ? stream.codec_type
        : "other";
    return {
      index: typeof stream.index === "number" ? stream.index : position,
      type,
      codec: (stream.codec_name ?? "unknown").toLowerCase(),
      profile: stream.profile ?? null,
      pixFmt: stream.pix_fmt ?? null,
      bitDepth: type === "video" ? bitDepthOf(stream) : null,
      width: stream.width ?? null,
      height: stream.height ?? null,
      channels: stream.channels ?? null,
      language: tag(stream.tags, "language"),
      title: tag(stream.tags, "title"),
      isDefault: stream.disposition?.default === 1,
      attachedPic: stream.disposition?.attached_pic === 1,
    };
  });
  return {
    formatName: data.format?.format_name ?? null,
    durationSeconds: Number.isFinite(duration) && duration > 0 ? duration : null,
    streams,
  };
}

const cache = new Map<string, ProbeResult>();
const CACHE_LIMIT = 200;

/** Probes a file, remembered by path, size and modification time. */
export async function probeMedia(absolutePath: string, fingerprint: string): Promise<ProbeResult> {
  const key = `${absolutePath}\u0000${fingerprint}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const { stdout } = await run(
    "ffprobe",
    ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", absolutePath],
    { timeoutMs: 20_000, maxBuffer: 8 * 1024 * 1024, loggableArgs: ["-v", "error", "-print_format", "json", "-show_format", "-show_streams"] },
  );
  const result = parseProbeOutput(stdout);
  cache.set(key, result);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  return result;
}

export function mainVideoStream(probe: ProbeResult) {
  return probe.streams.find((stream) => stream.type === "video" && !stream.attachedPic) ?? null;
}

export function audioStreams(probe: ProbeResult) {
  return probe.streams.filter((stream) => stream.type === "audio");
}

export function defaultAudioStream(probe: ProbeResult) {
  const audio = audioStreams(probe);
  return audio.find((stream) => stream.isDefault) ?? audio[0] ?? null;
}

/**
 * The last video keyframe at or before `seconds`. A stream that copies the
 * video can only start on a keyframe, so this is where it really begins.
 */
export async function keyframeAtOrBefore(absolutePath: string, videoIndex: number, seconds: number) {
  const from = Math.max(0, seconds - 20);
  try {
    const { stdout } = await run(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        String(videoIndex),
        "-skip_frame",
        "nokey",
        "-read_intervals",
        `${from.toFixed(3)}%${(seconds + 0.001).toFixed(3)}`,
        "-show_entries",
        "frame=pts_time,best_effort_timestamp_time",
        "-of",
        "csv=p=0",
        absolutePath,
      ],
      { timeoutMs: 15_000, maxBuffer: 4 * 1024 * 1024, quiet: true },
    );
    let best: number | null = null;
    for (const line of stdout.split("\n")) {
      const value = line
        .split(",")
        .map((part) => Number.parseFloat(part))
        .find((part) => Number.isFinite(part));
      if (value !== undefined && value <= seconds + 0.001 && (best === null || value > best)) best = value;
    }
    return best;
  } catch {
    return null;
  }
}
