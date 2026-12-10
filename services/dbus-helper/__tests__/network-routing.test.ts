import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DBUS_ACTIVE_CONNECTION_IFACE,
  DBUS_DEVICE_IFACE,
  DBUS_IFACE,
  DBUS_IP4_CONFIG_IFACE,
  DBUS_PATH,
  DBUS_PROPS_IFACE,
  DBUS_SETTINGS_CONNECTION_IFACE,
  DBUS_SETTINGS_IFACE,
  DBUS_SETTINGS_PATH,
  DBUS_WIRELESS_IFACE,
  DEVICE_STATE_ACTIVATED,
  DEVICE_TYPE_ETHERNET,
  DEVICE_TYPE_VETH,
  DEVICE_TYPE_WIFI,
} from "@/services/dbus-helper/config.mjs";

const hoisted = vi.hoisted(() => ({ systemBus: vi.fn() }));

vi.mock("dbus-next", () => ({
  default: {
    systemBus: hoisted.systemBus,
    Variant: class Variant {
      signature: string;
      value: unknown;
      constructor(signature: string, value: unknown) {
        this.signature = signature;
        this.value = value;
      }
    },
  },
}));

import { createNetworkService, withRouteMetric } from "@/services/dbus-helper/network-service.mjs";
import { leavesAnotherWayOut, normalizePolicy, routeMetricPlan } from "@/services/dbus-helper/network-policy.mjs";

type Dev = {
  iface: string;
  type: number;
  state: number;
  managed?: boolean;
  ip?: string;
  gateway?: string;
  metric?: number;
  ssid?: string;
  profileMetric?: number;
};

const v = (value: unknown) => ({ value });

