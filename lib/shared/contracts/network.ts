export type NetworkStatus = {
  connected: boolean;
  iface: string | null;
  ssid: string | null;
  ipv4: string | null;
  signalPercent: number | null;
};

export type WifiAccessPoint = {
  ssid: string;
  bssid: string | null;
  signalPercent: number | null;
  channel: number | null;
  frequencyMhz: number | null;
  security: string | null;
};

export type ConnectNetworkRequest = {
  ssid: string;
  password?: string;
};

export type DisconnectNetworkRequest = {
  iface?: string;
};

export type NetworkEventType =
  | "network.connection.changed"
  | "network.device.state.changed";

export type NetworkEvent = {
  type: NetworkEventType;
  timestamp: string;
  iface: string | null;
  ssid: string | null;
  connected: boolean;
  state?: string;
  reason?: string;
};

export type NetworkServiceErrorCode =
  | "helper_unavailable"
  | "network_manager_unavailable"
  | "auth_failed"
  | "timeout"
  | "invalid_request"
  | "internal_error";

export type NetworkInterfaceKind = "wired" | "wireless" | "vpn" | "other";

/** One interface as the Monitor's Network tab shows it; null where the host has no value. */
export type NetworkInterfaceOverview = {
  iface: string;
  kind: NetworkInterfaceKind;
  up: boolean | null;
  isDefault: boolean;
  ip4: string | null;
  ip4Subnet: string | null;
  ip6: string | null;
  mac: string | null;
  speedMbps: number | null;
  duplex: string | null;
  dhcp: boolean;
  /** Totals since the interface came up. */
  rxBytes: number | null;
  txBytes: number | null;
  downloadMbps: number | null;
  uploadMbps: number | null;
  rxErrors: number | null;
  txErrors: number | null;
  rxDropped: number | null;
  txDropped: number | null;
};

export type NetworkOverview = {
  /** In the Docker image these are the container's interfaces, not the host's. */
  inContainer: boolean;
  interfaces: NetworkInterfaceOverview[];
  gateway: string | null;
  dnsServers: string[];
  checkedAt: string;
};

/** Settings › Network › This connection › Address. */
export type Ipv4Config = { iface: string; method: "auto" | "manual"; address: string | null; prefix: number | null; gateway: string | null; dns: string[] };
export type FixedAddressRequest = { address: string; prefix: number; gateway: string; dns: string[] };

/** "lan": DNS to this server's address with a Let's Encrypt certificate; "internet": through the Cloudflare Tunnel. */
export type DomainTarget = "lan" | "internet";
export type HomeioDomain = { domain: string; target: DomainTarget; status: "working" | "ok" | "failed"; step: string; expiresAt: string | null; error: string | null };
export type DomainsState = { domains: HomeioDomain[]; lanAvailable: string | null; internetAvailable: string | null; cloudflare: boolean };

/** Settings › Network › Connections: one wired or Wi-Fi device NetworkManager manages. */
export type NetworkDeviceState = "connected" | "connecting" | "disconnected" | "unavailable";
export type NetworkDevice = {
  iface: string;
  kind: "wired" | "wireless";
  state: NetworkDeviceState;
  /** NetworkManager's profile name, e.g. netplan-eth0. */
  connection: string | null;
  ssid: string | null;
  signalPercent: number | null;
  ipv4: string | null;
  gateway: string | null;
  /** Metric of its default route; the lowest one carries the traffic. */
  metric: number | null;
  /** Carries the server's traffic now (NetworkManager's primary connection). */
  primary: boolean;
};
export type SavedWifiNetwork = { ssid: string; active: boolean };
export type NetworkDevicesState = {
  devices: NetworkDevice[];
  /** The interface chosen in Settings as the main one; null lets the system decide (cable first). */
  primary: string | null;
  wifi: { present: boolean; enabled: boolean; hardwareEnabled: boolean };
  saved: SavedWifiNetwork[];
};
/** A change that is undone unless POST /api/v1/network/confirm arrives in time; token null when nothing needs confirming. */
export type PendingNetworkChange = { token: string | null; rollbackSeconds: number };
