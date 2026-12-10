"use client";

import { useT, t as translateNow, msg } from "@/lib/i18n";
import type { HomeioIconName } from "@/components/icons/icon-assets";
import type { DiskMonitorEntry } from "@/lib/shared/contracts/disks";
import { useUsbDrives } from "@/modules/files/hooks/useUsbDrives";
import { diskRole, diskSize, diskUsage } from "@/modules/system/components/monitor/monitor-disks";
import { useDiskMonitor } from "@/modules/system/hooks/useDiskMonitor";
import { useSystemMetrics } from "@/modules/system/hooks/useSystemMetrics";
import {
  Card,
  CardGrid,
  Chip,
  Gallery,
  GalleryItem,
  Hero,
  Notice,
  PRIMARY_BUTTON,
  Row,
  RowButton,
  RowValue,
  errorText,
  FIELD,
  type HeroChip,
  type Tone,
} from "@/modules/settings/components/settings-parts";
import type { MediaThumbnailMode } from "@/lib/shared/contracts/media";
import { cn } from "@/lib/utils";
import { setVideoThumbnailMode, useVideoThumbnailMode } from "@/modules/files/hooks/useVideoThumbnails";
import { useState } from "react";
import { formatSize, type SettingsBackend } from "@/modules/settings/components/settings-model";

const BAR_COLORS = ["#1A66E0", "#8B5CF6", "#F59E0B", "#16A34A"];

function isUsb(disk: DiskMonitorEntry) {
  return disk.isRemovable || disk.mediaType === "removable" || disk.transport === "usb";
}

function icon(disk: DiskMonitorEntry): HomeioIconName {
  if (isUsb(disk)) return "usb-drive";
  return disk.mediaType === "hdd" ? "hdd" : "disk-nvme";
}

function health(disk: DiskMonitorEntry): { chip: string; tone: Tone } {
  if (isUsb(disk)) return { chip: translateNow("Removable"), tone: "warn" };
  if (disk.health === "healthy") return { chip: translateNow("Healthy"), tone: "ok" };
  if (disk.health === "degraded") return { chip: translateNow("Failing"), tone: "bad" };
  return { chip: translateNow("No SMART data"), tone: "off" };
}

/** Shown after the share's source, so lower case. */
const SHARE_STATUS: Record<string, string> = {
  Mounted: msg("mounted"),
  Unmounted: msg("unmounted"),
  "Partially configured": msg("partially configured"),
};

