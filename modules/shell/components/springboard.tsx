"use client";

import { APP_ICONS } from "@/components/icons/icon-assets";
import { OsIcon } from "@/components/icons/OsIcon";
import {
  AlertRegular,
  FolderRegular,
  PulseRegular,
  SearchRegular,
  SettingsRegular,
  ShoppingBagRegular,
  StorageRegular,
  ServerRegular,
  WindowConsoleRegular,
  type FluentIcon,
} from "@fluentui/react-icons";
import { haptic } from "@/lib/client/native";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type TouchEvent } from "react";
import { useInstalledApps } from "@/modules/apps/hooks/useInstalledApps";
import { useNotificationList, useNotifications } from "@/modules/system/hooks/useNotifications";
import { useSystemMetrics } from "@/modules/system/hooks/useSystemMetrics";
import {
  readSummaryMetrics,
  STORAGE_CRITICAL_PERCENT,
  STORAGE_WARNING_PERCENT,
} from "@/modules/system/components/mobile-server-summary";
import { getLanguage, msg, t as translateNow, useLanguage, useT } from "@/lib/i18n";

/** The tools pinned to the handheld Dock, in the desktop Dock's order. */
export const SPRINGBOARD_DOCK = [
  { id: "files", label: msg("Files"), icon: FolderRegular },
  { id: "app-store", label: msg("Store"), icon: ShoppingBagRegular },
  { id: "monitor", label: msg("Monitor"), icon: PulseRegular },
  { id: "terminal", label: msg("Terminal"), icon: WindowConsoleRegular },
  { id: "settings", label: msg("Settings"), icon: SettingsRegular },
] as const satisfies readonly { id: string; label: string; icon: FluentIcon }[];

export type SpringboardDockId = (typeof SPRINGBOARD_DOCK)[number]["id"];

const formatToday = () =>
  new Intl.DateTimeFormat(getLanguage(), { weekday: "short", month: "short", day: "numeric" }).format(new Date());

type StatusRowProps = {
  onSearch: () => void;
  username: string;
  isDemoMode: boolean;
  onOpenNotifications: () => void;
  onOpenAccount: () => void;
};

/** Today's date, kept current past midnight and when the page comes back. */
function useToday() {
  const language = useLanguage();
  const [today, setToday] = useState(formatToday);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      setToday(formatToday());
      clearTimeout(timer);
      const now = new Date();
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(refresh, nextMidnight.getTime() - now.getTime() + 1000);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // Rerun on a language change so the date is written in the new one.
  }, [language]);
  return today;
}

/** Date on the left; search, notifications and the account on the right. */
export function SpringboardStatusRow({ onSearch, username, isDemoMode, onOpenNotifications, onOpenAccount }: StatusRowProps) {
  const t = useT();
  const today = useToday();
  return (
    <header className="springboard-status">
      <p className="springboard-label min-w-0 truncate text-[0.875rem] font-semibold first-letter:uppercase">
        {today}{isDemoMode ? t(" · Demo") : ""}
      </p>
      <div className="flex shrink-0 items-center gap-2">
        <button type="button" aria-label={t("Search")} onClick={onSearch} className="springboard-round springboard-glass grid place-items-center">
          <SearchRegular className="size-5" aria-hidden="true" />
        </button>
        <NotificationBell onOpen={onOpenNotifications} />
        <button
          type="button"
          aria-label={t("Account: {name}", { name: username })}
          onClick={onOpenAccount}
          className="springboard-round grid place-items-center bg-primary text-base font-extrabold text-primary-foreground"
        >
          {username.slice(0, 1).toUpperCase()}
        </button>
      </div>
    </header>
  );
}

function NotificationBell({ onOpen }: { onOpen: () => void }) {
  const t = useT();
  const { unreadCount } = useNotifications();
  return (
    <button
      type="button"
      aria-label={unreadCount > 0 ? t("Notifications, {count} unread", { count: unreadCount }) : t("Notifications")}
      onClick={onOpen}
      className="springboard-round springboard-glass relative grid place-items-center"
    >
      <AlertRegular className="size-5" aria-hidden="true" />
      {unreadCount > 0 && (
        <span key={unreadCount} aria-hidden="true" className="springboard-badge absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-[0.6875rem] font-extrabold text-primary-foreground">
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      )}
    </button>
  );
}

function formatPercent(value: number | null) {
  return value === null ? "–" : `${Math.round(value)}%`;
}

