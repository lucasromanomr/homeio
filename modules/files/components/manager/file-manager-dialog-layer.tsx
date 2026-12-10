"use client";

import { useT } from "@/lib/i18n";
import { FileManagerBackgroundContextMenu, FileManagerContextMenu } from "@/modules/files/components/menus/file-manager-overlays";
import {
  CreateEntryDialog,
  DeleteForeverDialog,
  FileInfoDialogOverlay,
  RenameEntryDialog,
  UploadProgressDialog,
} from "@/modules/files/components/dialogs/file-manager-dialogs";
import { GoogleDriveDialog } from "@/modules/files/components/dialogs/google-drive-dialog";
import { ConflictDialog } from "@/modules/files/components/dialogs/conflict-dialog";
import { TransferDialog } from "@/modules/files/components/dialogs/transfer-dialog";
import { ShareLinkDialog } from "@/modules/files/components/dialogs/share-link-dialog";
import { useState } from "react";
import { canPinPath, useFilesSidebarPlaces } from "@/modules/files/hooks/useFilesSidebarPlaces";
import type { ConflictChoice } from "@/modules/files/components/manager/file-manager-clipboard-actions";
import type { FileInfoResponse } from "@/lib/shared/contracts/files";
import type { FileEntry } from "@/modules/files/components/file-manager-presenters";
import type {
  ClipboardState,
  ContextMenuState,
  CreateEntryDialogState,
  PasteConflictState,
  RenameDialogState,
  TransferDialogState,
} from "@/modules/files/components/manager/file-manager-state";

type FileManagerDialogLayerProps = {
  clipboardState: ClipboardState | null;
  contextShare:
    | {
        id: string;
        shareName: string;
      }
    | undefined;
  createEntryDialog: CreateEntryDialogState | null;
  fileInfoDialog: FileInfoResponse | null;
  isTrashView: boolean;
  pasteConflict: PasteConflictState | null;
  pastePending: boolean;
  transferDialog: TransferDialogState | null;
  /** Where the transfer picker starts browsing. */
  currentPath: string[];
  renameDialog: RenameDialogState | null;
  showBackgroundContextMenu: { x: number; y: number } | null;
  showContextMenu: ContextMenuState | null;
  showEmptyTrashConfirm: boolean;
  confirmDeleteForever: FileEntry[] | null;
  canSelectAll: boolean;
  showGoogleDriveDialog: boolean;
  trashItemCount: number;
  uploadPending: boolean;
  uploadProgress: { loaded: number; total: number } | null;
  unzipPending: boolean;
  createPending: boolean;
  renamePending: boolean;
  onCloseContextMenu: () => void;
  onCloseBackgroundContextMenu: () => void;
  onOpenCreateEntryDialog: (kind: "file" | "folder") => void;
  onCloseCreateEntryDialog: () => void;
  onChangeCreateEntryDialog: (value: string) => void;
  onSubmitCreateEntryDialog: () => void;
  onCloseRenameDialog: () => void;
  onChangeRenameDialog: (value: string) => void;
  onSubmitRenameDialog: () => void;
  onCancelEmptyTrash: () => void;
  onCancelUpload: () => void;
  onConfirmEmptyTrash: () => void;
  onCancelDeleteForever: () => void;
  onConfirmDeleteForever: (entries: FileEntry[]) => void;
  onEmptyTrash: () => void;
  onSelectAll: () => void;
  onCloseFileInfoDialog: () => void;
  onConflictResolution: (choice: ConflictChoice | "stop", forRest: boolean) => void;
  onCloseTransferDialog: () => void;
  onConfirmTransfer: (entries: FileEntry[], operation: "copy" | "move", destinationPath: string) => void;
  onCloseGoogleDriveDialog: () => void;
  onCopyContextEntry: () => void;
  onCopyContextPath: () => void;
  onCopyContextNetworkPath: (style: "smb" | "windows") => void;
  onCutContextEntry: () => void;
  onDeleteForeverContextEntry: () => void;
  onDownloadContextEntry: () => void;
  onUnzipContextEntry: () => void;
  onGetInfoContextEntry: () => void;
  onMoveContextEntryToTrash: () => void;
  onOpenContextEntry: () => void;
  onPasteIntoContextEntry: () => void;
  onPasteIntoBackground: () => void;
  onRenameContextEntry: () => void;
  onRestoreContextEntry: () => void;
  onToggleContextShare: () => void;
  onToggleContextStar: () => void;
};

