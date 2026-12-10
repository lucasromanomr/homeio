import "server-only";

import { copyFile, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Puts Home io's Samba settings in place from the app itself.
 *
 * packages/os/samba-config.sh does the same from install.sh and update.sh, but
 * the in-app updater runs the update.sh of the version being replaced: a
 * server coming from 1.12 never ran the new step, so its shares kept opening
 * as the guest account and showed folders with nothing inside. Checking here,
 * right before a share is created or restored, does not depend on which
 * script ran.
 *
 * Only two things are touched: /etc/samba/homeio.conf, which belongs to Home
 * io, and one `include` line appended to smb.conf (copied once to
 * smb.conf.homeio-bak first).
 */

export type SambaConfigPaths = {
  smbConf: string;
  homeioConf: string;
  source: string;
};

export const DEFAULT_SAMBA_CONFIG_PATHS: SambaConfigPaths = {
  smbConf: "/etc/samba/smb.conf",
  homeioConf: "/etc/samba/homeio.conf",
  source: path.join(process.cwd(), "packages/os/overlay-common/etc/samba/homeio.conf"),
};

async function readIfPresent(filePath: string) {
  try {
    return await readFile(filePath, "utf8");
  } catch {
    return null;
  }
}

function includesFile(smbConf: string, homeioConf: string) {
  return smbConf
    .split("\n")
    .some((line) => line.replace(/\s+/g, "") === `include=${homeioConf}`);
}

/** Returns whether anything changed, so the caller knows to reload smbd. */
export async function ensureHomeioSambaConfig(
  paths: SambaConfigPaths = DEFAULT_SAMBA_CONFIG_PATHS,
): Promise<boolean> {
  const [smbConf, wanted, installed] = await Promise.all([
    readIfPresent(paths.smbConf),
    readIfPresent(paths.source),
    readIfPresent(paths.homeioConf),
  ]);
  // No Samba on this machine, or a checkout without the file: nothing to do.
  if (smbConf === null || wanted === null) return false;

  let changed = false;
  if (installed !== wanted) {
    await writeFile(paths.homeioConf, wanted, { mode: 0o644 });
    changed = true;
  }

  // `guest user` is not a Samba parameter (the real one, guest account, is
  // set in homeio.conf). Every rpcd_* helper logged it as unknown, without
  // end: 121 MB on one server.
  let nextSmbConf = smbConf.replace(
    /^([ \t]*)(guest[ \t]+user[ \t]*=.*)$/gim,
    "$1# $2  (not a Samba parameter; guest account is set in homeio.conf)",
  );

  if (!includesFile(nextSmbConf, paths.homeioConf)) {
    // Last, so its [global] values win and nothing after it lands in its
    // template section.
    const separator = nextSmbConf.endsWith("\n") ? "" : "\n";
    nextSmbConf = `${nextSmbConf}${separator}\n# Added by Home io: settings for folders shared from the Files app.\ninclude = ${paths.homeioConf}\n`;
  }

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
