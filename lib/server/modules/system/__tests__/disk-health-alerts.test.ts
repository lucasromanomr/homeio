import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SmartDiskInfo } from "@/lib/shared/contracts/system";

const { snapshotMock, notifyMock } = vi.hoisted(() => ({
  snapshotMock: vi.fn(),
  notifyMock: vi.fn(),
}));

vi.mock("@/lib/server/modules/system/service", () => ({ getSystemMetricsSnapshot: snapshotMock }));
vi.mock("@/lib/server/modules/notifications/service", () => ({ createNotification: notifyMock }));

import { checkDiskHealth } from "@/lib/server/modules/system/disk-health-alerts";

const failingDisk: SmartDiskInfo = {
  device: "/dev/sdb",
  name: "Seagate",
  vendor: null,
  type: "HD",
  sizeBytes: null,
  status: "degraded",
  smartStatus: "Failing",
  temperatureCelsius: 40,
  powerOnHours: null,
};

describe("checkDiskHealth", () => {
  beforeEach(() => {
    globalThis.__homeioDiskHealthAlertState = undefined;
    notifyMock.mockReset().mockResolvedValue(undefined);
    snapshotMock.mockReset();
  });

  it("reads the SMART data of the metrics snapshot and files alerts under hardware", async () => {
    snapshotMock.mockResolvedValue({ storage: { smart: { disks: [failingDisk] } } });

    await checkDiskHealth(0);
    expect(notifyMock).toHaveBeenCalledTimes(1);
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "A disk is failing", kind: "error", category: "hardware" }),
    );

    await checkDiskHealth(60_000);
    expect(notifyMock).toHaveBeenCalledTimes(1);
  });

  it("does nothing when SMART is not available", async () => {
    snapshotMock.mockResolvedValue({ storage: { smart: null } });
    await expect(checkDiskHealth(0)).resolves.toEqual([]);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it("tries again on the next check when a notification could not be saved", async () => {
    const readDisks = async () => [failingDisk];
    notifyMock.mockRejectedValueOnce(new Error("db down"));

    await expect(checkDiskHealth(0, readDisks)).resolves.toEqual([]);
    const retried = await checkDiskHealth(60_000, readDisks);
    expect(retried.map((alert) => alert.issue)).toEqual(["smart-failing"]);
    expect(notifyMock).toHaveBeenCalledTimes(2);
  });

  it("keeps a recovery to announce when its notification fails", async () => {
    await checkDiskHealth(0, async () => [failingDisk]);

    const healthy = async () => [{ ...failingDisk, status: "healthy" as const, smartStatus: "Ok" }];
    notifyMock.mockRejectedValueOnce(new Error("db down"));
    await expect(checkDiskHealth(60_000, healthy)).resolves.toEqual([]);

    const retried = await checkDiskHealth(120_000, healthy);
    expect(retried.map((alert) => alert.issue)).toEqual(["recovered"]);
  });

  it("reports grown bad sectors again after a failed send", async () => {
    const worn = async () => [{ ...failingDisk, status: "healthy" as const, reallocatedSectors: 5 }];
    notifyMock.mockRejectedValueOnce(new Error("db down"));
    await expect(checkDiskHealth(0, worn)).resolves.toEqual([]);

    const retried = await checkDiskHealth(60_000, worn);
    expect(retried.map((alert) => alert.issue)).toEqual(["bad-sectors"]);
  });
});
