import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/**
 * What Homeio keeps on top of NetworkManager: which connection carries the
 * traffic, and Wi-Fi networks forgotten from profiles that netplan writes
 * again on every boot. Profiles netplan generates live in /run and changes to
 * them are lost on reboot, so the helper applies this file at runtime instead
 * of editing them (Raspberry Pi OS writes netplan-eth0 / netplan-wlan0-*).
 */
const DEFAULT_POLICY_PATH = process.env.HOMEIO_NETWORK_POLICY_PATH ?? "/var/lib/home-server/network-policy.json";

/** The metric the chosen connection gets; NetworkManager's defaults are 100 (wired) and 600 (Wi-Fi). */
const PRIMARY_ROUTE_METRIC = 50;
const DEFAULT_ROUTE_METRIC = { wired: 100, wireless: 600 };

function emptyPolicy() {
  return { primary: null, forgottenSsids: [] };
}

function normalizePolicy(raw) {
  const policy = emptyPolicy();
  if (!raw || typeof raw !== "object") return policy;
  if (typeof raw.primary === "string" && /^[\w.:-]{1,64}$/.test(raw.primary)) policy.primary = raw.primary;
  if (Array.isArray(raw.forgottenSsids)) {
    policy.forgottenSsids = [...new Set(raw.forgottenSsids.filter((ssid) => typeof ssid === "string" && ssid.length > 0 && ssid.length <= 128))].slice(0, 64);
  }
  return policy;
}

async function readPolicy(path = DEFAULT_POLICY_PATH) {
  try {
    return normalizePolicy(JSON.parse(await readFile(path, "utf8")));
  } catch {
    return emptyPolicy();
  }
}

async function writePolicy(policy, path = DEFAULT_POLICY_PATH) {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.tmp`;
  await writeFile(temp, `${JSON.stringify(normalizePolicy(policy), null, 2)}\n`, { mode: 0o600 });
  await rename(temp, path);
}

function effectiveProfileMetric(device) {
  if (typeof device.profileMetric === "number" && device.profileMetric >= 0) return device.profileMetric;
  return DEFAULT_ROUTE_METRIC[device.kind] ?? 100;
}

/**
 * The route metric each connected device should run with so that `primary`
 * (an interface name, or null for NetworkManager's own order) wins the
 * default route. Devices keep their profile's metric unless they are the
 * primary one; the primary goes below every other connected device.
 * Only devices whose applied metric differs are returned.
 *
 * @param {{ iface: string, kind: string, profileMetric: number, appliedMetric: number }[]} devices
 * @param {string | null} primary
 */
function routeMetricPlan(devices, primary) {
  const target = primary ? devices.find((device) => device.iface === primary) : null;
  const others = devices.filter((device) => device !== target).map(effectiveProfileMetric);
  const primaryMetric = Math.max(0, Math.min(PRIMARY_ROUTE_METRIC, ...others.map((metric) => metric - 1)));
  const plan = [];
  for (const device of devices) {
    // -1 in the profile means "NetworkManager picks"; keep that rather than writing the default down.
    const wanted = device === target ? primaryMetric : device.profileMetric;
    const applied = typeof device.appliedMetric === "number" ? device.appliedMetric : -1;
    if (wanted !== applied) plan.push({ iface: device.iface, metric: wanted });
  }
  return plan;
}

/** A device the server can reach the router through. */
function hasWayOut(device) {
  return device.state === "connected" && Boolean(device.gateway);
}

/**
 * Whether taking `ifaces` off the network still leaves another way out.
 * Never let the only working connection go: the server would be unreachable.
 */
function leavesAnotherWayOut(devices, ifaces) {
  const leaving = new Set(ifaces);
  return devices.some((device) => !leaving.has(device.iface) && hasWayOut(device));
}

export {
  DEFAULT_POLICY_PATH,
  PRIMARY_ROUTE_METRIC,
  emptyPolicy,
  hasWayOut,
  leavesAnotherWayOut,
  normalizePolicy,
  readPolicy,
  routeMetricPlan,
  writePolicy,
};
