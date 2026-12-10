"use client";

import { useT, t as translateNow } from "@/lib/i18n";
import { ArrowDown, ArrowUp, Check, Loader2, MoreHorizontal, Play, Star } from "@/components/icons/platform-icons";
import type { SortBy, SortDir } from "@/modules/files/components/manager/file-manager-state";
import { HomeioIcon } from "@/components/icons/homeio-icon";
import type { HomeioIconName } from "@/components/icons/icon-assets";
import { cn } from "@/lib/utils";
import { buildAssetUrl } from "@/modules/files/hooks/files-api";
import { useVideoThumbnailMode, videoThumbnailUrl } from "@/modules/files/hooks/useVideoThumbnails";
import { VIDEO_EXTS } from "@/modules/files/components/viewers/media-extensions";
import {
  formatShortDate,
  getFileIcon,
  getLargeFileIcon,
  type FileEntry,
} from "@/modules/files/components/file-manager-presenters";
import React, { useEffect, useRef, useState } from "react";
import type { MouseEvent } from "react";

/**
 * The visible handle on every entry. Actions used to live behind right-click
 * alone, which is the least discoverable gesture there is — especially on a
 * trackpad. This opens the same menu at the same place.
 *
 * It stays hidden until the row is hovered, focused or selected, so a dense
 * grid does not turn into a field of dots. Selection is what makes it reachable
 * without a hover: tap an entry, the handle appears.
 */
function EntryActionsButton({
  entry,
  isSelected,
  onEntryContextMenu,
  className,
}: {
  entry: FileEntry;
  isSelected: boolean;
  onEntryContextMenu: (event: MouseEvent, entry: FileEntry) => void;
  className?: string;
}) {
  const t = useT();
  return (
    <button
      type="button"
      aria-label={t("Actions for {name}", { name: entry.name })}
      title={t("Actions")}
      onClick={(event) => {
        // Anchor the menu under the handle rather than at the pointer. A
        // keyboard activation reports clientX/clientY as 0, which the caller
        // would clamp into the window corner, far from the focused entry.
        const rect = event.currentTarget.getBoundingClientRect();
        onEntryContextMenu(
          {
            preventDefault: () => event.preventDefault(),
            stopPropagation: () => event.stopPropagation(),
            clientX: rect.left,
            clientY: rect.bottom,
          } as unknown as MouseEvent,
          entry,
        );
      }}
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-full text-fg-2 transition-all",
        "hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fill/40",
        "opacity-0 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100",
        isSelected && "opacity-100",
        className,
      )}
    >
      {/* The icon set only ships a horizontal variant; rotating it gives the
          vertical ellipsis without adding another asset. */}
      <MoreHorizontal className="size-4 rotate-90" />
    </button>
  );
}

const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "gif", "webp", "bmp"]);
const VIRTUAL_BATCH = 100;

function useVirtualLimit(total: number): [number, React.RefObject<HTMLDivElement | null>] {
  const [limit, setLimit] = useState(VIRTUAL_BATCH);
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLimit(VIRTUAL_BATCH);
  }, [total]);

  useEffect(() => {
    if (limit >= total) return;
    const el = sentinelRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setLimit((prev) => Math.min(prev + VIRTUAL_BATCH, total));
        }
      },
      { rootMargin: "200px" },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [limit, total]);

  return [limit, sentinelRef];
}

export function LoadMoreBanner({
  shown,
  total,
  onLoadMore,
}: {
  shown: number;
  total: number;
  onLoadMore: () => void;
}) {
  const t = useT();
  return (
    <div className="mt-4 flex items-center justify-center gap-3 py-2">
      <span className="text-sm font-semibold text-fg-2">
        {t("Showing {shown} of {total} results", { shown, total })}
      </span>
      <button
        onClick={onLoadMore}
        className="h-9 rounded-full bg-surface px-4 text-sm font-bold text-fg shadow-[var(--shadow-hairline)] transition-colors hover:bg-surface-2"
      >
        {t("Load more")}
      </button>
    </div>
  );
}

/** Special folders get their own house icon; every other folder the blue one. */
const FOLDER_ICON_BY_PATH: Record<string, HomeioIconName> = {
  Documents: "folder-documents",
  Download: "folder-downloads",
  Downloads: "folder-downloads",
  Media: "folder-media",
  Pictures: "folder-pictures",
  Backups: "folder-backups",
  AppData: "apps",
  Shared: "network",
};

