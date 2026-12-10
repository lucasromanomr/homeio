"use client";

import { useT, msg, withNodes } from "@/lib/i18n";
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { HomeioIcon } from "@/components/icons/homeio-icon";
import type { HomeioIconName } from "@/components/icons/icon-assets";
import { Copy, ExternalLink } from "@/components/icons/platform-icons";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { queryKeys } from "@/lib/shared/query-keys";
import type { TailscaleInstallResult, TailscaleStatusPublic } from "@/lib/shared/contracts/tailscale";
import type { CloudflareTunnelAppExposure, CloudflareTunnelConfigPublic, CloudflareTunnelStatus } from "@/lib/shared/contracts/cloudflare-tunnel";
import type { DomainsState, HomeioDomain } from "@/lib/shared/contracts/network";
import { apiJson } from "@/modules/settings/components/sections/settings-api";
import { DANGER_BUTTON, ITEM, LIST, Step, TAG } from "@/modules/settings/components/sections/remote-access-dialog";
import { Notice, PRIMARY_BUTTON, SECONDARY_BUTTON, errorText } from "@/modules/settings/components/settings-parts";

const SMALL_BUTTON = "inline-flex h-8 shrink-0 items-center rounded-full bg-surface-2 px-3.5 text-[13px] font-bold whitespace-nowrap text-fg hover:bg-surface-3";
const FIELD_BOX = "flex h-12 items-center gap-2.5 rounded-[14px] border border-line bg-surface px-4 focus-within:border-2 focus-within:border-accent-fill";
const FIELD_INPUT = "min-w-0 grow bg-transparent font-mono text-[14px] font-medium outline-none placeholder:text-fg-2";
const HINT = "text-[13px] font-semibold text-fg-2";

/** The header every network dialog shares: a 56px icon, the title, a state tag and one line. */
function Head({ icon, title, tag, children }: { icon: HomeioIconName; title: string; tag?: ReactNode; children: ReactNode }) {
  return (
    <DialogHeader className="flex-row items-center gap-3.5 pr-10">
      <HomeioIcon name={icon} size={56} />
      <span className="flex flex-col gap-1">
        <span className="flex items-center gap-2.5">
          <DialogTitle>{title}</DialogTitle>
          {tag}
        </span>
        <DialogDescription>{children}</DialogDescription>
      </span>
    </DialogHeader>
  );
}

function StateTag({ tone, children }: { tone: "ok" | "bad" | "warn"; children: ReactNode }) {
  const style = { ok: ["bg-ok-soft text-ok-ink", "bg-[#22C55E]"], bad: ["bg-bad-soft text-bad-ink", "bg-[#E5484D]"], warn: ["bg-warn-soft text-warn-ink", "bg-[#F59E0B]"] }[tone];
  return (
    <span className={cn(TAG, style[0])}>
      <span className={cn("size-2 rounded-full", style[1])} />
      {children}
    </span>
  );
}

function Alert({ tone, title, children }: { tone: "bad" | "warn"; title: string; children: ReactNode }) {
  return (
    <div className={cn("flex gap-3 rounded-[18px] px-4 py-3.5 text-[13px] leading-[1.45] font-semibold", tone === "bad" ? "bg-bad-soft text-bad-ink" : "bg-warn-soft text-warn-ink")}>
      <span className="text-[18px] font-black">!</span>
      <span className="flex flex-col gap-0.5">
        <span className="text-[15px] font-extrabold">{title}</span>
        <span>{children}</span>
      </span>
    </div>
  );
}

function Fact({ icon, title, hint, mono, children }: { icon: HomeioIconName; title: string; hint: string; mono?: boolean; children?: ReactNode }) {
  return (
    <li className={ITEM}>
      <HomeioIcon name={icon} size={32} />
      <span className="flex min-w-0 grow flex-col">
        <span className="text-[15px] font-extrabold">{title}</span>
        <span className={cn(HINT, mono && "font-mono font-medium")}>{hint}</span>
      </span>
      {children}
    </li>
  );
}

