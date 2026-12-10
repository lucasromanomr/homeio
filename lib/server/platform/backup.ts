import "server-only";

import { run } from "@/lib/server/platform/process";

/**
 * The two tools a backup is made of.
 *
 * Both take a secret or a filesystem tree as an argument, and both have already
 * cost this project a bad night. `pg_dump` is handed a connection string
 * complete with password; `tar` is handed the paths that decide what a restore
 * will later delete. Neither belongs in a feature module spelling out argv by
 * hand.
 */

/**
 * Dumps a database to a file.
 *
 * The connection string carries the password, so it is never logged — not the
 * host, not the database name, nothing. There is no argument here worth a log
 * line, and one of them would leak the credential.
 */
export async function dumpDatabase(connectionString: string, outputPath: string, signal?: AbortSignal) {
  await run("pg_dump", ["--file", outputPath, connectionString], {
    signal,
    // A dump of a large install is minutes, not seconds.
    timeoutMs: 30 * 60_000,
    env: process.env,
    loggableArgs: ["--file", outputPath],
  });
}

/**
 * Creates a gzipped archive.
 *
 * The argument list is built by the caller because tar's `-C` and `--transform`
 * are positional — their effect depends on what follows them — so an
 * abstraction that reordered them would quietly change what ends up in the
 * archive. What this adds is the timeout, the environment, and a log line that
 * records the destination without the whole tree.
 */
export async function createArchive(args: readonly string[], { archivePath, signal }: { archivePath: string; signal?: AbortSignal }) {
  await run("tar", ["--warning=no-file-changed", ...args], {
    signal,
    timeoutMs: 60 * 60_000,
    env: process.env,
    loggableArgs: ["-czf", archivePath],
    // 1 is "some file changed while it was read": a document saved during the
    // night. The archive is still whole; failing the backup for it lost every
    // other file. Apps and machines are staged consistently beforehand.
    allowedExitCodes: [1],
  });
}

/** An uncompressed tar of one folder, for staging an app while it is stopped. */
export async function createPlainArchive(archivePath: string, parent: string, name: string, signal?: AbortSignal) {
  await run("tar", ["-cf", archivePath, "-C", parent, name], {
    signal,
    timeoutMs: 60 * 60_000,
    env: process.env,
    loggableArgs: ["-cf", archivePath, name],
  });
}

/** A folder's size in bytes (`du -sk -x`), or null when it can't be measured in time. */
export async function measureFolder(target: string, timeoutMs: number): Promise<number | null> {
  try {
    // -k is the one unit GNU and BusyBox du agree on; -x stays on one filesystem.
    const { stdout } = await run("du", ["-sk", "-x", target], { timeoutMs, allowedExitCodes: [1], loggableArgs: ["-sk", "-x", target] });
    const kilobytes = Number.parseInt(stdout.trim().split(/\s+/)[0] ?? "", 10);
    return Number.isFinite(kilobytes) ? kilobytes * 1024 : null;
  } catch {
    return null;
  }
}