/** A NetworkManager with a cable and a Wi-Fi radio, enough of it for Settings › Network › Connections. */
function fakeNm(devs: Dev[], options: { wifiEnabled?: boolean; primary?: string } = {}) {
  const calls: { method: string; args: unknown[] }[] = [];
  const nmState = { WirelessEnabled: options.wifiEnabled ?? true, WirelessHardwareEnabled: true, PrimaryConnection: options.primary ? `/active/${options.primary}` : "/" };
  const applied = new Map<string, number>(devs.map((dev) => [dev.iface, -1]));
  const deleted: string[] = [];

  const props = (path: string) => ({
    Get: async (iface: string, property: string) => {
      if (path === DBUS_PATH) return v(nmState[property as keyof typeof nmState]);
      const devMatch = devs.find((dev) => path === `/dev/${dev.iface}`);
      if (devMatch && iface === DBUS_DEVICE_IFACE) {
        const values: Record<string, unknown> = {
          DeviceType: devMatch.type,
          Interface: devMatch.iface,
          State: devMatch.state,
          Managed: devMatch.managed ?? true,
          ActiveConnection: devMatch.state === DEVICE_STATE_ACTIVATED ? `/active/${devMatch.iface}` : "/",
          Ip4Config: devMatch.ip ? `/ip4/${devMatch.iface}` : "/",
        };
        return v(values[property]);
      }
      if (devMatch && iface === DBUS_WIRELESS_IFACE) return v(devMatch.ssid ? `/ap/${devMatch.iface}` : "/");
      if (path.startsWith("/ap/")) {
        const dev = devs.find((entry) => path === `/ap/${entry.iface}`)!;
        const values: Record<string, unknown> = { Ssid: dev.ssid, HwAddress: "", Strength: 70, Frequency: 2437, WpaFlags: 0, RsnFlags: 8 };
        return v(values[property]);
      }
      if (path.startsWith("/active/") && iface === DBUS_ACTIVE_CONNECTION_IFACE) {
        const name = path.slice("/active/".length);
        return v(property === "Devices" ? [`/dev/${name}`] : `/conn/${name}`);
      }
      if (path.startsWith("/ip4/") && iface === DBUS_IP4_CONFIG_IFACE) {
        const dev = devs.find((entry) => path === `/ip4/${entry.iface}`)!;
        const values: Record<string, unknown> = {
          AddressData: [{ address: v(dev.ip), prefix: v(24) }],
          Gateway: dev.gateway ?? "",
          RouteData: dev.gateway ? [{ dest: v("0.0.0.0"), prefix: v(0), metric: v(dev.metric ?? 100) }] : [],
        };
        return v(values[property]);
      }
      if (path.startsWith("/conn/") && iface === DBUS_SETTINGS_CONNECTION_IFACE && property === "Filename") {
        return v(path.includes("wlan") ? "/run/NetworkManager/system-connections/netplan-wlan0-Home.nmconnection" : "/etc/x");
      }
      return v(null);
    },
    Set: async (iface: string, property: string, value: { value: unknown }) => {
      calls.push({ method: "Set", args: [property, value.value] });
      if (property === "WirelessEnabled") nmState.WirelessEnabled = Boolean(value.value);
    },
    on() {},
  });

  const bus = {
    connection: { on() {} },
    getProxyObject: async (_service: string, path: string) => ({
      getInterface: (name: string) => {
        if (name === DBUS_PROPS_IFACE) return props(path);
        if (path === DBUS_PATH && name === DBUS_IFACE) {
          return {
            GetDevices: async () => devs.map((dev) => `/dev/${dev.iface}`),
            CheckpointCreate: async (...args: unknown[]) => (calls.push({ method: "CheckpointCreate", args }), "/org/freedesktop/NetworkManager/Checkpoint/1"),
            CheckpointRollback: async (...args: unknown[]) => calls.push({ method: "CheckpointRollback", args }),
            CheckpointDestroy: async (...args: unknown[]) => calls.push({ method: "CheckpointDestroy", args }),
            on() {},
          };
        }
        if (path === DBUS_SETTINGS_PATH && name === DBUS_SETTINGS_IFACE) {
          return { ListConnections: async () => devs.filter((dev) => !deleted.includes(dev.iface)).map((dev) => `/conn/${dev.iface}`) };
        }
        if (path.startsWith("/conn/") && name === DBUS_SETTINGS_CONNECTION_IFACE) {
          const dev = devs.find((entry) => path === `/conn/${entry.iface}`)!;
          return {
            GetSettings: async () => ({
              connection: { id: v(dev.ssid ? `netplan-${dev.iface}-${dev.ssid}` : `netplan-${dev.iface}`), type: v(dev.type === DEVICE_TYPE_WIFI ? "802-11-wireless" : "802-3-ethernet") },
              ...(dev.ssid ? { "802-11-wireless": { ssid: v([...Buffer.from(dev.ssid)]) } } : {}),
              ipv4: { method: v("auto"), "route-metric": v(BigInt(dev.profileMetric ?? -1)) },
            }),
            Delete: async () => (calls.push({ method: "Delete", args: [dev.iface] }), deleted.push(dev.iface)),
          };
        }
        if (path.startsWith("/dev/") && name === DBUS_DEVICE_IFACE) {
          const iface = path.slice("/dev/".length);
          return {
            GetAppliedConnection: async () => [{ ipv4: { method: v("auto"), "route-metric": v(BigInt(applied.get(iface) ?? -1)), addresses: v([]), "address-data": v([]) }, ipv6: { method: v("auto") } }, 7n],
            Reapply: async (settings: Record<string, Record<string, { value: bigint }>>, version: bigint) => {
              const metric = Number(settings.ipv4["route-metric"].value);
              applied.set(iface, metric);
              calls.push({ method: "Reapply", args: [iface, metric, version, "addresses" in settings.ipv4] });
            },
            on() {},
          };
        }
        return { on() {} };
      },
    }),
  };
  hoisted.systemBus.mockReturnValue(bus);
  return { calls, applied, nmState };
}

