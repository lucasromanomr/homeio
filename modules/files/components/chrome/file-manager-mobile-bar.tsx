"use client";

import { createPortal } from "react-dom";
import {
  ChevronLeft,
  Globe,
  Loader2,
  MoreHorizontal,
  PanelLeftIcon,
  Search,
  Upload,
  X,
} from "@/components/icons/platform-icons";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useWindowLeadingSlot } from "@/components/ui/window-leading-slot";
import type { ToolbarProps } from "@/modules/files/components/chrome/file-manager-toolbar";

type SortBy = ToolbarProps["sortBy"];

const SORT_LABELS: Record<SortBy, string> = {
  name: "Name",
  modified: "Date modified",
  size: "Size",
};

type MobileBarProps = ToolbarProps & {
  /** "Select": taps add to and remove from the selection instead of opening. */
  selectMode: boolean;
  onToggleSelectMode: () => void;
};

/**
 * The Files header on a phone or a tablet, laid out like the iOS Files app:
 * Back to the enclosing folder in the window's header, the folder's name
 * large, a search field that is always there, and a ⋯ menu for selecting,
 * the view, sorting, hidden files and uploading.
 */
export function FileManagerMobileBar({
  onOpenSidebar,
  currentPath,
  currentPathForDisplay,
  rootLabel,
  showPath = true,
  title,
  subtitle,
  globalSearch,
  globalSearchIsFetching,
  includeHidden,
  canUpload,
  searchQuery,
  sortBy,
  sortDir,
  uploadFilesPending,
  uploadInputRef,
  viewMode,
  onNavigateToPath,
  onSearchQueryChange,
  onSetSortBy,
  onSetViewMode,
  onToggleGlobalSearch,
  onToggleIncludeHidden,
  onToggleSortDir,
  onUploadInputChange,
  selectMode,
  onToggleSelectMode,
}: MobileBarProps) {
  const leading = useWindowLeadingSlot();
  const parent = showPath && currentPath.length > 0 ? currentPath.slice(0, -1) : null;
  const parentLabel = parent ? (parent.length === 0 ? rootLabel : currentPathForDisplay[parent.length - 1] ?? parent[parent.length - 1]) : null;

  const back =
    parent && parentLabel ? (
      <button
        type="button"
        onClick={() => onNavigateToPath(parent)}
        aria-label={`Back to ${parentLabel}`}
        className="files-bar-text flex min-w-0 items-center gap-0.5"
      >
        <ChevronLeft className="size-5 shrink-0" />
        <span className="truncate">{parentLabel}</span>
      </button>
    ) : (
      <button type="button" onClick={onOpenSidebar} aria-label="Show places" className="files-bar-text flex min-w-0 items-center gap-1.5">
        <PanelLeftIcon className="size-[18px] shrink-0" />
        <span className="truncate">Places</span>
      </button>
    );

  return (
    <div className="flex flex-col gap-2.5">
      {leading ? createPortal(back, leading) : back}
      <div className="flex items-end gap-2">
        <div className="flex min-w-0 flex-1 flex-col">
          <h1 className="truncate text-[30px] leading-tight font-extrabold tracking-[-0.02em] text-fg">{title}</h1>
          <span className="truncate text-[13px] font-semibold text-fg-2">{subtitle}</span>
        </div>
        <button
          type="button"
          onClick={onToggleSelectMode}
          aria-pressed={selectMode}
          className="files-bar-text shrink-0"
        >
          {selectMode ? "Done" : "Select"}
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label="More" className="files-bar-button">
              <MoreHorizontal className="size-5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            {onOpenSidebar ? (
              <DropdownMenuItem onSelect={onOpenSidebar}>
                <PanelLeftIcon /> Places
              </DropdownMenuItem>
            ) : null}
            {canUpload ? (
              <DropdownMenuItem disabled={uploadFilesPending} onSelect={() => uploadInputRef.current?.click()}>
                {uploadFilesPending ? <Loader2 className="animate-spin" /> : <Upload />} Upload files
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
            <DropdownMenuLabel>View</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={viewMode} onValueChange={(value) => onSetViewMode(value as "grid" | "list")}>
              <DropdownMenuRadioItem value="grid">Icons</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="list">List</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Sort by</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={sortBy} onValueChange={(value) => onSetSortBy(value as SortBy)}>
              {(Object.keys(SORT_LABELS) as SortBy[]).map((key) => (
                <DropdownMenuRadioItem key={key} value={key}>
                  {SORT_LABELS[key]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem checked={sortDir === "desc"} onCheckedChange={onToggleSortDir}>
              Descending order
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem checked={includeHidden} onCheckedChange={onToggleIncludeHidden}>
              Show hidden files
            </DropdownMenuCheckboxItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="relative flex h-10 min-w-0 items-center rounded-[12px] bg-surface-2">
        {globalSearchIsFetching ? (
          <Loader2 className="absolute left-3 size-4 animate-spin text-accent-ink" />
        ) : (
          <Search className="absolute left-3 size-4 text-fg-2" />
        )}
        <input
          type="search"
          value={searchQuery}
          onChange={(event) => onSearchQueryChange(event.target.value)}
          placeholder={globalSearch ? "Search everywhere" : "Search this folder"}
          aria-label={globalSearch ? "Search everywhere" : "Search this folder"}
          className="h-full w-full min-w-0 rounded-[12px] bg-transparent pr-[4.75rem] pl-9 font-semibold text-fg outline-none placeholder:text-fg-3 [&::-webkit-search-cancel-button]:hidden"
        />
        <button
          type="button"
          onClick={onToggleGlobalSearch}
          aria-label={globalSearch ? "Search this folder only" : "Search everywhere"}
          aria-pressed={globalSearch}
          className={
            globalSearch
              ? "absolute right-10 flex size-8 items-center justify-center rounded-full bg-accent-soft text-accent-ink"
              : "absolute right-10 flex size-8 items-center justify-center rounded-full text-fg-2"
          }
        >
          <Globe className="size-4" />
        </button>
        {searchQuery ? (
          <button
            type="button"
            onClick={() => onSearchQueryChange("")}
            aria-label="Clear search"
            className="absolute right-1 flex size-8 items-center justify-center rounded-full text-fg-2"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>
      {canUpload ? (
        <input
          ref={uploadInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(event) => {
            onUploadInputChange(Array.from(event.target.files ?? []));
            event.target.value = "";
          }}
        />
      ) : null}
    </div>
  );
}
