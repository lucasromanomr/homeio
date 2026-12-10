import "server-only";

import { spawn, type ChildProcess } from "node:child_process";

export type FfmpegProcess = ChildProcess;
import os from "node:os";

/**
 * Starts a long-running ffmpeg (a live HLS stream for the Files player).
 *
 * `run()` fits commands that finish and return their output; a stream is a
 * process that lives as long as the player, is paused and resumed with
 * SIGSTOP/SIGCONT, and is killed when the player closes, so the caller needs
 * the child itself. The binary is fixed to ffmpeg (listed in ALLOWED_BINARIES)
 * and the arguments are built in code from a probed file, never from a request.
 * It runs below normal priority so a conversion never starves the web server.
 */
export function spawnFfmpeg(args: readonly string[]): ChildProcess {
  const child = spawn("ffmpeg", [...args], { stdio: ["ignore", "ignore", "pipe"] });
  if (child.pid) {
    try {
      os.setPriority(child.pid, 10);
    } catch {
      // Not allowed here; it runs at normal priority.
    }
  }
  return child;
}

/**
 * Runs a short ffmpeg job (a video thumbnail) below normal priority and waits
 * for it. Rejects on a non-zero exit or after `timeoutMs`.
 */
export function runFfmpegLowPriority(args: readonly string[], timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawnFfmpeg(args);
    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-1_000);
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("exit", (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.trim().split("\n").pop() || `ffmpeg exited with ${code ?? signal}`));
    });
  });
}