const eth0: Dev = { iface: "eth0", type: DEVICE_TYPE_ETHERNET, state: DEVICE_STATE_ACTIVATED, ip: "192.168.8.181", gateway: "192.168.8.1", metric: 100 };
const wlan0: Dev = { iface: "wlan0", type: DEVICE_TYPE_WIFI, state: DEVICE_STATE_ACTIVATED, ip: "192.168.8.24", gateway: "192.168.8.1", metric: 600, ssid: "Home" };
const docker: Dev = { iface: "veth12ab", type: DEVICE_TYPE_VETH, state: 10, managed: false };

let policyPath = "";
beforeEach(() => {
  policyPath = join(mkdtempSync(join(tmpdir(), "homeio-net-")), "network-policy.json");
});
afterEach(() => {
  vi.useRealTimers();
});

const service = () => createNetworkService({ log: () => {}, policyPath });

describe("route metric plan", () => {
  const devices = [
    { iface: "eth0", kind: "wired", profileMetric: -1, appliedMetric: -1 },
    { iface: "wlan0", kind: "wireless", profileMetric: -1, appliedMetric: -1 },
  ];

  it("puts the chosen connection below every other one", () => {
    expect(routeMetricPlan(devices, "wlan0")).toEqual([{ iface: "wlan0", metric: 50 }]);
  });

  it("goes below a profile that already has a low metric", () => {
    expect(routeMetricPlan([{ ...devices[0], profileMetric: 20, appliedMetric: 20 }, devices[1]], "wlan0")).toEqual([{ iface: "wlan0", metric: 19 }]);
  });

  it("gives the old main one its own metric back", () => {
    expect(routeMetricPlan([devices[0], { ...devices[1], appliedMetric: 50 }], "eth0")).toEqual([
      { iface: "eth0", metric: 50 },
      { iface: "wlan0", metric: -1 },
    ]);
  });

  it("changes nothing when already applied, and undoes everything for automatic", () => {
    expect(routeMetricPlan([devices[0], { ...devices[1], appliedMetric: 50 }], "wlan0")).toEqual([]);
    expect(routeMetricPlan([devices[0], { ...devices[1], appliedMetric: 50 }], null)).toEqual([{ iface: "wlan0", metric: -1 }]);
  });

  it("never lets the last way out go", () => {
    const state = [
      { iface: "eth0", state: "disconnected", gateway: null },
      { iface: "wlan0", state: "connected", gateway: "192.168.8.1" },
    ];
    expect(leavesAnotherWayOut(state, ["wlan0"])).toBe(false);
    expect(leavesAnotherWayOut(state, ["eth0"])).toBe(true);
  });

  it("drops junk from the policy file", () => {
    expect(normalizePolicy({ primary: "eth0; rm -rf /", forgottenSsids: ["a", "a", 3, ""] })).toEqual({ primary: null, forgottenSsids: ["a"] });
  });

  it("swaps the metric for both families and drops the legacy address list", () => {
    const next = withRouteMetric({ ipv4: { addresses: v([]), "address-data": v([]) }, ipv6: {} }, 50) as Record<string, Record<string, { value: unknown }>>;
    expect(next.ipv4["route-metric"].value).toBe(50n);
    expect(next.ipv6["route-metric"].value).toBe(50n);
    expect("addresses" in next.ipv4).toBe(false);
  });
});

