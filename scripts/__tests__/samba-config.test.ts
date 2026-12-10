import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * packages/os/samba-config.sh edits a file the user may have written by hand,
 * so what it changes, and what it leaves alone, is pinned here.
 */

const SCRIPT = path.join(process.cwd(), "packages/os/samba-config.sh");

let dir = "";

function run(conf: string) {
  return execFileSync("bash", [SCRIPT, conf], { encoding: "utf8" });
}

describe("samba-config.sh", () => {
  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), "homeio-samba-config-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("renames guest user and caps logging in [global]", () => {
    const conf = path.join(dir, "smb.conf");
    writeFileSync(
      conf,
      "[global]\n   workgroup = WORKGROUP\n   guest user = nobody\n[media]\n   path = /srv\n",
    );

    run(conf);

    expect(readFileSync(conf, "utf8")).toBe(
      "[global]\n   max log size = 1000\n   log level = 1\n   workgroup = WORKGROUP\n" +
        "   guest account = nobody\n[media]\n   path = /srv\n",
    );
    expect(existsSync(`${conf}.homeio-bak`)).toBe(true);
  });

  it("keeps the user's own values and drops a duplicate guest line", () => {
    const conf = path.join(dir, "smb.conf");
    writeFileSync(
      conf,
      "[global]\n  guest account = guest\n  guest user = nobody\n  max log size = 50\n  log level = 3\n",
    );

    run(conf);

    expect(readFileSync(conf, "utf8")).toBe(
      "[global]\n  guest account = guest\n  max log size = 50\n  log level = 3\n",
    );
  });

  it("changes nothing on a second run, or when there is no smb.conf", () => {
    const conf = path.join(dir, "smb.conf");
    writeFileSync(conf, "[global]\n   max log size = 1000\n   log level = 1\n");

    expect(run(conf)).toBe("");
    expect(existsSync(`${conf}.homeio-bak`)).toBe(false);
    expect(run(path.join(dir, "missing.conf"))).toBe("");
  });
});
