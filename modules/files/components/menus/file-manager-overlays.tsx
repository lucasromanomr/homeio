"use client";

import { useT, t as translateNow } from "@/lib/i18n";
import type { FileEntry } from "@/modules/files/components/file-manager-presenters";
import { cn } from "@/lib/utils";
import {
  ArrowUp,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Download,
  FileArchive,
  FileText,
  FolderOpen,
  Info,
  Link2,
  Pin,
  PinOff,
  Scissors,
  Share2,
  Star,
  Trash2,
  Users,
} from "@/components/icons/platform-icons";
import type { ReactNode } from "react";

// Context menus from the Kit ("Context menu" on the "10 · Building blocks"
// board). The item menu is built from what it acts on: one item, several, or
// items in the Trash.

/** The click point is a guess at where the menu fits; once it is drawn, lift it so its real height stays inside the window. */
function fitInParent(menu: HTMLDivElement | null) {
  const parent = menu?.offsetParent as HTMLElement | null;
  if (!menu || !parent) return;
  const overflow = menu.offsetTop + menu.offsetHeight - (parent.clientHeight - 8);
  if (overflow > 0) menu.style.top = `${Math.max(8, menu.offsetTop - overflow)}px`;
}

const MENU =
  "homeio-anim-pop absolute z-[200] min-w-56 rounded-[22px] border border-glass-edge bg-glass-strong p-2 font-sans text-fg shadow-[0_20px_50px_rgba(40,24,8,0.2)] backdrop-blur-[30px] dark:shadow-[0_20px_50px_rgba(0,0,0,0.45)]";

/** "⌘C" on a Mac, "Ctrl C" elsewhere. Menus only render after a click, so
 *  navigator is always there. */
function mod(key: string) {
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  return isMac ? `⌘${key}` : translateNow("Ctrl {key}", { key });
}


export function FileManagerContextMenu({
  contextShareActive,
  targets,
  isTrashView,
  onClose,
  onCopy,
  onCopyPath,
  onCopyNetworkPath,
  onCut,
  onDeleteForever,
  onDownload,
  onGetInfo,
  onMoveToTrash,
  onOpen,
  onPaste,
  onRename,
  onRestore,
  onShareLink,
  onToggleShare,
  onToggleStar,
  onUnzip,
  pasteDisabled,
  sidebarPinned,
  onToggleSidebar,
  x,
  y,
}: {
  contextShareActive: boolean;
  /** Whether the one folder the menu is for is in the sidebar. */
  sidebarPinned?: boolean;
  /** Adds the folder to the sidebar, or takes it out; absent where it cannot be pinned. */
  onToggleSidebar?: () => void;
  /** What the menu acts on, in display order. */
  targets: FileEntry[];
  isTrashView: boolean;
  pasteDisabled: boolean;
  x: number;
  y: number;
  onClose: () => void;
  onCopy: () => void;
  onCopyPath: () => void;
  /** Shown for a folder already shared on the network. */
  onCopyNetworkPath?: (style: "smb" | "windows") => void;
  onCut: () => void;
  onDeleteForever: () => void;
  onDownload: () => void;
  onGetInfo: () => void;
  onMoveToTrash: () => void;
  onOpen: () => void;
  onPaste: () => void;
  onRename: () => void;
  onRestore: () => void;
  onShareLink: () => void;
  onToggleShare: () => void;
  onToggleStar: () => void;
  onUnzip: () => void;
}) {
  const t = useT();
  const count = targets.length;
  const single = count === 1 ? targets[0] : null;
  const run = (action: () => void) => () => {
    action();
    onClose();
  };

  if (isTrashView) {
    return (
      <div role="menu" aria-label={t("Trash item actions")} data-state="open" ref={fitInParent} className={MENU} style={{ left: x, top: y }} onClick={(e) => e.stopPropagation()}>
        <MenuLabel>{single ? single.name : t("{count} items in Trash", { count })}</MenuLabel>
        <MenuItem icon={<ArrowUp />} label={count === 1 ? t("Restore") : t("Restore {count} items", { count })} onClick={run(onRestore)} />
        {single ? <MenuItem icon={<Info />} label={t("Get info")} onClick={run(onGetInfo)} /> : null}
        <Divider />
        <MenuItem icon={<Trash2 />} label={count === 1 ? t("Delete for good") : t("Delete {count} items for good", { count })} danger onClick={run(onDeleteForever)} />
      </div>
    );
  }

  return (
    <div role="menu" aria-label={single ? t("Actions for {name}", { name: single.name }) : t("Actions for {count} items", { count })} data-state="open" ref={fitInParent} className={MENU} style={{ left: x, top: y }} onClick={(e) => e.stopPropagation()}>
      {single ? (
        <>
          <MenuItem icon={<FolderOpen />} label={t("Open")} shortcut="Enter" onClick={run(onOpen)} />
          <MenuItem icon={<Info />} label={t("Get info")} onClick={run(onGetInfo)} />
          <MenuItem icon={<Link2 />} label={t("Copy path")} onClick={run(onCopyPath)} />
          <MenuItem icon={<FileText />} label={t("Rename")} shortcut="F2" onClick={run(onRename)} />
        </>
      ) : (
        <MenuLabel>{t("{count} items selected", { count })}</MenuLabel>
      )}

      <Divider />

      <MenuItem icon={<Copy />} label={t("Copy")} shortcut={mod("C")} onClick={run(onCopy)} />
      <MenuItem icon={<Scissors />} label={t("Cut")} shortcut={mod("X")} onClick={run(onCut)} />
      <MenuItem icon={<ClipboardPaste />} label={single?.type === "folder" ? t("Paste into folder") : t("Paste")} disabled={pasteDisabled} onClick={run(onPaste)} />

      <Divider />

      {single ? <MenuItem icon={<Star />} label={single.starred ? t("Remove star") : t("Add star")} onClick={run(onToggleStar)} /> : null}
      {single?.type === "folder" && onToggleSidebar ? (
        <MenuItem
          icon={sidebarPinned ? <PinOff /> : <Pin />}
          label={sidebarPinned ? t("Remove from sidebar") : t("Add to sidebar")}
          onClick={run(onToggleSidebar)}
        />
      ) : null}
      <MenuItem
        icon={<Download />}
        label={single ? (single.type === "folder" ? t("Download as zip") : t("Download")) : count === 1 ? t("Download item") : t("Download {count} items", { count })}
        onClick={run(onDownload)}
      />
      {single?.type === "file" && single.ext === "zip" ? <MenuItem icon={<FileArchive />} label={t("Unzip here")} onClick={run(onUnzip)} /> : null}
      {single?.type === "file" ? <MenuItem icon={<Share2 />} label={t("Share a link…")} onClick={run(onShareLink)} /> : null}
      {single?.type === "folder" ? (
        <MenuItem icon={<Users />} label={contextShareActive ? t("Stop sharing on the network") : t("Share on the network")} onClick={run(onToggleShare)} />
      ) : null}
      {single?.type === "folder" && contextShareActive && onCopyNetworkPath ? (
        <>
          <MenuItem icon={<Link2 />} label={t("Copy network path")} onClick={run(() => onCopyNetworkPath("smb"))} />
          <MenuItem icon={<Link2 />} label={t("Copy Windows network path")} onClick={run(() => onCopyNetworkPath("windows"))} />
        </>
      ) : null}

      <Divider />

      <MenuItem
        icon={<Trash2 />}
        label={count === 1 ? t("Move to Trash") : t("Move {count} items to Trash", { count })}
        shortcut="Del"
        danger
        onClick={run(onMoveToTrash)}
      />
    </div>
  );
}

