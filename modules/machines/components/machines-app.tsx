"use client";

import { useT, t as translateNow, msg, uiLocale } from "@/lib/i18n";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import type { Machine, MachineNetwork, MachineOs, MachinesHost, UsbDevice } from "@/lib/shared/contracts/machines";
import { cn } from "@/lib/utils";
import { useChangeMachine, useCreateMachine, useDeleteMachine, useIsos, useMachineAction, useMachines, useUsbDevices } from "@/modules/machines/hooks/useMachines";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

// Boards CMac_list, CMac_new, CMac_haos, CMac_settings, CMac_nokvm: the
// Machines app. Cards for each machine, a New machine dialog (Home Assistant OS
// picks its own defaults, a network and USB sticks), and a settings dialog.

export const OS_LOOK: Record<MachineOs, { label: string; color: string; initial: string; screen: string }> = {
  ubuntu: { label: msg("Ubuntu"), color: "#E95420", initial: "U", screen: "#2C001E" },
  debian: { label: msg("Debian"), color: "#A80030", initial: "D", screen: "#2A0710" },
  windows: { label: msg("Windows 11"), color: "#0078D4", initial: "W", screen: "#0E0F13" },
  haos: { label: msg("Home Assistant"), color: "#18BCF2", initial: "H", screen: "#0B2A3A" },
  android: { label: msg("Android"), color: "#3DDC84", initial: "A", screen: "#0D2418" },
  other: { label: msg("Other"), color: "#6B7180", initial: "…", screen: "#0E0F13" },
};

type Defaults = { name: string; meta: string; cpus: number; memGb: number; diskGb: number; auto: boolean; foot: string; intro?: string };
const DEFAULTS: Record<MachineOs, Defaults> = {
  ubuntu: { name: "Ubuntu desktop", meta: "24.04", cpus: 4, memGb: 8, diskGb: 64, auto: false, foot: msg("Ubuntu 24.04 · about 6 GB download") },
  debian: { name: "Debian", meta: "13", cpus: 2, memGb: 2, diskGb: 32, auto: false, foot: msg("Debian 13 · about 800 MB download") },
  windows: { name: "Windows 11", meta: msg("Your ISO"), cpus: 4, memGb: 8, diskGb: 128, auto: false, foot: msg("Windows 11 · from your ISO file") },
  haos: { name: "Home Assistant", meta: msg("Latest"), cpus: 2, memGb: 4, diskGb: 32, auto: true, foot: msg("Home Assistant OS · about 450 MB download"), intro: msg("Homeio downloads Home Assistant OS and starts it. No installer: it opens in about two minutes.") },
  android: { name: "Android", meta: "x86", cpus: 2, memGb: 4, diskGb: 16, auto: false, foot: msg("Android-x86 9.0 · about 1 GB download") },
  other: { name: msg("My machine"), meta: msg("An ISO file"), cpus: 2, memGb: 4, diskGb: 32, auto: false, foot: msg("From your ISO file") },
};
const OS_ORDER: MachineOs[] = ["ubuntu", "debian", "windows", "haos", "android", "other"];

const PILL = "inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-full px-[18px] text-[15px] font-bold disabled:opacity-50";
const SMALL = "inline-flex h-[34px] items-center whitespace-nowrap rounded-full px-3.5 text-[13.5px] font-bold disabled:opacity-50";
const gb = (mb: number) => Math.round(mb / 1024);

function Logo({ os, size = 40, className }: { os: MachineOs; size?: number; className?: string }) {
  const look = OS_LOOK[os];
  return (
    <span className={cn("homeio-app-tile flex shrink-0 items-center justify-center font-black text-white", className)} style={{ width: size, height: size, borderRadius: size * 0.3, "--tile-r": `${size * 0.3}px`, background: look.color, fontSize: size * 0.38 } as CSSProperties}>
      {look.initial}
    </span>
  );
}

function Tag({ tone, children, dot }: { tone: "ok" | "off" | "warn" | "bad"; children: ReactNode; dot?: string }) {
  const cls = { ok: "bg-ok-soft text-ok-ink", off: "bg-surface-2 text-fg-2", warn: "bg-warn-soft text-warn-ink", bad: "bg-danger-soft text-danger-ink" }[tone];
  return (
    <span className={cn("inline-flex h-[26px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-[11px] text-[12.5px] font-extrabold", cls)}>
      {dot ? <span className="size-2 rounded-full" style={{ background: dot }} /> : null}
      {children}
    </span>
  );
}

