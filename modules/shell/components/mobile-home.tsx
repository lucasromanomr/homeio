"use client";

import { useSyncExternalStore } from "react";
import type { DesktopWidgetId } from "@/lib/desktop/appearance";
import type { AppActionTarget } from "@/modules/apps/components/app-grid-presenters";
import type { AppWindowTab } from "@/modules/apps/components/app-window/app-window-model";
import type { DesktopWindowId } from "@/modules/shell/app-catalog";
import type { ShellLayout } from "@/hooks/useShellLayout";
import { SpringboardApps } from "@/modules/shell/components/springboard-apps";
import {
  SpringboardDock,
  SpringboardStatusRow,
  usePullDown,
  type DockApp,
} from "@/modules/shell/components/springboard";
import { DesktopWidgets } from "@/modules/system/components/desktop-widgets";
import { MobileServerSummary } from "@/modules/system/components/mobile-server-summary";

/** iPad held sideways: the widgets move to a column on the right, like the desktop. */
const WIDGET_COLUMN_QUERY = "(orientation: landscape) and (width >= 64rem)";

function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (callback) => {
      if (typeof window.matchMedia !== "function") return () => undefined;
      const media = window.matchMedia(query);
      media.addEventListener?.("change", callback);
      return () => media.removeEventListener?.("change", callback);
    },
    () => (typeof window.matchMedia === "function" ? window.matchMedia(query).matches : false),
    () => false,
  );
}

type Props = {
  layout: Exclude<ShellLayout, "desktop">;
  wallpaperUrl: string;
  username: string;
  serverName?: string;
  isDemoMode: boolean;
  unreadCount: number;
  widgetsEnabled: boolean;
  widgetOrder: DesktopWidgetId[];
  hiddenWidgets: DesktopWidgetId[];
  appOrder: string[];
  openIds: readonly string[];
  dockApps: DockApp[];
  onSearch: () => void;
  onOpenNotifications: () => void;
  onOpenAccount: () => void;
  onLock: () => void;
  onSignOut: () => void;
  onOpenTool: (id: DesktopWindowId) => void;
  onOpenWidget: (target: "files" | "monitor" | "launcher" | "backups") => void;
  onOpenStorage: () => void;
  onOpenApp: (target: AppActionTarget, tab: AppWindowTab) => void;
  onOpenTerminal: (target: AppActionTarget) => void;
  onSelectDockApp: (appId: string) => void;
};

/**
 * Home on a phone or a tablet, in the shape of an iOS / iPadOS springboard:
 * the wallpaper, a status row, widgets, the paged app grid and a glass Dock.
 * The page never scrolls; tools open full screen over it.
 */
export function MobileHome(props: Props) {
  const { layout } = props;
  const widgetColumn = useMediaQuery(WIDGET_COLUMN_QUERY) && layout === "tablet";
  const pull = usePullDown(props.onSearch);

  const widgets = !props.widgetsEnabled ? null : layout === "phone" ? (
    <MobileServerSummary onOpenMonitor={() => props.onOpenTool("monitor")} onOpenStorage={props.onOpenStorage} serverName={props.serverName} />
  ) : (
    <DesktopWidgets
      hideApps
      order={props.widgetOrder}
      hidden={props.hiddenWidgets}
      onOpen={props.onOpenWidget}
      className={widgetColumn ? "w-full grid-cols-2" : "w-full grid-cols-4"}
      maxCells={widgetColumn ? 6 : 4}
    />
  );

  return (
    <div
      className="springboard"
      data-layout={layout}
      data-widget-column={widgetColumn || undefined}
      style={{ backgroundImage: `url('${props.wallpaperUrl}')` }}
      {...pull}
    >
      <SpringboardStatusRow
        username={props.username}
        isDemoMode={props.isDemoMode}
        unreadCount={props.unreadCount}
        onSearch={props.onSearch}
        onOpenNotifications={props.onOpenNotifications}
        onOpenAccount={props.onOpenAccount}
        onLock={props.onLock}
        onSignOut={props.onSignOut}
      />
      {widgets ? <div className="springboard-widgets">{widgets}</div> : null}
      <SpringboardApps
        order={props.appOrder}
        onOpenApp={props.onOpenApp}
        onOpenTerminal={props.onOpenTerminal}
        onOpenStore={() => props.onOpenTool("app-store")}
      />
      <div className="springboard-dock-row">
        <SpringboardDock
          openIds={props.openIds}
          onSelect={props.onOpenTool}
          apps={layout === "tablet" ? props.dockApps.slice(0, 4) : []}
          onSelectApp={props.onSelectDockApp}
        />
      </div>
    </div>
  );
}
