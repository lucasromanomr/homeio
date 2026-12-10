"use client";

import { useT, t as translateNow } from "@/lib/i18n";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { NetworkDevice, NetworkDevicesState, PendingNetworkChange, WifiAccessPoint } from "@/lib/shared/contracts/network";
import { throwIfElevationRequired } from "@/modules/auth/elevation/elevation-error";
import { useElevation } from "@/modules/auth/elevation/elevation-provider";
import { Card, Chip, Field, FIELD, Notice, PRIMARY_BUTTON, Row, RowButton, RowSwitch, RowValue, SECONDARY_BUTTON, errorText } from "@/modules/settings/components/settings-parts";
import { apiJson } from "@/modules/settings/components/sections/settings-api";
import { useWifiNetworks } from "@/modules/system/hooks/useWifiNetworks";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { Lock } from "lucide-react";
import { useState, type ReactNode } from "react";

export const CONNECTIONS_KEY = ["network", "connections"] as const;

export function useConnections() {
  return useQuery({
    queryKey: CONNECTIONS_KEY,
    queryFn: () => apiJson<NetworkDevicesState>("/api/v1/network/connections"),
    retry: false,
    refetchInterval: 15_000,
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The helper answers in English; the sentences people can hit get their translation here. */
function translateServerError(message: string, ssid?: string) {
  const known: Record<string, string> = {
    "That connection is not connected to a router, so it cannot be the main one": translateNow("That connection is not connected to a router, so it cannot be the main one."),
    "Wi-Fi is this server's only connection, so turning it off would take it off the network": translateNow("Wi-Fi is this server’s only connection, so turning it off would take it off the network."),
    "The server is only online through this Wi-Fi, so forgetting it would take it off the network": translateNow("The server is only online through this Wi-Fi, so forgetting it would take it off the network."),
    "That change was already undone or kept": translateNow("That change was already undone or kept."),
    "Wi-Fi passwords have 8 to 63 characters": translateNow("Wi-Fi passwords have 8 to 63 characters."),
    "Homeio cannot change the network here (no NetworkManager helper)": translateNow("Homeio cannot change the network here (no NetworkManager helper)."),
  };
  if (known[message]) return known[message];
  if (ssid && (message.startsWith("Could not join") || message === "Wi-Fi authentication failed")) {
    return translateNow("Could not join {ssid}. Check the password.", { ssid });
  }
  return message;
}

/** A change that cuts nothing needs no confirm; the rest are polled until the server answers again. */
async function sendChange(url: string, method: string, body: unknown, ssid?: string): Promise<PendingNetworkChange> {
  const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const payload = (await throwIfElevationRequired(response)) as { data?: PendingNetworkChange; error?: string };
  if (!response.ok || !payload.data) throw new Error(translateServerError(payload.error ?? "", ssid) || translateNow("The network could not be changed."));
  return payload.data;
}

type Phase = "form" | "working" | "waiting" | "kept" | "undone";

/**
 * Sends one change, then keeps asking the server to keep it. If the page
 * cannot reach the server again before the time runs out, the server undoes
 * the change by itself: a wrong choice never leaves it unreachable.
 */
function useGuardedChange() {
  const queryClient = useQueryClient();
  const { runElevated } = useElevation();
  const [phase, setPhase] = useState<Phase>("form");
  const [error, setError] = useState<string | null>(null);

  async function run(send: () => Promise<PendingNetworkChange>) {
    setError(null);
    setPhase("working");
    try {
      const { token, rollbackSeconds } = await runElevated(send);
      if (!token) {
        setPhase("kept");
        void queryClient.invalidateQueries({ queryKey: ["network"] });
        return;
      }
      setPhase("waiting");
      const deadline = Date.now() + Math.max(10, rollbackSeconds - 8) * 1000;
      await sleep(2500);
      while (Date.now() < deadline) {
        try {
          const kept = await apiJson<NetworkDevicesState>("/api/v1/network/confirm", { method: "POST", body: { token } });
          queryClient.setQueryData(CONNECTIONS_KEY, kept);
          void queryClient.invalidateQueries({ queryKey: ["network"] });
          setPhase("kept");
          return;
        } catch {
          await sleep(2000);
        }
      }
      setPhase("undone");
      void queryClient.invalidateQueries({ queryKey: ["network"] });
    } catch (reason) {
      setPhase("form");
      setError(errorText(reason));
    }
  }

  return { phase, error, run };
}

function ChangeDialog({
  title,
  description,
  actionLabel,
  danger = false,
  disabled = false,
  warning,
  children,
  send,
  onClose,
  keptText,
}: {
  title: string;
  description: string;
  actionLabel: string;
  danger?: boolean;
  disabled?: boolean;
  warning?: ReactNode;
  children?: ReactNode;
  send: () => Promise<PendingNetworkChange>;
  onClose: () => void;
  keptText: string;
}) {
  const t = useT();
  const { phase, error, run } = useGuardedChange();
  const busy = phase === "working" || phase === "waiting";
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {phase === "form" || phase === "working" ? children : null}
        {phase === "form" ? (
          <Notice>
            <strong className="font-extrabold">{t("Safe to try.")}</strong> {t("If this page cannot reach homeio again within a minute, the change is undone by itself.")}
          </Notice>
        ) : null}
        {phase === "form" && warning ? <Notice tone="bad">{warning}</Notice> : null}
        {phase === "working" ? <Notice tone="info">{t("Applying the change…")}</Notice> : null}
        {phase === "waiting" ? <Notice tone="info">{t("Checking this page can still reach homeio… Keep this window open.")}</Notice> : null}
        {phase === "kept" ? <Notice tone="info">{keptText}</Notice> : null}
        {phase === "undone" ? <Notice tone="bad">{t("homeio could not be reached after the change, so it went back to how it was.")}</Notice> : null}
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <DialogFooter className="items-center gap-2">
          {phase === "form" || phase === "working" ? (
            <>
              <span className="mr-auto text-[13px] font-semibold text-fg-2">{t("Next, you confirm with your password.")}</span>
              <button type="button" className={SECONDARY_BUTTON} disabled={busy} onClick={onClose}>
                {t("Cancel")}
              </button>
              <button
                type="button"
                className={cn(PRIMARY_BUTTON, danger && "bg-danger-fill")}
                disabled={disabled || busy}
                onClick={() => void run(send)}
              >
                {phase === "working" ? t("Working…") : actionLabel}
              </button>
            </>
          ) : (
            <button type="button" className={SECONDARY_BUTTON} disabled={busy} onClick={onClose}>
              {busy ? t("Waiting…") : t("Done")}
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function deviceName(device: NetworkDevice, t: ReturnType<typeof useT>) {
  return device.kind === "wireless" ? t("Wi-Fi ({iface})", { iface: device.iface }) : t("Cable ({iface})", { iface: device.iface });
}

function deviceHint(device: NetworkDevice, t: ReturnType<typeof useT>) {
  if (device.state === "connected") {
    const where = device.ssid ? t("On {ssid}", { ssid: device.ssid }) : t("Connected");
    return device.ipv4 ? `${where} · ${device.ipv4}` : where;
  }
  if (device.state === "connecting") return t("Connecting…");
  if (device.state === "disconnected") return t("Not connected");
  return device.kind === "wireless" ? t("Off") : t("No cable");
}

const pageHost = () => (typeof window === "undefined" ? "" : window.location.hostname);

/** Settings › Network › Connections: which link is the main one when the server has more than one. */
export function ConnectionsCard({ state }: { state: NetworkDevicesState }) {
  const t = useT();
  const [target, setTarget] = useState<{ iface: string | null } | null>(null);
  const devices = state.devices;
  const usable = devices.filter((device) => device.state === "connected" && device.gateway);
  const chosen = state.primary ? devices.find((device) => device.iface === state.primary) : null;
  const targetDevice = target?.iface ? devices.find((device) => device.iface === target.iface) : null;
  // Opened by the address of the link that stops being the main one: it stays reachable on the same network, but say so.
  const current = devices.find((device) => device.primary);

  return (
    <Card title={t("Connections")}>
      <p className="pb-2 text-[13px] font-medium text-fg-2">
        {usable.length > 1
          ? t("The main connection carries the internet traffic. The others stay connected as a backup.")
          : t("When the server has a cable and Wi-Fi, you choose here which one is the main one.")}
      </p>
      {devices.map((device) => (
        <Row key={device.iface} icon={device.kind === "wireless" ? "network" : "router"} label={deviceName(device, t)} hint={deviceHint(device, t)}>
          {device.primary ? (
            <Chip tone="ok">{t("Main")}</Chip>
          ) : device.state === "connected" && device.gateway && usable.length > 1 ? (
            <RowButton onClick={() => setTarget({ iface: device.iface })}>{t("Make main")}</RowButton>
          ) : (
            <Chip tone={device.state === "connected" ? "info" : "off"}>{device.state === "connected" ? t("Backup") : t("Off")}</Chip>
          )}
        </Row>
      ))}
      {usable.length > 1 ? (
        <Row
          icon="settings-general"
          label={t("Choice")}
          hint={chosen ? t("You chose {name}", { name: deviceName(chosen, t) }) : t("Automatic: cable first, then Wi-Fi")}
        >
          {state.primary ? <RowButton onClick={() => setTarget({ iface: null })}>{t("Automatic")}</RowButton> : <RowValue>{t("Automatic")}</RowValue>}
        </Row>
      ) : null}
      {target ? (
        <ChangeDialog
          title={targetDevice ? t("Make {name} the main connection", { name: deviceName(targetDevice, t) }) : t("Choose the main connection automatically")}
          description={
            targetDevice
              ? t("Internet traffic goes through {name}. The other connection stays on as a backup and takes over if this one drops.", { name: deviceName(targetDevice, t) })
              : t("The system picks again: cable first, then Wi-Fi.")
          }
          actionLabel={targetDevice ? t("Make main") : t("Use automatic")}
          warning={
            current?.ipv4 && current.ipv4 === pageHost() && current.iface !== target.iface
              ? t("This page is open through {ip} ({iface}). It keeps working on the home network, but connections from outside may drop for a moment.", { ip: current.ipv4, iface: current.iface })
              : undefined
          }
          send={() => sendChange("/api/v1/network/primary", "PUT", { iface: target.iface })}
          onClose={() => setTarget(null)}
          keptText={t("Done. The main connection is saved and comes back after a restart.")}
        />
      ) : null}
    </Card>
  );
}

function signalBars(percent: number | null) {
  if (percent === null) return "";
  return percent >= 70 ? "▂▄▆█" : percent >= 45 ? "▂▄▆" : percent >= 20 ? "▂▄" : "▂";
}

/** Settings › Network › Wi-Fi: turn it on or off, join a network, forget saved ones. */
export function WifiCard({ state }: { state: NetworkDevicesState }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { runElevated } = useElevation();
  const scan = useWifiNetworks();
  const [join, setJoin] = useState<WifiAccessPoint | null>(null);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [turnOff, setTurnOff] = useState(false);
  const [forgetting, setForgetting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const wlan = state.devices.filter((device) => device.kind === "wireless");
  const connected = wlan.find((device) => device.state === "connected") ?? null;
  const enabled = state.wifi.enabled && state.wifi.hardwareEnabled;
  const saved = new Set(state.saved.map((entry) => entry.ssid));
  const nearby = (scan.data ?? []).filter((network) => network.ssid && network.ssid !== connected?.ssid);
  const othersOnline = state.devices.some((device) => device.kind !== "wireless" && device.state === "connected" && device.gateway);

  async function turnOn() {
    setError(null);
    setBusy(true);
    try {
      await runElevated(() => sendChange("/api/v1/network/wifi", "PUT", { enabled: true }));
      await queryClient.invalidateQueries({ queryKey: ["network"] });
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }

  async function forget(ssid: string) {
    setError(null);
    setForgetting(ssid);
    try {
      const next = await runElevated(async () => {
        const response = await fetch("/api/v1/network/wifi/forget", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ssid }) });
        const payload = (await throwIfElevationRequired(response)) as { data?: NetworkDevicesState; error?: string };
        if (!response.ok || !payload.data) throw new Error(translateServerError(payload.error ?? "") || translateNow("The network could not be changed."));
        return payload.data;
      });
      queryClient.setQueryData(CONNECTIONS_KEY, next);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setForgetting(null);
    }
  }

  return (
    <Card title={t("Wi-Fi")} cta={enabled ? { label: scan.isFetching ? t("Searching…") : t("Search again"), onClick: () => void scan.refetch(), disabled: scan.isFetching } : undefined}>
      <Row
        icon="network"
        label={t("Wi-Fi")}
        hint={
          !state.wifi.hardwareEnabled
            ? t("Turned off by a switch on the device")
            : !state.wifi.enabled
              ? t("Off")
              : connected
                ? t("On {ssid}", { ssid: connected.ssid ?? "—" })
                : t("On, not connected")
        }
      >
        <RowSwitch
          label={t("Wi-Fi")}
          checked={enabled}
          disabled={busy || !state.wifi.hardwareEnabled}
          onChange={(next) => (next ? void turnOn() : setTurnOff(true))}
        />
      </Row>
      {enabled && connected ? (
        <Row icon="network" label={connected.ssid ?? connected.iface} hint={[t("Connected"), connected.ipv4, connected.signalPercent !== null ? `${connected.signalPercent}%` : null].filter(Boolean).join(" · ")}>
          <RowButton tone="danger" disabled={forgetting !== null || !othersOnline} title={othersOnline ? undefined : t("The server is only online through this Wi-Fi.")} onClick={() => connected.ssid && void forget(connected.ssid)}>
            {forgetting === connected.ssid ? t("Forgetting…") : t("Forget")}
          </RowButton>
        </Row>
      ) : null}
      {enabled ? (
        <>
          <div className="pt-3 pb-1 text-[12px] font-extrabold tracking-wide text-fg-2 uppercase">{t("Networks nearby")}</div>
          {scan.isLoading ? <p className="py-2 text-[13px] text-fg-2">{t("Searching…")}</p> : null}
          {!scan.isLoading && nearby.length === 0 ? <p className="py-2 text-[13px] text-fg-2">{t("No other networks found.")}</p> : null}
          {nearby.slice(0, 12).map((network) => (
            <Row
              key={network.ssid}
              label={
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate">{network.ssid}</span>
                  {network.security ? <Lock aria-label={t("Password protected")} className="size-3.5 shrink-0 text-fg-2" /> : null}
                </span>
              }
              hint={[signalBars(network.signalPercent), network.signalPercent !== null ? `${network.signalPercent}%` : null, saved.has(network.ssid) ? t("Saved") : null].filter(Boolean).join(" · ")}
            >
              <RowButton onClick={() => (setJoin(network), setPassword(""), setShowPassword(false))}>{t("Join")}</RowButton>
            </Row>
          ))}
        </>
      ) : null}
      {state.saved.filter((entry) => !entry.active).length > 0 ? (
        <>
          <div className="pt-3 pb-1 text-[12px] font-extrabold tracking-wide text-fg-2 uppercase">{t("Saved networks")}</div>
          {state.saved
            .filter((entry) => !entry.active)
            .map((entry) => (
              <Row key={entry.ssid} label={entry.ssid} hint={t("Joins by itself when nearby")}>
                <RowButton tone="danger" disabled={forgetting !== null} onClick={() => void forget(entry.ssid)}>
                  {forgetting === entry.ssid ? t("Forgetting…") : t("Forget")}
                </RowButton>
              </Row>
            ))}
        </>
      ) : null}
      {error ? <div className="py-2"><Notice tone="bad">{error}</Notice></div> : null}

      {turnOff ? (
        <ChangeDialog
          title={t("Turn off Wi-Fi")}
          description={othersOnline ? t("The server stays online through the cable. Saved networks are kept for when you turn Wi-Fi on again.") : t("Wi-Fi is this server’s only connection, so it cannot be turned off.")}
          actionLabel={t("Turn off")}
          danger
          disabled={!othersOnline}
          warning={connected?.ipv4 && connected.ipv4 === pageHost() ? t("This page is open through the Wi-Fi address {ip}. Open homeio by its cable address first, or the change will be undone.", { ip: connected.ipv4 }) : undefined}
          send={() => sendChange("/api/v1/network/wifi", "PUT", { enabled: false })}
          onClose={() => setTurnOff(false)}
          keptText={t("Done. Wi-Fi stays off until you turn it on again.")}
        />
      ) : null}
      {join ? (
        <ChangeDialog
          title={t("Join {ssid}", { ssid: join.ssid })}
          description={
            connected
              ? t("The server leaves {current} and joins {ssid}. If it cannot, it goes back to {current}.", { current: connected.ssid ?? connected.iface, ssid: join.ssid })
              : t("The server joins {ssid} and keeps it for next time.", { ssid: join.ssid })
          }
          actionLabel={t("Join")}
          disabled={Boolean(join.security) && !saved.has(join.ssid) && password.length < 8}
          send={() => sendChange("/api/v1/network/wifi/join", "POST", { ssid: join.ssid, password: password || undefined }, join.ssid)}
          onClose={() => setJoin(null)}
          keptText={t("Done. The server is on {ssid}.", { ssid: join.ssid })}
        >
          {join.security && saved.has(join.ssid) ? <p className="text-[13px] font-medium text-fg-2">{t("Saved already, no password needed.")}</p> : null}
          {join.security && !saved.has(join.ssid) ? (
            <Field label={t("Password")}>
              <div className="flex items-center gap-2">
                <input
                  className={`${FIELD} min-w-0 flex-1`}
                  type={showPassword ? "text" : "password"}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <button type="button" className={SECONDARY_BUTTON} onClick={() => setShowPassword((value) => !value)}>
                  {showPassword ? t("Hide") : t("Show")}
                </button>
              </div>
            </Field>
          ) : null}
        </ChangeDialog>
      ) : null}
    </Card>
  );
}