function Bar({ pct, color }: { pct: number; color: string }) {
  return (
    <span className="block h-1.5 rounded-[3px] bg-line">
      <span className="block h-1.5 rounded-[3px]" style={{ width: `${Math.min(100, Math.max(0, pct))}%`, background: color }} />
    </span>
  );
}

function metaLine(m: Machine) {
  const parts = [m.address, m.cpus === 1 ? translateNow("1 processor") : translateNow("{count} processors", { count: m.cpus }), `${gb(m.memoryMb)} GB`];
  const sticks = m.usb.map((u) => u.meta.split(" · ")[0]).filter((k) => /stick|Bluetooth/.test(k));
  if (sticks.length) parts.push(...sticks);
  else parts.push(translateNow("{size} GB disk", { size: m.diskGb }));
  if (m.autostart) parts.push(translateNow("starts with the server"));
  return parts.filter(Boolean).join(" · ");
}

function Screen({ m }: { m: Machine }) {
  const t = useT();
  const [tick, setTick] = useState(0);
  const [ok, setOk] = useState(true);
  useEffect(() => {
    if (m.state !== "running") return;
    const timer = window.setInterval(() => setTick((t) => t + 1), 10_000);
    return () => window.clearInterval(timer);
  }, [m.state]);
  const look = OS_LOOK[m.os];
  return (
    <div className="relative h-[150px] overflow-hidden rounded-[14px]" style={{ background: look.screen }}>
      {m.state === "running" && ok ? (
        // eslint-disable-next-line @next/next/no-img-element -- a live screen grab, refreshed every 10 s.
        <img src={`/api/v1/machines/${m.id}/screen?t=${tick}`} alt="" onError={() => setOk(false)} className="size-full object-cover opacity-90" />
      ) : null}
      {m.state === "off" ? <span className="absolute inset-0 flex items-center justify-center text-[14px] font-bold text-[#A9AEB8]">{t("Switched off")}</span> : null}
      {m.state === "creating" && m.progress ? (
        <span className="absolute inset-x-4 bottom-4 flex flex-col gap-2 text-[13px] font-bold text-white/85">
          {m.progress.label}
          {m.progress.pct !== null ? `… ${m.progress.pct.toLocaleString(uiLocale())}%` : "…"}
          {m.progress.pct !== null ? <Bar pct={m.progress.pct} color="#1A66E0" /> : null}
        </span>
      ) : null}
      {m.error ? <span className="absolute inset-x-4 bottom-4 text-[13px] font-bold text-white/85">{m.error}</span> : null}
      <Logo os={m.os} size={34} className="absolute top-2.5 left-2.5" />
    </div>
  );
}

function openWeb(m: Machine) {
  if (m.os === "haos" && m.address) {
    window.open(`http://${m.address}:8123`, "_blank", "noopener");
    return true;
  }
  return false;
}

