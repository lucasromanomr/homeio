"use client";

import {
  ArrowClockwise16Filled,
  Dismiss16Filled,
  HeartBroken16Filled,
  Important16Filled,
  Pause16Filled,
} from "@fluentui/react-icons";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { toast } from "sonner";
import { AppTile } from "@/components/icons/homeio-icon";
import { ContextMenu, ContextMenuTrigger } from "@/components/ui/context-menu";
import { useDesktopLinks } from "@/hooks/useDesktopLinks";
import { haptic } from "@/lib/client/haptics";
import { withViewTransition } from "@/lib/client/motion";
import { orderBy } from "@/lib/desktop/appearance";
import { desktopLinkOrderId, type DesktopLink } from "@/lib/shared/contracts/desktop-links";
import { cn } from "@/lib/utils";
import type { AppActionTarget, AppItem } from "@/modules/apps/components/app-grid-presenters";
import type { AppWindowTab } from "@/modules/apps/components/app-window/app-window-model";
import { AppMenuContent, useAppMenu } from "@/modules/shell/components/app-menu";
import { DesktopLinkDialog, DesktopLinkMenuContent, LinkTile, openLink } from "@/modules/shell/components/desktop-link";
import { itemView } from "@/modules/shell/components/launcher";
import { anchorIconMenu } from "@/modules/shell/lib/menu-anchor";
import {
  paginate,
  springboardGrid,
  springboardIconState,
  type SpringboardMark,
} from "@/modules/shell/lib/springboard-icon-state";

type Tile = { id: string; app: AppItem; link?: undefined } | { id: string; link: DesktopLink; app?: undefined };

type Props = {
  /** The desktop's icon order (Settings → Desktop), shared with the handheld Home. */
  order: string[];
  onOpenApp: (target: AppActionTarget, tab: AppWindowTab) => void;
  onOpenTerminal: (target: AppActionTarget) => void;
  onOpenStore: () => void;
};

/**
 * The paged icon grid of the handheld Home: installed apps and link tiles in
 * the desktop's order. Home never scrolls: the grid fits as many rows as the
 * screen has room for and the rest goes to the next page, reached with a
 * sideways swipe or the page dots. Touch and hold an icon for the same menu
 * as a right-click on the desktop.
 */
