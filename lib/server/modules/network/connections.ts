import "server-only";

import { randomUUID } from "node:crypto";
import { serverEnv } from "@/lib/server/env";
import {
  confirmNetworkChangeFromHelper,
  connectWifiGuardedFromHelper,
  forgetWifiFromHelper,
  getNetworkDevicesFromHelper,
  setPrimaryFromHelper,
  setWifiEnabledFromHelper,
} from "@/lib/server/modules/network/helper-client";
import type { NetworkDevicesState, PendingNetworkChange } from "@/lib/shared/contracts/network";

export function isDemoHost(): boolean {
  return serverEnv.DEMO_MODE;
}

/**
 * Settings › Network › Connections: which link carries the traffic, and
 * Wi-Fi. The real work happens in the root DBus helper (NetworkManager);
 * every change that could cut the server off comes back as a pending change
 * the browser must confirm. Demo mode keeps a made-up cable + Wi-Fi server in
 * memory so the screen can be tried and photographed.
 */

export class ConnectionsError extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
  }
}

const SSID_MAX = 128;
const IFACE = /^[\w.:-]{1,64}$/;

export function checkSsid(value: unknown): string {
  const ssid = typeof value === "string" ? value.trim() : "";
  if (!ssid || ssid.length > SSID_MAX) throw new ConnectionsError("Choose a Wi-Fi network");
  return ssid;
}

export function checkPassword(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new ConnectionsError("The password must be text");
  // WPA2/WPA3 personal: 8 to 63 characters, or 64 hex digits.
  if (value.length < 8 || value.length > 64) throw new ConnectionsError("Wi-Fi passwords have 8 to 63 characters");
  return value;
}

export function checkIface(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || !IFACE.test(value)) throw new ConnectionsError("Unknown connection");
  return value;
}

// ---------------------------------------------------------------- demo

function demoInitial(): NetworkDevicesState {
  return {
    devices: [
      { iface: "eth0", kind: "wired", state: "connected", connection: "Wired connection 1", ssid: null, signalPercent: null, ipv4: "192.0.2.2", gateway: "192.0.2.1", metric: 100, primary: true },
      { iface: "wlan0", kind: "wireless", state: "connected", connection: "Home", ssid: "Home", signalPercent: 74, ipv4: "192.0.2.3", gateway: "192.0.2.1", metric: 600, primary: false },
    ],
    primary: null,
    wifi: { present: true, enabled: true, hardwareEnabled: true },
    saved: [
      { ssid: "Home", active: true },
      { ssid: "Home 5G", active: false },
    ],
  };
}

let demo = demoInitial();
const demoPending = new Map<string, () => void>();

function demoPrimary(state: NetworkDevicesState, iface: string | null) {
  const target = iface ?? state.devices.find((device) => device.kind === "wired" && device.state === "connected")?.iface ?? state.devices.find((device) => device.state === "connected")?.iface;
  state.primary = iface;
  for (const device of state.devices) {
    device.metric = device.state !== "connected" ? null : device.iface === iface ? 50 : device.kind === "wired" ? 100 : 600;
    device.primary = device.iface === target;
  }
}

function demoWayOut(state: NetworkDevicesState, leaving: string[]) {
  return state.devices.some((device) => !leaving.includes(device.iface) && device.state === "connected" && device.gateway);
}

function demoChange(apply: (state: NetworkDevicesState) => void): PendingNetworkChange {
  const before = structuredClone(demo);
  apply(demo);
  const token = randomUUID();
  demoPending.set(token, () => (demo = before));
  return { token, rollbackSeconds: 60 };
}

function setDemoWifi(state: NetworkDevicesState, enabled: boolean) {
  state.wifi.enabled = enabled;
  const wlan = state.devices.find((device) => device.kind === "wireless");
  if (!wlan) return;
  if (enabled) {
    const ssid = state.saved[0]?.ssid ?? null;
    Object.assign(wlan, ssid ? { state: "connected", ssid, connection: ssid, ipv4: "192.0.2.3", gateway: "192.0.2.1", signalPercent: 74 } : { state: "disconnected" });
  } else {
    Object.assign(wlan, { state: "unavailable", ssid: null, connection: null, ipv4: null, gateway: null, signalPercent: null, metric: null });
  }
  state.saved = state.saved.map((entry) => ({ ...entry, active: enabled && entry.ssid === wlan.ssid }));
  demoPrimary(state, state.primary && state.devices.some((device) => device.iface === state.primary && device.state === "connected") ? state.primary : null);
}

