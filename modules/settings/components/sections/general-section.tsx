"use client";

import { useT } from "@/lib/i18n";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { WeatherLocation } from "@/lib/desktop/appearance";
import { formatShortTime } from "@/lib/desktop/clock-format";
import { DESKTOP_LANGUAGE_OPTIONS, isDesktopLanguageCode } from "@/lib/desktop/preferences";
import { describeWeatherLocation, WeatherLocationDialog } from "@/modules/settings/components/sections/weather-location-dialog";
import { useDiskMonitor } from "@/modules/system/hooks/useDiskMonitor";
import { useServerInfo } from "@/modules/system/hooks/useServerInfo";
import { useSystemMetrics } from "@/modules/system/hooks/useSystemMetrics";
import {
  Card,
  CardGrid,
  Field,
  FIELD,
  Hero,
  Notice,
  PRIMARY_BUTTON,
  Row,
  RowButton,
  RowSwitch,
  RowValue,
  SECONDARY_BUTTON,
  errorText,
} from "@/modules/settings/components/settings-parts";
import {
  formatSize,
  formatUptimeShort,
  isValidHostname,
  normalizeHostnameDraft,
  type DesktopPreferencesApi,
  type SettingsBackend,
} from "@/modules/settings/components/settings-model";
import { useState } from "react";

function percent(value: number | undefined | null) {
  return value === undefined || value === null || !Number.isFinite(value) ? "—" : `${Math.round(value)}%`;
}

/** "Intel N100": the brand without the marketing words systeminformation keeps. */
function processorName(brand: string | null | undefined, manufacturer: string | null | undefined) {
  const name = [manufacturer, brand].filter(Boolean).join(" ").replace(/\((R|TM)\)/gi, "").replace(/\s+CPU.*$/i, "");
  return name.replace(/\s+/g, " ").trim() || null;
}