function folderIconName(entry: FileEntry): HomeioIconName {
  return FOLDER_ICON_BY_PATH[entry.path] ?? "folder-data";
}

/** Tiles have room for a day, not a time: "Today, 14:20" becomes "Today". */
/** "Download" on disk is "Downloads" everywhere the user reads it. */
function displayName(entry: FileEntry) {
  return entry.path === "Download" ? "Downloads" : entry.name;
}

function entryMeta(entry: FileEntry) {
  const today = translateNow("Today");
  const day = entry.modified.startsWith(`${today},`) ? today : entry.modified;
  if (entry.type === "folder") return day || translateNow("Folder");
  return [entry.size, day].filter(Boolean).join(" · ");
}

/** The round check of a tile; pressing it adds or removes the tile. */
function SelectCheck({
  entry,
  isSelected,
  visible,
  onToggle,
  className,
}: {
  entry: FileEntry;
  isSelected: boolean;
  visible: boolean;
  onToggle: (event: MouseEvent) => void;
  className?: string;
}) {
  const t = useT();
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={isSelected}
      aria-label={t("Select {name}", { name: entry.name })}
      onClick={(event) => {
        event.stopPropagation();
        onToggle(event);
      }}
      className={cn(
        "absolute z-10 flex size-[26px] items-center justify-center rounded-full border-2 transition-opacity",
        isSelected
          ? "border-white bg-accent-fill text-white opacity-100"
          : "border-white/95 bg-black/18 opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
        visible && "opacity-100",
        className,
      )}
    >
      {isSelected ? <Check className="size-3.5" strokeWidth={3.4} /> : null}
    </button>
  );
}

function ImageTile({
  entry,
  isSelected,
  selecting,
  pending,
  title,
  onEntryClick,
  onEntryContextMenu,
  onOpenEntry,
  thumbnailUrl,
}: TileProps) {
  const [status, setStatus] = useState<"loading" | "loaded" | "error">("loading");
  return (
    <figure className="group relative m-0 flex min-w-0 flex-col gap-2">
      <button
        type="button"
        title={title}
        onClick={(event) => onEntryClick(event, entry)}
        onDoubleClick={() => onOpenEntry(entry)}
        onContextMenu={(event) => onEntryContextMenu(event, entry)}
        className={cn(
          "relative block aspect-[4/3] w-full cursor-pointer overflow-hidden rounded-[16px] bg-surface-2 transition-shadow",
          isSelected && "shadow-[0_0_0_3px_var(--accent-fill)]",
        )}
      >
        <span className={cn("absolute inset-0 flex items-center justify-center", status === "loaded" && "hidden")}>
          {pending ? <Loader2 className="size-7 animate-spin text-accent-ink" /> : getLargeFileIcon(entry)}
        </span>
        {status !== "error" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={thumbnailUrl ?? buildAssetUrl(entry.path)}
            alt={entry.name}
            loading="lazy"
            draggable={false}
            onLoad={() => setStatus("loaded")}
            onError={() => setStatus("error")}
            className={cn(
              "size-full object-cover transition-[transform,opacity,border-radius] duration-200",
              status === "loaded" ? "opacity-100" : "opacity-0",
              isSelected ? "scale-[0.94] rounded-[12px]" : "rounded-[16px] group-hover:scale-[1.02]",
            )}
          />
        ) : null}
        {thumbnailUrl && status === "loaded" ? (
          <span aria-hidden="true" className="pointer-events-none absolute bottom-2 left-2 flex size-7 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur">
            <Play className="ml-px size-3.5 fill-current" />
          </span>
        ) : null}
      </button>
      <SelectCheck
        entry={entry}
        isSelected={isSelected}
        visible={selecting}
        onToggle={(event) => onEntryClick(toggleEvent(event), entry)}
        className="top-2.5 left-2.5"
      />
      <EntryActionsButton
        entry={entry}
        isSelected={isSelected}
        onEntryContextMenu={onEntryContextMenu}
        className="absolute top-2 right-2 bg-surface/85 backdrop-blur"
      />
      {/* The name belongs to the photo: same clicks and menu, not the folder's. */}
      <figcaption
        className="flex min-w-0 cursor-pointer flex-col gap-px px-1"
        onClick={(event) => onEntryClick(event, entry)}
        onDoubleClick={() => onOpenEntry(entry)}
        onContextMenu={(event) => onEntryContextMenu(event, entry)}
      >
        <span className="flex min-w-0 items-center gap-1 text-sm font-bold text-fg">
          <span className="truncate">{entry.name}</span>
          {entry.starred ? <Star className="size-3 shrink-0 fill-amber-400 text-amber-400" /> : null}
        </span>
        <span className="truncate text-xs font-medium text-fg-2">{entryMeta(entry)}</span>
      </figcaption>
    </figure>
  );
}

