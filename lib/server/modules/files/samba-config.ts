import "server-only";

import { copyFile, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Puts Home io's Samba settings in place, from the app, every time it starts
 * and before a folder is shared.
 *
 * It is the app's job and not the update script's because the in-app updater
 * runs the update.sh of the version being replaced: a server coming from 1.12
 * would never get them.
 *
 * Two files belong to Home io and are rewritten from the repository:
 * - homeio.conf: global settings only (usershares on, guests allowed, the
 *   template's name). Included from inside smb.conf's [global], after the
 *   user's own settings and before any other include: `net usershare` reads
 *   globals only up to the first share, and an include such as CasaOS's
 *   smb.casa.conf opens one. Included at the end of the file, it was skipped,
 *   and `net usershare add … guest_ok=y` failed with "usershare allow guests
 *   is not enabled" although testparm said Yes.
 * - homeio-shares.conf: the template share every usershare copies. It opens
 *   a section, so it is included on the last line.
 *
 * In smb.conf itself only the two include lines are placed (moved if they are
 * elsewhere) and an invalid `guest user` line is commented out. The original
 * is copied once to smb.conf.homeio-bak.
 */

export type SambaConfigPaths = {
  smbConf: string;
  globalConf: string;
  sharesConf: string;
  sourceDir: string;
};

export const DEFAULT_SAMBA_CONFIG_PATHS: SambaConfigPaths = {
  smbConf: "/etc/samba/smb.conf",
  globalConf: "/etc/samba/homeio.conf",
  sharesConf: "/etc/samba/homeio-shares.conf",
  sourceDir: path.join(process.cwd(), "packages/os/overlay-common/etc/samba"),
};

const MARKER = "# Added by Home io: settings for folders shared from the Files app.";

async function readIfPresent(filePath: string) {
  try {
    return await readFile(filePath, "utf8");
  } catch {
    return null;
  }
}

const compact = (line: string) => line.replace(/\s+/g, "").toLowerCase();
const isSectionHeader = (line: string) => /^\s*\[[^\]]+\]\s*$/.test(line);
const isInclude = (line: string) => /^\s*include\s*=/i.test(line);

/**
 * smb.conf with Home io's two includes where they belong. Pure, for tests.
 */
export function placeSambaIncludes(
  smbConf: string,
  globalConf: string,
  sharesConf: string,
): string {
  const ownLines = new Set([`include=${globalConf}`, `include=${sharesConf}`].map(compact));
  const lines = smbConf
    .replace(/\n+$/, "")
    .split("\n")
    .filter((line) => !ownLines.has(compact(line)) && line.trim() !== MARKER)
    // `guest user` is not a Samba parameter (homeio.conf sets guest account).
    // Every rpcd_* helper logged it as unknown, without end.
    .map((line) =>
      /^\s*guest\s+user\s*=/i.test(line)
        ? `${line.replace(/^(\s*)/, "$1# ")}  (not a Samba parameter; guest account is set in homeio.conf)`
        : line,
    );

  // Drop the blank line each earlier placement left behind it.
  while (lines.length > 0 && lines[lines.length - 1]!.trim() === "") lines.pop();

  let globalHeader = lines.findIndex((line) => compact(line) === "[global]");
  if (globalHeader === -1) {
    lines.unshift("[global]");
    globalHeader = 0;
  }

  // End of [global]'s own settings: the first include or section after it.
  let insertAt = lines.length;
  for (let index = globalHeader + 1; index < lines.length; index += 1) {
    if (isInclude(lines[index]!) || isSectionHeader(lines[index]!)) {
      insertAt = index;
      break;
    }
  }
  // Keep the blank lines and comments that lead into the next block with it.
  while (insertAt > globalHeader + 1 && /^\s*([;#].*)?$/.test(lines[insertAt - 1]!)) {
    insertAt -= 1;
  }

  lines.splice(insertAt, 0, MARKER, `   include = ${globalConf}`);
  lines.push("", MARKER, `include = ${sharesConf}`);
  return `${lines.join("\n")}\n`;
}

/** Returns whether anything changed, so the caller knows to restart smbd. */
export async function ensureHomeioSambaConfig(
  paths: SambaConfigPaths = DEFAULT_SAMBA_CONFIG_PATHS,
): Promise<boolean> {
  const [smbConf, wantedGlobal, wantedShares, installedGlobal, installedShares] =
    await Promise.all([
      readIfPresent(paths.smbConf),
      readIfPresent(path.join(paths.sourceDir, "homeio.conf")),
      readIfPresent(path.join(paths.sourceDir, "homeio-shares.conf")),
      readIfPresent(paths.globalConf),
      readIfPresent(paths.sharesConf),
    ]);
  // No Samba on this machine, or a checkout without the files: nothing to do.
  if (smbConf === null || wantedGlobal === null || wantedShares === null) return false;

  let changed = false;
  if (installedGlobal !== wantedGlobal) {
    await writeFile(paths.globalConf, wantedGlobal, { mode: 0o644 });
    changed = true;
  }
  if (installedShares !== wantedShares) {
    await writeFile(paths.sharesConf, wantedShares, { mode: 0o644 });
    changed = true;
  }

  const nextSmbConf = placeSambaIncludes(smbConf, paths.globalConf, paths.sharesConf);
  if (nextSmbConf !== smbConf) {
    const backup = `${paths.smbConf}.homeio-bak`;
    try {
      await stat(backup);
    } catch {
      await copyFile(paths.smbConf, backup);
    }
    await writeFile(paths.smbConf, nextSmbConf);
    changed = true;
  }

  return changed;
}
