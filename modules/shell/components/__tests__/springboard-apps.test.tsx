/* @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AppItem } from "@/modules/apps/components/app-grid-presenters";
import type * as AppMenuModule from "@/modules/shell/components/app-menu";

const run = vi.fn();
const openDashboardForApp = vi.fn();

function makeApp(id: string, status = "running"): AppItem {
  return {
    id,
    name: id[0].toUpperCase() + id.slice(1),
    icon: () => null,
    logoUrl: null,
    status,
    condition: null,
    busyAction: null,
    webUiUrl: null,
    webUiPort: 3001,
    updateAvailable: false,
    containerName: id,
  } as unknown as AppItem;
}

let apps: AppItem[] = [];
const proxmox = { id: "l1", name: "Proxmox", url: "https://192.168.1.39:8006", iconUrl: null };
let links = [proxmox];

vi.mock("@/modules/shell/components/app-menu", async (importOriginal) => ({
  ...(await importOriginal<typeof AppMenuModule>()),
  useAppMenu: () => ({
    controller: { apps, openDashboardForApp },
    run,
    isBusy: () => false,
    pinnedApps: [],
    dialogs: null,
  }),
}));

vi.mock("@/hooks/useDesktopLinks", () => ({
  useDesktopLinks: () => ({
    links,
    save: { mutate: vi.fn(), isPending: false, error: null },
    remove: { mutate: vi.fn() },
  }),
}));

const { SpringboardApps } = await import("@/modules/shell/components/springboard-apps");

function renderApps(order: string[] = [], onOpenStore = vi.fn()) {
  render(<SpringboardApps order={order} onOpenApp={vi.fn()} onOpenTerminal={vi.fn()} onOpenStore={onOpenStore} />);
}

describe("SpringboardApps", () => {
  it("opens an app on tap and shows its desktop menu on touch and hold", () => {
    apps = [makeApp("jellyfin")];
    renderApps();
    const button = screen.getByRole("button", { name: /Open Jellyfin/ });
    fireEvent.click(button);
    expect(openDashboardForApp).toHaveBeenCalledWith(apps[0]);
    fireEvent.contextMenu(button);
    fireEvent.click(screen.getByRole("menuitem", { name: /Settings/ }));
    expect(run).toHaveBeenCalledWith(apps[0], "settings");
  });

  it("follows the desktop order and lists link tiles beside the apps", () => {
    apps = [makeApp("jellyfin"), makeApp("immich")];
    renderApps(["link:l1", "immich", "jellyfin"]);
    const names = screen.getAllByRole("button", { name: /^Open / }).map((button) => button.getAttribute("aria-label"));
    expect(names[0]).toMatch(/Proxmox|Immich/);
    expect(names.indexOf(names.find((name) => name?.includes("Immich"))!)).toBeLessThan(
      names.indexOf(names.find((name) => name?.includes("Jellyfin"))!),
    );
  });

  it("greys a stopped app instead of hiding it", () => {
    apps = [makeApp("jellyfin", "stopped")];
    renderApps();
    const button = screen.getByRole("button", { name: /Open Jellyfin/ });
    expect(button.querySelector("[data-grey]")).not.toBeNull();
  });

  it("splits the apps into pages with dots instead of scrolling", () => {
    apps = Array.from({ length: 20 }, (_, index) => makeApp(`app${index}`));
    renderApps();
    // jsdom has no layout: the grid keeps its 4×4 default, so 21 tiles make two pages.
    expect(screen.getByRole("list", { name: "Apps, page 1 of 2" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Page 2" }));
    expect(screen.getByRole("list", { name: "Apps, page 2 of 2" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Page 2" }).getAttribute("aria-current")).toBe("page");
  });

  it("offers the App Store when nothing is installed", () => {
    apps = [];
    links = [];
    const onOpenStore = vi.fn();
    renderApps([], onOpenStore);
    screen.getByText("No apps yet.");
    fireEvent.click(screen.getByRole("button", { name: "Browse the App Store" }));
    expect(onOpenStore).toHaveBeenCalled();
    links = [proxmox];
  });
});
