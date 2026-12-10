import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ensureHomeioSambaConfig } from "@/lib/server/modules/files/samba-config";

describe("ensureHomeioSambaConfig", () => {
  let dir = "";
  let paths = { smbConf: "", homeioConf: "", source: "" };

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "homeio-samba-"));
    paths = {
      smbConf: path.join(dir, "smb.conf"),
      homeioConf: path.join(dir, "homeio.conf"),
      source: path.join(process.cwd(), "packages/os/overlay-common/etc/samba/homeio.conf"),
    };
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("installs homeio.conf, includes it last and comments out guest user", async () => {
    const original = "[global]\n   guest user = nobody\n   map to guest = Bad User\n\n[torrents]\n   path = /DATA\n";
    await writeFile(paths.smbConf, original);

    await expect(ensureHomeioSambaConfig(paths)).resolves.toBe(true);

    const smbConf = await readFile(paths.smbConf, "utf8");
    expect(smbConf).toContain("   # guest user = nobody  (not a Samba parameter");
    expect(smbConf.trimEnd().endsWith(`include = ${paths.homeioConf}`)).toBe(true);
    expect(await readFile(paths.homeioConf, "utf8")).toBe(await readFile(paths.source, "utf8"));
    expect(await readFile(`${paths.smbConf}.homeio-bak`, "utf8")).toBe(original);

    // Second run: nothing left to do, so no reload.
    await expect(ensureHomeioSambaConfig(paths)).resolves.toBe(false);
  });

  it("does nothing where Samba is not installed", async () => {
    await expect(ensureHomeioSambaConfig(paths)).resolves.toBe(false);
  });
});
