import "server-only";

import { serverEnv } from "@/lib/server/env";
import type { ServerHardwareInfo } from "@/lib/shared/contracts/server-info";
import os from "node:os";

/**
 * A demo server is shown to people who do not own the machine behind it, and
 * its screens end up in screenshots. Demo mode already serves sample apps; the
 * host's own identity (its name, kernel, serial numbers and network
 * addresses) is replaced the same way, so no screen reports the real machine.
 */
export const DEMO_HOSTNAME = "homeio";
const DEMO_KERNEL = "6.1.0";

export function isDemoHost(): boolean {
  return serverEnv.DEMO_MODE;
}

/** `os.hostname()`, or the demo name in demo mode. */
export function displayHostname(): string {
  return isDemoHost() ? DEMO_HOSTNAME : os.hostname();
}

/** `os.release()` (the kernel), or a generic one in demo mode. */
export function displayKernelRelease(): string {
  return isDemoHost() ? DEMO_KERNEL : os.release();
}

export function demoServerInfo(info: ServerHardwareInfo): ServerHardwareInfo {
  return {
    ...info,
    os: {
      ...info.os,
      platform: "linux",
      distro: "Debian GNU/Linux",
      release: "12",
      kernel: DEMO_KERNEL,
      codename: "bookworm",
      hostname: DEMO_HOSTNAME,
    },
    system: { ...info.system, serial: null, uuid: null, sku: null },
    network: {
      interfaces: info.network.interfaces.map((iface) => ({ ...iface, ip4: null, ip4subnet: null, ip6: null, mac: null })),
    },
  };
}
