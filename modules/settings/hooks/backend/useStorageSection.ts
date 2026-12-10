"use client";

import { t as translateNow, msg } from "@/lib/i18n";
import { useMemo } from "react";
import { formatBytes } from "@/modules/settings/hooks/backend/formatters";
import { useLocalFolderShares } from "@/modules/files/hooks/useLocalFolderShares";
import { useNetworkShares } from "@/modules/files/hooks/useNetworkShares";
import { useSystemMetrics } from "@/modules/system/hooks/useSystemMetrics";

/** The storage section: the system disk, the other volumes, and every share. */
export function useStorageSection() {
  const systemMetricsQuery = useSystemMetrics();
  const localFolderSharesQuery = useLocalFolderShares();
  const networkSharesQuery = useNetworkShares();

  const storage = useMemo(() => {
    const rootStorage = systemMetricsQuery.data?.storage;
    const disks = (rootStorage?.volumes ?? []).map((volume) => ({
      id: volume.id,
      label: volume.label,
      mountPath: volume.mountPath,
      totalBytes: volume.totalBytes,
      usedBytes: volume.usedBytes,
      usedPercent: volume.usedPercent,
      mediaType: volume.mediaType,
      filesystem: volume.filesystem,
    }));
    const localFolderShares = localFolderSharesQuery.data ?? [];
    const networkShares = networkSharesQuery.data ?? [];
    const shares = [
      ...localFolderShares.map((share) => ({
        id: share.id,
        name: share.shareName,
        path: `/${share.sharedPath}`,
        source: `/${share.sourcePath}`,
        protocol: "SMB usershare",
        status:
          share.isMounted && share.isExported
            ? msg("Mounted")
            : share.isMounted
              ? msg("Partially configured")
              : msg("Unmounted"),
      })),
      ...networkShares.map((share) => ({
        id: share.id,
        name: `${share.host}/${share.share}`,
        path: `/${share.mountPath}`,
        source: `//${share.host}/${share.share}`,
        protocol: "SMB/CIFS",
        status: share.isMounted ? msg("Mounted") : msg("Unmounted"),
      })),
    ].sort((left, right) => left.name.localeCompare(right.name));

    const warnings: string[] = [];
    if (systemMetricsQuery.error) warnings.push(translateNow("Storage metrics unavailable."));
    if (localFolderSharesQuery.error) {
      warnings.push(translateNow("Local shared folders list unavailable."));
    }
    if (networkSharesQuery.error) {
      warnings.push(translateNow("Network shares list unavailable."));
    }

    return {
      mountPath: rootStorage?.mountPath ?? "--",
      totalBytes: rootStorage?.totalBytes ?? null,
      usedBytes: rootStorage?.usedBytes ?? null,
      availableBytes: rootStorage?.availableBytes ?? null,
      usedPercent:
        rootStorage && Number.isFinite(rootStorage.usedPercent)
          ? Number(rootStorage.usedPercent.toFixed(1))
          : null,
      summary:
        rootStorage && rootStorage.totalBytes > 0
          ? `${formatBytes(rootStorage.usedBytes)} / ${formatBytes(rootStorage.totalBytes)}`
          : "--",
      shares,
      localShareCount: localFolderShares.length,
      networkShareCount: networkShares.length,
      disks,
      raid: rootStorage?.raid ?? null,
      smart: rootStorage?.smart ?? null,
      isLoading:
        systemMetricsQuery.isLoading ||
        localFolderSharesQuery.isLoading ||
        networkSharesQuery.isLoading,
      unavailable: Boolean(systemMetricsQuery.error),
      warning: warnings.length > 0 ? warnings.join(" ") : null,
    };
  }, [
    localFolderSharesQuery.data,
    localFolderSharesQuery.error,
    localFolderSharesQuery.isLoading,
    networkSharesQuery.data,
    networkSharesQuery.error,
    networkSharesQuery.isLoading,
    systemMetricsQuery.data?.storage,
    systemMetricsQuery.error,
    systemMetricsQuery.isLoading,
  ]);

  return storage;
}