function ringColor(id: string, percent: number | null) {
  if (id === "disk" && percent !== null) {
    if (percent >= STORAGE_CRITICAL_PERCENT) return "var(--status-red)";
    if (percent >= STORAGE_WARNING_PERCENT) return "var(--status-amber)";
  }
  return "var(--primary)";
}

function formatUptime(seconds: number) {
  const days = Math.floor(seconds / 86_400);
  if (days >= 1) return days === 1 ? translateNow("Up 1 day") : translateNow("Up {n} days", { n: days });
  const hours = Math.floor(seconds / 3_600);
  return hours >= 1 ? translateNow("Up {n} h", { n: hours }) : translateNow("Up {n} min", { n: Math.max(1, Math.floor(seconds / 60)) });
}

/** Server name, uptime and CPU, memory and disk rings. Opens Monitor. */
export function ServerWidget({ onOpen }: { onOpen: () => void }) {
  const t = useT();
  const { data: snapshot } = useSystemMetrics();
  const metrics = readSummaryMetrics(snapshot);
  const temperature = snapshot?.temperature.mainCelsius;
  const details = [
    snapshot ? formatUptime(snapshot.uptimeSeconds) : null,
    typeof temperature === "number" ? `${Math.round(temperature)} °C` : null,
  ].filter(Boolean).join(" · ");
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t("{host} online. {metrics}. Open Monitor", { host: snapshot?.hostname ?? t("Server"), metrics: metrics.map((metric) => `${t(metric.label)} ${formatPercent(metric.percent)}`).join(", ") })}
      className="springboard-widget springboard-glass squircle"
    >
      <span className="springboard-widget-title">
        <ServerRegular className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 truncate">{snapshot?.hostname ?? t("Server")}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1 normal-case tracking-normal">
          <span className="size-[7px] rounded-full bg-status-green" aria-hidden="true" />{t("Online")}</span>
      </span>
      {details && <span className="springboard-widget-detail">{details}</span>}
      <span className="mt-auto grid grid-cols-3 gap-1">
        {metrics.map((metric) => (
          <span key={metric.id} className="flex min-w-0 flex-col items-center gap-1">
            <span
              aria-hidden="true"
              className="springboard-ring"
              style={{ "--springboard-ring-progress": (metric.percent ?? 0) / 100, "--ring-color": ringColor(metric.id, metric.percent) } as CSSProperties}
            >
              <span>{formatPercent(metric.percent)}</span>
            </span>
            <span className="text-[0.6875rem] font-semibold opacity-75">{metric.id === "memory" ? t("Mem") : t(metric.label)}</span>
          </span>
        ))}
      </span>
    </button>
  );
}

const GB = 1024 ** 3;

function formatSize(bytes: number) {
  const gb = bytes / GB;
  return gb >= 1000 ? `${(gb / 1024).toFixed(1)} TB` : `${Math.round(gb)} GB`;
}

/** Free space on the main disk and how many apps run. Opens Disks. */
export function StorageWidget({ onOpen }: { onOpen: () => void }) {
  const t = useT();
  const { data: snapshot } = useSystemMetrics();
  const { data: apps } = useInstalledApps();
  const storage = snapshot?.storage;
  const used = storage?.usedPercent ?? null;
  const running = apps?.filter((app) => app.status === "running" || app.status === "partial").length ?? null;
  const tone = used === null ? "var(--primary)" : used >= STORAGE_CRITICAL_PERCENT ? "var(--status-red)" : used >= STORAGE_WARNING_PERCENT ? "var(--status-amber)" : "var(--primary)";
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={storage ? t("{free} free of {total}. Open Disks", { free: formatSize(storage.availableBytes), total: formatSize(storage.totalBytes) }) : t("Storage. Open Disks")}
      className="springboard-widget springboard-glass squircle"
    >
      <span className="springboard-widget-title">
        <StorageRegular className="size-3.5 shrink-0" aria-hidden="true" />{t("Storage")}</span>
      <span className="mt-auto">
        <span className="block text-[1.75rem] leading-none font-bold tracking-[-0.02em] tabular-nums">{storage ? formatSize(storage.availableBytes) : "–"}</span>
        <span className="springboard-widget-detail mt-1 block">{storage ? t("free of {total}", { total: formatSize(storage.totalBytes) }) : t("Reading disks…")}</span>
      </span>
      <span className="mt-auto block">
        <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-[var(--springboard-ring-track)]">
          <span className="springboard-meter block h-full rounded-full" style={{ width: `${Math.max(used ?? 0, 2)}%`, background: tone }} />
        </span>
        {running !== null && apps && apps.length > 0 && (
          <span className="mt-2 block text-[0.75rem] font-semibold">{running} {t("of")}{" "}{apps.length} {t("apps running")}</span>
        )}
      </span>
    </button>
  );
}

