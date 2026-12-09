"use client";

import {
  AlertRegular,
  ChevronRightRegular,
  HardDriveRegular,
  LockClosedRegular,
  SearchRegular,
  SignOutRegular,
  WindowConsoleRegular,
} from "@fluentui/react-icons";
import { useMemo } from "react";
import { useNotifications } from "@/modules/system/hooks/useNotifications";

const dateFormat = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "short", day: "numeric" });

type HeaderProps = {
  hostname: string | null;
  isDemoMode: boolean;
  /** A tablet shows Notifications in its sidebar, so the bell is left out. */
  showNotifications: boolean;
  onSearch: () => void;
  onOpenNotifications: () => void;
};

/** Date, search, notifications and a large "Home" title, as on an iOS tab root. */
export function MobileHomeHeader({ hostname, isDemoMode, showNotifications, onSearch, onOpenNotifications }: HeaderProps) {
  const today = useMemo(() => dateFormat.format(new Date()), []);
  return (
    <header className="mobile-home-header">
      <div className="flex min-h-[var(--mobile-touch-target)] items-center justify-between gap-2">
        <span className="truncate text-[0.8125rem] font-semibold uppercase tracking-[0.02em] text-muted-foreground">{today}</span>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" aria-label="Search" onClick={onSearch} className="mobile-round-tool">
            <SearchRegular className="size-[1.2rem]" aria-hidden="true" />
          </button>
          {showNotifications && <NotificationBell onOpen={onOpenNotifications} />}
        </div>
      </div>
      <h1 className="mobile-large-title">Home</h1>
      <p className="mt-1 flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
        <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-status-green" />
        {hostname ? <span className="truncate font-semibold text-foreground">{hostname}</span> : null}
        <span className="truncate">{hostname ? "· Online" : "Online"}{isDemoMode ? " · Demo" : ""}</span>
      </p>
    </header>
  );
}

function NotificationBell({ onOpen }: { onOpen: () => void }) {
  const { unreadCount } = useNotifications();
  return (
    <button
      type="button"
      aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
      onClick={onOpen}
      className="mobile-round-tool relative"
    >
      <AlertRegular className="size-[1.2rem]" aria-hidden="true" />
      {unreadCount > 0 && (
        <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 grid h-[1.125rem] min-w-[1.125rem] place-items-center rounded-full bg-primary px-1 text-[0.6875rem] font-bold text-primary-foreground">
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      )}
    </button>
  );
}

type AccountProps = { username: string; hostname: string | null };

export function MobileSettingsAccount({ username, hostname }: AccountProps) {
  return (
    <div className="mobile-list-group flex min-h-[4.5rem] items-center gap-3 px-3.5 py-3">
      <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-full bg-primary text-lg font-bold text-primary-foreground">
        {username.slice(0, 1).toUpperCase()}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-base font-semibold">{username}</span>
        <span className="truncate text-[0.8125rem] text-muted-foreground">{hostname ? `${hostname} · Homeio` : "Homeio"}</span>
      </span>
    </div>
  );
}

type ToolsProps = {
  showTools: boolean;
  isLogoutPending: boolean;
  onOpenTerminal: () => void;
  onOpenDisks: () => void;
  onLock: () => void;
  onLogout: () => void;
};

const rowClass = "flex min-h-12 w-full cursor-pointer touch-manipulation items-center gap-3 px-3 text-left text-sm text-foreground active:bg-foreground/10 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-primary disabled:opacity-50";

/** Terminal and Disks, then Lock and Sign out, below the Settings sections. */
export function MobileSettingsTools({ showTools, isLogoutPending, onOpenTerminal, onOpenDisks, onLock, onLogout }: ToolsProps) {
  return (
    <div className="grid gap-4">
      {showTools && (
        <section>
          <h3 className="mb-2 px-1 font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">Tools</h3>
          <div className="mobile-list-group divide-y divide-[var(--mobile-divider)]">
            <button type="button" onClick={onOpenTerminal} className={rowClass}>
              <WindowConsoleRegular className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="min-w-0 flex-1">Terminal</span>
              <ChevronRightRegular className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </button>
            <button type="button" onClick={onOpenDisks} className={rowClass}>
              <HardDriveRegular className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="min-w-0 flex-1">Disks</span>
              <ChevronRightRegular className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </button>
          </div>
        </section>
      )}
      <div className="mobile-list-group grid grid-cols-2 divide-x divide-[var(--mobile-divider)]">
        <button type="button" onClick={onLock} className={`${rowClass} justify-center font-semibold`}>
          <LockClosedRegular className="size-4 shrink-0" aria-hidden="true" />Lock
        </button>
        <button type="button" disabled={isLogoutPending} onClick={onLogout} className={`${rowClass} justify-center font-semibold text-status-red`}>
          <SignOutRegular className="size-4 shrink-0" aria-hidden="true" />{isLogoutPending ? "Signing out…" : "Sign out"}
        </button>
      </div>
    </div>
  );
}
