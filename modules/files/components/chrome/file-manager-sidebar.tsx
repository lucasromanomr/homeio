"use client";

import { useT } from "@/lib/i18n";
import { HomeioIcon } from "@/components/icons/homeio-icon";
import type { HomeioIconName } from "@/components/icons/icon-assets";
import { Check, EjectIcon, Minus, Pencil, Plus, RotateCcw } from "@/components/icons/platform-icons";
import { cn } from "@/lib/utils";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { normalizePathForBackend } from "@/modules/files/components/file-manager-presenters";
import { FEATURE_FLAGS } from "@/lib/shared/feature-flags";
import {
  canPinPath,
  useFilesSidebarPlaces,
} from "@/modules/files/hooks/useFilesSidebarPlaces";
import { useEffect, useRef, useState, type ReactNode } from "react";

// The places list from the canvas ("Browse", "Select several"): house icons,
// grouped by where the files live, and the data disk at the bottom.

export type FileManagerSidebarItem = {
  /** Built-in places carry an id, so someone can take them out of the sidebar. */
  id?: string;
  name: string;
  icon: ReactNode;
  path: string[];
};

export type RemovableSidebarItem = FileManagerSidebarItem & {
  driveId: string;
  isMounted: boolean;
};

export type FileManagerSidebarSection = {
  title: string;
  items: FileManagerSidebarItem[];
};

export type CloudSidebarItem = FileManagerSidebarItem & { accountEmail: string };

export type StorageGauge = {
  percent: number;
  /** "318 GB free of 476 GB", or null while unknown. */
  text: string | null;
  freeBytes: number | null;
  totalBytes: number | null;
};

type SidebarProps = {
  /** Whether the user opened the places list while the panel is narrow. */
  sidebarOpen?: boolean;
  currentPath: string[];
  isTrashView: boolean;
  locationItems: FileManagerSidebarItem[];
  cloudItems: CloudSidebarItem[];
  removableItems: RemovableSidebarItem[];
  sidebarSections: FileManagerSidebarSection[];
  storage: StorageGauge;
  /** Items in the Trash, live; hidden while unknown or zero. */
  trashItemCount?: number;
  onNavigateToPath: (path: string[]) => void;
  onOpenNetworkDialog: () => void;
  onOpenGoogleDriveDialog: () => void;
  onMountDrive: (driveId: string) => void;
  onEjectDrive: (driveId: string) => void;
};

function isPathActive(itemPath: string[], currentPath: string[]): boolean {
  return JSON.stringify(normalizePathForBackend(itemPath)) === JSON.stringify(currentPath);
}

/** A place icon by name, or a line glyph for places without one (Starred). */
export function placeIcon(name: HomeioIconName) {
  return <HomeioIcon name={name} size={28} lift />;
}

function GroupTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <span className="flex items-center justify-between gap-2 px-3.5 pt-3 pb-1 text-[13px] font-bold text-fg-2">
      <span className="min-w-0 truncate">{children}</span>
      {action}
    </span>
  );
}

/** A place someone can take out of the sidebar, built-in or added by them. */
type EditablePlace = FileManagerSidebarItem & {
  /** "builtin:<id>" or "custom:<path>". */
  key: string;
  label: string;
  onRemove: () => void;
};

/**
 * A row of the "This server" list that can be removed: right-click, or touch
 * and hold (the Files long press sends a contextmenu here too), shows a small
 * menu; in edit mode a minus button sits on the row.
 */
