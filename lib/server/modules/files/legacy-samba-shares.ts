import "server-only";

import { copyFile, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { logServerAction } from "@/lib/server/logging/logger";
import {
  addLocalFolderShare,
  removeLocalFolderShare,
} from "@/lib/server/modules/files/local-sharing";
import { listLocalSharesFromDb } from "@/lib/server/modules/files/local-shares-repository";
import { getFilesRootInfo } from "@/lib/server/modules/files/path-resolver";
import * as systemd from "@/lib/server/platform/systemd";

/**
 * Shares a server carried over from CasaOS.
 *
 * CasaOS wrote its shares as sections of /etc/samba/smb.casa.conf, which the
 * server's smb.conf still includes. Home io never knew about them: they did
 * not show up in Files, could not be stopped from there, and some pointed at
 * folders that no longer exist (one server had [3d] on a missing /DATA/3d and
 * a [torrents] on an empty folder a client kept opening).
 *
 * At startup each of those sections is either:
 * - turned into a Home io shared folder, when its folder exists inside
 *   FILES_ROOT — same name, so clients keep the address they had;
 * - pointed at FILES_ROOT/<name> when its own folder is gone but one with
 *   the share's name sits at the top of FILES_ROOT;
 * - dropped, when its folder is gone;
 * - left in the file, when it points outside FILES_ROOT, where Home io cannot
 *   manage it.
 *
 * The file is copied to `.homeio-bak` before the first change.
 */

export const CASAOS_SAMBA_CONF = "/etc/samba/smb.casa.conf";
const SAMBA_UNIT = "smbd";

export type SambaConfSection = {
  name: string;
  path: string | null;
  /** The section's lines, header included, as they are in the file. */
  lines: string[];
};

/** Splits a Samba config into its preamble and its `[name]` sections. */
export function parseSambaConf(text: string): {
  preamble: string[];
  sections: SambaConfSection[];
} {
  const preamble: string[] = [];
  const sections: SambaConfSection[] = [];
  let current: SambaConfSection | null = null;

  for (const line of text.split("\n")) {
    const header = /^\s*\[([^\]]+)\]\s*$/.exec(line);
    if (header) {
      current = { name: header[1]!.trim(), path: null, lines: [line] };
      sections.push(current);
      continue;
    }
    if (!current) {
      preamble.push(line);
      continue;
    }
    current.lines.push(line);
    const parameter = /^\s*path\s*=\s*(.*?)\s*$/i.exec(line);
    if (parameter && !/^\s*[;#]/.test(line)) {
      current.path = parameter[1] ?? null;
    }
  }

  return { preamble, sections };
}

async function isDirectory(absolutePath: string) {
  try {
    return (await stat(absolutePath)).isDirectory();
  } catch {
    return false;
  }
}

function relativeToRoot(rootPath: string, absolutePath: string) {
  const relative = path.relative(rootPath, path.resolve(absolutePath));
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    return null;
  }
  return relative.split(path.sep).join("/");
}

async function reloadSamba() {
  try {
    // Restart, not reload: smbd crashed reloading usershare config.
    if ((await systemd.isActive(SAMBA_UNIT)) === "active") {
      await systemd.restart(SAMBA_UNIT);
    }
  } catch (error) {
    logServerAction({
      level: "warn",
      layer: "service",
      action: "files.legacy-shares.reload",
      status: "error",
      message: "Unable to reload Samba after editing the CasaOS share file",
      error,
    });
  }
}

export type LegacyShareMigration = {
  migrated: string[];
  dropped: string[];
  kept: string[];
  failed: string[];
};

/** The folder a CasaOS share points at, or null when it is gone. */
async function findSharedFolder(share: SambaConfSection, rootPath: string): Promise<string | null> {
  if (share.path && (await isDirectory(share.path))) return share.path;
  // CasaOS named a share after its folder. When the folder moved to the
  // top of FILES_ROOT (one server: [torrents] still on
  // /DATA/Downloads/torrents, files in /DATA/torrents), follow it there.
  const byName = path.join(rootPath, share.name);
  if (/^[^/.][^/]*$/.test(share.name) && (await isDirectory(byName))) return byName;
  return null;
}

