"use client";

import { useT, msg } from "@/lib/i18n";
import {
  FilePlus,
  FolderPlus,
  Globe,
  Loader2,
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
import { cn } from "@/lib/utils";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

import type { SortBy } from "@/modules/files/components/manager/file-manager-state";

/** The menu offers the columns every folder has; "location" only sorts from a list header. */
type MenuSortBy = Exclude<SortBy, "location">;

// The folder header from the canvas ("Browse"): where you are in small type,
// the folder's name large, what it holds underneath, and three controls.

type ToolbarProps = {
  /** Narrow panels hide the places list, so the header carries the way to it. */
  onOpenSidebar?: () => void;
  /** Path segments as shown, and the name of the root. */
  currentPathForDisplay: string[];
  currentPath: string[];
  rootLabel: string;
  /** False for places that are not folders of Data (Trash, Starred). */
  showPath?: boolean;
  /** Large title: the folder's name, or the view's (Trash, Starred). */
  title: string;
  /** Line under the title: counts, selection, clipboard. */
  subtitle: ReactNode;
  globalSearch: boolean;
  globalSearchIsFetching: boolean;
  includeHidden: boolean;
  canUpload: boolean;
  searchQuery: string;
  sortBy: SortBy;
  sortDir: "asc" | "desc";
  uploadFilesPending: boolean;
  uploadInputRef: RefObject<HTMLInputElement | null>;
  viewMode: "grid" | "list";
  onNavigateToPath: (path: string[]) => void;
  onSearchQueryChange: (value: string) => void;
  onSetSortBy: (by: SortBy) => void;
  onSetViewMode: (mode: "grid" | "list") => void;
  onToggleGlobalSearch: () => void;
  onToggleIncludeHidden: () => void;
  onToggleSortDir: () => void;
  onUploadInputChange: (files: File[]) => void;
  /** New folder / New file. Shown where uploads are allowed; the right-click menu alone is out of reach on touch. */
  onCreateEntry?: (kind: "file" | "folder") => void;
};

const ROUND =
  "flex size-11 shrink-0 items-center justify-center rounded-full bg-surface text-fg shadow-[var(--shadow-hairline)] transition-colors hover:bg-surface-2 data-[state=open]:bg-surface-2";

const SORT_LABELS: Record<MenuSortBy, string> = {
  name: msg("Name"),
  modified: msg("Date modified"),
  size: msg("Size"),
};

function SortViewIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M4 7h16M7 12h10M10 17h4" />
    </svg>
  );
}