function EditablePlaceRow({
  active,
  editing,
  place,
  onNavigate,
  onStartEditing,
}: {
  active: boolean;
  editing: boolean;
  place: EditablePlace;
  onNavigate: () => void;
  onStartEditing: () => void;
}) {
  const t = useT();
  const [menuOpen, setMenuOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: Event) => {
      if (wrapperRef.current?.contains(event.target as Node)) return;
      setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  return (
    <div
      ref={wrapperRef}
      className="relative flex items-center gap-1"
      data-place-press=""
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!editing) setMenuOpen(true);
      }}
    >
      {editing ? (
        <button
          type="button"
          onClick={place.onRemove}
          aria-label={t("Remove {name} from the sidebar", { name: place.label })}
          title={t("Remove from sidebar")}
          className="ml-1 flex size-7 shrink-0 items-center justify-center rounded-full bg-danger-fill text-white transition-transform active:scale-90"
        >
          <Minus className="size-4" strokeWidth={3} />
        </button>
      ) : null}
      <PlaceRow
        active={active}
        icon={place.icon}
        label={place.label}
        onClick={() => {
          if (!editing) onNavigate();
        }}
      />
      {menuOpen ? (
        <div
          role="menu"
          aria-label={t("Actions for {name}", { name: place.label })}
          className="homeio-anim-pop absolute top-full right-1 z-[200] -mt-1 min-w-52 rounded-[18px] border border-glass-edge bg-glass-strong p-1.5 text-fg shadow-[0_20px_50px_rgba(40,24,8,0.2)] backdrop-blur-[30px] dark:shadow-[0_20px_50px_rgba(0,0,0,0.45)]"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              place.onRemove();
            }}
            className="flex h-10 w-full items-center gap-3 rounded-[12px] px-3 text-left text-sm font-bold text-danger-ink hover:bg-danger-soft [&_svg]:size-4"
          >
            <Minus />
            {t("Remove from sidebar")}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onStartEditing();
            }}
            className="flex h-10 w-full items-center gap-3 rounded-[12px] px-3 text-left text-sm font-bold text-fg hover:bg-hover [&_svg]:size-4 [&_svg]:text-fg-2"
          >
            <Pencil />
            {t("Edit sidebar")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function PlaceRow({
  active,
  dimmed,
  icon,
  label,
  meta,
  onClick,
  disabled,
  title,
}: {
  active?: boolean;
  disabled?: boolean;
  title?: string;
  dimmed?: boolean;
  icon: ReactNode;
  label: string;
  meta?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-current={active ? "page" : undefined}
      className={cn(
        "disabled:cursor-not-allowed disabled:opacity-60",
        "flex h-[46px] w-full shrink-0 items-center gap-3 rounded-[23px] px-3.5 text-left text-[15px] transition-colors",
        active
          ? "bg-accent-soft font-extrabold text-accent-ink"
          : "font-semibold text-fg hover:bg-hover",
        dimmed && !active && "text-fg-3",
      )}
    >
      <span className={cn("flex size-7 shrink-0 items-center justify-center", dimmed && "opacity-60")}>{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {meta}
    </button>
  );
}

function DiskCard({ storage }: { storage: StorageGauge }) {
  const t = useT();
  const tone =
    storage.percent >= 90 ? "bg-danger-fill" : storage.percent >= 80 ? "bg-warn" : "bg-accent-fill";
  return (
    <div
      aria-label={storage.text ? t("Data disk, {text}", { text: storage.text }) : t("Data disk")}
      className="flex shrink-0 flex-col gap-2 rounded-[18px] bg-surface px-3.5 py-3 shadow-[var(--shadow-hairline)]"
    >
      <span className="flex items-center gap-2.5 text-sm font-extrabold whitespace-nowrap">
        <HomeioIcon name="data-disk" size={26} />
        {t("Data disk")}
      </span>
      <span
        role="progressbar"
        aria-label={t("Used space")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(storage.percent)}
        className="block h-2 overflow-hidden rounded-full bg-surface-3"
      >
        <span
          className={cn("block h-2 rounded-full transition-[width] duration-300", tone)}
          style={{ width: `${storage.percent}%` }}
        />
      </span>
      <span className={cn("text-[12.5px] font-bold", storage.percent >= 90 ? "text-danger-ink" : "text-fg-2")}>
        {storage.text ?? t("Reading the disk…")}
      </span>
    </div>
  );
}

export function FileManagerSidebar({
  sidebarOpen = false,
  currentPath,
  isTrashView,
  locationItems,
  cloudItems,
  removableItems,
  sidebarSections,
  storage,
  trashItemCount,
  onNavigateToPath,
  onOpenNetworkDialog,
  onOpenGoogleDriveDialog,
  onMountDrive,
  onEjectDrive,
}: SidebarProps) {
  const t = useT();
  const currentUserQuery = useCurrentUser();
  const isDemoMode = currentUserQuery.data?.isDemoMode ?? false;
  const sidebarPlaces = useFilesSidebarPlaces();
  const [editing, setEditing] = useState(false);
  const hidden = new Set(sidebarPlaces.places.hidden);
  const editablePlaces: EditablePlace[] = [
    ...sidebarSections
      .flatMap((section) => section.items)
      .filter((item) => !item.id || !hidden.has(item.id))
      .map((item) => ({
        ...item,
        key: item.id ? `builtin:${item.id}` : `item:${item.name}`,
        label: t(item.name),
        onRemove: () => {
          if (item.id) sidebarPlaces.hideBuiltin(item.id);
        },
      })),
    ...sidebarPlaces.places.custom.map((item) => ({
      name: item.name,
      icon: placeIcon("folder-data"),
      path: item.path.split("/"),
      key: `custom:${item.path}`,
      label: item.name,
      onRemove: () => sidebarPlaces.removeFolder(item.path),
    })),
  ];
  const currentFolderPath = currentPath.join("/");
  const canAddCurrent =
    !isTrashView && canPinPath(currentPath) && !sidebarPlaces.isPinned(currentFolderPath) &&
    !editablePlaces.some((place) => isPathActive(place.path, currentPath));

  return (
    <nav
      aria-label={t("Places")}
      className={cn(
        "group/places min-h-0 flex-col gap-3 pt-1",
        // Narrow: only here when asked for, and then it takes the panel.
        sidebarOpen ? "flex w-full" : "hidden",
        // Wide: always a fixed column beside the files.
        "@2xl/files:flex @2xl/files:w-[220px] @2xl/files:shrink-0",
      )}
    >
      {/* The fade over the bottom padding shows a cut-off list scrolls, instead of a row sliced by the disk card. */}
      <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1 pb-5 [mask-image:linear-gradient(to_bottom,black_calc(100%-20px),transparent)]">
      <GroupTitle
        action={
          <button
            type="button"
            onClick={() => setEditing((value) => !value)}
            aria-pressed={editing}
            className={cn(
              "-my-1 -mr-2 flex h-7 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-bold transition-colors",
              editing ? "bg-accent-fill text-white" : "text-accent-ink hover:bg-hover",
              // Out of the way until the list is hovered; always there on touch.
              !editing && "opacity-0 group-hover/places:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
            )}
          >
            {editing ? <Check className="size-3.5" strokeWidth={3} /> : null}
            {editing ? t("Done") : t("Edit")}
          </button>
        }
      >
        {t("This server")}
      </GroupTitle>
      {editablePlaces.map((place) => (
        <EditablePlaceRow
          key={place.key}
          active={isPathActive(place.path, currentPath)}
          editing={editing}
          place={place}
          onNavigate={() => onNavigateToPath(place.path)}
          onStartEditing={() => setEditing(true)}
        />
      ))}
      {editing ? (
        <>
          <PlaceRow
            dimmed
            icon={<Plus className="size-5" />}
            label={canAddCurrent ? t("Add “{name}”", { name: currentPath.at(-1) ?? "" }) : t("Add this folder")}
            onClick={() => {
              if (canAddCurrent) sidebarPlaces.addFolder(currentFolderPath, currentPath.at(-1));
            }}
            disabled={!canAddCurrent}
            title={canAddCurrent ? undefined : t("Open a folder to add it here")}
          />
          {sidebarPlaces.places.hidden.length > 0 ? (
            <PlaceRow
              dimmed
              icon={<RotateCcw className="size-5" />}
              label={t("Restore default places")}
              onClick={sidebarPlaces.restoreDefaults}
            />
          ) : null}
        </>
      ) : null}
      <PlaceRow
        active={isTrashView}
        icon={placeIcon("trash")}
        label={t("Trash")}
        meta={
          trashItemCount ? (
            <span
              className="text-xs font-bold text-fg-2 tabular-nums"
              aria-label={trashItemCount === 1 ? t("1 item") : t("{trashItemCount} items", { trashItemCount })}
            >
              {trashItemCount}
            </span>
          ) : null
        }
        onClick={() => onNavigateToPath(["Trash"])}
      />

      {removableItems.length > 0 ? (
        <>
          <GroupTitle>{t("Devices")}</GroupTitle>
          {removableItems.map((item) => (
            <div key={item.driveId} className="flex items-center gap-1">
              <PlaceRow
                active={item.isMounted && isPathActive(item.path, currentPath)}
                dimmed={!item.isMounted}
                icon={placeIcon("usb-drive")}
                label={item.name}
                meta={item.isMounted ? null : <span className="text-xs font-bold text-fg-3">{t("Mount")}</span>}
                onClick={() => (item.isMounted ? onNavigateToPath(item.path) : onMountDrive(item.driveId))}
              />
              {item.isMounted ? (
                <button
                  type="button"
                  onClick={() => onEjectDrive(item.driveId)}
                  aria-label={t("Eject {name}", { name: item.name })}
                  title={t("Eject")}
                  className="flex size-9 shrink-0 items-center justify-center rounded-full text-fg-2 transition-colors hover:bg-hover hover:text-fg"
                >
                  <EjectIcon className="size-4" />
                </button>
              ) : null}
            </div>
          ))}
        </>
      ) : null}

      {!isDemoMode ? (
        <>
          <GroupTitle>{t("Network")}</GroupTitle>
          {locationItems.map((item) => (
            <PlaceRow
              key={item.name}
              active={isPathActive(item.path, currentPath)}
              icon={placeIcon("nas")}
              label={item.name}
              onClick={() => onNavigateToPath(item.path)}
            />
          ))}
          <PlaceRow dimmed icon={placeIcon("add-share")} label={t("Add a share")} onClick={onOpenNetworkDialog} />
        </>
      ) : null}

      {FEATURE_FLAGS.GOOGLE_DRIVE && !isDemoMode ? (
        <>
          <GroupTitle>{t("Cloud")}</GroupTitle>
          {cloudItems.map((item) => (
            <PlaceRow
              key={item.path.join("/")}
              active={isPathActive(item.path, currentPath)}
              icon={placeIcon("google-drive")}
              label={cloudItems.length === 1 ? t("Google Drive") : item.name}
              onClick={() => onNavigateToPath(item.path)}
            />
          ))}
          {cloudItems.length === 0 ? (
            <PlaceRow dimmed icon={placeIcon("google-drive")} label={t("Add Google Drive")} onClick={onOpenGoogleDriveDialog} />
          ) : null}
        </>
      ) : null}

      </div>
      <DiskCard storage={storage} />
    </nav>
  );
}