const relativeTimeFormat = () => new Intl.RelativeTimeFormat(getLanguage(), { numeric: "auto", style: "short" });

function ago(iso: string) {
  const minutes = Math.round((Date.parse(iso) - Date.now()) / 60_000);
  if (!Number.isFinite(minutes)) return "";
  if (Math.abs(minutes) < 60) return relativeTimeFormat().format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  return Math.abs(hours) < 24 ? relativeTimeFormat().format(hours, "hour") : relativeTimeFormat().format(Math.round(hours / 24), "day");
}

/**
 * The two newest notifications, on a tablet's Home. The bell beside it keeps
 * the live stream open, so this only reads the shared cache.
 */
export function NotificationsWidget({ onOpen }: { onOpen: () => void }) {
  const t = useT();
  const notifications = useNotificationList();
  const latest = notifications.slice(0, 2);
  return (
    <button type="button" onClick={onOpen} aria-label={t("Notifications. Open all")} className="springboard-widget springboard-glass squircle gap-2">
      <span className="springboard-widget-title">
        <AlertRegular className="size-3.5 shrink-0" aria-hidden="true" />{t("Notifications")}</span>
      {latest.length === 0 ? (
        <span className="springboard-widget-detail">{t("You are all caught up.")}</span>
      ) : latest.map((item, index) => (
        <span key={item.id} className={`block min-w-0 ${index > 0 ? "border-t border-[var(--springboard-ring-track)] pt-2" : ""}`}>
          <span className="block truncate text-[0.8125rem] font-semibold">{t(item.title)}</span>
          <span className="springboard-widget-detail block">{ago(item.createdAt)}</span>
        </span>
      ))}
    </button>
  );
}

type DockProps = {
  openIds: readonly string[];
  onSelect: (id: SpringboardDockId) => void;
  vertical?: boolean;
};

/** The glass Dock: the same tools as the desktop Dock, with a mark under the open ones. */
export function SpringboardDock({ openIds, onSelect, vertical = false }: DockProps) {
  const t = useT();
  return (
    <nav aria-label={t("Dock")} data-vertical={vertical ? "" : undefined} className="springboard-dock springboard-glass squircle">
      {SPRINGBOARD_DOCK.map(({ id, label, icon: Icon }) => {
        const open = openIds.includes(id);
        return (
          <button key={id} type="button" aria-label={open ? t("{name}, open", { name: t(label) }) : t(label)} onClick={() => onSelect(id)} className="springboard-dock-item">
            <span className="springboard-tile squircle-tile">
              <OsIcon src={APP_ICONS[id]} alt="" className="size-[80%] object-contain" fallback={<Icon className="size-[60%] text-zinc-700" />} />
            </span>
            <span aria-hidden="true" className={`springboard-open-mark ${open ? "" : "invisible"}`} />
          </button>
        );
      })}
    </nav>
  );
}

/**
 * The bar at the bottom of an open tool: tap it, or swipe up from it, to go
 * back to Home, as with the iPhone home indicator.
 */
export function HomeIndicator({ onHome }: { onHome: () => void }) {
  const t = useT();
  const start = useRef<number | null>(null);
  function down(event: PointerEvent<HTMLButtonElement>) {
    start.current = event.clientY;
  }
  function up(event: PointerEvent<HTMLButtonElement>) {
    const from = start.current;
    start.current = null;
    if (from !== null && from - event.clientY > 24) onHome();
  }
  return (
    <button
      type="button"
      aria-label={t("Home")}
      onPointerDown={down}
      onPointerUp={up}
      onPointerCancel={() => { start.current = null; }}
      onClick={onHome}
      className="springboard-home-indicator"
    >
      <span aria-hidden="true" />
    </button>
  );
}

