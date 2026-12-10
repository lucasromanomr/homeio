import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/modules/system/demo-host", () => ({ isDemoHost: () => true }));
vi.mock("@/lib/server/modules/network/helper-client", () => ({}));

import {
  checkIface,
  checkPassword,
  checkSsid,
  confirmConnectionsChange,
  forgetWifi,
  getConnections,
  joinWifi,
  resetDemoConnections,
  setPrimaryConnection,
  setWifiEnabled,
} from "@/lib/server/modules/network/connections";

beforeEach(() => resetDemoConnections());

describe("connections input checks", () => {
  it("keeps names and passwords within what Wi-Fi allows", () => {
    expect(checkSsid(" Home ")).toBe("Home");
    expect(() => checkSsid("")).toThrow();
    expect(checkPassword("")).toBeUndefined();
    expect(() => checkPassword("short")).toThrow("8 to 63");
    expect(checkIface(null)).toBeNull();
    expect(() => checkIface("eth0 && reboot")).toThrow();
  });
});

describe("connections in demo mode", () => {
  it("starts with cable as the main connection and Wi-Fi as backup", async () => {
    const state = await getConnections();
    expect(state.devices.find((device) => device.primary)?.iface).toBe("eth0");
    expect(state.wifi.enabled).toBe(true);
  });

  it("makes Wi-Fi the main one and keeps it once confirmed", async () => {
    const change = await setPrimaryConnection("wlan0");
    expect(change.token).toBeTruthy();
    const kept = await confirmConnectionsChange(change.token!);
    expect(kept.primary).toBe("wlan0");
    expect(kept.devices.find((device) => device.primary)?.iface).toBe("wlan0");
    await expect(confirmConnectionsChange(change.token!)).rejects.toThrow("already undone or kept");
  });

  it("turns Wi-Fi off and on again", async () => {
    await setWifiEnabled(false);
    expect((await getConnections()).devices.find((device) => device.iface === "wlan0")?.state).toBe("unavailable");
    expect(await setWifiEnabled(true)).toEqual({ token: null, rollbackSeconds: 0 });
    expect((await getConnections()).devices.find((device) => device.iface === "wlan0")?.state).toBe("connected");
  });

  it("joins and forgets networks", async () => {
    await expect(joinWifi("Cafe", undefined)).rejects.toThrow("Check the password");
    const change = await joinWifi("Cafe", "password1");
    const kept = await confirmConnectionsChange(change.token!);
    expect(kept.devices.find((device) => device.kind === "wireless")?.ssid).toBe("Cafe");
    const after = await forgetWifi("Home 5G");
    expect(after.saved.map((entry) => entry.ssid)).toEqual(["Home", "Cafe"]);
  });
});
