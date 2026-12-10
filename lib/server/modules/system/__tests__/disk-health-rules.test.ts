import { describe, expect, it } from "vitest";
import type { SmartDiskInfo } from "@/lib/shared/contracts/system";
import {
  DISK_ALERT_REPEAT_MS,
  evaluateDiskHealth,
  type DiskHealthAlertState,
} from "@/lib/server/modules/system/disk-health-rules";

function disk(overrides: Partial<SmartDiskInfo> = {}): SmartDiskInfo {
  return {
    device: "/dev/sda",
    name: "WD Red",
    vendor: "Western Digital",
    type: "HD",
    sizeBytes: 4_000_000_000_000,
    status: "healthy",
    smartStatus: "Ok",
    temperatureCelsius: 38,
    powerOnHours: 1200,
    ...overrides,
  };
}

const empty: DiskHealthAlertState = new Map();

describe("evaluateDiskHealth", () => {
  it("stays quiet for a healthy, cool disk", () => {
    const { alerts, state } = evaluateDiskHealth([disk()], empty, 0);
    expect(alerts).toEqual([]);
    expect(state.size).toBe(0);
  });

  it("reports a failing SMART status once, then again a day later", () => {
    const failing = disk({ status: "degraded", smartStatus: "Predicted failure" });

    const first = evaluateDiskHealth([failing], empty, 1000);
    expect(first.alerts).toHaveLength(1);
    expect(first.alerts[0]).toMatchObject({ issue: "smart-failing", kind: "error", device: "/dev/sda" });
    expect(first.alerts[0].body).toContain("Predicted failure");

    const soon = evaluateDiskHealth([failing], first.state, 1000 + 60_000);
    expect(soon.alerts).toEqual([]);

    const nextDay = evaluateDiskHealth([failing], soon.state, 1000 + DISK_ALERT_REPEAT_MS);
    expect(nextDay.alerts.map((a) => a.issue)).toEqual(["smart-failing"]);
  });

  it("says so when a failing disk reports healthy again", () => {
    const first = evaluateDiskHealth([disk({ status: "degraded" })], empty, 0);
    const recovered = evaluateDiskHealth([disk()], first.state, 10);
    expect(recovered.alerts).toMatchObject([{ issue: "recovered", kind: "success" }]);
    expect(recovered.state.size).toBe(0);
  });

  it("uses a lower temperature limit for hard drives than for SSDs", () => {
    const hotHdd = evaluateDiskHealth([disk({ temperatureCelsius: 56 })], empty, 0);
    expect(hotHdd.alerts).toMatchObject([{ issue: "too-hot", kind: "warning" }]);

    const warmSsd = evaluateDiskHealth([disk({ type: "SSD", temperatureCelsius: 56 })], empty, 0);
    expect(warmSsd.alerts).toEqual([]);

    const hotNvme = evaluateDiskHealth([disk({ type: "NVMe", temperatureCelsius: 72 })], empty, 0);
    expect(hotNvme.alerts.map((a) => a.issue)).toEqual(["too-hot"]);
  });

  it("does not repeat the heat alert while the disk hovers around the limit", () => {
    const hot = evaluateDiskHealth([disk({ temperatureCelsius: 56 })], empty, 0);
    const slightlyCooler = evaluateDiskHealth([disk({ temperatureCelsius: 52 })], hot.state, 60_000);
    expect(slightlyCooler.alerts).toEqual([]);
    expect(slightlyCooler.state.get("/dev/sda")?.["too-hot"]).toBe(0);

    const hotAgain = evaluateDiskHealth([disk({ temperatureCelsius: 56 })], slightlyCooler.state, 120_000);
    expect(hotAgain.alerts).toEqual([]);

    const cool = evaluateDiskHealth([disk({ temperatureCelsius: 45 })], hotAgain.state, 180_000);
    expect(cool.state.size).toBe(0);
    const hotOnceMore = evaluateDiskHealth([disk({ temperatureCelsius: 56 })], cool.state, 240_000);
    expect(hotOnceMore.alerts.map((a) => a.issue)).toEqual(["too-hot"]);
  });

  it("repeats the daily heat reminder only while the disk is over its limit", () => {
    const first = evaluateDiskHealth([disk({ temperatureCelsius: 57 })], empty, 0);
    expect(first.alerts).toHaveLength(1);

    // A day later at 52 °C: still inside the hysteresis band, but not above
    // the 55 °C rating, so no "above the rated" reminder yet.
    const inBand = evaluateDiskHealth([disk({ temperatureCelsius: 52 })], first.state, DISK_ALERT_REPEAT_MS + 1);
    expect(inBand.alerts).toEqual([]);
    expect(inBand.state.get("/dev/sda")?.["too-hot"]).toBe(0);

    // Back over the limit: the reminder is due and accurate.
    const over = evaluateDiskHealth([disk({ temperatureCelsius: 56 })], inBand.state, DISK_ALERT_REPEAT_MS + 2);
    expect(over.alerts).toHaveLength(1);
    expect(over.alerts[0]?.body).toContain("56 °C, above the 55 °C");
  });

  it("keeps the history of a disk that disappeared", () => {
    const first = evaluateDiskHealth([disk({ status: "degraded" })], empty, 0);
    const unplugged = evaluateDiskHealth([], first.state, 60_000);
    expect(unplugged.state.get("/dev/sda")).toEqual({ "smart-failing": 0 });
    const back = evaluateDiskHealth([disk({ status: "degraded" })], unplugged.state, 120_000);
    expect(back.alerts).toEqual([]);
  });

  it("ignores disks without a temperature reading", () => {
    const { alerts } = evaluateDiskHealth([disk({ temperatureCelsius: null })], empty, 0);
    expect(alerts).toEqual([]);
  });

  it("keeps what was reported through an unreadable sample", () => {
    const failingHot = disk({ status: "degraded", temperatureCelsius: 60 });
    const first = evaluateDiskHealth([failingHot], empty, 0);
    expect(first.alerts.map((a) => a.issue)).toEqual(["smart-failing", "too-hot"]);

    const unreadable = evaluateDiskHealth(
      [disk({ status: "unknown", temperatureCelsius: null })],
      first.state,
      60_000,
    );
    expect(unreadable.alerts).toEqual([]);
    expect(unreadable.state.get("/dev/sda")).toEqual({ "smart-failing": 0, "too-hot": 0 });

    const again = evaluateDiskHealth([failingHot], unreadable.state, 120_000);
    expect(again.alerts).toEqual([]);

    const recovered = evaluateDiskHealth([disk()], unreadable.state, 180_000);
    expect(recovered.alerts.map((a) => a.issue)).toEqual(["recovered"]);
  });

  it("reports bad sectors when they appear and again only when the count grows", () => {
    const first = evaluateDiskHealth([disk({ reallocatedSectors: 8, pendingSectors: 0, uncorrectableSectors: 0 })], empty, 0);
    expect(first.alerts).toMatchObject([{ issue: "bad-sectors", kind: "warning", title: "A disk has bad sectors" }]);
    expect(first.alerts[0]?.body).toContain("8 reallocated sectors");
    expect(first.alerts[0]?.body).not.toContain("pending");

    // Same count a day later: an old disk with a stable count is not news.
    const stable = evaluateDiskHealth([disk({ reallocatedSectors: 8, pendingSectors: 0 })], first.state, DISK_ALERT_REPEAT_MS * 3);
    expect(stable.alerts).toEqual([]);

    const growing = evaluateDiskHealth([disk({ reallocatedSectors: 8, pendingSectors: 1 })], stable.state, DISK_ALERT_REPEAT_MS * 3 + 1);
    expect(growing.alerts).toHaveLength(1);
    expect(growing.alerts[0]?.body).toContain("8 reallocated sectors and 1 pending sector (up from 8)");
  });

  it("takes a lower count as the new baseline", () => {
    const first = evaluateDiskHealth([disk({ reallocatedSectors: 2, pendingSectors: 3 })], empty, 0);
    const rewritten = evaluateDiskHealth([disk({ reallocatedSectors: 2, pendingSectors: 0 })], first.state, 10);
    expect(rewritten.alerts).toEqual([]);
    expect(rewritten.state.get("/dev/sda")).toEqual({ "bad-sectors": 2 });

    const again = evaluateDiskHealth([disk({ reallocatedSectors: 2, pendingSectors: 1 })], rewritten.state, 20);
    expect(again.alerts.map((a) => a.issue)).toEqual(["bad-sectors"]);
  });

  it("stays quiet for counters at zero and for disks that report none", () => {
    expect(evaluateDiskHealth([disk({ reallocatedSectors: 0, pendingSectors: 0, uncorrectableSectors: 0 })], empty, 0).alerts).toEqual([]);
    expect(evaluateDiskHealth([disk({ reallocatedSectors: null, mediaErrors: null })], empty, 0).state.size).toBe(0);
  });

  it("calls NVMe media errors by their name", () => {
    const { alerts } = evaluateDiskHealth([disk({ type: "NVME", mediaErrors: 3 })], empty, 0);
    expect(alerts).toMatchObject([{ issue: "bad-sectors", title: "A disk reports media errors" }]);
    expect(alerts[0]?.body).toContain("3 media errors");
  });

  it("keeps the reported count through a sample without counters", () => {
    const first = evaluateDiskHealth([disk({ reallocatedSectors: 4 })], empty, 0);
    const unreadable = evaluateDiskHealth([disk({ reallocatedSectors: null })], first.state, 10);
    expect(unreadable.state.get("/dev/sda")).toEqual({ "bad-sectors": 4 });
    const back = evaluateDiskHealth([disk({ reallocatedSectors: 4 })], unreadable.state, 20);
    expect(back.alerts).toEqual([]);
  });
});