export function FileManagerBackgroundContextMenu({
  isTrashView,
  pasteDisabled,
  canSelectAll,
  trashIsEmpty,
  x,
  y,
  onClose,
  onEmptyTrash,
  onNewFolder,
  onNewFile,
  onPaste,
  onSelectAll,
}: {
  isTrashView: boolean;
  pasteDisabled: boolean;
  canSelectAll: boolean;
  trashIsEmpty: boolean;
  x: number;
  y: number;
  onClose: () => void;
  onEmptyTrash: () => void;
  onNewFolder: () => void;
  onNewFile: () => void;
  onPaste: () => void;
  onSelectAll: () => void;
}) {
  const t = useT();
  const run = (action: () => void) => () => {
    action();
    onClose();
  };

  if (isTrashView) {
    return (
      <div role="menu" aria-label={t("Trash")} data-state="open" ref={fitInParent} className={MENU} style={{ left: x, top: y }} onClick={(e) => e.stopPropagation()}>
        <MenuItem icon={<CheckCircle2 />} label={t("Select all")} shortcut={mod("A")} disabled={!canSelectAll} onClick={run(onSelectAll)} />
        <Divider />
        <MenuItem icon={<Trash2 />} label={t("Empty Trash")} danger disabled={trashIsEmpty} onClick={run(onEmptyTrash)} />
      </div>
    );
  }

  return (
    <div role="menu" aria-label={t("Folder actions")} data-state="open" ref={fitInParent} className={MENU} style={{ left: x, top: y }} onClick={(e) => e.stopPropagation()}>
      <MenuItem icon={<FolderOpen />} label={t("New folder")} onClick={run(onNewFolder)} />
      <MenuItem icon={<FileText />} label={t("New file")} onClick={run(onNewFile)} />
      <Divider />
      <MenuItem icon={<ClipboardPaste />} label={t("Paste")} shortcut={mod("V")} disabled={pasteDisabled} onClick={run(onPaste)} />
      <MenuItem icon={<CheckCircle2 />} label={t("Select all")} shortcut={mod("A")} disabled={!canSelectAll} onClick={run(onSelectAll)} />
    </div>
  );
}

function Divider() {
  return <div role="separator" className="mx-2 my-1.5 h-px bg-hairline" />;
}

function MenuLabel({ children }: { children: ReactNode }) {
  return <div className="truncate px-3.5 pt-1.5 pb-1 text-xs font-extrabold text-fg-3">{children}</div>;
}

function MenuItem({
  danger,
  disabled,
  icon,
  label,
  shortcut,
  onClick,
}: {
  danger?: boolean;
  disabled?: boolean;
  icon: ReactNode;
  label: string;
  shortcut?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex h-10 w-full items-center gap-3 rounded-[14px] px-3.5 text-left text-sm font-bold transition-colors [&_svg]:size-4 [&_svg]:shrink-0",
        disabled
          ? "cursor-not-allowed text-fg-3 opacity-60"
          : danger
            ? "text-danger-ink hover:bg-danger-soft"
            : "text-fg hover:bg-hover [&_svg]:text-fg-2",
      )}
    >
      {icon}
      <span className="flex-1 truncate">{label}</span>
      {shortcut ? <span className="text-xs font-bold text-fg-3">{shortcut}</span> : null}
    </button>
  );
}
