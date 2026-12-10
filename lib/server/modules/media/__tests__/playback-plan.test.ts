import { describe, expect, it } from "vitest";
import type { MediaClientCapabilities } from "@/lib/shared/contracts/media";
import { SOFTWARE_ENCODER, hardwareCandidates, parseEncoderList } from "@/lib/server/modules/media/hardware";
import { buildHlsArgs, containerOf, outputHeightFor, planPlayback, videoKey } from "@/lib/server/modules/media/playback-plan";
import { parseProbeOutput, type ProbedStream, type ProbeResult } from "@/lib/server/modules/media/probe";

function stream(partial: Partial<ProbedStream> & Pick<ProbedStream, "index" | "type" | "codec">): ProbedStream {
  return {
    profile: null,
    pixFmt: partial.type === "video" ? "yuv420p" : null,
    bitDepth: partial.type === "video" ? 8 : null,
    width: partial.type === "video" ? 1920 : null,
    height: partial.type === "video" ? 1080 : null,
    channels: partial.type === "audio" ? 2 : null,
    language: null,
    title: null,
    isDefault: false,
    attachedPic: false,
    ...partial,
  };
}

function probe(formatName: string, streams: ProbedStream[]): ProbeResult {
  return { formatName, durationSeconds: 600, streams };
}

const chrome: MediaClientCapabilities = {
  direct: { containers: ["mp4", "webm", "ogg"], video: ["h264", "vp8", "vp9", "av1", "theora"], audio: ["aac", "mp3", "opus", "vorbis", "flac", "pcm"] },
  stream: { video: ["h264"] },
  hls: "mse",
};

const safari: MediaClientCapabilities = {
  direct: { containers: ["mp4"], video: ["h264", "hevc", "hevc10", "vp9"], audio: ["aac", "mp3", "flac", "alac", "ac3", "eac3", "pcm"] },
  stream: { video: ["h264", "hevc", "hevc10"] },
  hls: "native",
};

const MP4 = "mov,mp4,m4a,3gp,3g2,mj2";
const MKV = "matroska,webm";

describe("planPlayback", () => {
  it("plays a browser-friendly MP4 as is", () => {
    const plan = planPlayback({
      probe: probe(MP4, [stream({ index: 0, type: "video", codec: "h264" }), stream({ index: 1, type: "audio", codec: "aac" })]),
      extension: "mp4",
      capabilities: chrome,
    });
    expect(plan).toMatchObject({ decision: "direct" });
  });

  it("remuxes an MKV whose codecs the browser takes", () => {
    const plan = planPlayback({
      probe: probe(MKV, [stream({ index: 0, type: "video", codec: "h264" }), stream({ index: 1, type: "audio", codec: "aac" })]),
      extension: "mkv",
      capabilities: chrome,
    });
    expect(plan).toMatchObject({ decision: "remux", videoCopy: true, audioCopy: true });
  });

  it("converts only the audio when it is AC-3 or DTS", () => {
    const plan = planPlayback({
      probe: probe(MKV, [stream({ index: 0, type: "video", codec: "h264" }), stream({ index: 1, type: "audio", codec: "dts", channels: 6 })]),
      extension: "mkv",
      capabilities: chrome,
    });
    expect(plan).toMatchObject({ decision: "audio", videoCopy: true, audioCopy: false });
  });

  it("transcodes HEVC for a browser without HEVC and copies it for Safari", () => {
    const file = probe(MKV, [stream({ index: 0, type: "video", codec: "hevc" }), stream({ index: 1, type: "audio", codec: "aac" })]);
    expect(planPlayback({ probe: file, extension: "mkv", capabilities: chrome })).toMatchObject({ decision: "transcode" });
    expect(planPlayback({ probe: file, extension: "mkv", capabilities: safari })).toMatchObject({ decision: "remux", videoCopy: true });
  });

  it("transcodes 10-bit H.264, which no browser decodes", () => {
    const plan = planPlayback({
      probe: probe(MKV, [stream({ index: 0, type: "video", codec: "h264", pixFmt: "yuv420p10le", bitDepth: 10 })]),
      extension: "mkv",
      capabilities: safari,
    });
    expect(plan).toMatchObject({ decision: "transcode", videoCopy: false });
  });

  it("streams when another audio track than the default is chosen", () => {
    const file = probe(MP4, [
      stream({ index: 0, type: "video", codec: "h264" }),
      stream({ index: 1, type: "audio", codec: "aac", isDefault: true }),
      stream({ index: 2, type: "audio", codec: "aac" }),
    ]);
    expect(planPlayback({ probe: file, extension: "mp4", capabilities: chrome })).toMatchObject({ decision: "direct" });
    const other = planPlayback({ probe: file, extension: "mp4", capabilities: chrome, audioStream: 2 });
    expect(other).toMatchObject({ decision: "remux" });
    expect("audio" in other && other.audio?.index).toBe(2);
  });

  it("steps down when asked to avoid direct play or copying", () => {
    const file = probe(MP4, [stream({ index: 0, type: "video", codec: "h264" }), stream({ index: 1, type: "audio", codec: "aac" })]);
    expect(planPlayback({ probe: file, extension: "mp4", capabilities: chrome, avoid: "direct" })).toMatchObject({ decision: "remux" });
    expect(planPlayback({ probe: file, extension: "mp4", capabilities: chrome, avoid: "copy" })).toMatchObject({ decision: "transcode" });
  });

  it("ignores cover art and reports files without video", () => {
    const art = probe(MP4, [stream({ index: 0, type: "video", codec: "mjpeg", attachedPic: true }), stream({ index: 1, type: "audio", codec: "aac" })]);
    expect(planPlayback({ probe: art, extension: "m4a", capabilities: chrome })).toEqual({ error: "no_video" });
  });

  it("refuses to stream where the browser has no HLS at all", () => {
    const file = probe("avi", [stream({ index: 0, type: "video", codec: "mpeg4" })]);
    expect(planPlayback({ probe: file, extension: "avi", capabilities: { ...chrome, hls: "none" } })).toEqual({ error: "unsupported" });
  });
});

