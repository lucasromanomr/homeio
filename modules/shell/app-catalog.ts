import { msg } from "@/lib/i18n/core";
import type { HomeioIconName } from "@/components/icons/icon-assets";

/**
 * The single source of truth for what the desktop can open.
 *
 * The window host, the taskbar and the launcher all read this list, so a
 * desktop app is declared once. Window contents are not here — they close over
 * shell state and live in the shell's window registry, keyed by the same id.
 */

export type DesktopWindowId =
  | "files"
  | "photos"
  | "machines"
  | "machine-console"
  | "settings"
  | "monitor"
  | "notifications"
  | "app-store"
  | "app"
  | "terminal"
  | "disk-manager";

export type DesktopWindowSpec = {
  id: DesktopWindowId;
  /** Title bar text. A window whose title is dynamic overrides it at render. */
  title: string;
  icon: HomeioIconName;
  defaultWidth: number;
  defaultHeight: number;
  /** Second line of this window's entry in the launcher search. */
  commandSubtitle: string;
  /** Shown in the launcher's "Homeio" grid. */
  inLauncher: boolean;
  /** The app lays its own panels on the glass; see Window's `bare`. */
  bare?: boolean;
};

export const DESKTOP_WINDOWS: DesktopWindowSpec[] = [
  {
    id: "files",
    title: msg("Files"),
    icon: "files",
    defaultWidth: 1100,
    defaultHeight: 700,
    commandSubtitle: msg("Folder and file browser"),
    inLauncher: true,
    bare: true,
  },
  {
    id: "photos",
    title: msg("Photos"),
    icon: "folder-pictures",
    defaultWidth: 1392,
    defaultHeight: 782,
    commandSubtitle: msg("Your photos and videos, by date"),
    inLauncher: true,
    bare: true,
  },
  {
    id: "machines",
    title: msg("Machines"),
    icon: "machines",
    defaultWidth: 1100,
    defaultHeight: 782,
    commandSubtitle: msg("Virtual machines, like Home Assistant OS"),
    inLauncher: true,
    bare: true,
  },
  {
    id: "machine-console",
    title: msg("Machine"),
    icon: "machines",
    defaultWidth: 1392,
    defaultHeight: 782,
    commandSubtitle: msg("A virtual machine's screen"),
    inLauncher: false,
    bare: true,
  },
  {
    id: "terminal",
    title: msg("Terminal"),
    icon: "terminal",
    defaultWidth: 980,
    defaultHeight: 620,
    commandSubtitle: msg("Shell and logs"),
    inLauncher: true,
  },
  {
    id: "monitor",
    title: msg("Monitor"),
    icon: "monitor",
    defaultWidth: 1280,
    defaultHeight: 800,
    commandSubtitle: msg("System performance"),
    inLauncher: true,
  },
  {
    id: "app-store",
    title: msg("App Store"),
    icon: "app-store",
    defaultWidth: 1200,
    defaultHeight: 782,
    commandSubtitle: msg("Browse and install apps"),
    inLauncher: true,
    bare: true,
  },
  {
    id: "disk-manager",
    title: msg("Disks"),
    icon: "data-disk",
    defaultWidth: 1240,
    defaultHeight: 760,
    commandSubtitle: msg("Disks and partitions"),
    inLauncher: true,
  },
  {
    id: "settings",
    title: msg("Settings"),
    icon: "settings",
    defaultWidth: 1392,
    defaultHeight: 782,
    bare: true,
    commandSubtitle: msg("System preferences"),
    inLauncher: true,
  },
  {
    id: "notifications",
    title: msg("Notifications"),
    icon: "system",
    defaultWidth: 640,
    defaultHeight: 520,
    commandSubtitle: msg("Activity feed"),
    inLauncher: false,
  },
  {
    id: "app",
    title: msg("App"),
    icon: "apps",
    defaultWidth: 1240,
    defaultHeight: 760,
    commandSubtitle: msg("An installed app"),
    inLauncher: false,
  },
];

export const DESKTOP_WINDOWS_BY_ID = new Map(
  DESKTOP_WINDOWS.map((spec) => [spec.id, spec] as const),
);

/** Always in the taskbar, in this order; other open windows follow a separator. */
export const TASKBAR_PINNED: DesktopWindowId[] = [
  "files",
  "terminal",
  "monitor",
  "app-store",
  "settings",
];
