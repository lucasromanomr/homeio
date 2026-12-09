import { describe, expect, it } from "vitest";
import {
  findLargeIncludedFolders,
  formatElapsedSince,
  normalizeSkippedFolderInput,
  summarizeFolderSizes,
} from "@/modules/settings/components/panel/backup-helpers";

const GB = 1024 ** 3;

describe("backup helpers", () => {
  it("turns typed or pasted paths into data-root-relative folders", () => {
    expect(normalizeSkippedFolderInput("Downloads/torrents/", "/DATA")).toEqual({ path: "Downloads/torrents" });
    expect(normalizeSkippedFolderInput("/DATA/Downloads", "/DATA")).toEqual({ path: "Downloads" });
    expect(normalizeSkippedFolderInput("./Media", "/DATA/")).toEqual({ path: "Media" });
    expect(normalizeSkippedFolderInput("/etc", "/DATA")).toHaveProperty("error");
    expect(normalizeSkippedFolderInput("/DATAX/a", "/DATA")).toHaveProperty("error");
    expect(normalizeSkippedFolderInput("a/../b", "/DATA")).toHaveProperty("error");
    expect(normalizeSkippedFolderInput("   ", "/DATA")).toHaveProperty("error");
  });

  it("splits measured sizes into included and skipped", () => {
    const folders = [
      { path: "Downloads", sizeBytes: 200 * GB, usedByApps: false },
      { path: "Documents", sizeBytes: 10 * GB, usedByApps: false },
      { path: "Media", sizeBytes: null, usedByApps: false },
    ];

    expect(summarizeFolderSizes(folders, ["Downloads"])).toEqual({
      includedBytes: 10 * GB,
      skippedBytes: 200 * GB,
    });
    expect(findLargeIncludedFolders(folders, []).map((folder) => folder.path)).toEqual(["Downloads"]);
    expect(findLargeIncludedFolders(folders, ["Downloads"])).toEqual([]);
  });

  it("describes how long a run has been going", () => {
    const now = Date.parse("2026-03-08T12:00:00.000Z");
    expect(formatElapsedSince("2026-03-08T11:59:40.000Z", now)).toBe("just now");
    expect(formatElapsedSince("2026-03-08T11:48:00.000Z", now)).toBe("12 min ago");
    expect(formatElapsedSince("2026-03-08T09:30:00.000Z", now)).toBe("2 h 30 min ago");
  });
});
