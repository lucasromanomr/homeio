import { describe, expect, it } from "vitest";
import {
  ALLOWED_METHODS,
  HelperProtocolError,
  parseRpcRequest,
  toErrorPayload,
} from "@/services/dbus-helper/protocol.mjs";

describe("dbus helper protocol", () => {
  it("enforces method allowlist", () => {
    expect(ALLOWED_METHODS.has("network.getStatus")).toBe(true);
    expect(ALLOWED_METHODS.has("network.reboot")).toBe(false);

    expect(() =>
      parseRpcRequest(
        JSON.stringify({
          id: "1",
          method: "network.reboot",
        }),
      ),
    ).toThrow(HelperProtocolError);
  });

  it("validates connect and disconnect parameters", () => {
    const connect = parseRpcRequest(
      JSON.stringify({
        id: "1",
        method: "network.connect",
        params: {
          ssid: "HomeNet",
          password: "secret",
        },
      }),
    );

    expect(connect.method).toBe("network.connect");
    expect(connect.params).toEqual({
      ssid: "HomeNet",
      password: "secret",
    });

    const disconnect = parseRpcRequest(
      JSON.stringify({
        id: "2",
        method: "network.disconnect",
        params: {
          iface: "wlan0",
        },
      }),
    );

    expect(disconnect.params).toEqual({
      iface: "wlan0",
    });
  });

  it("maps structured errors to protocol payloads", () => {
    const payload = toErrorPayload({
      code: "auth_failed",
      message: "Invalid Wi-Fi password",
    });

    expect(payload).toEqual({
      code: "auth_failed",
      message: "Invalid Wi-Fi password",
    });
  });
});

describe("fixed address methods", () => {
  it("lets the address methods through, checked again", async () => {
    const { parseRpcRequest } = await import("@/services/dbus-helper/protocol.mjs");
    const req = (method: string, params?: unknown) => JSON.stringify({ id: "1", method, params });
    expect(parseRpcRequest(req("network.getIpv4")).method).toBe("network.getIpv4");
    expect(parseRpcRequest(req("network.setIpv4", { fixed: null })).params).toEqual({ fixed: null });
    expect(parseRpcRequest(req("network.setIpv4", { fixed: { address: "192.168.1.43", prefix: 24, gateway: "192.168.1.254", dns: ["1.1.1.1"] } })).params).toEqual({
      fixed: { address: "192.168.1.43", prefix: 24, gateway: "192.168.1.254", dns: ["1.1.1.1"] },
    });
    expect(() => parseRpcRequest(req("network.setIpv4", { fixed: { address: "1.2.3.4; reboot", prefix: 24, gateway: "1.2.3.1", dns: [] } }))).toThrow("Invalid address");
    expect(() => parseRpcRequest(req("network.confirmIpv4", { checkpoint: "/etc/passwd" }))).toThrow("Invalid checkpoint");
  });
});

describe("dbus helper protocol: main connection and Wi-Fi", () => {
  const parse = (method: string, params: unknown) => parseRpcRequest(JSON.stringify({ id: "1", method, params }));

  it("accepts the new methods with sane parameters", () => {
    expect(parse("network.setPrimary", { iface: "eth0" }).params).toEqual({ iface: "eth0" });
    expect(parse("network.setPrimary", { iface: null }).params).toEqual({ iface: null });
    expect(parse("network.setWifiEnabled", { enabled: false }).params).toEqual({ enabled: false });
    expect(parse("network.forgetWifi", { ssid: "Home" }).params).toEqual({ ssid: "Home" });
    expect(parse("network.connectWifi", { ssid: "Home", password: "secret123" }).params).toEqual({ ssid: "Home", password: "secret123" });
    expect(parse("network.confirmChange", { token: "0b7c1c1e-3c55-4a43-9a9e-1f1e2f6b9d11" }).params).toEqual({ token: "0b7c1c1e-3c55-4a43-9a9e-1f1e2f6b9d11" });
  });

  it("refuses what the root helper should never act on", () => {
    expect(() => parse("network.setPrimary", { iface: "eth0; reboot" })).toThrow(HelperProtocolError);
    expect(() => parse("network.setWifiEnabled", { enabled: "no" })).toThrow(HelperProtocolError);
    expect(() => parse("network.forgetWifi", {})).toThrow(HelperProtocolError);
    expect(() => parse("network.confirmChange", { token: "../../etc" })).toThrow(HelperProtocolError);
  });
});