describe("containerOf / videoKey", () => {
  it("tells webm from mkv by extension", () => {
    expect(containerOf(MKV, "webm")).toBe("webm");
    expect(containerOf(MKV, "mkv")).toBe("mkv");
    expect(containerOf(MP4, "mov")).toBe("mp4");
    expect(containerOf("avi", "avi")).toBe("avi");
  });

  it("marks 4:2:2 H.264 and 10-bit HEVC", () => {
    expect(videoKey(stream({ index: 0, type: "video", codec: "h264", pixFmt: "yuv422p" }))).toBe("h264-unsupported");
    expect(videoKey(stream({ index: 0, type: "video", codec: "hevc", pixFmt: "yuv420p10le", bitDepth: 10 }))).toBe("hevc10");
  });
});

describe("buildHlsArgs", () => {
  const file = probe(MKV, [stream({ index: 0, type: "video", codec: "hevc", height: 2160 }), stream({ index: 2, type: "audio", codec: "ac3" })]);

  it("copies HEVC with the hvc1 tag Safari needs and converts AC-3 to AAC", () => {
    const plan = planPlayback({ probe: file, extension: "mkv", capabilities: safari });
    if ("error" in plan) throw new Error("plan");
    const args = buildHlsArgs({ input: "/in.mkv", outDir: "/out", start: 0, plan, encoder: null, outputHeight: null });
    expect(args.join(" ")).toContain("-c:v copy -tag:v hvc1");
    expect(args.join(" ")).toContain("-map 0:2");
    expect(args.join(" ")).toContain("-c:a aac -ac 2");
    expect(args).not.toContain("-ss");
  });

  it("scales down and forces keyframes on segment boundaries when transcoding", () => {
    const plan = planPlayback({ probe: file, extension: "mkv", capabilities: chrome });
    if ("error" in plan) throw new Error("plan");
    const args = buildHlsArgs({ input: "/in.mkv", outDir: "/out", start: 90, plan, encoder: SOFTWARE_ENCODER, outputHeight: 720 });
    const line = args.join(" ");
    expect(line).toContain("-ss 90.000 -fflags +genpts -i /in.mkv");
    expect(line).toContain("-vf scale=-2:720,format=yuv420p");
    expect(line).toContain("-c:v libx264 -preset veryfast");
    expect(line).toContain("-force_key_frames expr:gte(t,n_forced*4)");
    expect(line).toContain("/out/index.m3u8");
  });

  it("puts VAAPI device options before the input", () => {
    const plan = planPlayback({ probe: file, extension: "mkv", capabilities: chrome });
    if ("error" in plan) throw new Error("plan");
    const vaapi = hardwareCandidates(["/dev/dri/renderD128"]).find((candidate) => candidate.name === "h264_vaapi")!;
    const args = buildHlsArgs({ input: "/in.mkv", outDir: "/out", start: 0, plan, encoder: vaapi, outputHeight: 1080 });
    expect(args.indexOf("-vaapi_device")).toBeLessThan(args.indexOf("-i"));
    expect(args.join(" ")).toContain("format=nv12,hwupload");
  });
});

describe("outputHeightFor", () => {
  it("keeps CPU-only ARM boards at 720p and lets GPUs do 1080p", () => {
    expect(outputHeightFor(2160, SOFTWARE_ENCODER, "arm64")).toBe(720);
    expect(outputHeightFor(2160, SOFTWARE_ENCODER, "x64")).toBe(1080);
    expect(outputHeightFor(480, SOFTWARE_ENCODER, "arm64")).toBe(480);
    expect(outputHeightFor(2160, { ...SOFTWARE_ENCODER, hardware: true }, "arm64")).toBe(1080);
  });
});

describe("parseEncoderList", () => {
  it("reads video encoder names from ffmpeg -encoders", () => {
    const names = parseEncoderList(
      [" V....D libx264              libx264 H.264", " V..... h264_v4l2m2m         V4L2 mem2mem", " A....D aac                  AAC"].join("\n"),
    );
    expect([...names]).toEqual(["libx264", "h264_v4l2m2m"]);
  });
});

describe("parseProbeOutput", () => {
  it("keeps what playback needs", () => {
    const result = parseProbeOutput(
      JSON.stringify({
        format: { format_name: "matroska,webm", duration: "5400.5" },
        streams: [
          { index: 0, codec_type: "video", codec_name: "hevc", pix_fmt: "yuv420p10le", width: 3840, height: 2160 },
          { index: 1, codec_type: "audio", codec_name: "truehd", channels: 8, tags: { LANGUAGE: "por" }, disposition: { default: 1 } },
          { index: 2, codec_type: "subtitle", codec_name: "subrip", tags: { language: "eng", title: "English SDH" } },
          { index: 3, codec_type: "attachment", codec_name: "ttf" },
        ],
      }),
    );
    expect(result.durationSeconds).toBe(5400.5);
    expect(result.streams[0]).toMatchObject({ type: "video", bitDepth: 10, height: 2160 });
    expect(result.streams[1]).toMatchObject({ type: "audio", language: "por", isDefault: true, channels: 8 });
    expect(result.streams[2]).toMatchObject({ type: "subtitle", title: "English SDH" });
    expect(result.streams[3]?.type).toBe("other");
  });
});
