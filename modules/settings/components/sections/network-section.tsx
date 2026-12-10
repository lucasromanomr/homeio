"use client";

import { useT } from "@/lib/i18n";
import { useState } from "react";
import { TailscaleDialog, TunnelDialog } from "@/modules/settings/components/sections/network-dialogs";
import { FixedAddressDialog, useAddress } from "@/modules/settings/components/sections/fixed-address-dialog";
import { ConnectionsCard, useConnections, WifiCard } from "@/modules/settings/components/sections/network-connections";
import { RemoteAccessDialog, useRemoteAccess } from "@/modules/settings/components/sections/remote-access-dialog";
import { useTunnelExposures } from "@/modules/apps/components/app-window/app-access";
import { linkSpeed } from "@/modules/system/components/monitor/monitor-network";
import { useNetworkOverview } from "@/modules/system/hooks/useNetworkOverview";
import { useTailscaleStatus, useTunnelState } from "@/modules/system/hooks/useQuickStatus";
import { useSystemMetrics } from "@/modules/system/hooks/useSystemMetrics";
import {
  Card,
  CardGrid,
  Chip,
  Gallery,
  GalleryItem,
  Hero,
  NetworkPath,
  Notice,
  Row,
  RowButton,
  RowValue,
} from "@/modules/settings/components/settings-parts";
import type { SettingsBackend } from "@/modules/settings/components/settings-model";