describe("Settings › Network › Connections", () => {
  it("lists the cable and Wi-Fi, not Docker's links, and marks the main one", async () => {
    fakeNm([eth0, wlan0, docker], { primary: "eth0" });
    const state = await service().getNetworkDevices();
    expect(state.devices.map((device: { iface: string }) => device.iface)).toEqual(["eth0", "wlan0"]);
    expect(state.devices[0]).toMatchObject({ kind: "wired", state: "connected", ipv4: "192.168.8.181", gateway: "192.168.8.1", metric: 100, primary: true });
    expect(state.devices[1]).toMatchObject({ kind: "wireless", ssid: "Home", primary: false });
    expect(state.wifi).toEqual({ present: true, enabled: true, hardwareEnabled: true });
    expect(state.saved).toEqual([{ ssid: "Home", active: true }]);
  });

  it("makes Wi-Fi the main one under a checkpoint and saves it once confirmed", async () => {
    const nm = fakeNm([eth0, wlan0], { primary: "eth0" });
    const net = service();
    const change = await net.setPrimary({ iface: "wlan0" });
    expect(change.rollbackSeconds).toBe(60);
    expect(nm.calls.find((call) => call.method === "CheckpointCreate")?.args[0]).toEqual(["/dev/eth0", "/dev/wlan0"]);
    expect(nm.applied.get("wlan0")).toBe(50);
    expect(nm.calls.find((call) => call.method === "Reapply")?.args).toEqual(["wlan0", 50, 7n, false]);

    await net.confirmChange({ token: change.token });
    expect(nm.calls.some((call) => call.method === "CheckpointDestroy")).toBe(true);
    expect(JSON.parse(readFileSync(policyPath, "utf8")).primary).toBe("wlan0");
  });

  it("puts the old main connection back when nobody confirms", async () => {
    vi.useFakeTimers();
    const nm = fakeNm([eth0, wlan0], { primary: "eth0" });
    await service().setPrimary({ iface: "wlan0" });
    expect(nm.applied.get("wlan0")).toBe(50);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(nm.applied.get("wlan0")).toBe(-1);
    expect(() => readFileSync(policyPath, "utf8")).toThrow();
  });

  it("refuses a connection with no router as the main one", async () => {
    fakeNm([eth0, { ...wlan0, state: 30, ip: undefined, gateway: undefined, ssid: undefined }]);
    await expect(service().setPrimary({ iface: "wlan0" })).rejects.toThrow(/not connected to a router/);
  });

  it("will not turn Wi-Fi off when it is the only way out", async () => {
    const nm = fakeNm([{ ...eth0, state: 20, ip: undefined, gateway: undefined }, wlan0]);
    await expect(service().setWifiEnabled({ enabled: false })).rejects.toThrow(/only connection/);
    expect(nm.nmState.WirelessEnabled).toBe(true);
  });

  it("turns Wi-Fi off with the cable up, and back on if not confirmed", async () => {
    vi.useFakeTimers();
    const nm = fakeNm([eth0, wlan0]);
    const change = await service().setWifiEnabled({ enabled: false });
    expect(change.token).toBeTruthy();
    expect(nm.nmState.WirelessEnabled).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(nm.nmState.WirelessEnabled).toBe(true);
  });

  it("will not forget the Wi-Fi the server is only online through", async () => {
    fakeNm([{ ...eth0, state: 20, ip: undefined, gateway: undefined }, wlan0]);
    await expect(service().forgetWifi({ ssid: "Home" })).rejects.toThrow(/only online through this Wi-Fi/);
  });

  it("forgets a netplan Wi-Fi for good: it is removed again after a reboot", async () => {
    const nm = fakeNm([eth0, wlan0]);
    await service().forgetWifi({ ssid: "Home" });
    expect(nm.calls.filter((call) => call.method === "Delete")).toHaveLength(1);
    expect(JSON.parse(readFileSync(policyPath, "utf8")).forgottenSsids).toEqual(["Home"]);
  });

  it("applies the saved main connection again after a boot", async () => {
    writeFileSync(policyPath, JSON.stringify({ primary: "wlan0", forgottenSsids: [] }));
    const nm = fakeNm([eth0, wlan0]);
    await service().enforcePolicy();
    expect(nm.applied.get("wlan0")).toBe(50);
  });

  it("leaves the order to the system while the chosen connection is down", async () => {
    writeFileSync(policyPath, JSON.stringify({ primary: "wlan0", forgottenSsids: [] }));
    const nm = fakeNm([eth0, { ...wlan0, state: 30, ip: undefined, gateway: undefined, ssid: undefined }]);
    await service().enforcePolicy();
    expect(nm.calls.some((call) => call.method === "Reapply")).toBe(false);
  });
});
