import "server-only";

import { readdir, readFile } from "node:fs/promises";
import os from "node:os";
import type { MediaServerCapabilities } from "@/lib/shared/contracts/media";
import { run } from "@/lib/server/platform/process";

// Which H.264 encoder this machine can use. Each hardware encoder ffmpeg was
// built with is tried with a one-second test clip, because being listed is
// not enough: a Raspberry Pi 5 lists h264_v4l2m2m but has no encoder block,
// and VAAPI needs a render node the service user may not be allowed to open.

export type HardwareEncoder = {
  name: string;
  label: string;
  hardware: boolean;
  /** Before `-i` (device setup). */
  inputArgs: string[];
  /** Appended to the scale filter (pixel format, upload to the GPU). */
  filters: string[];
  outputArgs: (maxrate: number) => string[];
};

function rates(maxrate: number) {
  return {
    avg: String(Math.round(maxrate * 0.7)),
    max: String(maxrate),
    buf: String(maxrate * 2),
  };
}

export const SOFTWARE_ENCODER: HardwareEncoder = {
  name: "libx264",
  label: "CPU (x264)",
  hardware: false,
  inputArgs: [],
  filters: ["format=yuv420p"],
  outputArgs: (maxrate) => {
    const { max, buf } = rates(maxrate);
    return ["-preset", "veryfast", "-crf", "23", "-maxrate", max, "-bufsize", buf, "-profile:v", "high"];
  },
};

export function hardwareCandidates(renderNodes: string[]): HardwareEncoder[] {
  const candidates: HardwareEncoder[] = [
    {
      name: "h264_nvenc",
      label: "NVIDIA NVENC",
      hardware: true,
      inputArgs: [],
      filters: ["format=yuv420p"],
      outputArgs: (maxrate) => {
        const { avg, max, buf } = rates(maxrate);
        return ["-preset", "p4", "-b:v", avg, "-maxrate", max, "-bufsize", buf, "-profile:v", "high"];
      },
    },
    {
      name: "h264_qsv",
      label: "Intel Quick Sync",
      hardware: true,
      inputArgs: [],
      filters: ["format=nv12"],
      outputArgs: (maxrate) => {
        const { avg, max, buf } = rates(maxrate);
        return ["-preset", "veryfast", "-b:v", avg, "-maxrate", max, "-bufsize", buf];
      },
    },
  ];
  for (const node of renderNodes) {
    candidates.push({
      name: "h264_vaapi",
      label: `VAAPI (${node.split("/").pop()})`,
      hardware: true,
      inputArgs: ["-vaapi_device", node],
      filters: ["format=nv12", "hwupload"],
      outputArgs: (maxrate) => {
        const { avg, max, buf } = rates(maxrate);
        return ["-b:v", avg, "-maxrate", max, "-bufsize", buf];
      },
    });
  }
  candidates.push({
    name: "h264_v4l2m2m",
    label: "V4L2 M2M (Raspberry Pi)",
    hardware: true,
    inputArgs: [],
    filters: ["format=yuv420p"],
    outputArgs: (maxrate) => ["-b:v", rates(maxrate).avg],
  });
  return candidates;
}

/** Encoder names from `ffmpeg -encoders`. */
export function parseEncoderList(output: string) {
  const names = new Set<string>();
  for (const line of output.split("\n")) {
    const match = /^\s*V[A-Z.]{5}\s+(\S+)/.exec(line);
    if (match) names.add(match[1]!);
  }
  return names;
}

async function testEncoder(encoder: HardwareEncoder) {
  try {
    await run(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        ...encoder.inputArgs,
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=1280x720:rate=30",
        "-t",
        "1",
        "-vf",
        encoder.filters.join(","),
        "-c:v",
        encoder.name,
        ...encoder.outputArgs(3_000_000),
        "-f",
        "null",
        "-",
      ],
      { timeoutMs: 20_000, quiet: true },
    );
    return true;
  } catch {
    return false;
  }
}

async function readModel() {
  for (const file of ["/proc/device-tree/model", "/sys/class/dmi/id/product_name"]) {
    try {
      const text = (await readFile(file, "utf8")).replace(/\0/g, "").trim();
      if (text) return text;
    } catch {
      // Not there on this platform.
    }
  }
  return null;
}

async function renderNodes() {
  try {
    const entries = await readdir("/dev/dri");
    return entries
      .filter((name) => name.startsWith("renderD"))
      .sort()
      .map((name) => `/dev/dri/${name}`);
  } catch {
    return [];
  }
}

export type DetectedMedia = MediaServerCapabilities & { encoderImpl: HardwareEncoder | null };

function configuredMaxTranscodes(hardware: boolean, cores: number) {
  const fromEnv = Number.parseInt(process.env.MEDIA_MAX_TRANSCODES ?? "", 10);
  if (Number.isFinite(fromEnv) && fromEnv > 0) return Math.min(fromEnv, 8);
  if (hardware) return 2;
  return cores >= 8 ? 2 : 1;
}

async function detect(): Promise<DetectedMedia> {
  const cores = os.availableParallelism?.() ?? os.cpus().length;
  const model = await readModel();
  const base = { platform: `${os.platform()}/${os.arch()}`, cpuCores: cores, model };

  let version: string | null = null;
  let encoders = new Set<string>();
  try {
    const versionOut = await run("ffmpeg", ["-hide_banner", "-version"], { timeoutMs: 10_000, quiet: true });
    version = /ffmpeg version (\S+)/.exec(versionOut.stdout)?.[1] ?? null;
    const encodersOut = await run("ffmpeg", ["-hide_banner", "-encoders"], {
      timeoutMs: 10_000,
      maxBuffer: 4 * 1024 * 1024,
      quiet: true,
    });
    encoders = parseEncoderList(encodersOut.stdout);
  } catch {
    return { ...base, ffmpeg: false, ffmpegVersion: null, encoder: null, encoderImpl: null, tried: [], maxTranscodes: 0 };
  }

  // MEDIA_ENCODER=software skips the hardware probe; =h264_vaapi etc. forces one.
  const wanted = (process.env.MEDIA_ENCODER ?? "auto").trim();
  const tried: Array<{ name: string; ok: boolean }> = [];
  let chosen: HardwareEncoder | null = null;
  if (wanted !== "software") {
    for (const candidate of hardwareCandidates(await renderNodes())) {
      if (!encoders.has(candidate.name)) continue;
      if (wanted !== "auto" && wanted !== candidate.name) continue;
      const ok = await testEncoder(candidate);
      tried.push({ name: candidate.label, ok });
      if (ok) {
        chosen = candidate;
        break;
      }
    }
  }
  if (!chosen && encoders.has("libx264")) chosen = SOFTWARE_ENCODER;

  return {
    ...base,
    ffmpeg: true,
    ffmpegVersion: version,
    encoder: chosen ? { name: chosen.name, label: chosen.label, hardware: chosen.hardware } : null,
    encoderImpl: chosen,
    tried,
    maxTranscodes: configuredMaxTranscodes(Boolean(chosen?.hardware), cores),
  };
}

let detection: Promise<DetectedMedia> | null = null;

/** Detected once per process; the test encodes take a second or two. */
export function detectMediaHardware() {
  detection ??= detect();
  return detection;
}

export function publicCapabilities(detected: DetectedMedia): MediaServerCapabilities {
  const { encoderImpl: _encoderImpl, ...rest } = detected;
  return rest;
}