export async function migrateLegacySambaShares(
  confPath: string = CASAOS_SAMBA_CONF,
): Promise<LegacyShareMigration> {
  const result: LegacyShareMigration = { migrated: [], dropped: [], kept: [], failed: [] };

  let text: string;
  try {
    text = await readFile(confPath, "utf8");
  } catch {
    return result;
  }

  const { preamble, sections } = parseSambaConf(text);
  const shares = sections.filter((section) => section.name.toLowerCase() !== "global");
  if (shares.length === 0) return result;

  const { rootPath } = await getFilesRootInfo();
  const toMigrate: Array<{ name: string; relativePath: string; section: SambaConfSection }> = [];
  const remaining: SambaConfSection[] = sections.filter(
    (section) => section.name.toLowerCase() === "global",
  );

  for (const share of shares) {
    const sharePath = await findSharedFolder(share, rootPath);
    if (!sharePath) {
      result.dropped.push(share.name);
      continue;
    }
    const relativePath = relativeToRoot(rootPath, sharePath);
    // Hidden folders (.Shared, .Trash…) are Home io's own; leave those alone.
    if (!relativePath || relativePath.split("/").some((segment) => segment.startsWith("."))) {
      result.kept.push(share.name);
      remaining.push(share);
      continue;
    }
    toMigrate.push({ name: share.name, relativePath, section: share });
  }

  if (toMigrate.length === 0 && result.dropped.length === 0) return result;

  const backupPath = `${confPath}.homeio-bak`;
  try {
    await stat(backupPath);
  } catch {
    await copyFile(confPath, backupPath);
  }

  const header = [
    "# Shares from CasaOS were moved to Home io (Files › Shared) or removed",
    "# when their folder no longer existed. The original is next to this file,",
    `# as ${path.basename(backupPath)}.`,
  ];
  const body = [
    ...preamble.filter((line) => !line.startsWith("# Shares from CasaOS") && line.trim() !== ""),
    ...remaining.flatMap((section) => section.lines),
  ];
  await writeFile(confPath, `${[...header, ...body].join("\n").trimEnd()}\n`);

  // The section and the usershare would carry the same name: Samba has to
  // forget the section before the usershare can be created.
  await reloadSamba();

  // A Home io share already holding the name, on a folder that no longer
  // exists, would push the migrated one to "<name>-2" and change the address
  // clients use. Such a share serves nothing; let the name go.
  const existing = await listLocalSharesFromDb().catch(() => []);
  for (const share of toMigrate) {
    const holder = existing.find(
      (record) => record.shareName.toLowerCase() === share.name.toLowerCase(),
    );
    if (holder && !(await isDirectory(path.join(rootPath, holder.sourcePath)))) {
      await removeLocalFolderShare(holder.id).catch(() => undefined);
    }
  }

  for (const share of toMigrate) {
    try {
      await addLocalFolderShare({ path: share.relativePath, name: share.name });
      result.migrated.push(share.name);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === "share_exists") {
        result.migrated.push(share.name);
        continue;
      }
      result.failed.push(share.name);
      logServerAction({
        level: "warn",
        layer: "service",
        action: "files.legacy-shares.migrate",
        status: "error",
        message: "Unable to move a CasaOS share to Home io",
        meta: { share: share.name, path: share.relativePath },
        error,
      });
    }
  }

  // A share that could not move goes back where it was, so it keeps working
  // the old way instead of disappearing.
  const failedSections = toMigrate
    .filter((share) => result.failed.includes(share.name))
    .map((share) => share.section);
  if (failedSections.length > 0) {
    const restored = [...body, ...failedSections.flatMap((section) => section.lines)];
    await writeFile(confPath, `${[...header, ...restored].join("\n").trimEnd()}\n`);
    await reloadSamba();
  }

  logServerAction({
    level: "info",
    layer: "service",
    action: "files.legacy-shares.migrate",
    status: "success",
    message: "Moved CasaOS shares to Home io",
    meta: { ...result },
  });

  return result;
}
