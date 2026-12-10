"use client";

import { useEffect, useRef, useState, type PointerEvent, type TouchEvent } from "react";
import { AppTile, HomeioIcon } from "@/components/icons/homeio-icon";
import { Bell, Lock, LogOut, Search, UserRound } from "@/components/icons/platform-icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { haptic } from "@/lib/client/haptics";
import { cn } from "@/lib/utils";
import { DESKTOP_WINDOWS_BY_ID, TASKBAR_PINNED, type DesktopWindowId } from "@/modules/shell/app-catalog";

/** The tools in the handheld Dock: the desktop taskbar's pinned tools, in its order. */
export const SPRINGBOARD_DOCK: readonly DesktopWindowId[] = TASKBAR_PINNED;

const formatToday = () =>
  new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(new Date());

/** Today's date, kept current past midnight and when the page comes back. */
function useToday() {
  const [today, setToday] = useState<string | null>(null);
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
  }, []);
  return today;
}

type StatusRowProps = {
  username: string;
  isDemoMode: boolean;
  unreadCount: number;
  onSearch: () => void;
  onOpenNotifications: () => void;
  onOpenAccount: () => void;
  onLock: () => void;
  onSignOut: () => void;
};

/** The date on the left; search, notifications and the account on the right. */
export function SpringboardStatusRow({ username, isDemoMode, unreadCount, onSearch, onOpenNotifications, onOpenAccount, onLock, onSignOut }: StatusRowProps) {
  const today = useToday();
  return (
    <header className="springboard-status">
      <p className="springboard-label min-w-0 truncate text-[15px] font-bold">
        {today}
        {isDemoMode ? " · Demo" : ""}
      </p>
      <div className="flex shrink-0 items-center gap-2">
        <button type="button" aria-label="Search" onClick={onSearch} className="springboard-round springboard-glass">
          <Search className="size-5" aria-hidden />
        </button>
        <button
          type="button"
          aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
          onClick={onOpenNotifications}
          className="springboard-round springboard-glass relative"
        >
          <Bell className="size-5" aria-hidden />
          {unreadCount > 0 ? (
            <span
              key={unreadCount}
              aria-hidden
              className="springboard-badge absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-danger-fill px-1 text-[11px] font-extrabold text-white"
            >
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          ) : null}
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`Account: ${username}`}
              className="springboard-round bg-accent-fill text-base font-extrabold text-white"
            >
              {username.slice(0, 1).toUpperCase()}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-[14rem]">
            <DropdownMenuItem onSelect={onOpenAccount}>
              <UserRound /> Account and access
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onLock}>
              <Lock /> Lock
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={onSignOut}>
              <LogOut /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}

export type DockApp = { id: string; title: string; logoUrl: string | null; running: boolean };

type DockProps = {
  /** Tools with an open window: a short mark under their icon. */
  openIds: readonly string[];
  onSelect: (id: DesktopWindowId) => void;
  /** Apps pinned to the taskbar, after a divider (tablets only). */
  apps?: DockApp[];
  onSelectApp?: (id: string) => void;
};

/** The glass Dock: the desktop taskbar's tools, with a mark under the open ones. */
export function SpringboardDock({ openIds, onSelect, apps = [], onSelectApp }: DockProps) {
  return (
    <nav aria-label="Dock" className="springboard-dock">
      {SPRINGBOARD_DOCK.map((id) => {
        const spec = DESKTOP_WINDOWS_BY_ID.get(id);
        if (!spec) return null;
        const open = openIds.includes(id);
        return (
          <button
            key={id}
            type="button"
            aria-label={open ? `${spec.title}, open` : spec.title}
            onClick={() => onSelect(id)}
            className="springboard-dock-item"
          >
            <HomeioIcon name={spec.icon} size={64} className="springboard-dock-tile" />
            <span aria-hidden className={cn("springboard-open-mark", !open && "invisible")} />
          </button>
        );
      })}
      {apps.length > 0 ? (
        <>
          <span aria-hidden className="springboard-dock-divider" />
          {apps.map((app) => (
            <button
              key={app.id}
              type="button"
              aria-label={app.title}
              onClick={() => onSelectApp?.(app.id)}
              className="springboard-dock-item"
            >
              <span className="springboard-icon springboard-dock-tile" data-grey={!app.running || undefined}>
                <AppTile src={app.logoUrl} size={64} className="springboard-tile" />
              </span>
              <span aria-hidden className="springboard-open-mark invisible" />
            </button>
          ))}
        </>
      ) : null}
    </nav>
  );
}