export function SpringboardApps({ order, onOpenApp, onOpenTerminal, onOpenStore }: Props) {
  const menu = useAppMenu({ onOpenApp, onOpenTerminal });
  const { apps } = menu.controller;
  const { links, remove } = useDesktopLinks();
  const [editingLink, setEditingLink] = useState<DesktopLink | null>(null);
  const [grid, setGrid] = useState({ columns: 4, rows: 4 });
  const [page, setPage] = useState(0);
  const areaRef = useRef<HTMLDivElement>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);

  const tiles: Tile[] = orderBy(
    [
      ...apps.map((app) => ({ id: app.id, app })),
      ...links.map((link) => ({ id: desktopLinkOrderId(link.id), link })),
    ] as Tile[],
    order,
    (tile) => tile.id,
  );

  useEffect(() => {
    const element = areaRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (!width || !height) return;
      const style = getComputedStyle(element);
      const minColumn = Number.parseFloat(style.getPropertyValue("--springboard-min-col")) || 86;
      const minRow = Number.parseFloat(style.getPropertyValue("--springboard-min-row")) || 100;
      const next = springboardGrid(width, height, minColumn, minRow);
      setGrid((previous) => (previous.columns === next.columns && previous.rows === next.rows ? previous : next));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const pages = paginate(tiles, grid.columns * grid.rows);
  const current = Math.min(page, pages.length - 1);

  function goTo(next: number) {
    const target = Math.max(0, Math.min(pages.length - 1, next));
    if (target === current) return;
    haptic("selection");
    // The next page slides in from the side it comes from, as on iOS.
    withViewTransition(target > current ? "page-next" : "page-prev", () => setPage(target));
  }

  function startSwipe(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse") swipe.current = { x: event.clientX, y: event.clientY };
  }

  function endSwipe(event: PointerEvent<HTMLDivElement>) {
    const start = swipe.current;
    swipe.current = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) goTo(current + (dx < 0 ? 1 : -1));
  }

  const linkDialog = editingLink ? (
    <DesktopLinkDialog key={editingLink.id} link={editingLink} open onOpenChange={(open) => !open && setEditingLink(null)} />
  ) : null;

  return (
    <div className="springboard-apps">
      <div
        ref={areaRef}
        className="springboard-pager"
        onPointerDown={startSwipe}
        onPointerUp={endSwipe}
        onPointerCancel={() => {
          swipe.current = null;
        }}
      >
        {tiles.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <p className="springboard-label text-[15px] font-bold">No apps yet.</p>
            <button
              type="button"
              onClick={onOpenStore}
              className="min-h-11 rounded-full bg-accent-fill px-5 text-[15px] font-bold text-white"
            >
              Browse the App Store
            </button>
          </div>
        ) : (
          <ul
            aria-label={pages.length > 1 ? `Apps, page ${current + 1} of ${pages.length}` : "Apps"}
            className="springboard-page"
            style={{
              gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${grid.rows}, minmax(0, 1fr))`,
            }}
          >
            {pages[current].map((tile, index) =>
              tile.link ? (
                <li key={tile.id} className="springboard-app" style={{ "--i": index } as CSSProperties}>
                  <ContextMenu>
                    <ContextMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label={`Open ${tile.link.name}`}
                        onClick={() => openLink(tile.link.url)}
                        onContextMenu={anchorIconMenu}
                        onPointerDown={anchorIconMenu}
                        className="springboard-app-button"
                      >
                        <span className="springboard-icon">
                          <LinkTile link={tile.link} size={64} className="springboard-tile" />
                        </span>
                        <span className="springboard-label springboard-app-name">{tile.link.name}</span>
                      </button>
                    </ContextMenuTrigger>
                    <DesktopLinkMenuContent
                      link={tile.link}
                      onEdit={() => setEditingLink(tile.link)}
                      onRemove={() =>
                        remove.mutate(tile.link.id, {
                          onSuccess: () => toast.success(`${tile.link.name} removed`),
                          onError: (error) => toast.error(error.message),
                        })
                      }
                    />
                  </ContextMenu>
                </li>
              ) : (
                <SpringboardApp key={tile.id} app={tile.app} index={index} menu={menu} />
              ),
            )}
          </ul>
        )}
      </div>
      {pages.length > 1 ? (
        <div role="group" aria-label="App pages" className="springboard-dots">
          {pages.map((_, index) => (
            <button
              key={index}
              type="button"
              aria-label={`Page ${index + 1}`}
              aria-current={index === current ? "page" : undefined}
              onClick={() => goTo(index)}
            >
              <span aria-hidden />
            </button>
          ))}
        </div>
      ) : null}
      {menu.dialogs}
      {linkDialog}
    </div>
  );
}

function SpringboardApp({ app, index, menu }: { app: AppItem; index: number; menu: ReturnType<typeof useAppMenu> }) {
  const view = itemView(app);
  const state = springboardIconState(app);
  const Fallback = app.icon;
  return (
    <li className="springboard-app" style={{ "--i": index } as CSSProperties}>
      <ContextMenu
        onOpenChange={(open) => {
          if (open) haptic("medium");
        }}
      >
        <ContextMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Open ${app.name} (${view.label})`}
            data-app-status={app.status}
            onClick={() => void menu.controller.openDashboardForApp(app)}
            onContextMenu={anchorIconMenu}
            onPointerDown={anchorIconMenu}
            className="springboard-app-button"
          >
            <span className="springboard-icon" data-grey={state.grey || undefined}>
              <AppTile
                src={app.logoUrl}
                size={64}
                className="springboard-tile"
                fallback={<Fallback className="size-9 text-fg-2" />}
              />
              {state.dashed ? <span aria-hidden className="springboard-dashed" /> : null}
              {state.mark ? <StatusMark mark={state.mark} /> : null}
              {app.busyAction ? (
                <span
                  role="progressbar"
                  aria-label={view.label}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={app.busyProgress ?? 0}
                  className="absolute inset-x-[14%] bottom-[12%] h-[5px] overflow-hidden rounded-full bg-black/30"
                >
                  <span
                    className="block h-full rounded-full bg-white transition-[width] duration-500"
                    style={{ width: `${Math.max(4, Math.min(100, app.busyProgress ?? 0))}%` }}
                  />
                </span>
              ) : null}
            </span>
            <span className="springboard-label springboard-app-name">{app.busyAction ? view.label : app.name}</span>
          </button>
        </ContextMenuTrigger>
        <AppMenuContent
          app={app}
          label={app.updateAvailable && view.tone === "ok" ? "Update ready" : view.label}
          tone={view.tone}
          busy={menu.isBusy(app)}
          pinned={menu.pinnedApps.includes(app.id)}
          onAction={(action) => menu.run(app, action)}
        />
      </ContextMenu>
    </li>
  );
}

const MARKS: Record<SpringboardMark, { tone: "amber" | "red" | "neutral"; Glyph: typeof Important16Filled; spin?: boolean }> = {
  degraded: { tone: "amber", Glyph: Important16Filled },
  unhealthy: { tone: "red", Glyph: HeartBroken16Filled },
  crashed: { tone: "red", Glyph: Dismiss16Filled },
  restarting: { tone: "neutral", Glyph: ArrowClockwise16Filled, spin: true },
  processing: { tone: "neutral", Glyph: ArrowClockwise16Filled, spin: true },
  paused: { tone: "neutral", Glyph: Pause16Filled },
};

/** A filled glyph on a coloured disc at the icon's corner, like an iOS badge. */
export function StatusMark({ mark }: { mark: SpringboardMark }) {
  const { tone, Glyph, spin } = MARKS[mark];
  return (
    <span aria-hidden data-status-mark={mark} data-tone={tone} className="springboard-status-mark">
      <Glyph className={cn(spin && "motion-safe:animate-spin")} />
    </span>
  );
}