function CardTile({
  entry,
  isSelected,
  selecting,
  pending,
  title,
  onEntryClick,
  onEntryContextMenu,
  onOpenEntry,
}: TileProps) {
  return (
    <div className="group relative min-w-0">
      <button
        type="button"
        title={title}
        onClick={(event) => onEntryClick(event, entry)}
        onDoubleClick={() => onOpenEntry(entry)}
        onContextMenu={(event) => onEntryContextMenu(event, entry)}
        className={cn(
          "flex w-full cursor-pointer flex-col items-start gap-3 rounded-[20px] border-2 bg-surface p-4 text-left shadow-[var(--shadow-hairline)] transition-colors",
          isSelected ? "border-accent-fill" : "border-transparent hover:border-line",
        )}
      >
        <span className="relative flex size-[46px] items-center justify-center">
          {pending ? (
            <Loader2 className="size-7 animate-spin text-accent-ink" />
          ) : entry.type === "folder" ? (
            <HomeioIcon name={folderIconName(entry)} size={46} lift />
          ) : (
            getLargeFileIcon(entry)
          )}
          {entry.starred && !pending ? (
            <Star className="absolute -top-1 -right-1 size-3.5 fill-amber-400 text-amber-400" />
          ) : null}
        </span>
        <span className="flex w-full min-w-0 flex-col gap-0.5 pr-6">
          <span className="truncate text-[15px] font-bold text-fg">{displayName(entry)}</span>
          <span className="truncate text-[13px] font-medium text-fg-2">{entryMeta(entry)}</span>
        </span>
      </button>
      <SelectCheck
        entry={entry}
        isSelected={isSelected}
        visible={selecting}
        onToggle={(event) => onEntryClick(toggleEvent(event), entry)}
        className={cn("top-3 right-3", !isSelected && "border-line bg-surface")}
      />
      <EntryActionsButton
        entry={entry}
        isSelected={isSelected}
        onEntryContextMenu={onEntryContextMenu}
        className="absolute right-2 bottom-3"
      />
    </div>
  );
}

type TileProps = {
  entry: FileEntry;
  isSelected: boolean;
  /** Something is selected, so every tile shows its check. */
  selecting: boolean;
  pending: boolean;
  title: string;
  onEntryClick: (event: MouseEvent, entry: FileEntry) => void;
  onEntryContextMenu: (event: MouseEvent, entry: FileEntry) => void;
  onOpenEntry: (entry: FileEntry) => void;
  /** A video's thumbnail instead of the file itself (photos). */
  thumbnailUrl?: string;
};

/** A press on a tile's check acts like Ctrl/Cmd-click: add or remove it. */
function toggleEvent(event: MouseEvent) {
  return { ctrlKey: true, metaKey: false, shiftKey: event.shiftKey } as unknown as MouseEvent;
}

export function FileGrid({
  entries,
  pendingEntryPath,
  selectedFiles,
  titleFromPath,
  onEntryClick,
  onEntryContextMenu,
  onOpenEntry,
}: {
  entries: FileEntry[];
  pendingEntryPath: string | null;
  /** Selected entry paths. */
  selectedFiles: ReadonlySet<string>;
  titleFromPath: boolean;
  onEntryClick: (event: MouseEvent, entry: FileEntry) => void;
  onEntryContextMenu: (event: MouseEvent, entry: FileEntry) => void;
  onOpenEntry: (entry: FileEntry) => void;
}) {
  const [limit, sentinelRef] = useVirtualLimit(entries.length);
  const visible = entries.slice(0, limit);
  const selecting = selectedFiles.size > 0;
  const thumbnails = useVideoThumbnailMode();
  const showThumbnails = thumbnails !== null && thumbnails !== "off";

  return (
    <>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(156px,1fr))] gap-3.5">
        {visible.map((entry) => {
          const isImage = entry.type === "file" && IMAGE_EXTS.has((entry.ext ?? "").toLowerCase());
          const isVideo = showThumbnails && entry.type === "file" && VIDEO_EXTS.has((entry.ext ?? "").toLowerCase());
          const isSelected = selectedFiles.has(entry.path);
          const Tile = isImage || isVideo ? ImageTile : CardTile;
          return (
            <div key={entry.path} data-entry-path={entry.path} aria-selected={isSelected} className="min-w-0">
              <Tile
                entry={entry}
                isSelected={isSelected}
                selecting={selecting}
                pending={pendingEntryPath === entry.path}
                title={titleFromPath ? entry.path : entry.name}
                onEntryClick={onEntryClick}
                onEntryContextMenu={onEntryContextMenu}
                onOpenEntry={onOpenEntry}
                thumbnailUrl={isVideo ? videoThumbnailUrl(entry) : undefined}
              />
            </div>
          );
        })}
      </div>
      {limit < entries.length && (
        <div ref={sentinelRef} className="flex items-center justify-center py-4">
          <Loader2 className="size-4 animate-spin text-fg-3" />
        </div>
      )}
    </>
  );
}