/**
 * The bar at the bottom of an open tool: tap it, or swipe up from it, to go
 * back to Home with the tool kept as it was, like the iPhone home indicator.
 */
export function HomeIndicator({ onHome }: { onHome: () => void }) {
  const start = useRef<number | null>(null);
  return (
    <button
      type="button"
      aria-label="Home"
      onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
        start.current = event.clientY;
      }}
      onPointerUp={(event: PointerEvent<HTMLButtonElement>) => {
        const from = start.current;
        start.current = null;
        if (from !== null && from - event.clientY > 24) onHome();
      }}
      onPointerCancel={() => {
        start.current = null;
      }}
      onClick={onHome}
      className="springboard-home-indicator"
    >
      <span aria-hidden />
    </button>
  );
}

/** Average colour of the top strip of an image, or null when it cannot be read. */
function readTopColour(image: HTMLImageElement): string | null {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 24;
    canvas.height = 4;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(image, 0, 0, image.naturalWidth, image.naturalHeight * 0.1, 0, 0, 24, 4);
    const { data } = context.getImageData(0, 0, 24, 4);
    let red = 0;
    let green = 0;
    let blue = 0;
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
 * Paints the page itself with the wallpaper while the handheld shell is up,
 * so whatever the browser shows around the app (the safe areas, Safari's
 * toolbars, an overscroll) is the picture and never a light band, and tints
 * the status bar (theme-color) with the picture's top edge.
 */
export function useHandheldWallpaper(url: string | null, enabled: boolean) {
  useEffect(() => {
    if (!url || !enabled) return;
    const metas = Array.from(document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'));
    const previous = metas.map((meta) => meta.content);
    const root = document.documentElement;
    const body = document.body;
    const previousRoot = root.style.backgroundColor;
    const previousBody = { image: body.style.backgroundImage, size: body.style.backgroundSize, position: body.style.backgroundPosition, color: body.style.backgroundColor };
    body.style.backgroundImage = `url('${url}')`;
    body.style.backgroundSize = "cover";
    body.style.backgroundPosition = "center";
    let cancelled = false;
    const image = new Image();
    image.onload = () => {
      if (cancelled) return;
      // A dark neutral when the picture cannot be read, so the bars never stay
      // the light page colour above a dark wallpaper.
      const colour = readTopColour(image) ?? "rgb(22 23 28)";
      metas.forEach((meta) => {
        meta.content = colour;
      });
      // Safari 26 tints its bars from the page background rather than theme-color.
      root.style.backgroundColor = colour;
      body.style.backgroundColor = colour;
    };
    image.src = url;
    return () => {
      cancelled = true;
      metas.forEach((meta, index) => {
        meta.content = previous[index];
      });
      root.style.backgroundColor = previousRoot;
      body.style.backgroundImage = previousBody.image;
      body.style.backgroundSize = previousBody.size;
      body.style.backgroundPosition = previousBody.position;
      body.style.backgroundColor = previousBody.color;
    };
  }, [url, enabled]);
}

/**
 * Touch handlers for a downward pull that starts away from the top edge (the
 * top edge belongs to the system), like the Home search pull on iOS. Home
 * follows the finger with some resistance and springs back.
 */
export function usePullDown(onPull: () => void) {
  const start = useRef<{ x: number; y: number; armed: boolean } | null>(null);
  const release = (element: HTMLElement) => {
    element.removeAttribute("data-pulling");
    element.style.removeProperty("--pull");
  };
  return {
    onTouchStart(event: TouchEvent<HTMLElement>) {
      const touch = event.touches[0];
      const target = event.target as Element;
      start.current =
        event.touches.length === 1 && touch.clientY > 48 && !target.closest("input, textarea, [role='dialog'], [role='menu']")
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
