import { describe, expect, it } from "vitest";
import { readSmartErrorCounters } from "@/lib/server/modules/system/smart-counters";

const attribute = (id: number, raw: number) => ({ id, name: `attr-${id}`, raw: { value: raw, string: String(raw) } });

describe("readSmartErrorCounters", () => {
  it("reads reallocated, pending and uncorrectable sectors from an ATA disk", () => {
    expect(
      readSmartErrorCounters({
        ata_smart_attributes: { table: [attribute(9, 41_000), attribute(5, 8), attribute(197, 2), attribute(198, 0)] },
      }),
    ).toEqual({ reallocatedSectors: 8, pendingSectors: 2, uncorrectableSectors: 0, mediaErrors: null });
  });

  it("reads media errors from an NVMe drive", () => {
    expect(readSmartErrorCounters({ nvme_smart_health_information_log: { media_errors: 3, percentage_used: 4 } })).toEqual({
      reallocatedSectors: null,
      pendingSectors: null,
      uncorrectableSectors: null,
      mediaErrors: 3,
    });
  });

  it("returns nulls without smartctl data or with values it cannot trust", () => {
    const none = { reallocatedSectors: null, pendingSectors: null, uncorrectableSectors: null, mediaErrors: null };
    expect(readSmartErrorCounters(undefined)).toEqual(none);
    expect(readSmartErrorCounters({ ata_smart_attributes: { table: "nope" } })).toEqual(none);
    expect(readSmartErrorCounters({ ata_smart_attributes: { table: [{ id: 5, raw: { value: -1 } }, null] } })).toEqual(none);
  });
});
