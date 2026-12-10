import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let root = "";

vi.mock("@/lib/server/modules/files/path-resolver", () => ({
  getFilesRootInfo: vi.fn(async () => ({ rootPath: root, effectiveUid: 0, effectiveGid: 0, writable: true })),
}));

vi.mock("@/lib/server/modules/files/local-sharing", () => ({
  addLocalFolderShare: vi.fn(),
  removeLocalFolderShare: vi.fn(async () => undefined),
}));

vi.mock("@/lib/server/modules/files/local-shares-repository", () => ({
  listLocalSharesFromDb: vi.fn(async () => []),
}));

vi.mock("@/lib/server/platform/systemd", () => ({
  isActive: vi.fn(async () => "active"),
  restart: vi.fn(async () => undefined),
}));

vi.mock("@/lib/server/logging/logger", () => ({
  logServerAction: vi.fn(),
}));

import {
  addLocalFolderShare,
  removeLocalFolderShare,
} from "@/lib/server/modules/files/local-sharing";
import { listLocalSharesFromDb } from "@/lib/server/modules/files/local-shares-repository";
import {
  migrateLegacySambaShares,
  parseSambaConf,
} from "@/lib/server/modules/files/legacy-samba-shares";
import { restart as reloadUnit } from "@/lib/server/platform/systemd";

function casaConf(dataRoot: string) {
  return [
    "[torrents]",
    `   path = ${dataRoot}/Downloads/torrents`,
    "   guest ok = yes",
    "   force user = root",
    "",
    "[3d]",
    `   path = ${dataRoot}/3d`,
    "   guest ok = yes",
    "",
    "[outside]",
    `   path = ${os.tmpdir()}`,
    "   guest ok = yes",
    "",
  ].join("\n");
}

describe("CasaOS share migration", () => {
  let conf = "";

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "homeio-casa-"));
    await mkdir(path.join(root, "Downloads/torrents"), { recursive: true });
    conf = path.join(root, "smb.casa.conf");
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("parses sections and their path", () => {
    const { sections } = parseSambaConf("[a]\n path = /x\n ; path = /y\n[b]\n");
    expect(sections.map((section) => [section.name, section.path])).toEqual([
      ["a", "/x"],
      ["b", null],
    ]);
  });

  it("moves shares inside FILES_ROOT, drops missing ones, keeps the rest", async () => {
    await writeFile(conf, casaConf(root));
    vi.mocked(addLocalFolderShare).mockResolvedValue({} as never);

    const result = await migrateLegacySambaShares(conf);

    expect(result).toEqual({ migrated: ["torrents"], dropped: ["3d"], kept: ["outside"], failed: [] });
    expect(addLocalFolderShare).toHaveBeenCalledWith({ path: "Downloads/torrents", name: "torrents" });
    // Samba forgets the old section before the usershare of the same name is made.
    expect(vi.mocked(reloadUnit).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(addLocalFolderShare).mock.invocationCallOrder[0]!,
    );
    const rewritten = await readFile(conf, "utf8");
    expect(rewritten).toContain("[outside]");
    expect(rewritten).not.toContain("[torrents]");
    expect(rewritten).not.toContain("[3d]");
    expect(await readFile(`${conf}.homeio-bak`, "utf8")).toBe(casaConf(root));
  });

  it("follows a share whose folder moved to the top of FILES_ROOT", async () => {
    await rm(path.join(root, "Downloads"), { recursive: true, force: true });
    await mkdir(path.join(root, "torrents"), { recursive: true });
    await writeFile(conf, casaConf(root));
    vi.mocked(addLocalFolderShare).mockResolvedValue({} as never);

    const result = await migrateLegacySambaShares(conf);

    expect(result.migrated).toEqual(["torrents"]);
    expect(addLocalFolderShare).toHaveBeenCalledWith({ path: "torrents", name: "torrents" });
  });

  it("frees the name held by a Home io share whose folder is gone", async () => {
    await writeFile(conf, casaConf(root));
    vi.mocked(listLocalSharesFromDb).mockResolvedValueOnce([
      { id: "dead", shareName: "torrents", sourcePath: "Download/torrents", sharedPath: "Shared/torrents", createdAt: new Date(), updatedAt: new Date() },
    ]);
    vi.mocked(addLocalFolderShare).mockResolvedValue({} as never);

    await migrateLegacySambaShares(conf);

    expect(removeLocalFolderShare).toHaveBeenCalledWith("dead");
    expect(vi.mocked(removeLocalFolderShare).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(addLocalFolderShare).mock.invocationCallOrder[0]!,
    );
  });

  it("puts a share back in the file when it cannot be moved", async () => {
    await writeFile(conf, casaConf(root));
    vi.mocked(addLocalFolderShare).mockRejectedValue(
      Object.assign(new Error("usershares are disabled"), { code: "mount_failed" }),
    );

    const result = await migrateLegacySambaShares(conf);

    expect(result.failed).toEqual(["torrents"]);
    expect(await readFile(conf, "utf8")).toContain("[torrents]");
  });

  it("does nothing without the file or when every share is outside", async () => {
    await expect(migrateLegacySambaShares(conf)).resolves.toEqual({
      migrated: [],
      dropped: [],
      kept: [],
      failed: [],
    });
    const outsideOnly = `[outside]\n   path = ${os.tmpdir()}\n`;
    await writeFile(conf, outsideOnly);
    await migrateLegacySambaShares(conf);
    expect(await readFile(conf, "utf8")).toBe(outsideOnly);
    expect(reloadUnit).not.toHaveBeenCalled();
  });
});