export function StorageSection({
  backend,
  onOpenFiles,
}: {
  backend: SettingsBackend;
  onOpenFiles?: () => void;
}) {
  const t = useT();
  const monitor = useDiskMonitor(true);
  const { data: metrics } = useSystemMetrics();
  const usb = useUsbDrives();
  const storage = backend.storage;

  const disks = monitor.data?.disks ?? [];
  const internal = disks.filter((disk) => !isUsb(disk));
  const removable = disks.filter(isUsb);
  const volumes = metrics?.storage?.volumes;
  const totalBytes = internal.reduce((sum, disk) => sum + (disk.sizeBytes ?? 0), 0) || storage.totalBytes;
  const failing = internal.filter((disk) => disk.health === "degraded").length;
  const unknown = internal.filter((disk) => disk.health !== "healthy" && disk.health !== "degraded").length;
  const localShares = storage.shares.filter((share) => share.protocol !== "SMB/CIFS");
  const networkShares = storage.shares.filter((share) => share.protocol === "SMB/CIFS");

  const diskChip: HeroChip =
    internal.length === 0
      ? { text: t("No disks found"), tone: "off" }
      : failing
        ? { text: failing === 1 ? t("1 disk is failing") : t("{count} disks are failing", { count: failing }), tone: "bad" }
        : unknown === internal.length
          ? { text: t("No disk health data"), tone: "off" }
          : { text: t("All disks healthy"), tone: "ok" };

  const parts = [
    internal.length ? (internal.length === 1 ? t("1 disk inside") : t("{count} disks inside", { count: internal.length })) : null,
    removable.length ? (removable.length === 1 ? t("1 USB drive") : t("{count} USB drives", { count: removable.length })) : null,
    networkShares.length
      ? networkShares.length === 1
        ? t("1 NAS share")
        : t("{count} NAS shares", { count: networkShares.length })
      : null,
  ].filter(Boolean) as string[];
  const sub =
    parts.length > 1
      ? t("{names} and {last}", { names: parts.slice(0, -1).join(", "), last: parts.at(-1) })
      : (parts[0] ?? t("No disks found yet"));

  return (
    <>
      {storage.warning ? <Notice>{storage.warning}</Notice> : null}
      {monitor.data?.unavailableReason ? <Notice tone="info">{monitor.data.unavailableReason}</Notice> : null}
      <Hero
        label={t("Storage")}
        icon="storage"
        title={totalBytes ? t("{size} of storage", { size: formatSize(totalBytes) }) : t("Storage")}
        sub={sub}
        chips={[diskChip, { text: t("Files live in {mountPath}", { mountPath: storage.mountPath }), tone: "info" }]}
        stats={[
          { label: t("Used"), value: formatSize(storage.usedBytes) },
          { label: t("Free"), value: formatSize(storage.availableBytes) },
          { label: t("Disks"), value: String(disks.length || "—") },
          { label: t("Shared folders"), value: String(localShares.length) },
        ]}
      />
      <CardGrid>
        <Card title={t("Disks")} wide>
          {monitor.isLoading ? (
            <Row icon="storage" label={t("Finding the disks…")} />
          ) : disks.length === 0 ? (
            <Row icon="storage" label={t("No disks found")} hint={monitor.error instanceof Error ? monitor.error.message : undefined} />
          ) : (
            <Gallery cols={3}>
              {disks.map((disk, index) => {
                const used = diskUsage(disk, volumes);
                const state = health(disk);
                const drive = usb.drives.find((entry) => entry.device === disk.device || entry.device.endsWith(`/${disk.name}`));
                const role = diskRole(disk);
                const model = [disk.vendor, disk.model].filter(Boolean).join(" ");
                const fs = disk.partitions.find((partition) => partition.fstype)?.fstype;
                return (
                  <GalleryItem
                    key={disk.name}
                    icon={icon(disk)}
                    title={isUsb(disk) ? model || disk.name : role && role !== "USB" ? `${disk.name} · ${role}` : disk.name}
                    sub={[isUsb(disk) ? "USB" : model || null, diskSize(disk.sizeBytes), isUsb(disk) ? fs : null].filter(Boolean).join(" · ")}
                    chip={state.chip}
                    tone={state.tone}
                    bar={used ? { percent: used.percent, color: BAR_COLORS[index % BAR_COLORS.length] } : undefined}
                    action={drive ? { label: usb.isEjecting ? t("Ejecting…") : t("Eject"), onClick: () => usb.eject(drive.id), disabled: usb.isEjecting } : undefined}
                  />
                );
              })}
            </Gallery>
          )}
        </Card>
        <Card title={t("Shared folders")}>
          {localShares.map((share) => (
            <Row key={share.id} icon="shared-folder" label={share.name} hint={share.source}>
              <Chip tone={share.status === "Mounted" ? "ok" : share.status === "Unmounted" ? "off" : "warn"}>
                {share.status === "Mounted" ? "SMB" : t(share.status)}
              </Chip>
            </Row>
          ))}
          <Row icon="folder-data" label={t("Share a folder")} hint={t("Seen by other computers on the network")}>
            {onOpenFiles ? (
              <RowButton tone="primary" onClick={onOpenFiles}>
                {t("Add")}
              </RowButton>
            ) : null}
          </Row>
        </Card>
        <Card title={t("Network shares")}>
          {networkShares.length > 0 ? (
            networkShares.map((share) => (
              <Row key={share.id} icon="nas" label={t("Network share")} hint={`${share.source} · ${t(SHARE_STATUS[share.status] ?? share.status.toLowerCase())}`}>
                <RowValue>{share.name}</RowValue>
              </Row>
            ))
          ) : (
            <Row icon="nas" label={t("No network share yet")} hint={t("Folders from a NAS or another computer")}>
              {onOpenFiles ? <RowButton onClick={onOpenFiles}>{t("Connect in Files")}</RowButton> : null}
            </Row>
          )}
        </Card>
        <VideoThumbnailsCard />
      </CardGrid>
    </>
  );
}

const THUMBNAIL_HINTS: Record<MediaThumbnailMode, string> = {
  off: msg("Files shows the film icon for videos"),
  opened: msg("A frame from each video you play, made when it opens"),
  background: msg("Every video, found slowly in the background when the server is idle"),
};

/** Files › video thumbnails: off, for played videos, or for every video. */
function VideoThumbnailsCard() {
  const t = useT();
  const mode = useVideoThumbnailMode();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Card title={t("Files")}>
      <Row icon="folder-media" label={t("Video thumbnails")} hint={mode ? t(THUMBNAIL_HINTS[mode]) : undefined}>
        <select
          aria-label={t("Video thumbnails")}
          className={cn(FIELD, "h-9 w-auto max-w-[48%]")}
          value={mode ?? "opened"}
          disabled={mode === null || saving}
          onChange={(event) => {
            setSaving(true);
            setError(null);
            void setVideoThumbnailMode(event.target.value as MediaThumbnailMode)
              .catch((cause: unknown) => setError(errorText(cause)))
              .finally(() => setSaving(false));
          }}
        >
          <option value="off">{t("Off")}</option>
          <option value="opened">{t("Videos you play")}</option>
          <option value="background">{t("All videos")}</option>
        </select>
      </Row>
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </Card>
  );
}

/** The section's action in the title row. */
export function StorageAction({ onOpenDiskManager }: { onOpenDiskManager?: () => void }) {
  const t = useT();
  if (!onOpenDiskManager) return null;
  return (
    <button type="button" className={PRIMARY_BUTTON} onClick={onOpenDiskManager}>
      {t("Manage disks")}
    </button>
  );
}
