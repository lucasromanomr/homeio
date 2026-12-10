import { describe, expect, it } from "vitest";
import { FILES_SIDEBAR_MAX_CUSTOM, sanitizeFilesSidebarPlaces } from "@/lib/shared/contracts/files";
import { canPinPath, normalizePlacePath } from "@/modules/files/hooks/useFilesSidebarPlaces";

describe("sanitizeFilesSidebarPlaces", () => {
  it("returns an empty sidebar for junk", () => {
    expect(sanitizeFilesSidebarPlaces(null)).toEqual({ hidden: [], custom: [] });
    expect(sanitizeFilesSidebarPlaces("x")).toEqual({ hidden: [], custom: [] });
  });

  it("keeps only known built-in ids, once", () => {
    expect(sanitizeFilesSidebarPlaces({ hidden: ["media", "media", "nope", 3] }).hidden).toEqual(["media"]);
  });

  it("cleans custom paths, drops traversal and duplicates, names from the path", () => {
    const result = sanitizeFilesSidebarPlaces({
      custom: [
        { path: "/Media/Movies/" },
        { path: "Media/Movies", name: "Dup" },
        { path: "../../etc", name: "Up" },
        { path: "Documents/./Scans", name: "  My scans  " },
        { path: "" },
        { name: "no path" },
      ],
    });
    expect(result.custom).toEqual([
      { path: "Media/Movies", name: "Movies" },
      { path: "Documents/Scans", name: "My scans" },
    ]);
  });

  it("caps the number of folders", () => {
    const custom = Array.from({ length: FILES_SIDEBAR_MAX_CUSTOM + 5 }, (_, index) => ({ path: `F${index}` }));
    expect(sanitizeFilesSidebarPlaces({ custom }).custom).toHaveLength(FILES_SIDEBAR_MAX_CUSTOM);
  });
});

describe("sidebar place paths", () => {
  it("normalizes slashes", () => {
    expect(normalizePlacePath("/a//b/")).toBe("a/b");
  });

  it("only pins real folders", () => {
    expect(canPinPath([])).toBe(false);
    expect(canPinPath(["Trash"])).toBe(false);
    expect(canPinPath(["⭐Starred"])).toBe(false);
    expect(canPinPath(["Drive", "abc"])).toBe(false);
    expect(canPinPath(["Media", "Movies"])).toBe(true);
  });
});
