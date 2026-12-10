/* @vitest-environment jsdom */

import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  mockDirectory,
  mockUseFilesDirectory,
  renderFileManager,
  resetFileManagerMocks,
} from "./file-manager-test-utils";
import { FileList } from "@/modules/files/components/content/file-manager-entry-views";
import type { FileEntry } from "@/modules/files/components/file-manager-presenters";

function places() {
  return within(screen.getByRole("navigation", { name: "Places" }));
}

describe("FileManager sidebar places", () => {
  beforeEach(resetFileManagerMocks);

  it("adds a folder from its menu and takes it out again", async () => {
    mockUseFilesDirectory.mockReturnValue(mockDirectory([{ name: "Movies", path: "Media/Movies", type: "folder" }]));
    await renderFileManager();

    fireEvent.contextMenu(screen.getByRole("button", { name: /^Movies/i }), { clientX: 120, clientY: 120 });
    fireEvent.click(screen.getByRole("menuitem", { name: "Add to sidebar" }));
    expect(places().getByRole("button", { name: "Movies" })).toBeTruthy();

    const entryButton = document.querySelector('[data-entry-path="Media/Movies"] button')!;
    fireEvent.contextMenu(entryButton, { clientX: 120, clientY: 120 });
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove from sidebar" }));
    expect(places().queryByRole("button", { name: "Movies" })).toBeNull();
  });

  it("removes a built-in place from its own menu, and restores the defaults", async () => {
    mockUseFilesDirectory.mockReturnValue(mockDirectory([]));
    await renderFileManager();

    fireEvent.contextMenu(places().getByRole("button", { name: "Backups" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove from sidebar" }));
    expect(places().queryByRole("button", { name: "Backups" })).toBeNull();

    fireEvent.click(places().getByRole("button", { name: "Edit" }));
    fireEvent.click(places().getByRole("button", { name: "Restore default places" }));
    expect(places().getByRole("button", { name: "Backups" })).toBeTruthy();
  });

  it("shows remove buttons in edit mode", async () => {
    mockUseFilesDirectory.mockReturnValue(mockDirectory([]));
    await renderFileManager();

    fireEvent.click(places().getByRole("button", { name: "Edit" }));
    fireEvent.click(places().getByRole("button", { name: "Remove Media from the sidebar" }));
    expect(places().queryByRole("button", { name: "Media" })).toBeNull();
    // Trash cannot be taken out.
    expect(places().queryByRole("button", { name: /Remove Trash/ })).toBeNull();
  });
});

describe("FileList column headers", () => {
  const entries: FileEntry[] = [
    { name: "a.txt", path: "a.txt", type: "file", modified: "", modifiedAt: "2026-01-01T00:00:00Z", mtimeMs: 0 },
  ];
  const noop = () => {};

  it("sorts by the clicked column and marks it", () => {
    const onSortColumn = vi.fn();
    render(
      <FileList
        entries={entries}
        isGlobalSearchActive={false}
        isTrashView={false}
        pendingEntryPath={null}
        selectedFiles={new Set()}
        sortBy="size"
        sortDir="desc"
        onSortColumn={onSortColumn}
        onEntryClick={noop}
        onEntryContextMenu={noop}
        onOpenEntry={noop}
      />,
    );

    const headers = screen.getAllByRole("columnheader");
    const size = headers.find((header) => header.textContent === "Size")!;
    expect(size.getAttribute("aria-sort")).toBe("descending");
    expect(headers.find((header) => header.textContent === "Name")!.getAttribute("aria-sort")).toBe("none");

    fireEvent.click(screen.getByRole("button", { name: "Modified" }));
    expect(onSortColumn).toHaveBeenCalledWith("modified");
  });
});