export function FileManagerDialogLayer({
  canSelectAll,
  clipboardState,
  confirmDeleteForever,
  onCancelDeleteForever,
  onConfirmDeleteForever,
  onEmptyTrash,
  onSelectAll,
  contextShare,
  createEntryDialog,
  createPending,
  fileInfoDialog,
  isTrashView,
  onCancelEmptyTrash,
  onCancelUpload,
  onChangeCreateEntryDialog,
  onChangeRenameDialog,
  onCloseBackgroundContextMenu,
  onCloseContextMenu,
  onCloseCreateEntryDialog,
  onCloseFileInfoDialog,
  onCloseGoogleDriveDialog,
  onCloseRenameDialog,
  onConfirmEmptyTrash,
  onConflictResolution,
  onCloseTransferDialog,
  onConfirmTransfer,
  transferDialog,
  currentPath,
  onCopyContextEntry,
  onCopyContextPath,
  onCopyContextNetworkPath,
  onCutContextEntry,
  onDeleteForeverContextEntry,
  onDownloadContextEntry,
  onUnzipContextEntry,
  onGetInfoContextEntry,
  onMoveContextEntryToTrash,
  onOpenContextEntry,
  onOpenCreateEntryDialog,
  onPasteIntoBackground,
  onPasteIntoContextEntry,
  onRenameContextEntry,
  onRestoreContextEntry,
  onSubmitCreateEntryDialog,
  onSubmitRenameDialog,
  onToggleContextShare,
  onToggleContextStar,
  pasteConflict,
  pastePending,
  renameDialog,
  renamePending,
  showBackgroundContextMenu,
  showContextMenu,
  showEmptyTrashConfirm,
  showGoogleDriveDialog,
  trashItemCount,
  uploadPending,
  uploadProgress,
  unzipPending,
}: FileManagerDialogLayerProps) {
  const t = useT();
  const [shareLinkEntry, setShareLinkEntry] = useState<FileEntry | null>(null);
  const sidebarPlaces = useFilesSidebarPlaces();
  const menuFolder =
    showContextMenu?.targets.length === 1 && showContextMenu.targets[0]?.type === "folder"
      ? showContextMenu.targets[0]
      : null;
  const menuFolderPinnable = Boolean(menuFolder && !isTrashView && currentPath[0] !== "Drive" && canPinPath(menuFolder.path.split("/").filter(Boolean)));

  return (
    <>
      {shareLinkEntry ? <ShareLinkDialog entry={shareLinkEntry} onClose={() => setShareLinkEntry(null)} /> : null}

      {showContextMenu ? (
        <FileManagerContextMenu
          contextShareActive={Boolean(contextShare)}
          targets={showContextMenu.targets}
          isTrashView={isTrashView}
          pasteDisabled={!clipboardState || isTrashView || pastePending}
          x={showContextMenu.x}
          y={showContextMenu.y}
          onClose={onCloseContextMenu}
          onCopy={onCopyContextEntry}
          onCopyPath={onCopyContextPath}
          onCopyNetworkPath={onCopyContextNetworkPath}
          onCut={onCutContextEntry}
          onDeleteForever={onDeleteForeverContextEntry}
          onDownload={onDownloadContextEntry}
          onUnzip={onUnzipContextEntry}
          onGetInfo={onGetInfoContextEntry}
          onMoveToTrash={onMoveContextEntryToTrash}
          onOpen={onOpenContextEntry}
          onPaste={onPasteIntoContextEntry}
          onRename={onRenameContextEntry}
          onRestore={onRestoreContextEntry}
          onShareLink={() => setShareLinkEntry(showContextMenu.targets[0] ?? null)}
          onToggleShare={onToggleContextShare}
          onToggleStar={onToggleContextStar}
          sidebarPinned={menuFolder ? sidebarPlaces.isPinned(menuFolder.path) : false}
          onToggleSidebar={
            menuFolder && menuFolderPinnable
              ? () =>
                  sidebarPlaces.isPinned(menuFolder.path)
                    ? sidebarPlaces.removeFolder(menuFolder.path)
                    : sidebarPlaces.addFolder(menuFolder.path, menuFolder.name)
              : undefined
          }
        />
      ) : null}

      {showBackgroundContextMenu ? (
        <FileManagerBackgroundContextMenu
          isTrashView={isTrashView}
          canSelectAll={canSelectAll}
          trashIsEmpty={trashItemCount === 0}
          pasteDisabled={!clipboardState || pastePending}
          x={showBackgroundContextMenu.x}
          y={showBackgroundContextMenu.y}
          onClose={onCloseBackgroundContextMenu}
          onEmptyTrash={onEmptyTrash}
          onSelectAll={onSelectAll}
          onNewFolder={() => onOpenCreateEntryDialog("folder")}
          onNewFile={() => onOpenCreateEntryDialog("file")}
          onPaste={onPasteIntoBackground}
        />
      ) : null}

      {createEntryDialog ? (
        <CreateEntryDialog
          dialog={createEntryDialog}
          isCreatePending={createPending}
          onClose={onCloseCreateEntryDialog}
          onDialogChange={onChangeCreateEntryDialog}
          onSubmit={onSubmitCreateEntryDialog}
        />
      ) : null}

      {renameDialog ? (
        <RenameEntryDialog
          dialog={renameDialog}
          isRenamePending={renamePending}
          onClose={onCloseRenameDialog}
          onDialogChange={onChangeRenameDialog}
          onSubmit={onSubmitRenameDialog}
        />
      ) : null}

      {showEmptyTrashConfirm ? (
        <DeleteForeverDialog
          title={t("Empty the Trash?")}
          message={
            trashItemCount === 1
              ? t("1 item is deleted for good. This cannot be undone.")
              : t("{count} items are deleted for good. This cannot be undone.", { count: trashItemCount })
          }
          confirmLabel={t("Empty Trash")}
          onCancel={onCancelEmptyTrash}
          onConfirm={onConfirmEmptyTrash}
        />
      ) : null}

      {confirmDeleteForever ? (
        <DeleteForeverDialog
          title={
            confirmDeleteForever.length === 1
              ? t("Delete “{name}” for good?", { name: confirmDeleteForever[0].name })
              : t("Delete {length} items for good?", { length: confirmDeleteForever.length })
          }
          message={
            confirmDeleteForever.length === 1
              ? t("It leaves the Trash and cannot be restored.")
              : t("They leave the Trash and cannot be restored.")
          }
          confirmLabel={t("Delete for good")}
          onCancel={onCancelDeleteForever}
          onConfirm={() => onConfirmDeleteForever(confirmDeleteForever)}
        />
      ) : null}

      {fileInfoDialog ? (
        <FileInfoDialogOverlay fileInfo={fileInfoDialog} onClose={onCloseFileInfoDialog} />
      ) : null}

      {uploadPending || uploadProgress ? (
        <UploadProgressDialog operation="upload" progress={uploadProgress} onCancel={onCancelUpload} />
      ) : unzipPending ? (
        <UploadProgressDialog operation="unzip" progress={null} />
      ) : null}

      {transferDialog ? (
        <TransferDialog
          entries={transferDialog.entries}
          initialOperation={transferDialog.operation}
          startPath={currentPath}
          onCancel={onCloseTransferDialog}
          onConfirm={(operation, destinationPath) => {
            onCloseTransferDialog();
            onConfirmTransfer(transferDialog.entries, operation, destinationPath);
          }}
        />
      ) : null}

      {pasteConflict ? (
        <ConflictDialog
          key={`${pasteConflict.job.destinationPath}:${pasteConflict.index}`}
          conflict={pasteConflict}
          onResolve={onConflictResolution}
        />
      ) : null}

      <GoogleDriveDialog
        isOpen={showGoogleDriveDialog}
        onClose={onCloseGoogleDriveDialog}
      />
    </>
  );
}
