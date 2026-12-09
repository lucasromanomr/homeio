"use client";

import {
  AlertRegular,
  FolderRegular,
  HardDriveRegular,
  HomeRegular,
  PulseRegular,
  SettingsRegular,
  ShoppingBagRegular,
  WindowConsoleRegular,
  type FluentIcon,
} from "@fluentui/react-icons";
import { useSyncExternalStore } from "react";
import { useNotifications } from "@/modules/system/hooks/useNotifications";

/**
 * Which shell to draw. "phone" and "tablet" are both handheld: one tool fills
 * the screen at a time. A phone navigates with a bottom tab bar; a tablet
 * (and a wide iPad Split View) with a sidebar, as Files and Settings do on
 * iPadOS.
 */
export type ShellLayout = "desktop" | "phone" | "tablet";

/** Kept in step with the `handheld` variant in globals.css. */
export const HANDHELD_QUERY = "(width < 48rem), (pointer: coarse) and (hover: none)";
/**
 * Room for a sidebar beside a usable tool. A phone held sideways is wide but
 * short, so it keeps the tab bar.
 */
export const TABLET_QUERY = "(width >= 40rem) and (height >= 37.5rem)";

function subscribeLayout(callback: () => void) {
  const queries = [HANDHELD_QUERY, TABLET_QUERY].map((query) => window.matchMedia(query));
  queries.forEach((media) => media.addEventListener("change", callback));
  return () => queries.forEach((media) => media.removeEventListener("change", callback));
}

function getLayoutSnapshot(): ShellLayout {
  if (!window.matchMedia(HANDHELD_QUERY).matches) return "desktop";
  return window.matchMedia(TABLET_QUERY).matches ? "tablet" : "phone";
}

const getServerLayoutSnapshot = (): ShellLayout => "desktop";

export function useShellLayout(): ShellLayout {
  return useSyncExternalStore(subscribeLayout, getLayoutSnapshot, getServerLayoutSnapshot);
}

export type MobileDestination =
  | "home"
  | "files"
  | "app-store"
  | "monitor"
  | "settings"
  | "notifications"
  | "terminal"
  | "disk-manager";

type DestinationItem = { id: MobileDestination; label: string; icon: FluentIcon };

export const PHONE_TABS: readonly DestinationItem[] = [
  { id: "home", label: "Home", icon: HomeRegular },
  { id: "files", label: "Files", icon: FolderRegular },
  { id: "app-store", label: "Store", icon: ShoppingBagRegular },
  { id: "monitor", label: "Monitor", icon: PulseRegular },
  { id: "settings", label: "Settings", icon: SettingsRegular },
];

export const TABLET_SECTIONS: readonly { title: string; items: readonly DestinationItem[] }[] = [
  {
    title: "Homeio",
    items: [
      ...PHONE_TABS.filter((tab) => tab.id !== "settings"),
      { id: "notifications", label: "Notifications", icon: AlertRegular },
    ],
  },
  {
    title: "Tools",
    items: [
      { id: "terminal", label: "Terminal", icon: WindowConsoleRegular },
      { id: "disk-manager", label: "Disks", icon: HardDriveRegular },
      { id: "settings", label: "Settings", icon: SettingsRegular },
    ],
  },
];

export function navigationDestinations(layout: ShellLayout): readonly MobileDestination[] {
  if (layout === "tablet") return TABLET_SECTIONS.flatMap((section) => section.items.map((item) => item.id));
  if (layout === "phone") return PHONE_TABS.map((tab) => tab.id);
  return [];
}

export function isMobileDestination(layout: ShellLayout, id: string): id is MobileDestination {
  return (navigationDestinations(layout) as readonly string[]).includes(id);
}

/**
 * The tab or sidebar item a window belongs to: the window itself when it is a
 * destination, otherwise the destination it was opened from. A window opened
 * from Home, such as Notifications from the bell, belongs to Home.
 */
export function activeMobileDestination(
  layout: ShellLayout,
  focusedWindow: string | null,
  parents: Readonly<Record<string, string | null>>,
): MobileDestination {
  const seen = new Set<string>();
  let id = focusedWindow;
  while (id && !seen.has(id)) {
    if (isMobileDestination(layout, id) && !parents[id]) return id;
    seen.add(id);
    id = parents[id] ?? null;
  }
  return "home";
}

type NavigationProps = {
  active: MobileDestination;
  onSelect: (id: MobileDestination) => void;
};

export function MobileTabBar({ active, onSelect }: NavigationProps) {
  return (
    <nav aria-label="Primary navigation" className="mobile-tabbar z-[120]">
      {PHONE_TABS.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          aria-current={active === id ? "page" : undefined}
          onClick={() => onSelect(id)}
          className="mobile-tab"
        >
          <span className="mobile-tab-icon" aria-hidden="true"><Icon /></span>
          <span className="mobile-tab-label">{label}</span>
        </button>
      ))}
    </nav>
  );
}

type SidebarProps = NavigationProps & {
  hostname: string | null;
  username: string;
};

export function MobileSidebar({ active, onSelect, hostname, username }: SidebarProps) {
  const { unreadCount: unreadNotifications } = useNotifications();
  return (
    <nav aria-label="Primary navigation" className="mobile-sidebar z-[120]">
      <div className="mobile-sidebar-brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon-192.png" alt="" width={32} height={32} className="size-8 shrink-0 rounded-[0.6rem] shadow-sm" />
        <span className="mobile-sidebar-text min-w-0">
          <span className="truncate text-[0.9375rem] font-bold tracking-[-0.01em]">Homeio</span>
          <span className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-green" />
            {hostname ? `${hostname} · Online` : "Online"}
          </span>
        </span>
      </div>
      <div className="mobile-sidebar-scroll">
        {TABLET_SECTIONS.map((section) => (
          <div key={section.title} role="group" aria-label={section.title} className="mobile-sidebar-section">
            <span className="mobile-sidebar-heading" aria-hidden="true">{section.title}</span>
            {section.items.map(({ id, label, icon: Icon }) => {
              const badge = id === "notifications" && unreadNotifications > 0 ? unreadNotifications : null;
              return (
                <button
                  key={id}
                  type="button"
                  aria-label={badge ? `${label}, ${badge} unread` : undefined}
                  aria-current={active === id ? "page" : undefined}
                  onClick={() => onSelect(id)}
                  className="mobile-sidebar-item"
                >
                  <span className="mobile-sidebar-icon" aria-hidden="true"><Icon /></span>
                  <span className="mobile-sidebar-label">{label}</span>
                  {badge ? <span aria-hidden="true" className="mobile-sidebar-badge">{badge > 99 ? "99+" : badge}</span> : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <button type="button" onClick={() => onSelect("settings")} aria-label={`${username}, open Settings`} className="mobile-sidebar-account">
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
          {username.slice(0, 1).toUpperCase()}
        </span>
        <span className="mobile-sidebar-text min-w-0 text-left">
          <span className="truncate text-sm font-semibold">{username}</span>
          <span className="truncate text-xs text-muted-foreground">Settings, lock, sign out</span>
        </span>
      </button>
    </nav>
  );
}
