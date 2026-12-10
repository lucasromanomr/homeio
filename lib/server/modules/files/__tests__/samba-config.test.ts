import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ensureHomeioSambaConfig,
  placeSambaIncludes,
} from "@/lib/server/modules/files/samba-config";

const GLOBAL = "/etc/samba/homeio.conf";
const SHARES = "/etc/samba/homeio-shares.conf";
const MARKER = "# Added by Home io: settings for folders shared from the Files app.";

describe("placeSambaIncludes", () => {
  // The layout of a server installed by CasaOS: its share file is included
  // from [global] and opens a share, so `net usershare` stops reading there.
  const casaos = [
    "[global]",
    "   workgroup = WORKGROUP",
    "   guest user = nobody",
    "   map to guest = Bad User",
    "",
    "   include = /etc/samba/smb.casa.conf",
    "",
    "[printers]",
    "   path = /var/spool/samba",
    "",
  ].join("\n");

  it("puts the global settings before CasaOS's include and the template last", () => {
    expect(placeSambaIncludes(casaos, GLOBAL, SHARES)).toBe(
      [
        "[global]",
        "   workgroup = WORKGROUP",
        "   # guest user = nobody  (not a Samba parameter; guest account is set in homeio.conf)",
        "   map to guest = Bad User",
        MARKER,
        `   include = ${GLOBAL}`,
        "",
        "   include = /etc/samba/smb.casa.conf",
        "",
        "[printers]",
        "   path = /var/spool/samba",
        "",
        MARKER,
        `include = ${SHARES}`,
        "",
      ].join("\n"),
    );
  });

  it("moves an include left at the end of the file by an earlier version", () => {
    const earlier = `${casaos}\n${MARKER}\ninclude = ${GLOBAL}\n`;
    expect(placeSambaIncludes(earlier, GLOBAL, SHARES)).toBe(
      placeSambaIncludes(casaos, GLOBAL, SHARES),
    );
  });

  it("is stable once placed", () => {
    const once = placeSambaIncludes(casaos, GLOBAL, SHARES);
    expect(placeSambaIncludes(once, GLOBAL, SHARES)).toBe(once);
  });

  it("closes [global] at the first share when there is no include", () => {
    const debian = "[global]\n   workgroup = WORKGROUP\n\n[homes]\n   browseable = no\n";
    const placed = placeSambaIncludes(debian, GLOBAL, SHARES).split("\n");
    expect(placed.indexOf(`   include = ${GLOBAL}`)).toBeLessThan(placed.indexOf("[homes]"));
  });
});

describe("ensureHomeioSambaConfig", () => {
  let dir = "";
  let paths = { smbConf: "", globalConf: "", sharesConf: "", sourceDir: "" };

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "homeio-samba-"));
    paths = {
      smbConf: path.join(dir, "smb.conf"),
      globalConf: path.join(dir, "homeio.conf"),
      sharesConf: path.join(dir, "homeio-shares.conf"),
      sourceDir: path.join(process.cwd(), "packages/os/overlay-common/etc/samba"),
    };
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("installs both files, places the includes and keeps a backup", async () => {
    const original = "[global]\n   guest user = nobody\n\n[torrents]\n   path = /DATA\n";
    await writeFile(paths.smbConf, original);

    await expect(ensureHomeioSambaConfig(paths)).resolves.toBe(true);

    const smbConf = await readFile(paths.smbConf, "utf8");
    expect(smbConf.indexOf(`include = ${paths.globalConf}`)).toBeLessThan(smbConf.indexOf("[torrents]"));
    expect(smbConf.trimEnd().endsWith(`include = ${paths.sharesConf}`)).toBe(true);
    expect(await readFile(paths.globalConf, "utf8")).not.toMatch(/^\s*\[/m);
    expect(await readFile(paths.sharesConf, "utf8")).toContain("[homeio-share-template]");
    expect(await readFile(`${paths.smbConf}.homeio-bak`, "utf8")).toBe(original);

    // Second run: nothing left to do, so no restart.
    await expect(ensureHomeioSambaConfig(paths)).resolves.toBe(false);
  });

  it("does nothing where Samba is not installed", async () => {
    await expect(ensureHomeioSambaConfig(paths)).resolves.toBe(false);
  });
});
