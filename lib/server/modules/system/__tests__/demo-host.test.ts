import os from "node:os";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServerHardwareInfo } from "@/lib/shared/contracts/server-info";

vi.mock("server-only", () => ({}));
const env = vi.hoisted(() => ({ DEMO_MODE: false }));
vi.mock("@/lib/server/env", () => ({ serverEnv: env }));

import {
  DEMO_HOSTNAME,
  demoServerInfo,
  displayHostname,
  displayKernelRelease,
} from "@/lib/server/modules/system/demo-host";

const info = {
  fetchedAt: "2026-12-10T00:00:00.000Z",
  os: { platform: "linux", distro: "Ubuntu", release: "24.04", kernel: "6.18.44-real", arch: "x64", codename: "noble", hostname: "my-box" },
  system: { manufacturer: "Acme", model: "Box", version: null, serial: "SN123", uuid: "uuid-1", sku: "SKU" },
  network: {
    interfaces: [
      { iface: "eth0", type: "wired", operstate: "up", ip4: "10.0.0.5", ip4subnet: "255.0.0.0", ip6: "fe80::1", mac: "aa:bb", speedMbps: 1000, duplex: "full", dhcp: true, isDefault: true },
    ],
  },
} as unknown as ServerHardwareInfo;

describe("demo host identity", () => {
  beforeEach(() => {
    env.DEMO_MODE = false;
  });

  it("reports the real host outside demo mode", () => {
    expect(displayHostname()).toBe(os.hostname());
    expect(displayKernelRelease()).toBe(os.release());
  });

  it("hides the host name and kernel in demo mode", () => {
    env.DEMO_MODE = true;
    expect(displayHostname()).toBe(DEMO_HOSTNAME);
    expect(displayKernelRelease()).not.toBe(os.release());
  });

  it("replaces identifying hardware details and keeps the rest", () => {
    const shown = demoServerInfo(info);
    expect(shown.os.hostname).toBe(DEMO_HOSTNAME);
    expect(shown.os.kernel).not.toContain("real");
    expect(shown.system).toMatchObject({ manufacturer: "Acme", serial: null, uuid: null, sku: null });
    expect(shown.network.interfaces[0]).toMatchObject({ iface: "eth0", ip4: null, ip6: null, mac: null, speedMbps: 1000 });
  });
});