// ---------------------------------------------------------------- API

export async function getConnections(): Promise<NetworkDevicesState> {
  if (isDemoHost()) return structuredClone(demo);
  return getNetworkDevicesFromHelper();
}

export async function setPrimaryConnection(iface: string | null): Promise<PendingNetworkChange> {
  if (!isDemoHost()) return setPrimaryFromHelper(iface);
  const target = iface ? demo.devices.find((device) => device.iface === iface) : null;
  if (iface && (!target || target.state !== "connected" || !target.gateway)) {
    throw new ConnectionsError("That connection is not connected to a router, so it cannot be the main one", 409);
  }
  return demoChange((state) => demoPrimary(state, iface));
}

export async function setWifiEnabled(enabled: boolean): Promise<PendingNetworkChange> {
  if (!isDemoHost()) return setWifiEnabledFromHelper(enabled);
  if (enabled) {
    setDemoWifi(demo, true);
    return { token: null, rollbackSeconds: 0 };
  }
  if (!demoWayOut(demo, demo.devices.filter((device) => device.kind === "wireless").map((device) => device.iface))) {
    throw new ConnectionsError("Wi-Fi is this server's only connection, so turning it off would take it off the network", 409);
  }
  return demoChange((state) => setDemoWifi(state, false));
}

export async function joinWifi(ssid: string, password: string | undefined): Promise<PendingNetworkChange> {
  if (!isDemoHost()) return connectWifiGuardedFromHelper({ ssid, password });
  const known = demo.saved.some((entry) => entry.ssid === ssid);
  if (!known && !password) throw new ConnectionsError(`Could not join ${ssid}. Check the password.`, 401);
  return demoChange((state) => {
    if (!state.saved.some((entry) => entry.ssid === ssid)) state.saved.push({ ssid, active: false });
    state.wifi.enabled = true;
    const wlan = state.devices.find((device) => device.kind === "wireless");
    if (wlan) Object.assign(wlan, { state: "connected", ssid, connection: ssid, ipv4: "192.0.2.3", gateway: "192.0.2.1", signalPercent: 68 });
    state.saved = state.saved.map((entry) => ({ ...entry, active: entry.ssid === ssid }));
    demoPrimary(state, state.primary);
  });
}

export async function forgetWifi(ssid: string): Promise<NetworkDevicesState> {
  if (!isDemoHost()) return forgetWifiFromHelper(ssid);
  const using = demo.devices.filter((device) => device.kind === "wireless" && device.ssid === ssid).map((device) => device.iface);
  if (using.length && !demoWayOut(demo, using)) {
    throw new ConnectionsError("The server is only online through this Wi-Fi, so forgetting it would take it off the network", 409);
  }
  demo.saved = demo.saved.filter((entry) => entry.ssid !== ssid);
  for (const device of demo.devices) {
    if (device.kind === "wireless" && device.ssid === ssid) Object.assign(device, { state: "disconnected", ssid: null, connection: null, ipv4: null, gateway: null, signalPercent: null, metric: null });
  }
  demoPrimary(demo, demo.primary && demo.devices.some((device) => device.iface === demo.primary && device.state === "connected") ? demo.primary : null);
  return structuredClone(demo);
}

export async function confirmConnectionsChange(token: string): Promise<NetworkDevicesState> {
  if (!isDemoHost()) return confirmNetworkChangeFromHelper(token);
  if (!demoPending.delete(token)) throw new ConnectionsError("That change was already undone or kept", 410);
  return structuredClone(demo);
}

/** Networks a demo server "sees", for Settings › Network › Wi-Fi. */
export const DEMO_WIFI_NETWORKS = [
  { ssid: "Home", bssid: null, signalPercent: 74, channel: 6, frequencyMhz: 2437, security: "WPA/WPA2" },
  { ssid: "Home 5G", bssid: null, signalPercent: 61, channel: 36, frequencyMhz: 5180, security: "WPA/WPA2" },
  { ssid: "Neighbors", bssid: null, signalPercent: 38, channel: 11, frequencyMhz: 2462, security: "WPA/WPA2" },
  { ssid: "Cafe guest", bssid: null, signalPercent: 22, channel: 1, frequencyMhz: 2412, security: null },
];

/** Tests only. */
export function resetDemoConnections() {
  demo = demoInitial();
  demoPending.clear();
}