function mbps(value: number | null | undefined) {
  if (value === null || value === undefined) return "—";
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} Mbps`;
}

export function NetworkSection({
  backend,
  twoFactorOn,
  onOpenUsers,
}: {
  backend: SettingsBackend;
  twoFactorOn: boolean;
  onOpenUsers: () => void;
}) {
  const t = useT();
  const overview = useNetworkOverview(true);
  const tailscale = useTailscaleStatus();
  const tunnel = useTunnelState();
  const tunnelReady = tunnel.enabled && tunnel.running;
  const exposures = useTunnelExposures(tunnelReady);
  const { data: metrics } = useSystemMetrics();
  const address = useAddress();
  const connections = useConnections();
  const [service, setService] = useState<"tailscale" | "tunnel" | null>(null);
  const [addressDialog, setAddressDialog] = useState<"fixed" | "auto" | null>(null);
  const remote = useRemoteAccess().data;
  const [remoteOpen, setRemoteOpen] = useState(false);

  const data = overview.data;
  const main = data?.interfaces.find((iface) => iface.isDefault) ?? data?.interfaces.find((iface) => iface.up && iface.ip4) ?? null;
  const connected = Boolean(main?.ip4) || backend.network.connected;
  const wired = main?.kind === "wired";
  const kind = main?.kind === "wireless" ? t("Wi-Fi") : main?.kind === "vpn" ? t("VPN") : t("Wired");
  const speed = main?.speedMbps ? linkSpeed(main.speedMbps) : null;
  const tailnet = tailscale.data?.connected ? (tailscale.data.dnsName?.replace(/\.$/, "") ?? null) : null;
  const publicCount = (exposures.data ?? []).filter((entry) => entry.exposed).length;
  const hostname = backend.general.hostname;
  const dns = data?.dnsServers ?? [];
  const download = metrics?.wifi.downloadMbps ?? main?.downloadMbps ?? null;

  const how = !connected
    ? t("No network address yet")
    : [
        wired
          ? speed
            ? t("Wired at {speed}", { speed })
            : t("Wired")
          : main?.kind === "wireless"
            ? backend.network.ssid !== "--"
              ? t("On Wi-Fi {ssid}", { ssid: backend.network.ssid })
              : t("On Wi-Fi")
            : t("Connected"),
        tailnet
          ? t("reachable from anywhere through Tailscale")
          : tunnelReady
            ? t("reachable from the internet through Cloudflare Tunnel")
            : t("reachable on the home network"),
      ].join(", ");

  return (
    <>
      {data?.inContainer ? (
        <Notice>{t("Homeio runs in Docker, so these are the container’s interfaces, gateway and DNS, not the server’s.")}</Notice>
      ) : null}
      <Hero
        label={t("Network")}
        title={connected ? t("Connected") : t("Offline")}
        sub={how}
        chips={[
          ...(main?.ip4 ? [{ text: `${main.iface} · ${main.ip4}`, tone: "ok" as const }] : [{ text: t("No address"), tone: "bad" as const }]),
          ...(tailnet ? [{ text: t("Tailscale connected"), tone: "info" as const }] : []),
        ]}
        aside={
          <NetworkPath
            steps={[
              { icon: "language", label: t("Internet"), sub: `↓ ${mbps(download)}` },
              { icon: "router", label: t("Router"), sub: data?.gateway ?? "—" },
              { icon: "homeio-box", label: hostname, sub: main?.ip4 ?? "—" },
            ]}
          />
        }
      />
      <CardGrid>
        <Card title={t("This connection")}>
          <Row icon="network" label={main?.iface ?? t("No interface")}>
            {main ? (
              <Chip tone={main.up === false ? "off" : "ok"}>
                {main.up === false ? t("Down") : `${kind}${speed ? ` · ${speed}` : ""}`}
              </Chip>
            ) : null}
          </Row>
          <Row icon="router" label={t("Address")} hint={main?.ip4 ? (main.dhcp ? t("{ip4} · given by the router", { ip4: main.ip4 }) : t("{ip4} · fixed on this server", { ip4: main.ip4 })) : t("None yet")}>
            {address.data ? (
              <RowButton onClick={() => setAddressDialog(address.data!.method === "manual" ? "auto" : "fixed")}>
                {address.data.method === "manual" ? t("Let the router choose") : t("Make it fixed")}
              </RowButton>
            ) : (
              <RowValue>{main?.dhcp ? t("Automatic") : main?.ip4 ? t("Fixed") : "—"}</RowValue>
            )}
          </Row>
          <Row icon="secret-key" label={t("DNS")} hint={dns.length > 1 ? t("Then {servers}", { servers: dns.slice(1).join(", ") }) : dns.length === 1 ? t("One server") : t("None found")}>
            <RowValue>{dns[0] ?? "—"}</RowValue>
          </Row>
        </Card>
        {connections.data && connections.data.devices.length > 0 ? <ConnectionsCard state={connections.data} /> : null}
        {connections.data?.wifi.present ? <WifiCard state={connections.data} /> : null}
        {/* Wide: the gallery counts its columns on the whole settings width, so a half card squeezed three tiles. */}
        <Card title={t("Reach it from anywhere")} wide>
          <Gallery cols={3}>
            <GalleryItem
              icon="language"
              title={t("Remote access")}
              sub={remote?.domain ?? t("Your own address at homeio.me")}
              chip={!remote?.enabled ? t("Beta") : remote.connected ? t("Connected") : t("Not connected")}
              tone={!remote?.enabled ? "info" : remote.connected ? "ok" : "bad"}
              action={{ label: remote?.enabled ? t("Manage") : t("Turn on"), onClick: () => setRemoteOpen(true) }}
            />
            <GalleryItem
              icon="tailscale"
              title={t("Tailscale")}
              sub={tailnet ?? (tailscale.data?.installed ? t("Installed, not signed in") : t("Private access from your devices"))}
              chip={tailnet ? t("Connected") : t("Not set up")}
              tone={tailnet ? "ok" : "off"}
              action={{ label: tailnet ? t("Manage") : t("Set up"), onClick: () => setService("tailscale") }}
            />
            <GalleryItem
              icon="public-access"
              title={t("Cloudflare Tunnel")}
              sub={
                tunnelReady
                  ? publicCount === 1
                    ? t("1 public address")
                    : t("{count} public addresses", { count: publicCount })
                  : tunnel.enabled
                    ? t("Not running")
                    : t("Needs your own domain on Cloudflare")
              }
              chip={tunnelReady ? t("Running") : tunnel.enabled ? t("Stopped") : t("Not set up")}
              tone={tunnelReady ? "ok" : tunnel.enabled ? "warn" : "off"}
              action={{ label: tunnel.enabled ? t("Manage") : t("Set up"), onClick: () => setService("tunnel") }}
            />
          </Gallery>
        </Card>
      </CardGrid>
      {addressDialog && address.data ? <FixedAddressDialog saved={address.data} fixed={addressDialog === "fixed"} onOpenChange={(open) => !open && setAddressDialog(null)} /> : null}
      {service === "tailscale" ? <TailscaleDialog onOpenChange={() => setService(null)} /> : null}
      {service === "tunnel" ? <TunnelDialog onOpenChange={() => setService(null)} onOpenRemoteAccess={() => (setService(null), setRemoteOpen(true))} /> : null}
      {remoteOpen ? (
        <RemoteAccessDialog
          twoFactorOn={twoFactorOn}
          onOpenChange={setRemoteOpen}
          onTurnOnTwoFactor={() => (setRemoteOpen(false), onOpenUsers())}
          onSetUpTailscale={() => (setRemoteOpen(false), setService("tailscale"))}
        />
      ) : null}
    </>
  );
}