/**
 * A list column title that sorts by its column: a click (or tap) sorts, a
 * second one flips the order, and an arrow shows which way it runs.
 */
function SortHeader({
  column,
  label,
  sortBy,
  sortDir,
  onSort,
  align = "left",
  className,
}: {
  column: SortBy;
  label: string;
  sortBy?: SortBy;
  sortDir?: SortDir;
  onSort?: (column: SortBy) => void;
  align?: "left" | "right";
  className?: string;
}) {
  const t = useT();
  const active = sortBy === column;
  const ariaSort = active ? (sortDir === "desc" ? "descending" : "ascending") : "none";
  if (!onSort) {
    return <span className={className}>{label}</span>;
  }
  const Arrow = sortDir === "desc" ? ArrowDown : ArrowUp;
  return (
    <span role="columnheader" aria-sort={ariaSort} className={cn("flex", align === "right" && "justify-end", className)}>
      <button
        type="button"
        onClick={() => onSort(column)}
        title={t("Sort by {column}", { column: label })}
        className={cn(
          // Taller than the text so a finger finds it; the header row stays 40px.
          "-mx-1.5 inline-flex h-8 min-w-0 items-center gap-1 rounded-full px-1.5 transition-colors hover:bg-hover hover:text-fg",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fill/40",
          align === "right" && "flex-row-reverse",
          active && "text-fg",
        )}
      >
        <span className="truncate">{label}</span>
        {active ? <Arrow className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden /> : null}
      </button>
    </span>
  );
}