function HostnameDialog({
  current,
  open,
  onOpenChange,
  backend,
}: {
  current: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  backend: SettingsBackend;
}) {
  const t = useT();
  const [draft, setDraft] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const name = normalizeHostnameDraft(draft);
  const valid = isValidHostname(name);

  async function save() {
    if (!valid) return;
    setSaving(true);
    setError(null);
    try {
      await backend.actions.saveGeneralPreferences({ hostname: name, timezone: backend.generalPreferences.timezone });
      onOpenChange(false);
    } catch (reason) {
      setError(errorText(reason, t("The name couldn’t be changed.")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Rename this server")}</DialogTitle>
          <DialogDescription>{t("Other devices find it by this name, and as {name}.local on the home network.", { name: name || t("name") })}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3.5"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <Field label={t("Name")} hint={valid ? t("Letters, digits, dots and dashes.") : t("Use lowercase letters, digits, dots and dashes, starting with a letter or digit.")}>
            <input autoFocus className={FIELD} value={draft} onChange={(event) => setDraft(event.target.value)} aria-invalid={!valid} />
          </Field>
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <DialogFooter>
            <button type="button" className={SECONDARY_BUTTON} onClick={() => onOpenChange(false)}>
              {t("Cancel")}
            </button>
            <button type="submit" className={PRIMARY_BUTTON} disabled={!valid || saving || name === current}>
              {saving ? t("Renaming…") : t("Rename")}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TimezoneDialog({
  open,
  onOpenChange,
  backend,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  backend: SettingsBackend;
}) {
  const t = useT();
  const prefs = backend.generalPreferences;
  const [draft, setDraft] = useState(prefs.timezone);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const browserZone = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : null;
  // Every zone the browser knows; the server accepts any IANA zone.
  const known = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  const options = [...new Set([prefs.timezone, ...(browserZone ? [browserZone] : []), ...prefs.timezoneOptions, ...known])];

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await backend.actions.saveGeneralPreferences({ hostname: prefs.hostname, timezone: draft });
      onOpenChange(false);
    } catch (reason) {
      setError(errorText(reason, t("The time zone couldn’t be changed.")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Time zone")}</DialogTitle>
          <DialogDescription>{t("Backups, tasks and scheduled reboots run on this clock.")}</DialogDescription>
        </DialogHeader>
        <Field label={t("Time zone")}>
          <select className={FIELD} value={draft} onChange={(event) => setDraft(event.target.value)}>
            {options.map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </select>
        </Field>
        {browserZone && browserZone !== draft ? (
          <button type="button" className="self-start text-sm font-bold text-link hover:underline" onClick={() => setDraft(browserZone)}>
            {t("Use this browser’s zone, {zone}", { zone: browserZone })}
          </button>
        ) : null}
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <DialogFooter>
          <button type="button" className={SECONDARY_BUTTON} onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </button>
          <button type="button" className={PRIMARY_BUTTON} disabled={saving || draft === prefs.timezone} onClick={() => void save()}>
            {saving ? t("Saving…") : t("Save")}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The UI language, kept per browser with the other desktop preferences. */
function LanguageRow({ preferences }: { preferences: DesktopPreferencesApi }) {
  const t = useT();
  return (
    <Row icon="language" label={t("Language")} hint={t("For texts and dates in this browser")}>
      <select
        aria-label={t("Language")}
        value={preferences.preferences.language}
        onChange={(event) => {
          const code = event.target.value;
          if (isDesktopLanguageCode(code)) preferences.setLanguage(code);
        }}
        className="max-w-[55%] cursor-pointer truncate rounded-[10px] bg-transparent py-1 pr-1 text-right text-sm font-bold outline-none hover:text-link focus-visible:ring-[3px] focus-visible:ring-ring/30"
      >
        {DESKTOP_LANGUAGE_OPTIONS.map((option) => (
          <option key={option.code} value={option.code}>
            {option.label}
          </option>
        ))}
      </select>
    </Row>
  );
}

export function GeneralSection({
  backend,
  preferences,
  weatherLocation,
  onWeatherLocationChange,
}: {
  backend: SettingsBackend;
  preferences: DesktopPreferencesApi;
  weatherLocation: WeatherLocation | null;
  onWeatherLocationChange: (value: WeatherLocation | null) => void;
}) {
  const t = useT();
  const { data: metrics } = useSystemMetrics();
  const { data: info } = useServerInfo();
  const disks = useDiskMonitor(true);
  const [dialog, setDialog] = useState<"name" | "timezone" | "weather" | null>(null);

  const hostname = backend.generalPreferences.hostname || backend.general.hostname;
  // macOS hostnames already end in .local; the mDNS name doesn't repeat it.
  const mdnsName = hostname.endsWith(".local") ? hostname : `${hostname}.local`;
  const updates = backend.updates;
  const version = updates.currentVersion || backend.general.appVersion;
  const upToDate = !updates.updateAvailable;
  const cpu = processorName(info?.cpu.brand, info?.cpu.manufacturer);
  const memoryTotal = info?.memory.totalBytes ?? metrics?.memory.totalBytes ?? null;
  const diskCount = (disks.data?.disks ?? []).filter((disk) => !disk.isRemovable && disk.transport !== "usb").length;
  const uptime = formatUptimeShort(metrics?.uptimeSeconds);
  const temperature = metrics?.temperature.mainCelsius;
  const storage = metrics?.storage;
  const distro = [info?.os.distro, info?.os.release].filter(Boolean).join(" ");
  const kernel = info?.os.kernel?.split("-")[0] ?? null;

  const sub = [
    cpu,
    memoryTotal ? t("{size} memory", { size: formatSize(memoryTotal) }) : null,
    diskCount ? (diskCount === 1 ? t("1 disk") : t("{count} disks", { count: diskCount })) : null,
    mdnsName,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      {backend.general.warning ? <Notice>{backend.general.warning}</Notice> : null}
      <Hero
        label={t("General")}
        icon="homeio-box"
        iconSize={104}
        title={hostname}
        onRename={() => setDialog("name")}
        sub={sub}
        chips={[
          upToDate
            ? { text: t("Homeio {version} · up to date", { version }), tone: "ok" }
            : { text: t("Homeio {latestVersion} is ready", { latestVersion: updates.latestVersion }), tone: "warn" },
          ...(uptime ? [{ text: t("Online for {uptime}", { uptime }), tone: "info" as const }] : []),
        ]}
        stats={[
          { label: t("CPU"), value: percent(metrics?.cpu.normalizedPercent) },
          { label: t("Memory"), value: percent(metrics?.memory.usedPercent) },
          { label: t("Storage"), value: storage ? t("{size} free", { size: formatSize(storage.availableBytes) }) : "—" },
          { label: t("Temperature"), value: temperature !== null && temperature !== undefined ? `${Math.round(temperature)} °C` : "—" },
        ]}
      />
      <CardGrid>
        <Card title={t("This server")}>
          <Row icon="network" label={t("Name on the network")} hint={mdnsName === hostname ? hostname : t("{hostname} · also {mdnsName}", { hostname, mdnsName })}>
            <RowButton onClick={() => setDialog("name")}>{t("Rename")}</RowButton>
          </Row>
          <Row icon="clock" label={t("Time zone")} hint={t("Backups and tasks follow this clock")}>
            <button type="button" onClick={() => setDialog("timezone")} className="max-w-[55%] truncate text-right text-sm font-bold hover:text-link">
              {backend.generalPreferences.timezone}
            </button>
          </Row>
          <LanguageRow preferences={preferences} />
        </Card>
        <Card title={t("Hardware")}>
          <Row
            icon="metric-cpu"
            label={t("Processor")}
            hint={[info?.cpu.physicalCores ?? info?.cpu.cores ? `${info?.cpu.physicalCores ?? info?.cpu.cores} cores` : null, temperature != null ? `${Math.round(temperature)} °C` : null]
              .filter(Boolean)
              .join(" · ") || undefined}
          >
            <RowValue>{cpu ?? "—"}</RowValue>
          </Row>
          <Row icon="metric-memory" label={t("Memory")} hint={metrics ? t("{size} in use", { size: formatSize(metrics.memory.usedBytes) }) : undefined}>
            <RowValue>{formatSize(memoryTotal)}</RowValue>
          </Row>
          <Row icon="advanced" label={t("System")} hint={[info?.os.platform === "linux" ? distro || null : kernel, info?.os.arch ?? metrics?.architecture].filter(Boolean).join(" · ") || undefined}>
            <RowValue>{info?.os.platform === "linux" && kernel ? t("Linux {kernel}", { kernel }) : (distro || metrics?.platform || "—")}</RowValue>
          </Row>
        </Card>
        <Card title={t("Clock and weather")}>
          <Row icon="clock" label={t("24-hour clock")} hint={t("{shortTime} on the taskbar, lock screen and widgets", { shortTime: formatShortTime(new Date(), preferences.preferences.timeFormat) })}>
            <RowSwitch
              label={t("24-hour clock")}
              checked={preferences.preferences.timeFormat === "24h"}
              onChange={(on) => preferences.setTimeFormat(on ? "24h" : "12h")}
            />
          </Row>
          <Row
            icon="cloud-on-demand"
            label={t("Weather location")}
            hint={weatherLocation ? t("{weatherLocation} · the same for every browser", { weatherLocation: describeWeatherLocation(weatherLocation) }) : t("Not set · each browser asks for its own")}
          >
            <RowButton onClick={() => setDialog("weather")}>{weatherLocation ? t("Change") : t("Set")}</RowButton>
          </Row>
        </Card>
      </CardGrid>
      {dialog === "name" ? (
        <HostnameDialog current={hostname} open onOpenChange={(open) => !open && setDialog(null)} backend={backend} />
      ) : null}
      {dialog === "weather" ? (
        <WeatherLocationDialog value={weatherLocation} open onOpenChange={(open) => !open && setDialog(null)} onSave={onWeatherLocationChange} />
      ) : null}
      {dialog === "timezone" ? <TimezoneDialog open onOpenChange={(open) => !open && setDialog(null)} backend={backend} /> : null}
    </>
  );
}