function Numbered({ n, title, hint, children }: { n: number; title: string; hint: string; children?: ReactNode }) {
  return (
    <li className={ITEM}>
      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-fill text-[12px] font-black text-white">{n}</span>
      <span className="flex min-w-0 grow flex-col">
        <span className="text-[15px] font-extrabold">{title}</span>
        <span className={HINT}>{hint}</span>
      </span>
      {children}
    </li>
  );
}

function Foot({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2.5">{children}</div>;
}

function AddressBar({ url }: { url: string }) {
  const t = useT();
  return (
    <div className="flex items-center gap-2.5">
      <span className="flex h-12 min-w-0 grow items-center truncate rounded-[14px] border border-line px-4 font-mono text-[15px]">{url}</span>
      <button type="button" className={SECONDARY_BUTTON} onClick={() => void navigator.clipboard?.writeText(url)}>{t("Copy")}</button>
      <a className={cn(PRIMARY_BUTTON, "inline-flex items-center")} href={url} target="_blank" rel="noreferrer">{t("Open")}</a>
    </div>
  );
}

function CopyOpen({ name, url }: { name: string; url: string }) {
  const t = useT();
  return (
    <span className="mr-1 flex shrink-0 items-center gap-2">
      <button
        type="button"
        aria-label={t("Copy the {name} address", { name })}
        className="flex size-[34px] items-center justify-center rounded-full bg-surface-2 text-fg hover:bg-surface-3"
        onClick={() => void navigator.clipboard?.writeText(url)}
      >
        <Copy className="size-4" strokeWidth={2.4} />
      </button>
      <a
        aria-label={t("Open {name} in a new tab", { name })}
        className="flex size-[34px] items-center justify-center rounded-full bg-accent-fill text-white hover:brightness-110"
        href={url}
        target="_blank"
        rel="noreferrer"
      >
        <ExternalLink className="size-4" strokeWidth={2.4} />
      </a>
    </span>
  );
}

// --- Tailscale ---------------------------------------------------------------

const TAILSCALE_STATUS = "/api/v1/system/tailscale/status";

/** Boards CNet_tsSetup / tsConnecting / tsOn / tsError. */
export function TailscaleDialog({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [key, setKey] = useState("");
  const status = useQuery({
    queryKey: queryKeys.tailscaleStatus,
    queryFn: () => apiJson<TailscaleStatusPublic>(TAILSCALE_STATUS),
    refetchInterval: 5000,
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.tailscaleStatus });
  const connect = useMutation({
    mutationFn: () => apiJson<TailscaleInstallResult>("/api/v1/system/tailscale/install", { method: "POST", body: { authKey: key.trim() } }),
    onSettled: refresh,
  });
  const disconnect = useMutation({
    mutationFn: () => apiJson<TailscaleStatusPublic>(TAILSCALE_STATUS, { method: "DELETE" }),
    onSuccess: (data) => queryClient.setQueryData(queryKeys.tailscaleStatus, data),
  });

  const data = status.data;
  const view = data?.issue === "missing_tun" ? "error" : data?.connected ? "on" : connect.isPending ? "connecting" : "setup";
  const close = () => onOpenChange(false);
  const name = data?.dnsName?.replace(/\.$/, "") ?? data?.hostname ?? null;

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-[600px]">
        {view === "setup" ? (
          <>
            <Head icon="tailscale" title={t("Tailscale")}>{t("Open homeio from your own phone and laptop, wherever they are. Free for personal use.")}</Head>
            <ol className={LIST}>
              <Numbered n={1} title={t("Create an auth key")} hint={t("In the Tailscale admin console, under Settings · Keys")}>
                <a className={SMALL_BUTTON} href="https://login.tailscale.com/admin/settings/keys" target="_blank" rel="noreferrer">{t("Open Tailscale")}</a>
              </Numbered>
              <Numbered n={2} title={t("Paste it below")} hint={t("homeio installs Tailscale and adds this server to your tailnet")} />
              <Numbered n={3} title={t("Install Tailscale on your devices")} hint={t("Signed in to the same account, they reach homeio by its name")} />
            </ol>
            <label className="flex flex-col gap-2 text-[14px] font-extrabold">
              {t("Auth key")}
              <span className={FIELD_BOX}>
                <input
                  className={FIELD_INPUT}
                  value={key}
                  autoFocus
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="tskey-auth-…"
                  onChange={(event) => setKey(event.target.value)}
                />
                <span className={HINT}>{t("Used once")}</span>
              </span>
              <span className={HINT}>{t("Kept encrypted on this server until homeio connects, then no longer needed.")}</span>
            </label>
            {connect.error ? <Notice tone="bad">{errorText(connect.error)}</Notice> : null}
            <Foot>
              <span className="grow" />
              <button type="button" className={SECONDARY_BUTTON} onClick={close}>{t("Cancel")}</button>
              <button type="button" className={PRIMARY_BUTTON} disabled={!key.trim().startsWith("tskey-")} onClick={() => connect.mutate()}>{t("Connect")}</button>
            </Foot>
          </>
        ) : null}

        {view === "connecting" ? (
          <>
            <Head icon="tailscale" title={t("Connecting to Tailscale")}>{t("This takes about a minute.")}</Head>
            <ol className={LIST}>
              <Step state={data?.installed ? "done" : "busy"} title={data?.installed ? t("Tailscale installed") : t("Installing Tailscale")} hint={t("The official Linux client, kept up to date with the system")} />
              <Step state={data?.installed ? "busy" : "todo"} title={t("Joining your tailnet")} hint={t("With the auth key you pasted")} />
              <Step state="todo" title={t("Checking the address")} hint={t("homeio opens at its Tailscale name")} />
            </ol>
            <Foot>
              <span className={cn(HINT, "grow")}>{t("You can close this, it carries on.")}</span>
              <button type="button" className={SECONDARY_BUTTON} onClick={close}>{t("Close")}</button>
            </Foot>
          </>
        ) : null}

        {view === "on" && data ? (
          <>
            <Head icon="tailscale" title={t("Tailscale")} tag={<StateTag tone="ok">{t("Connected")}</StateTag>}>{t("From any device on your tailnet, homeio opens at this address.")}</Head>
            {name ? <AddressBar url={`http://${name}`} /> : null}
            <ul className={LIST}>
              <Fact icon="router" title={t("Tailscale address")} hint={data.tailscaleIps.join(" · ") || "—"} mono />
              <Fact icon="category-security" title={t("Only your devices")} hint={t("Nothing is open to the internet. Add a device by signing it in to Tailscale")}>
                <a className={SMALL_BUTTON} href="https://login.tailscale.com/admin/machines" target="_blank" rel="noreferrer">{t("Devices")}</a>
              </Fact>
            </ul>
            {disconnect.error ? <Notice tone="bad">{errorText(disconnect.error)}</Notice> : null}
            <Foot>
              <button type="button" className={DANGER_BUTTON} disabled={disconnect.isPending} onClick={() => disconnect.mutate()}>
                {disconnect.isPending ? t("Disconnecting…") : t("Disconnect")}
              </button>
              <span className="grow" />
              <button type="button" className={SECONDARY_BUTTON} onClick={close}>{t("Done")}</button>
            </Foot>
          </>
        ) : null}

        {view === "error" && data ? (
          <>
            <Head icon="tailscale" title={t("Tailscale")} tag={<StateTag tone="bad">{t("Cannot start")}</StateTag>}>{t("This server has no network tunnel device, so Tailscale cannot run here yet.")}</Head>
            <Alert tone="bad" title={t("homeio runs in a container without /dev/net/tun")}>
              {t("On Proxmox, open the container’s Resources, add a Device Passthrough for /dev/net/tun, then restart it.")}
            </Alert>
            <ol className={LIST}>
              <Step state={data.installed ? "done" : "todo"} title={data.installed ? t("Tailscale installed") : t("Tailscale not installed yet")} hint={data.installed ? t("Ready once the device is there") : t("homeio installs it when you connect")} />
              <Step state="bad" title={t("Tunnel device")} hint={t("Missing")} />
            </ol>
            <Foot>
              <a href="https://tailscale.com/kb/1130/lxc-unprivileged" target="_blank" rel="noreferrer" className="text-[14px] font-bold text-link hover:underline">{t("How to add it")}</a>
              <span className="grow" />
              <button type="button" className={SECONDARY_BUTTON} onClick={close}>{t("Close")}</button>
              <button type="button" className={PRIMARY_BUTTON} disabled={status.isFetching} onClick={refresh}>{t("Try again")}</button>
            </Foot>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

// --- Cloudflare Tunnel ---------------------------------------------------------

const TUNNEL_CONFIG = "/api/v1/settings/cloudflare-tunnel";
const TUNNEL = "/api/v1/system/cloudflare-tunnel";
const EXPOSURES = "/api/v1/settings/cloudflare-tunnel/exposures";
const DOMAINS = "/api/v1/network/domains";

/** A token field: once one is stored it shows as saved, with Replace to type a new one. */
function TokenField({ label, optional, stored, value, placeholder, onChange, children }: {
  label: string;
  optional?: boolean;
  stored: boolean;
  value: string | null;
  placeholder: string;
  onChange: (value: string | null) => void;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <label className="flex flex-col gap-2 text-[14px] font-extrabold">
      <span className="flex items-center gap-2">
        {label}
        {optional ? <span className={cn(TAG, "h-[22px] bg-surface-2 px-2.5 text-[12px] text-fg-2")}>{t("Optional")}</span> : null}
      </span>
      <span className={FIELD_BOX}>
        {value === null && stored ? (
          <>
            <span className="grow font-mono text-[14px] font-medium">••••••••••••••••</span>
            <button type="button" className="text-[13px] font-bold text-link hover:underline" onClick={() => onChange("")}>{t("Replace")}</button>
          </>
        ) : (
          <input className={FIELD_INPUT} value={value ?? ""} spellCheck={false} autoComplete="off" placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
        )}
      </span>
      <span className={HINT}>{children}</span>
    </label>
  );
}

/** One app in "Open from the internet": its address, editable in place, and a switch. */
function ExposureRow({ exposure, domain, busy, onSave }: {
  exposure: CloudflareTunnelAppExposure;
  domain: string;
  busy: boolean;
  onSave: (input: { appId: string; exposed: boolean; subdomain: string }) => void;
}) {
  const t = useT();
  const [editing, setEditing] = useState<string | null>(null);
  const host = `${exposure.subdomain}.${domain}`;
  const save = () => {
    const next = (editing ?? "").trim().toLowerCase();
    setEditing(null);
    if (next && next !== exposure.subdomain) onSave({ appId: exposure.appId, exposed: true, subdomain: next });
  };
  return (
    <li className={ITEM}>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-[11px] bg-white shadow-[0_1px_4px_rgba(0,0,0,0.14)]">
        {/* eslint-disable-next-line @next/next/no-img-element -- store icons come from many hosts */}
        {exposure.iconUrl ? <img src={exposure.iconUrl} alt="" width={26} height={26} /> : null}
      </span>
      <span className="flex min-w-0 grow flex-col">
        <span className="text-[15px] font-extrabold">{exposure.name}</span>
        {!exposure.exposed ? (
          <span className={HINT}>{t("Only on this network")}</span>
        ) : editing !== null ? (
          <span className="mt-1 flex h-[34px] w-fit max-w-full items-center rounded-[14px] border-2 border-accent-fill px-2.5 font-mono text-[13px]">
            <input
              autoFocus
              aria-label={t("Address for {name}", { name: exposure.name })}
              className="w-0 min-w-[3ch] bg-transparent outline-none"
              style={{ width: `${Math.max(3, editing.length + 1)}ch` }}
              value={editing}
              onChange={(event) => setEditing(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
              onKeyDown={(event) => (event.key === "Enter" ? save() : event.key === "Escape" ? setEditing(null) : undefined)}
            />
            <span className="truncate text-fg-2">.{domain}</span>
          </span>
        ) : (
          <button type="button" className="w-fit truncate text-left font-mono text-[13px] font-medium text-fg-2 hover:text-link" title={t("Change the address")} onClick={() => setEditing(exposure.subdomain)}>
            {host}
          </button>
        )}
      </span>
      {exposure.exposed && editing !== null ? (
        <button type="button" className={cn(PRIMARY_BUTTON, "h-8 px-3.5 text-[13px]")} onClick={save}>{t("Save")}</button>
      ) : exposure.exposed ? (
        <CopyOpen name={exposure.name} url={exposure.publicUrl ?? `https://${host}`} />
      ) : null}
      <Switch
        aria-label={t("Open {name} from the internet", { name: exposure.name })}
        checked={exposure.exposed}
        disabled={busy}
        onCheckedChange={(next) => onSave({ appId: exposure.appId, exposed: next, subdomain: exposure.subdomain })}
      />
    </li>
  );
}

/** Boards CNet_cfSetup / cfOn / cfError. */
export function TunnelDialog({ onOpenChange, onOpenRemoteAccess }: { onOpenChange: (open: boolean) => void; onOpenRemoteAccess: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const config = useQuery({ queryKey: queryKeys.cloudflareTunnelConfig, queryFn: () => apiJson<CloudflareTunnelConfigPublic>(TUNNEL_CONFIG) });
  const enabled = Boolean(config.data?.enabled);
  const status = useQuery({
    queryKey: queryKeys.cloudflareTunnelStatus,
    queryFn: () => apiJson<CloudflareTunnelStatus>(TUNNEL),
    enabled,
    refetchInterval: enabled ? 5000 : false,
  });
  const running = enabled && Boolean(status.data?.running);
  const exposures = useQuery({ queryKey: queryKeys.cloudflareTunnelExposures, queryFn: () => apiJson<CloudflareTunnelAppExposure[]>(EXPOSURES), enabled: running });
  const domains = useDomains();

  const [editingTokens, setEditingTokens] = useState(false);
  const [domain, setDomain] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [apiToken, setApiToken] = useState<string | null>(null);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.cloudflareTunnelConfig });
    void queryClient.invalidateQueries({ queryKey: queryKeys.cloudflareTunnelStatus });
    void queryClient.invalidateQueries({ queryKey: queryKeys.cloudflareTunnelExposures });
  };
  const savedDomain = config.data?.domain ?? "";
  const typedDomain = (domain ?? savedDomain).trim().toLowerCase();
  const connect = useMutation({
    mutationFn: async () => {
      await apiJson(TUNNEL_CONFIG, {
        method: "PUT",
        body: { enabled: true, domain: typedDomain, ...(token ? { token: token.trim() } : {}), ...(apiToken ? { apiToken: apiToken.trim() } : {}) },
      });
      await apiJson(TUNNEL, { method: "POST", body: {} });
    },
    onSuccess: () => (setEditingTokens(false), setToken(null), setApiToken(null), setDomain(null)),
    onSettled: refresh,
  });
  const stop = useMutation({
    mutationFn: async () => {
      await apiJson(TUNNEL, { method: "DELETE" });
      await apiJson(TUNNEL_CONFIG, { method: "PUT", body: { enabled: false, domain: savedDomain } });
    },
    onSettled: refresh,
  });
  const expose = useMutation({
    mutationFn: (input: { appId: string; exposed: boolean; subdomain: string }) => apiJson(EXPOSURES, { method: "PUT", body: input }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.cloudflareTunnelExposures });
      // An app's Open link follows its public address.
      void queryClient.invalidateQueries({ queryKey: queryKeys.installedApps });
      void queryClient.invalidateQueries({ queryKey: queryKeys.storeCatalog });
    },
  });
  // homeio itself on the internet is a domain with the "internet" target.
  const homeioPublic: HomeioDomain | undefined = domains.data?.domains.find((entry) => entry.target === "internet");
  const homeioHost = homeioPublic?.domain ?? `homeio.${savedDomain}`;
  const publish = useMutation({
    mutationFn: (on: boolean) =>
      on
        ? apiJson<DomainsState>(DOMAINS, { method: "POST", body: { domain: homeioHost, target: "internet" } })
        : apiJson<DomainsState>(`${DOMAINS}?domain=${encodeURIComponent(homeioHost)}`, { method: "DELETE" }),
    onSuccess: (data) => queryClient.setQueryData(DOMAINS_KEY, data),
  });

  const others = running ? (status.data?.otherConnectors ?? []).filter((connector) => connector.running && connector.sameTunnel) : [];
  const view = !config.data ? null : editingTokens || !running ? "setup" : others.length ? "error" : "on";
  const close = () => onOpenChange(false);
  const canConnect = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(typedDomain) && (Boolean(token?.trim()) || Boolean(config.data?.hasToken));
  const apps = (exposures.data ?? []).filter((entry) => entry.port !== null);

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-[660px]">
        {view === "setup" && config.data ? (
          <>
            <Head icon="public-access" title={t("Cloudflare Tunnel")}>{t("Open the apps you choose at public addresses on your own domain. Your domain must use Cloudflare.")}</Head>
            {enabled && !running && status.data?.error ? <Notice tone="bad">{status.data.error}</Notice> : null}
            <label className="flex flex-col gap-2 text-[14px] font-extrabold">
              {t("Your domain")}
              <span className={FIELD_BOX}>
                <input className={FIELD_INPUT} value={domain ?? savedDomain} autoFocus={!savedDomain} spellCheck={false} placeholder="example.com" onChange={(event) => setDomain(event.target.value)} />
              </span>
            </label>
            <TokenField label={t("Tunnel token")} stored={config.data.hasToken} value={token} placeholder={t("Paste the install command or the token")} onChange={setToken}>
              {t("Cloudflare Zero Trust · Networks · Tunnels · Create a tunnel. Paste the command it shows, homeio keeps only the token.")}{" "}
              <a href="https://one.dash.cloudflare.com/" target="_blank" rel="noreferrer" className="font-bold text-link hover:underline">{t("Open Cloudflare")}</a>
            </TokenField>
            <TokenField label={t("API token")} optional stored={config.data.hasApiToken} value={apiToken} placeholder={t("With DNS edit and tunnel edit permissions")} onChange={setApiToken}>
              {t("With it, homeio creates and removes each public address for you. Without it, you add them in Cloudflare.")}
            </TokenField>
            <span className={HINT}>
              {withNodes(t("No domain? {remoteAccess} gives you a name.homeio.me address, nothing to set up."), {
                remoteAccess: <button type="button" className="font-bold text-link hover:underline" onClick={onOpenRemoteAccess}>{t("Remote access")}</button>,
              })}
            </span>
            {connect.error ? <Notice tone="bad">{errorText(connect.error)}</Notice> : null}
            <Foot>
              <span className="grow" />
              <button type="button" className={SECONDARY_BUTTON} onClick={() => (editingTokens ? setEditingTokens(false) : close())}>{t("Cancel")}</button>
              <button type="button" className={PRIMARY_BUTTON} disabled={!canConnect || connect.isPending} onClick={() => connect.mutate()}>
                {connect.isPending ? t("Connecting…") : t("Connect")}
              </button>
            </Foot>
          </>
        ) : null}

        {view === "on" ? (
          <>
            <Head icon="public-access" title={t("Cloudflare Tunnel")} tag={<StateTag tone="ok">{t("Running")}</StateTag>}>{t("Choose what opens from the internet on {savedDomain}.", { savedDomain })}</Head>
            <div className="flex flex-col gap-2">
              <span className="text-[14px] font-extrabold">{t("Open from the internet")}</span>
              <ul className={LIST}>
                <li className={ITEM}>
                  <HomeioIcon name="homeio-box" size={36} />
                  <span className="flex min-w-0 grow flex-col">
                    <span className="text-[15px] font-extrabold">homeio</span>
                    <span className={cn(HINT, "truncate", homeioPublic && "font-mono font-medium")}>
                      {homeioPublic?.status === "working" ? `${homeioPublic.step}…` : homeioPublic?.status === "failed" ? homeioPublic.error ?? t("Failed") : homeioPublic ? homeioHost : domains.data?.internetAvailable ?? t("Only on this network")}
                    </span>
                  </span>
                  {homeioPublic?.status === "ok" ? <CopyOpen name="homeio" url={`https://${homeioHost}`} /> : null}
                  <Switch
                    aria-label={t("Open homeio from the internet")}
                    checked={Boolean(homeioPublic)}
                    disabled={publish.isPending || homeioPublic?.status === "working" || (!homeioPublic && Boolean(domains.data?.internetAvailable))}
                    onCheckedChange={(next) => publish.mutate(next)}
                  />
                </li>
                {apps.map((exposure) => (
                  <ExposureRow key={exposure.appId} exposure={exposure} domain={savedDomain} busy={expose.isPending} onSave={(input) => expose.mutate(input)} />
                ))}
              </ul>
              <span className={HINT}>
                {config.data?.hasApiToken ? t("homeio creates each address in Cloudflare for you.") : t("Add each address as a public hostname in Cloudflare, or add an API token under Tokens.")} {t("Anyone on the internet can reach these pages: keep each app’s sign-in on.")}
              </span>
            </div>
            {expose.error || publish.error || stop.error ? <Notice tone="bad">{errorText(expose.error ?? publish.error ?? stop.error)}</Notice> : null}
            <Foot>
              <button type="button" className={DANGER_BUTTON} disabled={stop.isPending} onClick={() => stop.mutate()}>{stop.isPending ? t("Stopping…") : t("Stop tunnel")}</button>
              <span className="grow" />
              <button type="button" className={SECONDARY_BUTTON} onClick={() => setEditingTokens(true)}>{t("Tokens")}</button>
              <button type="button" className={SECONDARY_BUTTON} onClick={close}>{t("Done")}</button>
            </Foot>
          </>
        ) : null}

        {view === "error" && status.data ? (
          <>
            <Head icon="public-access" title={t("Cloudflare Tunnel")} tag={<StateTag tone="warn">{t("Running · check")}</StateTag>}>{t("Some visits to your public addresses may fail.")}</Head>
            <Alert tone="warn" title={t("Another connector serves this tunnel")}>
              {t("{names} runs the same tunnel. Cloudflare splits visits between them, and the other one cannot reach homeio’s apps. Stop one of them.", { names: others.map((connector) => connector.name).join(", ") })}
            </Alert>
            <ol className={LIST}>
              <Step state="done" title={t("This server’s connector")} hint={t("{containerName} · running", { containerName: status.data.containerName })} />
              {others.map((connector) => (
                <Step key={connector.name} state="bad" title={t("Other connector")} hint={t("{name} · same tunnel", { name: connector.name })} />
              ))}
            </ol>
            {stop.error ? <Notice tone="bad">{errorText(stop.error)}</Notice> : null}
            <Foot>
              <button type="button" className={DANGER_BUTTON} disabled={stop.isPending} onClick={() => stop.mutate()}>{t("Stop this one")}</button>
              <span className="grow" />
              <button type="button" className={SECONDARY_BUTTON} onClick={close}>{t("Close")}</button>
            </Foot>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

// --- HTTPS on this network ------------------------------------------------------

const DOMAINS_KEY = ["network", "domains"] as const;

/** homeio's own names (at home or through the tunnel); polls while one is on its way. */
function useDomains() {
  return useQuery({
    queryKey: DOMAINS_KEY,
    queryFn: () => apiJson<DomainsState>(DOMAINS),
    refetchInterval: (query) => (query.state.data?.domains.some((d) => d.status === "working") ? 2000 : false),
  });
}

const LAN_STEPS: string[] = [msg("Looking for the domain on Cloudflare"), msg("Adding the DNS record"), msg("Getting the certificate from Let's Encrypt")];

/** Board CNet_https, opened from Advanced. */
export function LocalHttpsDialog({ address, onOpenChange }: { address: string | null; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const domains = useDomains();
  const config = useQuery({ queryKey: queryKeys.cloudflareTunnelConfig, queryFn: () => apiJson<CloudflareTunnelConfigPublic>(TUNNEL_CONFIG) });
  const zone = config.data?.domain ?? "";
  const [typed, setName] = useState<string | null>(null);
  // With the tunnel's domain known only the first label is asked; without it, the whole name.
  const name = typed ?? (zone ? "homeio" : "");
  const entry = domains.data?.domains.find((item) => item.target === "lan");
  const full = zone ? `${name}.${zone}` : name;
  const add = useMutation({
    mutationFn: () => apiJson<DomainsState>(DOMAINS, { method: "POST", body: { domain: full, target: "lan" } }),
    onSuccess: (data) => queryClient.setQueryData(DOMAINS_KEY, data),
  });
  const remove = useMutation({
    mutationFn: (domain: string) => apiJson<DomainsState>(`${DOMAINS}?domain=${encodeURIComponent(domain)}`, { method: "DELETE" }),
    onSuccess: (data) => queryClient.setQueryData(DOMAINS_KEY, data),
  });
  const close = () => onOpenChange(false);
  const blocked = domains.data?.lanAvailable ?? (domains.data && !domains.data.cloudflare ? t("Add a Cloudflare API token in Network › Cloudflare Tunnel first.") : null);
  const stepIndex = entry ? LAN_STEPS.indexOf(entry.step) : -1;
  const days = entry?.expiresAt ? Math.max(0, Math.round((Date.parse(entry.expiresAt) - Date.now()) / 86_400_000)) : null;

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-[620px]">
        <Head
          icon="secret-key"
          title={t("HTTPS on this network")}
          tag={entry?.status === "ok" ? <StateTag tone="ok">{days === null ? t("Valid") : t("Valid · {days} days", { days })}</StateTag> : entry?.status === "failed" ? <StateTag tone="bad">{t("Failed")}</StateTag> : undefined}
        >
          {t("Give homeio a name on your domain with a real certificate, at home only. Passkeys, the camera and installing as an app need it.")}
        </Head>
        {entry ? (
          <>
            {entry.status === "ok" ? <AddressBar url={`https://${entry.domain}`} /> : null}
            {entry.status === "failed" && entry.error ? <Alert tone="bad" title={t("It couldn’t be set up")}>{entry.error}</Alert> : null}
            <ol className={LIST}>
              {LAN_STEPS.map((step, index) => (
                <Step
                  key={step}
                  state={entry.status === "ok" || index < stepIndex ? "done" : index === stepIndex ? (entry.status === "failed" ? "bad" : "busy") : "todo"}
                  title={t(step)}
                  hint={index === 1 ? `${entry.domain} → ${address ?? t("this server")}` : index === 2 ? t("Checked through DNS, renewed every 60 days") : t("Your domain must use Cloudflare")}
                />
              ))}
            </ol>
            {remove.error ? <Notice tone="bad">{errorText(remove.error)}</Notice> : null}
            <Foot>
              <button type="button" className={DANGER_BUTTON} disabled={remove.isPending || entry.status === "working"} onClick={() => remove.mutate(entry.domain)}>{t("Remove")}</button>
              <span className="grow" />
              <button type="button" className={SECONDARY_BUTTON} onClick={close}>{t("Done")}</button>
            </Foot>
          </>
        ) : (
          <>
            {blocked ? <Notice>{blocked}</Notice> : null}
            <label className="flex flex-col gap-2 text-[14px] font-extrabold">
              {t("Name for homeio")}
              <span className={FIELD_BOX}>
                <input
                  className={cn("bg-transparent font-mono text-[15px] font-semibold outline-none placeholder:font-medium placeholder:text-fg-2", zone ? "w-0 min-w-[3ch]" : "min-w-0 grow")}
                  style={zone ? { width: `${Math.max(3, name.length + 1)}ch` } : undefined}
                  value={name}
                  autoFocus
                  spellCheck={false}
                  aria-label={t("Name for homeio")}
                  placeholder={zone ? undefined : "homeio.example.com"}
                  onChange={(event) => setName(event.target.value.toLowerCase().replace(zone ? /[^a-z0-9-]/g : /[^a-z0-9.-]/g, ""))}
                />
                {zone ? <span className="grow font-mono text-[14px] font-medium text-fg-2">.{zone}</span> : null}
              </span>
              <span className={HINT}>
                {address
                  ? t("Points to {address}, so it opens only at home or through Tailscale.", { address })
                  : t("Points to this server, so it opens only at home or through Tailscale.")}
              </span>
            </label>
            <ul className={LIST}>
              <Fact icon="router" title={t("homeio adds the DNS record")} hint={`${full || "homeio.example.com"} → ${address ?? t("this server")}`} mono />
              <Fact icon="category-security" title={t("Let's Encrypt issues the certificate")} hint={t("Checked through DNS, renewed every 60 days")} />
            </ul>
            {add.error ? <Notice tone="bad">{errorText(add.error)}</Notice> : null}
            <Foot>
              <span className="grow" />
              <button type="button" className={SECONDARY_BUTTON} onClick={close}>{t("Cancel")}</button>
              <button type="button" className={PRIMARY_BUTTON} disabled={Boolean(blocked) || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(full) || add.isPending} onClick={() => add.mutate()}>
                {add.isPending ? t("Setting up…") : t("Set up")}
              </button>
            </Foot>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