export function FileList({
  entries,
  isGlobalSearchActive,
  isTrashView,
  pendingEntryPath,
  selectedFiles,
  sortBy,
  sortDir,
  onSortColumn,
  onEntryClick,
  onEntryContextMenu,
  onOpenEntry,
  onRestoreEntry,
}: {
  /** The column the list is sorted by; with onSortColumn the titles become buttons. */
  sortBy?: SortBy;
  sortDir?: SortDir;
  onSortColumn?: (column: SortBy) => void;
  entries: FileEntry[];
  isGlobalSearchActive: boolean;
  isTrashView: boolean;
  /** Trash rows get a Restore button. */
  onRestoreEntry?: (entry: FileEntry) => void;
  pendingEntryPath: string | null;
  /** Selected entry paths. */
  selectedFiles: ReadonlySet<string>;
  onEntryClick: (event: MouseEvent, entry: FileEntry) => void;
  onEntryContextMenu: (event: MouseEvent, entry: FileEntry) => void;
  onOpenEntry: (entry: FileEntry) => void;
}) {
  const t = useT();
  const [limit, sentinelRef] = useVirtualLimit(entries.length);
  const visible = entries.slice(0, limit);

  return (
    // shrink-0: the file area is a flex column that scrolls. With its
    // overflow clipped, the list would otherwise shrink to the visible height
    // and cut its rows off instead of letting the area scroll (a phone held
    // sideways showed only the header).
    <div className="flex shrink-0 flex-col overflow-hidden rounded-[20px] bg-surface shadow-[var(--shadow-hairline)]">
      <div
        role="row"
        className="flex h-10 items-center gap-3 border-b border-line pr-2 pl-4 text-[13px] font-bold text-fg-2"
      >
        <SortHeader column="name" label={t("Name")} sortBy={sortBy} sortDir={sortDir} onSort={onSortColumn} className="min-w-0 flex-1" />
        {isTrashView && (
          <SortHeader column="location" label={t("Was in")} sortBy={sortBy} sortDir={sortDir} onSort={onSortColumn} className="hidden w-48 lg:flex" />
        )}
        {isGlobalSearchActive && (
          <SortHeader column="location" label={t("Folder")} sortBy={sortBy} sortDir={sortDir} onSort={onSortColumn} className="hidden w-48 lg:flex" />
        )}
        <SortHeader column="size" label={t("Size")} align="right" sortBy={sortBy} sortDir={sortDir} onSort={onSortColumn} className="hidden w-20 text-right @xl/files:flex" />
        <SortHeader
          column="modified"
          label={isTrashView ? t("Deleted") : t("Modified")}
          align="right"
          sortBy={sortBy}
          sortDir={sortDir}
          onSort={onSortColumn}
          className="hidden w-32 text-right @2xl/files:flex"
        />
        {isTrashView && onRestoreEntry ? <span className="w-[92px] shrink-0" aria-hidden="true" /> : null}
        <span className="w-8 shrink-0" aria-hidden="true" />
      </div>

      {visible.map((entry) => (
        <div
          key={entry.path}
          data-entry-path={entry.path}
          aria-selected={selectedFiles.has(entry.path)}
          className={cn(
            "group flex items-center border-b border-line pr-2 transition-colors last:border-b-0",
            selectedFiles.has(entry.path) ? "bg-accent-soft shadow-[inset_3px_0_0_var(--accent-fill)]" : "hover:bg-hover",
          )}
        >
        <button
          onClick={(event) => onEntryClick(event, entry)}
          onDoubleClick={() => onOpenEntry(entry)}
          onContextMenu={(event) => onEntryContextMenu(event, entry)}
          className="flex h-[54px] min-w-0 flex-1 cursor-pointer items-center gap-3 pl-4 text-left text-sm font-semibold"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            {pendingEntryPath === entry.path ? (
              <Loader2 className="size-4 shrink-0 animate-spin text-primary" />
            ) : (
              getFileIcon(entry)
            )}
            <span className="truncate font-extrabold text-fg">{displayName(entry)}</span>
            {entry.starred && pendingEntryPath !== entry.path && (
              <Star className="size-3 shrink-0 fill-amber-400 text-amber-400" />
            )}
          </div>

          {isTrashView && (
            <span
              className="hidden w-48 shrink-0 truncate text-fg-2 lg:block"
              title={entry.trashOriginalPath}
            >
              {entry.trashOriginalPath ? formatWasIn(entry.trashOriginalPath) : "—"}
            </span>
          )}

          {isGlobalSearchActive && (
            <span
              className="hidden w-48 shrink-0 truncate text-fg-2 lg:block"
              title={entry.path}
            >
              {entry.path.includes("/")
                ? entry.path.slice(0, entry.path.lastIndexOf("/"))
                : "/"}
            </span>
          )}

          <span className="hidden w-20 shrink-0 text-right text-fg @xl/files:block">
            {entry.type === "folder" ? "—" : (entry.size ?? "0 B")}
          </span>
          <span className="hidden w-32 shrink-0 text-right text-fg-2 @2xl/files:block">
            {isTrashView
              ? entry.trashDeletedAt
                ? formatDeletedAt(entry.trashDeletedAt)
                : "—"
              : entry.modified}
          </span>
        </button>
          {isTrashView && onRestoreEntry ? (
            <button
              type="button"
              onClick={() => onRestoreEntry(entry)}
              className="ml-3 h-8 w-[92px] shrink-0 rounded-full bg-surface-2 text-[13px] font-bold text-fg transition-colors hover:bg-surface-3"
            >
              {t("Restore")}
            </button>
          ) : null}
          <EntryActionsButton
            entry={entry}
            isSelected={selectedFiles.has(entry.path)}
            onEntryContextMenu={onEntryContextMenu}
            className="ml-1 shrink-0"
          />
        </div>
      ))}

      {limit < entries.length && (
        <div ref={sentinelRef} className="flex items-center justify-center py-4">
          <Loader2 className="size-4 animate-spin text-fg-3" />
        </div>
      )}
    </div>
  );
}

/** "Documents/Scans/2019.pdf" → "Documents › Scans": the folder it came from. */
export function formatWasIn(originalPath: string) {
  const segments = originalPath.split("/").filter(Boolean).slice(0, -1);
  return segments.length > 0 ? segments.join(" › ") : "Data";
}

/** When an item went to the Trash, in the same words as everywhere else. */
export function formatDeletedAt(iso: string, now = new Date()) {
  return formatShortDate(new Date(iso), now);
}
