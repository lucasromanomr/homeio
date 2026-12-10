// Playback of videos and songs in Files. The browser says what it can decode,
// the server probes the file with ffprobe and picks the cheapest way to play
// it: the file as is, the same streams in another container (remux), only
// the audio converted, or the video converted too (transcode).

/** What the browser can decode, measured with canPlayType / MediaSource. */
export type MediaClientCapabilities = {
  /** Progressive playback of the file itself (`<video src>`). */
  direct: {
    containers: string[];
    video: string[];
    audio: string[];
  };
  /** Codecs the HLS path (native or hls.js) can take without conversion. */
  stream: {
    video: string[];
  };
  /** How HLS plays here: Safari natively, others through Media Source. */
  hls: "native" | "mse" | "none";
};

export type MediaPlaybackDecision = "direct" | "remux" | "audio" | "transcode";

export type MediaAudioTrack = {
  /** ffprobe stream index (absolute, as in `-map 0:<index>`). */
  index: number;
  codec: string;
  language: string | null;
  title: string | null;
  channels: number | null;
  default: boolean;
};

export type MediaSubtitleTrack = {
  /** "s<index>" for an embedded stream, "f<name>" for a file next to the video. */
  id: string;
  language: string | null;
  label: string;
  source: "embedded" | "sidecar";
};

export type MediaEncoderInfo = {
  /** ffmpeg encoder name, e.g. "libx264", "h264_vaapi". */
  name: string;
  hardware: boolean;
  label: string;
};

export type MediaPlaybackInfo = {
  container: string | null;
  durationSeconds: number | null;
  video: {
    codec: string;
    width: number | null;
    height: number | null;
    bitDepth: number | null;
  } | null;
  audioTracks: MediaAudioTrack[];
  subtitles: MediaSubtitleTrack[];
  decision: MediaPlaybackDecision;
  /** Set when the video is converted. */
  encoder: MediaEncoderInfo | null;
  /** Height the converted video is limited to. */
  outputHeight: number | null;
};

export type MediaPlayRequest = {
  path: string;
  capabilities: MediaClientCapabilities;
  /** Seconds into the file. Only used when streaming. */
  start?: number;
  /** ffprobe index of the audio stream to play. */
  audioStream?: number;
  /** Skip direct play (the browser said yes but then failed). */
  avoid?: "direct" | "copy";
  /** Session this one replaces (seek or track change): stopped first. */
  replaces?: string;
};

export type MediaPlayResponse =
  | {
      kind: "direct";
      url: string;
      info: MediaPlaybackInfo;
    }
  | {
      kind: "hls";
      sessionId: string;
      url: string;
      /** Seconds into the file where the stream starts. */
      offset: number;
      info: MediaPlaybackInfo;
    };

export type MediaSessionStatus = {
  sessionId: string;
  state: "starting" | "running" | "done" | "failed";
  /** Stream-relative seconds that can be played without restarting. */
  availableFrom: number;
  producedUntil: number;
  error: string | null;
};

export type MediaServerCapabilities = {
  ffmpeg: boolean;
  ffmpegVersion: string | null;
  platform: string;
  cpuCores: number;
  model: string | null;
  encoder: MediaEncoderInfo | null;
  /** Every hardware encoder that was tried, and whether it worked. */
  tried: Array<{ name: string; ok: boolean }>;
  maxTranscodes: number;
};

export type MediaErrorCode =
  | "ffmpeg_missing"
  | "busy"
  | "probe_failed"
  | "no_video"
  | "session_not_found"
  | "transcode_failed";

/** Files › video thumbnails. */
export type MediaThumbnailMode = "off" | "opened" | "background";
