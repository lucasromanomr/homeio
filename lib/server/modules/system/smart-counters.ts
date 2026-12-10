import "server-only";

import type { SmartDiskInfo } from "@/lib/shared/contracts/system";

/**
 * The SMART counters that tell a disk is wearing out before its overall
 * verdict changes. A drive keeps answering "PASSED" while it remaps sectors,
 * so the overall status alone says nothing until it is nearly too late.
 */
export type SmartErrorCounters = Pick<
  SmartDiskInfo,
  "reallocatedSectors" | "pendingSectors" | "uncorrectableSectors" | "mediaErrors"
>;

const NO_COUNTERS: SmartErrorCounters = {
  reallocatedSectors: null,
  pendingSectors: null,
  uncorrectableSectors: null,
  mediaErrors: null,
};

// ATA attribute ids: 5 Reallocated_Sector_Ct, 197 Current_Pending_Sector,
// 198 Offline_Uncorrectable.
const REALLOCATED = 5;
const PENDING = 197;
const UNCORRECTABLE = 198;

function count(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
}

/**
 * Reads the counters out of `smartctl --json` as systeminformation returns it
 * (`diskLayout()[n].smartData`). Null for each counter the disk does not
 * report, and for every counter when smartctl is not installed.
 */
export function readSmartErrorCounters(smartData: unknown): SmartErrorCounters {
  if (!smartData || typeof smartData !== "object") return NO_COUNTERS;
  const data = smartData as {
    ata_smart_attributes?: { table?: unknown };
    nvme_smart_health_information_log?: { media_errors?: unknown };
  };

  const table = Array.isArray(data.ata_smart_attributes?.table) ? data.ata_smart_attributes.table : [];
  const raw = (id: number) => {
    const attribute = table.find(
      (entry): entry is { id: number; raw?: { value?: unknown } } =>
        typeof entry === "object" && entry !== null && (entry as { id?: unknown }).id === id,
    );
    return count(attribute?.raw?.value);
  };

  return {
    reallocatedSectors: raw(REALLOCATED),
    pendingSectors: raw(PENDING),
    uncorrectableSectors: raw(UNCORRECTABLE),
    mediaErrors: count(data.nvme_smart_health_information_log?.media_errors),
  };
}
