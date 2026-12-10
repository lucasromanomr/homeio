import { describe, expect, it } from "vitest";
import { sortEntries } from "@/modules/files/components/manager/file-manager-derived";
import { nextSortForColumn } from "@/modules/files/components/manager/file-manager-state";
import type { FileEntry } from "@/modules/files/components/file-manager-presenters";

function entry(name: string, extra: Partial<FileEntry> = {}): FileEntry {
  return {
    name,
    path: extra.path ?? name,
    type: "file",
    modified: "",
    modifiedAt: "2026-01-01T00:00:00.000Z",
    mtimeMs: 0,
    ...extra,
  };
}

const names = (entries: FileEntry[]) => entries.map((item) => item.name);

describe("sortEntries", () => {
  const base = { isGlobalSearchActive: false, searchQuery: "" };

  it("sorts names naturally and keeps folders first", () => {
    const entries = [entry("File 10"), entry("file 2"), entry("Zeta", { type: "folder" }), entry("alpha", { type: "folder" })];
    expect(names(sortEntries({ ...base, currentEntries: entries, sortBy: "name", sortDir: "asc" }))).toEqual([
      "alpha",
      "Zeta",
      "file 2",
      "File 10",
    ]);
    expect(names(sortEntries({ ...base, currentEntries: entries, sortBy: "name", sortDir: "desc" }))).toEqual([
      "Zeta",
      "alpha",
      "File 10",
      "file 2",
    ]);
  });

  it("sorts by size and date, ties by name", () => {
    const entries = [
      entry("b", { sizeBytes: 10, modifiedAt: "2026-03-01T00:00:00Z" }),
      entry("a", { sizeBytes: 10, modifiedAt: "2026-01-01T00:00:00Z" }),
      entry("c", { sizeBytes: 99, modifiedAt: "2026-02-01T00:00:00Z" }),
    ];
    expect(names(sortEntries({ ...base, currentEntries: entries, sortBy: "size", sortDir: "desc" }))).toEqual(["c", "b", "a"]);
    expect(names(sortEntries({ ...base, currentEntries: entries, sortBy: "size", sortDir: "asc" }))).toEqual(["a", "b", "c"]);
    expect(names(sortEntries({ ...base, currentEntries: entries, sortBy: "modified", sortDir: "desc" }))).toEqual(["b", "c", "a"]);
  });

  it("uses the deleted date and original folder in the Trash", () => {
    const entries = [
      entry("x", { trashDeletedAt: "2026-05-01T00:00:00Z", trashOriginalPath: "Media/x", modifiedAt: "2020-01-01T00:00:00Z" }),
      entry("y", { trashDeletedAt: "2026-06-01T00:00:00Z", trashOriginalPath: "Documents/y", modifiedAt: "2030-01-01T00:00:00Z" }),
    ];
    const trash = { ...base, currentEntries: entries, isTrashView: true };
    expect(names(sortEntries({ ...trash, sortBy: "modified", sortDir: "desc" }))).toEqual(["y", "x"]);
    expect(names(sortEntries({ ...trash, sortBy: "location", sortDir: "asc" }))).toEqual(["y", "x"]);
  });

  it("sorts search results by their folder", () => {
    const entries = [entry("a", { path: "Media/Movies/a" }), entry("b", { path: "Documents/b" })];
    expect(
      names(sortEntries({ ...base, isGlobalSearchActive: true, currentEntries: entries, sortBy: "location", sortDir: "asc" })),
    ).toEqual(["b", "a"]);
  });
});

describe("nextSortForColumn", () => {
  it("flips the order on the same column", () => {
    expect(nextSortForColumn({ sortBy: "name", sortDir: "asc" }, "name")).toEqual({ sortBy: "name", sortDir: "desc" });
    expect(nextSortForColumn({ sortBy: "size", sortDir: "desc" }, "size")).toEqual({ sortBy: "size", sortDir: "asc" });
  });

  it("starts dates and sizes newest/largest first, names A to Z", () => {
    expect(nextSortForColumn({ sortBy: "name", sortDir: "asc" }, "modified")).toEqual({ sortBy: "modified", sortDir: "desc" });
    expect(nextSortForColumn({ sortBy: "name", sortDir: "desc" }, "size")).toEqual({ sortBy: "size", sortDir: "desc" });
    expect(nextSortForColumn({ sortBy: "size", sortDir: "desc" }, "name")).toEqual({ sortBy: "name", sortDir: "asc" });
    expect(nextSortForColumn({ sortBy: "size", sortDir: "desc" }, "location")).toEqual({ sortBy: "location", sortDir: "asc" });
  });
});
