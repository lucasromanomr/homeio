import { beforeEach, describe, expect, it, vi } from "vitest";

const { snapshotMock, notifyMock } = vi.hoisted(() => ({
  snapshotMock: vi.fn(),
  notifyMock: vi.fn(),
}));

vi.mock("@/lib/server/modules/system/service", () => ({ getSystemMetricsSnapshot: snapshotMock }));
vi.mock("@/lib/server/modules/notifications/service", () => ({ createNotification: notifyMock }));

import { checkDiskHealth } from "@/lib/server/modules/system/disk-health-alerts";

const failingDisk = {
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
    notifyMock.mockResolvedValue(undefined);
  });

  it("sends one notification per new problem and remembers it", async () => {
    snapshotMock.mockResolvedValue({ storage: { smart: { disks: [failingDisk] } } });

    await checkDiskHealth(0);
    expect(notifyMock).toHaveBeenCalledTimes(1);
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Disk health warning", kind: "error" }),
    );

    await checkDiskHealth(60_000);
    expect(notifyMock).toHaveBeenCalledTimes(1);
  });

  it("does nothing when SMART is not available", async () => {
    snapshotMock.mockResolvedValue({ storage: { smart: null } });
    await expect(checkDiskHealth(0)).resolves.toEqual([]);
    expect(notifyMock).not.toHaveBeenCalled();
  });
});