function MachineCard({ m, onConsole, onSettings, onDelete }: { m: Machine; onConsole: () => void; onSettings: () => void; onDelete: () => void }) {
  const t = useT();
  const action = useMachineAction();
  const run = (a: "start" | "shutdown" | "restart" | "force-off") => action.mutate({ id: m.id, action: a });
  const running = m.state === "running";
  const tag =
    m.state === "running" ? <Tag tone="ok" dot="#22C55E">{t("Running")}</Tag>
    : m.state === "creating" ? <Tag tone="warn">{m.progress?.label ?? t("Creating")}</Tag>
    : m.state === "failed" ? <Tag tone="bad">{t("Failed")}</Tag>
    : m.state === "paused" ? <Tag tone="warn">{t("Paused")}</Tag>
    : <Tag tone="off" dot="#6B7180">{t("Off")}</Tag>;
  return (
    <article className="flex flex-col gap-3 rounded-[22px] bg-surface p-4 shadow-[0_1px_3px_rgba(17,19,24,0.08)]">
      <Screen m={m} />
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[16px] font-extrabold">{m.name}</span>
        {tag}
      </div>
      <span className="text-[13px] font-semibold text-fg-2">{m.state === "failed" ? t("It could not be created.") : metaLine(m)}</span>
      <span className="grid grid-cols-[52px_1fr] items-center gap-x-2.5 gap-y-1.5 text-[12.5px] font-bold text-fg-2">
        {t("CPU")}
        <Bar pct={m.cpuPct} color="#1A66E0" />
        {t("Memory")}
        <Bar pct={m.memPct} color="#8B5CF6" />
      </span>
      <div className="flex gap-1.5">
        {m.state === "failed" ? (
          <button type="button" className={cn(SMALL, "bg-accent-fill text-white")} onClick={onDelete}>
            {t("Remove")}
          </button>
        ) : m.state === "creating" ? null : running ? (
          <>
            <button type="button" className={cn(SMALL, "bg-accent-fill font-extrabold text-white")} onClick={() => openWeb(m) || onConsole()}>
              {t("Open")}
            </button>
            {m.os === "haos" ? (
              <button type="button" className={cn(SMALL, "bg-surface-2")} onClick={onConsole}>
                {t("Console")}
              </button>
            ) : (
              <button type="button" className={cn(SMALL, "bg-surface-2")} disabled={action.isPending} onClick={() => run("shutdown")}>
                {t("Switch off")}
              </button>
            )}
          </>
        ) : (
          <>
            <button type="button" className={cn(SMALL, "bg-accent-fill font-extrabold text-white")} disabled={action.isPending} onClick={() => run("start")}>
              {t("Start")}
            </button>
            <button type="button" className={cn(SMALL, "bg-surface-2")} onClick={onSettings}>
              {t("Settings")}
            </button>
          </>
        )}
        <span className="flex-1" />
        {m.state !== "creating" && m.state !== "failed" ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={t("More for {name}", { name: m.name })} className={cn(SMALL, "w-[34px] justify-center bg-surface-2 px-0")}>
                ⋯
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onSettings}>{t("Settings")}</DropdownMenuItem>
              {running ? <DropdownMenuItem onSelect={onConsole}>{t("Console")}</DropdownMenuItem> : null}
              {running ? <DropdownMenuItem onSelect={() => run("shutdown")}>{t("Switch off")}</DropdownMenuItem> : null}
              {running ? <DropdownMenuItem onSelect={() => run("restart")}>{t("Restart")}</DropdownMenuItem> : null}
              {running ? <DropdownMenuItem onSelect={() => run("force-off")}>{t("Force off")}</DropdownMenuItem> : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-danger-ink" onSelect={onDelete}>
                {t("Delete…")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      {action.error ? <span role="alert" className="text-[12.5px] font-semibold text-danger-ink">{action.error.message}</span> : null}
    </article>
  );
}

function Check({ on }: { on: boolean }) {
  return (
    <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-md border-2 text-white", on ? "border-accent-fill bg-accent-fill" : "border-line-strong")}>
      {on ? (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 12l5 5 9-10" />
        </svg>
      ) : null}
    </span>
  );
}

function Amount({ label, value, of, children }: { label: string; value: string; of: string; children: ReactNode }) {
  return (
    <span className="flex flex-col gap-2 text-[14px] font-extrabold">
      {label}
      <span className="text-[20px] font-extrabold">
        {value} <span className="text-[13px] font-semibold text-fg-2">{of}</span>
      </span>
      {children}
    </span>
  );
}

function NetworkChoice({ value, onChange, lanBlocked }: { value: MachineNetwork; onChange: (n: MachineNetwork) => void; lanBlocked: string | null }) {
  const t = useT();
  const option = (id: MachineNetwork, name: string, sub: string, disabled = false) => (
    <button
      type="button"
      role="radio"
      aria-checked={value === id}
      disabled={disabled}
      onClick={() => onChange(id)}
      className={cn("flex items-start gap-2.5 rounded-[14px] border-2 px-3 py-[11px] text-left disabled:opacity-55", value === id ? "border-accent-fill bg-accent-soft" : "border-line")}
    >
      <span className={cn("mt-px size-[18px] shrink-0 rounded-full", value === id ? "border-[5px] border-accent-fill bg-white" : "border-2 border-line-strong")} />
      <span className="flex flex-col gap-0.5">
        <span className="text-[14px] font-extrabold">{name}</span>
        <span className="text-[12.5px] leading-[1.35] font-semibold text-fg-2">{sub}</span>
      </span>
    </button>
  );
  return (
    <div role="radiogroup" aria-label={t("Network")} className="flex flex-col gap-2 text-[14px] font-extrabold">
      {t("Network")}
      {option("lan", t("Its own address on your network"), lanBlocked ?? t("Seen like a real device by your router and phones. Needed by Home Assistant."), lanBlocked !== null)}
      {option("nat", t("Behind this server"), t("A private address. It reaches the internet, nothing reaches it."))}
    </div>
  );
}

function UsbPicker({ devices, picked, onToggle, extra }: { devices: UsbDevice[]; picked: string[]; onToggle: (id: string) => void; extra?: (d: UsbDevice) => ReactNode }) {
  const t = useT();
  return (
    <span className="flex flex-col rounded-[22px] border border-line bg-surface">
      {devices.length === 0 ? <span className="px-3 py-3 text-[13px] font-semibold text-fg-2">{t("Nothing plugged in. Plug a stick into the server: it shows here.")}</span> : null}
      {devices.map((d, i) => (
        <button key={d.id} type="button" role="checkbox" aria-checked={picked.includes(d.id)} disabled={!!d.busy && !picked.includes(d.id)} onClick={() => onToggle(d.id)} className={cn("flex items-center gap-2.5 px-3 py-2.5 text-left disabled:opacity-50", i > 0 && "border-t border-line")}>
          <Check on={picked.includes(d.id)} />
          <span className="flex min-w-0 flex-1 flex-col gap-px">
            <span className="truncate text-[13.5px] font-extrabold">{d.name}</span>
            <span className="text-[12.5px] leading-[1.35] font-semibold text-fg-2">{d.busy ?? d.meta}</span>
          </span>
          {extra?.(d)}
        </button>
      ))}
    </span>
  );
}

function AutostartRow({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  const t = useT();
  return (
    <label className="flex items-center gap-3">
      <span className="flex flex-1 flex-col">
        <span className="text-[15px] font-extrabold">{t("Start when the server starts")}</span>
        <span className="text-[13px] font-semibold text-fg-2">{t("Like an app, it comes back after a reboot.")}</span>
      </span>
      <Switch checked={value} onCheckedChange={onChange} aria-label={t("Start when the server starts")} />
    </label>
  );
}

function NewMachineDialog({ host, onClose, onOpenFiles }: { host: MachinesHost; onClose: () => void; onOpenFiles?: () => void }) {
  const t = useT();
  const [os, setOs] = useState<MachineOs>("ubuntu");
  const d = DEFAULTS[os];
  const maxMem = Math.max(1, gb(host.memoryMb) - 1);
  const [name, setName] = useState(() => translateNow(d.name));
  const [cpus, setCpus] = useState(Math.min(d.cpus, host.cpus));
  const [memGb, setMemGb] = useState(Math.min(d.memGb, maxMem));
  const [diskGb, setDiskGb] = useState(d.diskGb);
  const [auto, setAuto] = useState(d.auto);
  const [network, setNetwork] = useState<MachineNetwork>(host.lanBlocked ? "nat" : "lan");
  const [usb, setUsb] = useState<string[]>([]);
  const [iso, setIso] = useState("");
  const devices = useUsbDevices(true);
  const needsIso = os === "windows" || os === "other";
  const isos = useIsos(needsIso);
  const create = useCreateMachine();

  function pick(next: MachineOs) {
    const n = DEFAULTS[next];
    setOs(next);
    setName(translateNow(n.name));
    setCpus(Math.min(n.cpus, host.cpus));
    setMemGb(Math.min(n.memGb, maxMem));
    setDiskGb(n.diskGb);
    setAuto(n.auto);
    // Home Assistant finds Zigbee sticks: tick the ones plugged in.
    setUsb(next === "haos" ? (devices.data ?? []).filter((u) => !u.busy && /Zigbee|Z-Wave/.test(u.meta)).map((u) => u.id) : []);
  }

  async function submit() {
    await create.mutateAsync({ name, os, cpus, memoryMb: memGb * 1024, diskGb, autostart: auto, network, usb, iso: needsIso ? iso : undefined });
    onClose();
  }

  const armAndroid = os === "android" && host.arch === "aarch64";
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100vh-40px)] overflow-y-auto sm:max-w-[780px]">
        <DialogHeader>
          <DialogTitle className="text-[28px]">{t("New machine")}</DialogTitle>
          <DialogDescription className="text-[15px]">{d.intro ? t(d.intro) : t("Homeio downloads the system and starts the installer in a window.")}</DialogDescription>
        </DialogHeader>
        <div role="radiogroup" aria-label={t("System")} className="grid grid-cols-6 gap-2">
          {OS_ORDER.map((id) => (
            <button key={id} type="button" role="radio" aria-checked={os === id} onClick={() => pick(id)} className={cn("flex flex-col items-center gap-2 rounded-[18px] border-2 px-1.5 py-3.5 text-center text-[13.5px] font-extrabold", os === id ? "border-accent-fill bg-accent-soft" : "border-line")}>
              <Logo os={id} />
              {t(OS_LOOK[id].label)}
              <span className="text-[11.5px] font-semibold text-fg-2">{id === "android" && host.arch === "aarch64" ? t("Intel/AMD only") : t(DEFAULTS[id].meta)}</span>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-[1.1fr_1fr_1fr_1fr] items-end gap-4">
          <label className="flex flex-col gap-2 text-[14px] font-extrabold">
            {t("Name")}
            <input value={name} onChange={(e) => setName(e.target.value)} className="h-12 rounded-[14px] border border-line bg-surface px-4 text-[15px] font-semibold outline-none focus:border-accent-fill" />
          </label>
          <Amount label={t("Processors")} value={String(cpus)} of={t("of {total}", { total: host.cpus })}>
            <Slider aria-label={t("Processors")} min={1} max={host.cpus} step={1} value={[cpus]} onValueChange={([v]) => setCpus(v!)} />
          </Amount>
          <Amount label={t("Memory")} value={`${memGb} GB`} of={t("of {total}", { total: gb(host.memoryMb) })}>
            <Slider aria-label={t("Memory")} min={1} max={maxMem} step={1} value={[memGb]} onValueChange={([v]) => setMemGb(v!)} />
          </Amount>
          <Amount label={t("Disk")} value={`${diskGb} GB`} of={t("{size} free", { size: host.diskFreeGb >= 1024 ? `${(host.diskFreeGb / 1024).toFixed(1)} TB` : `${host.diskFreeGb} GB` })}>
            <Slider aria-label={t("Disk")} min={8} max={Math.max(16, Math.min(2048, host.diskFreeGb))} step={8} value={[diskGb]} onValueChange={([v]) => setDiskGb(v!)} />
          </Amount>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <NetworkChoice value={network} onChange={setNetwork} lanBlocked={host.lanBlocked} />
          <div className="flex flex-col gap-2 text-[14px] font-extrabold">
            {t("USB devices")}
            <span className="-mt-1 text-[12.5px] font-semibold text-fg-2">{t("Given to the machine only. Unplug and replug: it comes back.")}</span>
            <UsbPicker devices={devices.data ?? []} picked={usb} onToggle={(id) => setUsb((u) => (u.includes(id) ? u.filter((x) => x !== id) : [...u, id]))} />
          </div>
        </div>
        {os === "haos" ? (
          <div className="flex items-start gap-3 rounded-[16px] bg-accent-soft px-3.5 py-3">
            <Logo os="haos" size={28} />
            <span className="flex flex-col gap-0.5">
              <span className="text-[14px] font-extrabold">{t("Moving from another server, like Proxmox?")}</span>
              <span className="text-[12.5px] leading-[1.35] font-semibold text-fg-2">{t("In your current Home Assistant, make a full backup and download it. When this machine opens, pick “Restore from backup”: add-ons, history and devices come back.")}</span>
            </span>
          </div>
        ) : null}
        <AutostartRow value={auto} onChange={setAuto} />
        {create.error ? <p role="alert" className="m-0 text-[13px] font-semibold text-danger-ink">{create.error.message}</p> : null}
        <DialogFooter className="items-center">
          {needsIso && isos.data?.length === 0 && onOpenFiles ? (
            <button type="button" className="h-11 rounded-full bg-surface-2 px-4 text-[14px] font-bold" onClick={onOpenFiles}>
              {t("Open Files to upload an ISO")}
            </button>
          ) : null}
          {needsIso ? (
            <select aria-label={t("ISO file")} value={iso} onChange={(e) => setIso(e.target.value)} className="h-11 min-w-0 flex-1 rounded-full border border-line bg-surface px-4 text-[14px] font-semibold">
              <option value="">{isos.data?.length === 0 ? t("No ISO file in Files yet") : t("Choose the ISO file in Files")}</option>
              {(isos.data ?? []).map((f) => (
                <option key={f.path} value={f.path}>
                  {f.path} {t("· {sizeGb} GB", { sizeGb: f.sizeGb })}
                </option>
              ))}
            </select>
          ) : (
            <span className="flex-1 text-[13px] font-semibold text-fg-2">{t(d.foot)}</span>
          )}
          <button type="button" className={cn(PILL, "bg-surface-2")} onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className={cn(PILL, "bg-accent-fill font-extrabold text-white")} disabled={create.isPending || !name.trim() || (needsIso && !iso) || armAndroid} onClick={() => void submit()}>
            {t("Create and start")}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SettingsDialog({ m, host, onClose, onDelete }: { m: Machine; host: MachinesHost; onClose: () => void; onDelete: () => void }) {
  const t = useT();
  const [cpus, setCpus] = useState(m.cpus);
  const [memGb, setMemGb] = useState(gb(m.memoryMb));
  const [diskGb, setDiskGb] = useState(m.diskGb);
  const [auto, setAuto] = useState(m.autostart);
  const [network, setNetwork] = useState(m.network);
  const [changingNet, setChangingNet] = useState(false);
  const [usb, setUsb] = useState(m.usb.map((u) => u.id));
  const devices = useUsbDevices(true);
  const change = useChangeMachine();
  // Plugged-in devices, plus the ones given to it that are unplugged now.
  const all: UsbDevice[] = [...(devices.data ?? []), ...m.usb.filter((u) => !devices.data?.some((d) => d.id === u.id)).map((u) => ({ ...u, meta: translateNow("{device} · given, not plugged in", { device: u.meta.split(" · ")[0] }) }))];
  const plugged = new Set((devices.data ?? []).map((d) => d.id));
  const running = m.state === "running";

  async function save() {
    await change.mutateAsync({ id: m.id, cpus, memoryMb: memGb * 1024, diskGb, autostart: auto, network, usb });
    onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100vh-40px)] overflow-y-auto sm:max-w-[780px]">
        <DialogHeader className="flex-row items-center gap-3.5 space-y-0">
          <Logo os={m.os} size={48} />
          <span className="flex flex-1 flex-col gap-0.5">
            <DialogTitle className="text-[26px]">{m.name}</DialogTitle>
            <DialogDescription className="text-[14px] font-semibold">{running ? t("Running") : t("Switched off")} · {t(OS_LOOK[m.os].label)}</DialogDescription>
          </span>
          {running ? <Tag tone="ok" dot="#22C55E">{t("Running")}</Tag> : <Tag tone="off" dot="#6B7180">{t("Off")}</Tag>}
        </DialogHeader>
        <div className="grid grid-cols-3 gap-4">
          <Amount label={t("Processors")} value={String(cpus)} of={t("of {total}", { total: host.cpus })}>
            <Slider aria-label={t("Processors")} min={1} max={host.cpus} step={1} value={[cpus]} onValueChange={([v]) => setCpus(v!)} />
          </Amount>
          <Amount label={t("Memory")} value={`${memGb} GB`} of={t("of {total}", { total: gb(host.memoryMb) })}>
            <Slider aria-label={t("Memory")} min={1} max={Math.max(1, gb(host.memoryMb) - 1)} step={1} value={[memGb]} onValueChange={([v]) => setMemGb(v!)} />
          </Amount>
          <Amount label={t("Disk")} value={`${diskGb} GB`} of={t("can only grow")}>
            <Slider aria-label={t("Disk")} min={m.diskGb} max={Math.max(m.diskGb + 8, Math.min(2048, m.diskGb + host.diskFreeGb))} step={8} value={[diskGb]} onValueChange={([v]) => setDiskGb(Math.max(m.diskGb, v!))} />
          </Amount>
        </div>
        <span className="-mt-2 text-[12.5px] font-semibold text-fg-2">{t("Processor and memory changes apply at the next restart of the machine.")}</span>
        <div className="grid grid-cols-2 gap-4">
          {changingNet ? (
            <NetworkChoice value={network} onChange={setNetwork} lanBlocked={host.lanBlocked} />
          ) : (
            <div className="flex flex-col gap-2 text-[14px] font-extrabold">
              {t("Network")}
              <span className="flex flex-col gap-2 rounded-[22px] border border-line bg-surface p-3.5">
                <span className="text-[14px] font-extrabold">{network === "lan" ? t("Its own address on your network") : t("Behind this server")}</span>
                <span className="grid grid-cols-[92px_1fr] gap-x-2 gap-y-1 text-[13px] font-semibold">
                  <span className="text-fg-2">{t("Address")}</span>
                  <span className="font-extrabold">{m.address ?? (running ? t("Waiting for it…") : t("When it runs"))}</span>
                  {m.os === "haos" && m.address ? (
                    <>
                      <span className="text-fg-2">{t("Open")}</span>
                      <a href={`http://${m.address}:8123`} target="_blank" rel="noopener noreferrer" className="font-extrabold text-link">
                        {m.address}:8123
                      </a>
                    </>
                  ) : null}
                  {m.mac ? (
                    <>
                      <span className="text-fg-2">{t("Hardware ID")}</span>
                      <span className="font-mono text-[12.5px]">{m.mac}</span>
                    </>
                  ) : null}
                </span>
                {network === "lan" ? <span className="text-[12.5px] leading-[1.35] font-semibold text-fg-2">{t("Your router gives the address. To keep it, reserve it there for this hardware ID.")}</span> : null}
                <button type="button" className={cn(SMALL, "self-start bg-surface-2")} onClick={() => setChangingNet(true)}>
                  {t("Change")}
                </button>
              </span>
            </div>
          )}
          <div className="flex flex-col gap-2 text-[14px] font-extrabold">
            {t("USB devices")}
            <UsbPicker
              devices={all}
              picked={usb}
              onToggle={(id) => setUsb((u) => (u.includes(id) ? u.filter((x) => x !== id) : [...u, id]))}
              extra={(d) =>
                usb.includes(d.id) ? plugged.has(d.id) ? <Tag tone="ok">{t("In use")}</Tag> : <Tag tone="warn">{t("Unplugged")}</Tag> : <Tag tone="off">{t("Free")}</Tag>
              }
            />
            <span className="text-[12.5px] font-semibold text-fg-2">{t("Changes apply at once, no restart.")}</span>
          </div>
        </div>
        <AutostartRow value={auto} onChange={setAuto} />
        {change.error ? <p role="alert" className="m-0 text-[13px] font-semibold text-danger-ink">{change.error.message}</p> : null}
        <DialogFooter className="items-center">
          <button type="button" className={cn(PILL, "bg-surface-2 text-danger-ink")} onClick={onDelete}>
            {t("Delete machine…")}
          </button>
          <span className="flex-1" />
          <button type="button" className={cn(PILL, "bg-surface-2")} onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className={cn(PILL, "bg-accent-fill font-extrabold text-white")} disabled={change.isPending} onClick={() => void save()}>
            {t("Save")}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({ m, onClose }: { m: Machine; onClose: () => void }) {
  const t = useT();
  const remove = useDeleteMachine();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>{t("Delete {name}?", { name: m.name })}</DialogTitle>
          <DialogDescription>{m.state === "failed" ? t("It was never created; this only removes it from the list.") : t("It is switched off and its disk is deleted, with everything on it. This cannot be undone.")}</DialogDescription>
        </DialogHeader>
        {remove.error ? <p role="alert" className="m-0 text-[13px] font-semibold text-danger-ink">{remove.error.message}</p> : null}
        <DialogFooter>
          <button type="button" className={cn(PILL, "bg-surface-2")} onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className={cn(PILL, "bg-danger-fill font-extrabold text-white")} disabled={remove.isPending} onClick={() => remove.mutate(m.id, { onSuccess: onClose })}>
            {t("Delete")}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const REASONS: Record<NonNullable<MachinesHost["reason"]>, string> = {
  nokvm: msg("It has no hardware virtualization (/dev/kvm). On a computer, turn on VT-x or AMD-V in the BIOS. In a Proxmox container, give it /dev/kvm, or run Homeio in a VM with “host” CPU. Machines would run 20 times slower without it."),
  docker: msg("Homeio runs in Docker here. Machines need Homeio installed on the server itself, with hardware virtualization."),
  tools: msg("The virtual machine tools (libvirt and QEMU) are missing. Update Homeio to install them."),
};

export function MachinesApp({ onOpenConsole, onOpenFiles }: { onOpenConsole: (m: Machine) => void; onOpenFiles?: () => void }) {
  const t = useT();
  const { data, error } = useMachines();
  const [creating, setCreating] = useState(false);
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Machine | null>(null);
  const host = data?.host;
  const machines = data?.machines ?? [];
  const settings = machines.find((m) => m.id === settingsId) ?? null;
  const fmtDisk = (n: number) => (n >= 1024 ? `${(n / 1024).toFixed(1)} TB` : `${n} GB`);

  return (
    <div className="flex h-full min-h-0 flex-col px-3.5 pb-3.5 font-sans text-fg">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto rounded-[24px] bg-bg px-[22px] py-5">
        <div className="flex items-end gap-2.5">
          <div className="flex flex-1 flex-col gap-0.5">
            <span className="text-[13px] font-semibold text-fg-2">{t("Full computers that run on this server")}</span>
            <h1 className="m-0 text-[32px] font-extrabold tracking-[-0.02em]">{t("Machines")}</h1>
          </div>
          <button type="button" className={cn(PILL, "bg-accent-fill font-extrabold text-white")} disabled={!host?.available} onClick={() => setCreating(true)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            {t("New machine")}
          </button>
        </div>
        {error ? <p role="alert" className="m-0 text-[14px] font-semibold text-danger-ink">{error.message}</p> : null}
        {host && !host.available && host.reason ? (
          <div role="alert" className="flex gap-3.5 rounded-[20px] bg-warn-soft px-[18px] py-4 text-warn-ink">
            <span className="text-[20px] font-black">!</span>
            <span className="flex flex-col gap-1">
              <span className="text-[15px] font-extrabold">{t("This server cannot run machines yet")}</span>
              <span className="text-[13.5px] leading-[1.45] font-semibold">{t(REASONS[host.reason])}</span>
            </span>
          </div>
        ) : null}
        {host?.available && machines.length === 0 ? (
          <p className="m-0 text-[14px] font-semibold text-fg-2">{t("No machine yet. New machine sets one up, like Home Assistant OS, in a few minutes.")}</p>
        ) : null}
        <div className="grid grid-cols-1 gap-3 @container sm:grid-cols-2 lg:grid-cols-3">
          {machines.map((m) => (
            <MachineCard key={m.id} m={m} onConsole={() => onOpenConsole(m)} onSettings={() => setSettingsId(m.id)} onDelete={() => setDeleting(m)} />
          ))}
        </div>
        {host?.available ? (
          <div className="mt-auto flex items-center gap-[18px] rounded-[22px] bg-surface px-[18px] py-4 shadow-[0_1px_3px_rgba(17,19,24,0.08)]">
            <span className="text-[15px] font-extrabold">{t("This server")}</span>
            <span className="flex flex-1 flex-col gap-1.5">
              <span className="text-[13px] font-semibold text-fg-2">{t("Memory · {given} of {total} GB given to machines", { given: gb(host.givenMemoryMb), total: gb(host.memoryMb) })}</span>
              <Bar pct={(host.givenMemoryMb / host.memoryMb) * 100} color="#8B5CF6" />
            </span>
            <span className="flex flex-1 flex-col gap-1.5">
              <span className="text-[13px] font-semibold text-fg-2">{t("Disk · {used} of {total} used by machines", { used: fmtDisk(host.machinesDiskGb), total: fmtDisk(host.machinesDiskGb + host.diskFreeGb) })}</span>
              <Bar pct={(host.machinesDiskGb / Math.max(1, host.machinesDiskGb + host.diskFreeGb)) * 100} color="#EA7A0B" />
            </span>
            <Tag tone="ok">{t("Hardware acceleration on")}</Tag>
          </div>
        ) : null}
      </div>
      {creating && host ? <NewMachineDialog host={host} onClose={() => setCreating(false)} onOpenFiles={onOpenFiles} /> : null}
      {settings && host ? <SettingsDialog m={settings} host={host} onClose={() => setSettingsId(null)} onDelete={() => (setSettingsId(null), setDeleting(settings))} /> : null}
      {deleting ? <DeleteDialog m={deleting} onClose={() => setDeleting(null)} /> : null}
    </div>
  );
}