export function FileManagerToolbar({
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
  onCreateEntry,
}: ToolbarProps) {
  const t = useT();
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const showSearch = searchOpen || searchQuery.length > 0;

  useEffect(() => {
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen]);

  // Every ancestor of the current folder, the root first.
  const crumbs = showPath && currentPath.length > 0
    ? [
        { label: rootLabel, path: [] as string[] },
        ...currentPath.slice(0, -1).map((segment, index) => ({
          label: currentPathForDisplay[index] ?? segment,
          path: currentPath.slice(0, index + 1),
        })),
      ]
    : [];

  return (
    // On a phone the folder name keeps at least 13rem; the buttons move to a
    // row of their own rather than squeeze it down to a few letters.
    <div className="flex flex-wrap items-end gap-2.5">
      {/* Only while the places list is hidden — see @container/files. */}
      <button
        type="button"
        onClick={onOpenSidebar}
        aria-label={t("Show places")}
        title={t("Show places")}
        className={cn(ROUND, "self-center @2xl/files:hidden")}
      >
        <PanelLeftIcon className="size-[18px]" />
      </button>

      <div className="flex min-w-[min(13rem,100%)] flex-1 flex-col gap-0.5">
        {crumbs.length > 0 ? (
          <nav aria-label={t("File path")} className="flex min-w-0 items-center gap-1.5 text-[13px] font-semibold text-fg-2">
            {crumbs.map((crumb, index) => (
              <span key={crumb.path.join("/") || "root"} className="flex min-w-0 items-center gap-1.5">
                {index > 0 ? <span aria-hidden="true">›</span> : null}
                <button
                  type="button"
                  onClick={() => onNavigateToPath(crumb.path)}
                  className="max-w-40 truncate rounded-md hover:text-fg hover:underline"
                >
                  {crumb.label}
                </button>
              </span>
            ))}
          </nav>
        ) : null}
        <h1 className="truncate text-[32px] leading-tight font-extrabold tracking-[-0.02em] text-fg">{title}</h1>
        <span className="truncate text-sm font-semibold text-fg-2">{subtitle}</span>
      </div>

      <div className="ml-auto flex min-w-0 items-center gap-2.5">
        {showSearch ? (
          <div className="relative flex h-11 w-60 min-w-0 shrink items-center rounded-full bg-surface shadow-[var(--shadow-hairline)]">
            {globalSearchIsFetching ? (
              <Loader2 className="absolute left-3.5 size-4 animate-spin text-accent-ink" />
            ) : (
              <Search className="absolute left-3.5 size-4 text-fg-2" />
            )}
            <input
              ref={searchRef}
              type="text"
              value={searchQuery}
              onChange={(event) => onSearchQueryChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.stopPropagation();
                  onSearchQueryChange("");
                  setSearchOpen(false);
                }
              }}
              placeholder={globalSearch ? t("Search everywhere") : t("Search this folder")}
              aria-label={globalSearch ? t("Search everywhere") : t("Search this folder")}
              className="h-full w-full min-w-0 rounded-full bg-transparent pr-[4.5rem] pl-10 text-sm font-semibold text-fg outline-none placeholder:text-fg-3"
            />
            <button
              type="button"
              onClick={onToggleGlobalSearch}
              aria-label={globalSearch ? t("Search this folder only") : t("Search everywhere")}
              aria-pressed={globalSearch}
              title={globalSearch ? t("Search this folder only") : t("Search everywhere")}
              className={cn(
                "absolute right-9 flex size-7 items-center justify-center rounded-full transition-colors",
                globalSearch ? "bg-accent-soft text-accent-ink" : "text-fg-2 hover:bg-hover",
              )}
            >
              <Globe className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                onSearchQueryChange("");
                setSearchOpen(false);
              }}
              aria-label={t("Close search")}
              className="absolute right-1.5 flex size-7 items-center justify-center rounded-full text-fg-2 hover:bg-hover"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ) : (
          <button type="button" aria-label={t("Search")} title={t("Search")} onClick={() => setSearchOpen(true)} className={ROUND}>
            <Search className="size-[18px]" />
          </button>
        )}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={t("Sort and view")} title={t("Sort and view")} className={ROUND}>
              <SortViewIcon />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>{t("View")}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={viewMode} onValueChange={(value) => onSetViewMode(value as "grid" | "list")}>
              <DropdownMenuRadioItem value="grid">{t("Icons")}</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="list">{t("List")}</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{t("Sort by")}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={sortBy} onValueChange={(value) => onSetSortBy(value as SortBy)}>
              {(Object.keys(SORT_LABELS) as MenuSortBy[]).map((key) => (
                <DropdownMenuRadioItem key={key} value={key}>
                  {t(SORT_LABELS[key])}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem checked={sortDir === "desc"} onCheckedChange={onToggleSortDir}>
              {t("Descending order")}
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem checked={includeHidden} onCheckedChange={onToggleIncludeHidden}>
              {t("Show hidden files")}
            </DropdownMenuCheckboxItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {canUpload && onCreateEntry ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={t("New")} title={t("New folder or file")} className={ROUND}>
                <FolderPlus className="size-[18px]" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onSelect={() => onCreateEntry("folder")}>
                <FolderPlus />
                {t("New folder")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onCreateEntry("file")}>
                <FilePlus />
                {t("New file")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}

        {canUpload ? (
          <>
            <button
              type="button"
              onClick={() => uploadInputRef.current?.click()}
              disabled={uploadFilesPending}
              aria-label={t("Upload files")}
              className="flex h-11 shrink-0 items-center gap-2 rounded-full bg-accent-fill px-5 text-[15px] font-bold text-white transition-[filter] hover:brightness-110 disabled:opacity-60"
            >
              {uploadFilesPending ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
              <span className="hidden @3xl/files:inline">{t("Upload")}</span>
            </button>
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
          </>
        ) : null}
      </div>
    </div>
  );
}
