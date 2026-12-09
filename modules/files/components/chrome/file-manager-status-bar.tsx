"use client";

import { cn } from "@/lib/utils";
import { FILES_BADGE_SURFACE } from "@/modules/files/components/file-manager-surface";
import { Trash2 } from "@/components/icons/platform-icons";
import { useT } from "@/lib/i18n";

type StatusBarProps = {
  clipboardName: string | null;
  clipboardOperation: "copy" | "move" | null;
  currentPathForDisplay: string[];
  fileCount: number;
  folderCount: number;
  isStarredView: boolean;
  isTrashView: boolean;
  rootLabel: string;
  selectedFilesCount: number;
  statusNotice: string | null;
  onTrashSelected: () => void;
};

export function FileManagerStatusBar({
  clipboardName,
  clipboardOperation,
  currentPathForDisplay,
  fileCount,
  folderCount,
  isStarredView,
  isTrashView,
  rootLabel,
  selectedFilesCount,
  statusNotice,
  onTrashSelected,
}: StatusBarProps) {
  const t = useT();
  return (
    <div className="files-status flex flex-wrap items-center justify-between gap-1 border-t border-glass-border/60 bg-background/50 px-3 py-1.5 text-xs text-muted-foreground">
      <span className="flex items-center gap-3">
        <span>
          {folderCount > 0 && (folderCount > 1 ? t("{count} folders", { count: folderCount }) : t("1 folder"))}
          {folderCount > 0 && fileCount > 0 ? ", " : ""}
          {fileCount > 0 && (fileCount > 1 ? t("{count} files", { count: fileCount }) : t("1 file"))}
        </span>
        {selectedFilesCount > 1 && (
          <span className="flex items-center gap-1.5 text-primary">
            <span>{selectedFilesCount} {t("selected")}</span>
            {!isTrashView && !isStarredView && (
              <button
                onClick={onTrashSelected}
                title={t("Move selected to Trash")}
                className={cn(
                  "flex items-center gap-1 px-1.5 py-0.5 text-status-red transition-colors hover:bg-status-red/15",
                  FILES_BADGE_SURFACE,
                )}
              >
                <Trash2 className="size-3" />
                <span>{t("Trash selected")}</span>
              </button>
            )}
          </span>
        )}
      </span>

      <div className="flex items-center gap-3">
        {statusNotice && (
          <span className="max-w-72 truncate text-status-amber">{statusNotice}</span>
        )}
        {clipboardName && clipboardOperation && (
          <span className="max-w-56 truncate text-muted-foreground/60">
            {clipboardOperation === "copy" ? t("Clipboard") : t("Cut")}: {clipboardName}
          </span>
        )}
        <span className="hidden font-mono text-muted-foreground/50 md:inline handheld:hidden">
          {rootLabel}
          {currentPathForDisplay.length > 0 ? `/${currentPathForDisplay.join("/")}` : ""}
        </span>
      </div>
    </div>
  );
}