/** Average colour of the top strip of an image, or null when it cannot be read. */
function readTopColor(image: HTMLImageElement): string | null {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 24;
    canvas.height = 4;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    // The top tenth of the picture, squeezed into a few pixels.
    context.drawImage(image, 0, 0, image.naturalWidth, image.naturalHeight * 0.1, 0, 0, 24, 4);
    const { data } = context.getImageData(0, 0, 24, 4);
    let red = 0, green = 0, blue = 0;
    for (let index = 0; index < data.length; index += 4) {
      red += data[index];
      green += data[index + 1];
      blue += data[index + 2];
    }
    const count = data.length / 4;
    // The veil over the wallpaper darkens its top by about a quarter.
    const shade = (value: number) => Math.round((value / count) * 0.72);
    return `rgb(${shade(red)} ${shade(green)} ${shade(blue)})`;
  } catch {
    return null;
  }
}

/**
 * The wallpaper behind Home. It also tints the browser's status bar area to
 * match, since Safari paints that strip itself in portrait.
 */
export function SpringboardWallpaper({ url }: { url: string | null }) {
  useEffect(() => {
    if (!url) return;
    const metas = Array.from(document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'));
    const previous = metas.map((meta) => meta.content);
    const root = document.documentElement;
    const previousBackground = root.style.backgroundColor;
    const previousBodyBackground = document.body.style.backgroundColor;
    const previousBodyImage = document.body.style.background;
    // The wallpaper itself also paints the page background, so anything the
    // browser shows around the app (safe areas, toolbars, overscroll) is the
    // picture and not a flat strip.
    document.body.style.backgroundImage = `url('${url}')`;
    document.body.style.backgroundSize = "cover";
    document.body.style.backgroundPosition = "center";
    let cancelled = false;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      if (cancelled) return;
      // A dark neutral when the picture cannot be read (no CORS), so the bars
      // never stay the light page colour above a dark wallpaper.
      const color = readTopColor(image) ?? "rgb(28 26 32)";
      metas.forEach((meta) => { meta.content = color; });
      // Safari 26 ignores theme-color and tints its bars from the page
      // background, which the body paints over the html element.
      root.style.backgroundColor = color;
      document.body.style.backgroundColor = color;
    };
    image.src = url;
    return () => {
      cancelled = true;
      metas.forEach((meta, index) => { meta.content = previous[index]; });
      root.style.backgroundColor = previousBackground;
      document.body.style.background = previousBodyImage;
      document.body.style.backgroundColor = previousBodyBackground;
    };
  }, [url]);
  if (!url) return null;
  return <div aria-hidden="true" className="springboard-wallpaper" style={{ backgroundImage: `url('${url}')` }} />;
}

/**
 * Touch handlers for a downward pull that starts away from the top edge (the
 * top edge belongs to the system), like the Home search pull on iOS.
 */
export function usePullDown(onPull: () => void) {
  const start = useRef<{ x: number; y: number; armed: boolean } | null>(null);
  // The Home screen follows the finger with some resistance, and springs back.
  const release = (element: HTMLElement) => {
    element.removeAttribute("data-pulling");
    element.style.removeProperty("--pull");
  };
  return {
    onTouchStart(event: TouchEvent<HTMLElement>) {
      const touch = event.touches[0];
      const target = event.target as Element;
      start.current = event.touches.length === 1 && touch.clientY > 48 && !target.closest("input, textarea, [role='dialog'], .overflow-y-auto")
        ? { x: touch.clientX, y: touch.clientY, armed: false }
        : null;
    },
    onTouchMove(event: TouchEvent<HTMLElement>) {
      const from = start.current;
      if (!from || event.touches.length !== 1) return;
      const touch = event.touches[0];
      const dy = touch.clientY - from.y;
      if (dy <= 0 || dy < Math.abs(touch.clientX - from.x) * 1.5) {
        release(event.currentTarget);
        return;
      }
      event.currentTarget.setAttribute("data-pulling", "");
      event.currentTarget.style.setProperty("--pull", `${Math.round(Math.min(dy * 0.4, 64))}px`);
      if (!from.armed && dy > 70) {
        from.armed = true;
        haptic("light");
      }
    },
    onTouchEnd(event: TouchEvent<HTMLElement>) {
      const from = start.current;
      start.current = null;
      release(event.currentTarget);
      if (!from || event.changedTouches.length !== 1) return;
      const touch = event.changedTouches[0];
      const dy = touch.clientY - from.y;
      if (dy > 70 && dy > Math.abs(touch.clientX - from.x) * 1.5) onPull();
    },
    onTouchCancel(event: TouchEvent<HTMLElement>) {
      start.current = null;
      release(event.currentTarget);
    },
  };
}
