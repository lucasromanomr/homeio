"use client";

import { useT } from "@/lib/i18n";
import { AppTile, HomeioIcon } from "@/components/icons/homeio-icon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { StatusChip } from "@/components/ui/status-chip";
import { cn } from "@/lib/utils";
import type { AppWindowData, AppWindowTab } from "@/modules/apps/components/app-window/app-window-model";
import { useAppAccess } from "@/modules/apps/components/app-window/app-access";
import { useAppLogs, useAppStats } from "@/modules/apps/components/app-window/app-window-hooks";
import { CARD, formatBytes, GLYPHS, InfoRow, LogPanel, SparkCard } from "@/modules/apps/components/app-window/app-window-parts";

const ICON_BUTTON =
  "flex size-11 shrink-0 items-center justify-center rounded-full bg-surface shadow-[var(--shadow-hairline)] transition-colors hover:bg-surface-2 disabled:opacity-50";

function Glyph({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

export function AppOverview({
  data,
  onTab,
  onOpenTerminal,
}: {
  data: AppWindowData;
  onTab: (tab: AppWindowTab) => void;
  onOpenTerminal: () => void;
}) {
  const t = useT();
  const { samples, available } = useAppStats({ containerName: data.containerName, stackName: data.stackName }, data.status.running);
  const logs = useAppLogs(data.appId, data.containerName, true);
  const access = useAppAccess({ appId: data.appId, port: data.port, localUrl: data.localUrl });
  const last = samples[samples.length - 1];
  const statsText = (value: string) => (available === false || !data.status.running ? "—" : last ? value : "…");

  const accessRows = access.routes.filter((route) => route.on && route.url);
  const tint = { remote: "#7C3AED", home: "#1A66E0", tailscale: "#1C1E25", public: "#F38020" } as const;
  const glyph = { remote: GLYPHS.globe, home: GLYPHS.home, tailscale: GLYPHS.globe, public: GLYPHS.cloud } as const;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-[22px]">
      <div className="flex flex-wrap items-center gap-[18px]">
        <span className="rounded-[23px] shadow-[0_6px_18px_rgba(0,0,0,0.14)]">
          <AppTile src={data.logoUrl} size={76} fallback={<HomeioIcon name="apps" size={48} />} />
        </span>
        <div className="flex min-w-[min(100%,260px)] flex-1 flex-col gap-1.5">
          <span className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[32px] leading-tight font-extrabold tracking-[-0.02em]">{data.name}</h1>
            <StatusChip tone={data.status.tone} pulse={data.status.tone === "ok"} className="h-7">
              {data.status.label}
            </StatusChip>
          </span>
          <span className="truncate text-sm font-semibold text-fg-2">{data.subtitle}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data.openUrl ? (
            <a
              href={data.openUrl}
              target="_blank"
              rel="noreferrer"
              className="flex h-11 items-center rounded-full bg-accent-fill px-[22px] text-[15px] font-extrabold text-white hover:brightness-110"
            >
              {t("Open")}
            </a>
          ) : null}
          {data.updateAvailable ? (
            <button
              type="button"
              disabled={data.busy}
              onClick={data.actions.update}
              className="flex h-11 items-center rounded-full bg-accent-soft px-[18px] text-[15px] font-extrabold text-accent-ink hover:brightness-95 disabled:opacity-50"
            >
              {data.newVersion ? t("Update to {newVersion}", { newVersion: data.newVersion }) : t("Update")}
            </button>
          ) : null}
          <button type="button" aria-label={t("Restart")} disabled={data.busy} onClick={data.actions.restart} className={ICON_BUTTON}>
            <Glyph d={GLYPHS.restart} />
          </button>
          {data.status.running ? (
            <button type="button" aria-label={t("Stop")} disabled={data.busy} onClick={data.actions.stop} className={cn(ICON_BUTTON, "text-danger-ink")}>
              <Glyph d={GLYPHS.stop} />
            </button>
          ) : (
            <button type="button" aria-label={t("Start")} disabled={data.busy} onClick={data.actions.start} className={cn(ICON_BUTTON, "text-ok-ink")}>
              <Glyph d={GLYPHS.play} />
            </button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger aria-label={t("More")} className={ICON_BUTTON}>
              <Glyph d={GLYPHS.more} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={data.busy} onSelect={data.actions.checkUpdates}>
                {t("Check for updates")}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!data.openUrl} onSelect={data.actions.copyLink}>
                {t("Copy link")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" disabled={data.busy} onSelect={data.actions.uninstall}>
                {t("Uninstall…")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {data.error ? (
        <p role="alert" className="rounded-[16px] bg-danger-soft px-4 py-3 text-sm font-semibold text-danger-ink">
          {data.error}
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-3 @xl/app:grid-cols-3">
        <SparkCard label={t("CPU")} tone="accent" value={statsText(`${(last?.cpu ?? 0).toFixed(1)}%`)} values={samples.map((sample) => sample.cpu)} />
        <SparkCard
          label={t("Memory")}
          tone="violet"
          value={statsText(`${formatBytes(last?.memoryUsed ?? 0)}${last?.memoryLimit ? ` of ${formatBytes(last.memoryLimit)}` : ""}`)}
          values={samples.map((sample) => sample.memoryUsed)}
        />
        <SparkCard label={t("Network")} tone="green" value={statsText(`${formatBytes(last?.network ?? 0)}/s`)} values={samples.map((sample) => sample.network)} />
      </div>

      <div className="grid min-h-[320px] flex-1 grid-cols-1 gap-3 @3xl/app:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="flex min-h-0 flex-col gap-3">
          <section aria-label={t("Access")} className={cn(CARD, "flex flex-col px-[18px] pt-3.5 pb-1.5")}>
            <div className="flex items-center justify-between pb-1.5">
              <h2 className="text-base font-extrabold">{t("Access")}</h2>
              <button type="button" onClick={() => onTab("network")} className="text-[13.5px] font-extrabold text-accent-ink hover:underline">
                {t("Change")}
              </button>
            </div>
            {accessRows.length > 0 ? (
              accessRows.map((route) => (
                <InfoRow
                  key={route.id}
                  tint={tint[route.id]}
                  glyph={glyph[route.id]}
                  title={route.url!.replace(/^https?:\/\//, "")}
                  hint={route.id === "public" ? t("Public · Cloudflare Tunnel") : route.id === "tailscale" ? t("Your devices · Tailscale") : t("Home network")}
                  value={route.url!.startsWith("https") ? "HTTPS" : "HTTP"}
                />
              ))
            ) : (
              <p className="border-t border-line py-3 text-[13px] font-semibold text-fg-2">{t("This app has no web page to reach.")}</p>
            )}
          </section>
          <section aria-label={t("Storage")} className={cn(CARD, "flex flex-col px-[18px] pt-3.5 pb-1.5")}>
            <div className="flex items-center justify-between pb-1.5">
              <h2 className="text-base font-extrabold">{t("Storage")}</h2>
              <button type="button" onClick={() => onTab("storage")} className="text-[13.5px] font-extrabold text-accent-ink hover:underline">
                {t("Manage")}
              </button>
            </div>
            {data.folders.length > 0 ? (
              data.folders.slice(0, 3).map((folder) => (
                <InfoRow
                  key={`${folder.host}:${folder.container}`}
                  tint="#EA7A0B"
                  glyph={GLYPHS.disk}
                  title={folder.host}
                  hint={t("Mounted at {container}", { container: folder.container })}
                />
              ))
            ) : (
              <p className="border-t border-line py-3 text-[13px] font-semibold text-fg-2">{t("No folder: the app keeps nothing between restarts.")}</p>
            )}
          </section>
        </div>
        <LogPanel
          lines={logs.lines}
          state={logs.state}
          error={logs.error}
          className="min-h-[260px]"
          actions={
            data.containerName ? (
              <button type="button" onClick={onOpenTerminal} className="text-[13.5px] font-bold text-[#8DB8FF] hover:underline">
                {t("Open in Terminal")}
              </button>
            ) : null
          }
        />
      </div>
    </div>
  );
}
