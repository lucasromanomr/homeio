# Desktop Shell And Terminal UI

## Purpose

The shell renders Homeio as a desktop-style UI with a dock, windows, command palette, lock screen, status bar, reboot/update overlays, and terminal window.

## Locations

- Server-side terminal WebSocket: `lib/server/modules/terminal/websocket-server.ts`
- Server-side terminal command endpoint: `lib/server/modules/terminal/service.ts`
- Client-side: `modules/shell/`
- Shared UI: `components/providers/`, `lib/ui/surface-tokens.ts`

## Key Files

| File | Role |
|---|---|
| `modules/shell/components/desktop-shell.tsx` | Main shell and window wiring |
| `modules/shell/components/dock.tsx` | Dock item definitions and rendering |
| `modules/shell/components/window.tsx` | Window component |
| `modules/shell/components/command-palette.tsx` | Command palette |
| `modules/shell/components/terminal.tsx` | Terminal window: xterm.js on the `/api/terminal` PTY, falls back to the command terminal |
| `hooks/useShellLayout.ts` | `useShellLayout()`: `desktop`, `phone` or `tablet`; sets `html[data-handheld]` |
| `modules/shell/components/mobile-home.tsx` | Handheld Home: wallpaper, status row, widgets, paged apps, Dock |
| `modules/shell/components/springboard.tsx` | Handheld status row, Dock, home indicator, wallpaper painting |
| `modules/shell/components/springboard-apps.tsx` | Paged app and link grid of the handheld Home, with the desktop menus on touch and hold |
| `modules/shell/lib/springboard-icon-state.ts` | Icon state (grey, status mark) and grid/page arithmetic |
| `modules/shell/lib/menu-anchor.ts` | Where an icon menu opens on a handheld (under the icon, kept on screen) |
| `modules/shell/components/terminal-key-bar.tsx` | Esc/Tab/Ctrl/Alt/arrows row above the on-screen keyboard |
| `app/handheld.css` | All handheld layout, iOS menus, motion and safe areas |
| `modules/shell/components/command-terminal.tsx` | Command terminal (allowlisted one-off commands) |
| `lib/server/modules/terminal/websocket-server.ts` | `/api/terminal` WebSocket PTY |
| `lib/server/modules/terminal/service.ts` | Allowlisted command execution endpoint |
| `lib/server/modules/terminal/availability.ts` | Whether the PTY loaded in this process |

## Handheld layout

`useShellLayout()` picks the layout from the window, not the device:
`phone` below 48rem wide (an iPad app in Split View is a phone too), `tablet`
for a coarse pointer with no hover from 40rem × 37.5rem up, `desktop`
otherwise. The same `DesktopShell` renders both; on a handheld:

- Home (`MobileHome`) replaces the desktop icons, widgets, menu bar and
  taskbar. It never scrolls: apps that do not fit go to the next page. The
  icon order is the desktop's (Settings → Desktop), link tiles included. The
  Dock holds the taskbar's pinned apps.
- Every window is full-screen (`Window` with `handheld`), with the app's title,
  Close and a home indicator; swiping it up or Close goes back Home. The
  header's leading and centre slots still take the Back buttons and tabs a
  window portals there.
- A touch and hold opens the same Radix context menu as a right-click,
  restyled as an iOS menu in `app/handheld.css`. It opens under the icon and
  is moved sideways to stay on screen (`modules/shell/lib/menu-anchor.ts`),
  since Radix only flips a context menu and a 300 px menu fits on neither side
  of an icon in the middle of a phone.
- The desktop tour does not run; windows open and close with View
  Transitions (`lib/client/motion.ts`), and animations follow the desktop
  animation setting and `prefers-reduced-motion`.
- `lib/client/native.ts` talks to a native wrapper when one injects Capacitor
  plugins (status bar, back button, keep awake, share) and falls back to web
  APIs; `lib/client/haptics.ts` does the same for haptics.

Rounded corners use `corner-shape: squircle` where the browser has it; WebKit
gets a `-webkit-mask-box-image` 9-slice of `public/images/squircle-corners.svg`
(see the end of `app/globals.css`). The mask also clips `box-shadow`, so a
shadowed element is left unmasked and menus get their shadow from the popper
wrapper.

## Public API

- Components: `DesktopShell`, `Dock`, `Window`, `CommandPalette`, `Terminal`, `CommandTerminal`, `LockScreen`
- Hooks: `useShellLayout()`, `useIsHandheld()`, `useDesktopAppearance()`, `useRebootRecovery()`, `useResolvedWallpaper()`, `useTerminalCommand()`, `useTerminalStatus()`
- Server: `initializeWebSocketServer()`, `executeTerminalCommand()`

## Contracts

- `lib/shared/contracts/terminal.ts`

## Database Tables

Shell state is mostly localStorage-backed through `lib/desktop/`. Terminal has no table.

## API Routes Owned

- WebSocket `/api/terminal` handled in `server.ts` upgrade path
- `POST /api/v1/terminal/execute`
- `GET /api/v1/terminal/status` (whether the PTY terminal is available)

## Known Issues

- `modules/shell/components/desktop-shell.tsx` is over 900 lines and owns too many concerns.
- Window state is spread across multiple `useState` arrays.
- The WebSocket terminal is a full PTY shell (a login shell as the server's user, root on a direct install); the command allowlist applies only to `POST /api/v1/terminal/execute`, which the window uses only where node-pty cannot load (the Alpine Docker image) or in demo mode.
- The WebSocket handshake is refused unless its `Origin` matches `Host` / `X-Forwarded-Host`.
- `WEBSOCKET_ENABLED` exists in env schema but is not used by the audited terminal WebSocket path.

## How To Extend

To add a new desktop window:

1. Add the feature component under `modules/<feature>/`.
2. Add dock metadata in `modules/shell/components/dock.tsx` if it belongs in the dock.
3. Wire window state/rendering in `modules/shell/components/desktop-shell.tsx`.
4. Add command palette entries in `modules/shell/components/command-palette.tsx` if needed.
5. Keep shell changes minimal; flag refactor risk if extending `desktop-shell.tsx` substantially.
