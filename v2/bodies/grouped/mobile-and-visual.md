## What this PR does

This PR groups 3 changes that make 2.0 look and work right on small screens and give it continuous corners:

1. **Phones and tablets.** The 2.0 desktop fits iPhone, iPad and Android (browser and Home Screen) without a separate phone UI: safe areas, the on-screen keyboard, turning the phone, windows opening maximized on narrow and touch screens, touch in Files, a key bar in the Terminal, and the host identity kept out of demo mode. A computer renders as before.
2. **Continuous corners (squircles).** Cards, panels, menus, inputs, buttons, windows, app tiles and machine icons get iOS/macOS-style continuous corners: native `corner-shape` on Chromium, a mask fallback on Safari/WebKit. CSS only.
3. **Appearance in a narrow window.** In Settings › Appearance, Accent colour wraps below the wallpapers instead of being drawn on top of them.

Each change is in its own commits, so they can be reviewed one by one:

- Phones and tablets (14 commits):
  - `fix(system): keep the host's identity out of demo mode`
  - `feat(shell): open full screen from the Home Screen and keep zoom off touch screens`
  - `fix(shell): fit the 2.0 desktop to phones and tablets`
  - `fix(files): show the actions button of files and folders on touch screens`
  - `feat(terminal): key bar for touch screens`
  - `fix(settings): let a section title wrap on phones`
  - `fix(apps): keep the App Store search off its sections on a phone`
  - `fix(files): a tap opens files and folders on touch screens; touch and hold shows their menu`
  - `docs(files): how touch opens items and shows their menu`
  - `fix(shell): keep windows, dialogs, menus and the launcher clear of a sideways notch`
  - `fix(shell): keep the desktop in place when the phone turns`
  - `feat(shell): open windows maximized on phones, tablets and narrow screens`
  - `fix(files): touch in the list view`
  - `docs(shell): windows open maximized on phones, tablets and narrow screens`
- Continuous corners:
  - `feat(ui): continuous squircle corners`
  - `feat(ui): continuous corners on legacy surfaces, machine icons and the app sign-in page`
- Appearance:
  - `fix(settings): let Accent colour wrap below the wallpapers in a narrow window`

Based on the current `main` (2.0.0, after #93, the clean-code refactor). The shell changes live in `desktop-shell.tsx` (safe-area insets, `useKeyboardInset`, `useViewportSettle`, the notification/calendar panel area), not in the hooks the refactor split out (`useDesktopLock`, `useDesktopShortcuts`, `usePowerActionCompletionNotice`, `useTaskbarEntries`), so none of those needed changes. New tests sit next to their modules, e.g. `modules/shell/lib/__tests__/terminal-keys.test.ts`, `modules/shell/hooks/__tests__/useKeyboardInset.test.tsx`, `modules/files/components/manager/__tests__/use-touch-entry-press.test.tsx`.

The three changes touch different code except `app/globals.css`, where change 1 adds the safe-area and touch rules and change 2 appends its two `@supports` blocks at the end of the file; they applied without conflicts.

---

### 1. Phones and tablets

Makes the 2.0 desktop work well on iPhone, iPad and Android phones (Safari, Chrome, and added to the Home Screen) **without changing its layout**: no separate phone UI, just targeted fixes where 2.0 broke on a handheld. Every change is keyed to a safe-area inset, a touch pointer, the on-screen keyboard or a narrow/short viewport, so a computer renders exactly as before (the 1440×900 prints below are pixel-identical apart from live metrics). The one thing a computer can notice: in a browser window narrower than 900px, apps now open maximized.

**Home Screen / zoom** (`app/layout.tsx`, `app/manifest.ts`)
- Web app manifest (`display: standalone`) plus `apple-mobile-web-app-capable` / `mobile-web-app-capable` and a `black-translucent` status bar: "Add to Home Screen" / "Install app" opens full screen, with the wallpaper under the status bar instead of a light strip.
- `maximum-scale=1` (2.0 already had `user-scalable=no`) stops iOS zooming into inputs with text under 16px; a `gesturestart` guard cancels the pinch iOS still allows. The guard only acts on `(pointer: coarse) and (hover: none)`, so desktop browsers and a Mac trackpad keep page zoom.

**Safe areas** (`app/globals.css` names `--safe-top/right/bottom/left`, `--taskbar-bottom`, `--window-bottom`; all 0 on a computer)
- Taskbar no longer sits on the home indicator or under a notch held sideways.
- Demo badge, sign-in header, widgets, notification centre, calendar and windows stay below the status bar.
- A window that fills the screen on a phone held sideways sits between the notch/Dynamic Island insets, with the wallpaper showing beside it, instead of running under the notch.
- Dialogs and alert dialogs size themselves inside the insets. Context menus, dropdown menus and popovers grow their collision padding by the insets (`lib/client/safe-area.ts`, `collisionPaddingWithSafeArea`), so a menu opened near the notch stays clear of it. The launcher, desktop icons and the update reminder keep clear of the side insets too.

**Turning the phone** (`modules/shell/hooks/useViewportSettle.ts`)
- Safari fires `resize` while it is still rotating the page, with the old size and insets, and can leave the page scrolled sideways. Windows kept a size fitted to the old screen and the desktop sat shifted under the notch. On a turn the hook scrolls back to the origin and sends `resize` again once Safari settles (80/300/700 ms). Used by the desktop and the sign-in screen.
- The desktop page itself never scrolls (`overflow: hidden` on `html`/`body` while the shell is shown).

**Narrow and short screens**
- Windows open maximized when the screen is under 900px wide, or on a touch screen whose short side is at most 1024px (every iPad, either way up): a floating window there only left a strip of desktop around it too small to use. Restore still gives the floating window back. With a mouse at 900px or wider nothing changes (`opensMaximized()` in `modules/shell/components/window.tsx`).
- Taskbar: the apps island pushed the clock and notification button off a 393px screen. It now scrolls sideways; below 640px the clock button steps aside (the phone shows the time in its status bar).
- Notification centre and calendar (fixed 420px) were clipped at 393px; they now fit, and scroll when a phone is held sideways.
- Windows also fill the screen below 500px tall (phone landscape, where floating windows overlapped the taskbar).
- In a full-screen window, title-bar tabs (Monitor, App Store, Terminal) move to a row under the title bar; they used to be drawn over the minimize/close buttons. The App Store search gets its own line there.
- Sign-in: the clock wrapped to two lines and ran off the left edge (portrait) or over the password field (landscape); it is one line on phones and hidden when there is no room.
- Desktop tour bubble no longer starts off the left edge of a phone.
- Settings section titles may wrap to two lines on phones instead of being cut to one.

**On-screen keyboard** (`useKeyboardInset`)
- iOS Safari and Chrome on Android (108+) cover the page instead of resizing it. The hook reads `visualViewport` and sets `--keyboard-inset`: the shell ends where the keyboard starts and hides the taskbar, dialogs centre in the remaining space (and scroll if taller), the sign-in form sits above the keyboard.
- The inset only counts while a text field has focus, and is measured again after a turn or when the field loses focus, so the gap Safari leaves between the two viewports during a rotation is not taken for a keyboard (it used to shrink the whole shell).

**Touch**
- Files: a tap opens a file or folder (there is no double-click on a touch screen), and touch and hold shows the same menu as a right-click (`modules/files/components/manager/use-touch-entry-press.ts`: iOS Safari never fires `contextmenu` for a long press, so a timer sends one). While items are selected, a tap adds or removes an item instead; after a long-press menu closes, the next tap opens again. The mouse keeps click to select and double-click to open.
- File/folder `⋯` actions (and Google Drive copy/delete) were hover-only; they stay visible under a coarse pointer.
- Files list view: the list no longer shrinks to the visible height and cuts its rows off (a phone held sideways showed only the header); it scrolls. A finger on the background scrolls instead of starting a rubber-band selection, and a cancelled press no longer clears the selection. On a phone the folder name keeps at least 13rem and the toolbar buttons move to their own row.
- Window buttons are 40px under a finger (34px with a mouse).
- No tap highlight, no double-tap delay, no whole-page rubber-band; no iOS callout/selection on long-press context-menu targets (Radix already opens the menu on long press).
- Terminal: on touch screens a key bar with Esc, Tab, Ctrl, Alt, arrows and `| ~ / -` replaces the status line (sticky Ctrl/Alt; arrows follow the program's cursor mode). Without it a phone could not interrupt a command, complete a path or leave vim.

**Demo mode** (separate commit, `lib/server/modules/system/demo-host.ts`): Settings › General, server info, metrics and the first-run page showed the real host name, kernel, serial numbers and network addresses in demo mode; they now report a placeholder host (`homeio`, Debian 12, kernel 6.1.0).

**Docs:** `doc/modules/shell.md` (new "Phones And Tablets" section), `doc/modules/files.md` (new "Touch" section), `doc/modules/system.md` (`demo-host.ts`). No API change, no database migration.

How the prints were made: production build, `DEMO_MODE=true`, Playwright. Chromium gets real `env(safe-area-inset-*)` values through the DevTools command `Emulation.setSafeAreaInsetsOverride` (iPhone portrait 59/34, landscape 59 left/right + 21 bottom, iPhone SE 20 top, iPad 24/20). Playwright WebKit has no such override, so its prints have zero insets; Linux WebKit also does not draw `backdrop-filter`, so glass looks flat there. The keyboard can't be shown headless; the dialog prints show a focused input.

---

### 2. Continuous corners (squircles)

Gives the interface continuous corners (squircles), like iOS and macOS, instead of circular arcs: cards, panels, menus, popovers, inputs, buttons, windows, app tiles and machine icons, on the desktop and on phones and tablets. Pills and circles (`rounded-full`) stay round.

It is CSS only, plus a class on two icon components. No component markup, API or migration changes.

**How it works** (`app/globals.css`, the block at the end of the file)

- **Browsers with `corner-shape`** (Chromium-based: Chrome, Edge, and the Homeio PWA on Android/desktop): inside `@supports (corner-shape: squircle)`, every element with one of the radius classes used in the app (`rounded-sm` … `rounded-3xl`, `rounded-tile/control/card/widget/panel`, and the `rounded-[Npx]` / `rounded-[var(…)]` values in use) gets `corner-shape: squircle`. A squircle of radius r looks about as round as a circle of r / 1.5, so the radius is multiplied by 1.5 and every corner keeps its visual size. Borders, shadows and focus rings follow the shape natively.
- **WebKit** (Safari, every browser on iPhone and iPad), which has no `corner-shape`: inside `@supports not (corner-shape: squircle)`, the same elements are clipped with a 9-slice `-webkit-mask-box-image` of a squircle, `public/images/squircle-corners.svg` (one static 100×100 path). The mask slice is the radius × 1.6 (`--sq-mask`); the element keeps its ordinary `border-radius` for the border line.
- **Shadows on WebKit**: a mask also cuts away an outer `box-shadow`. So on WebKit:
  - elements with a `shadow-*` class (other than `shadow-none`), `role="dialog"` / `role="alertdialog"`, and the focused (`:focus-visible`) element are not masked and keep plain rounded corners, so their shadow or focus ring stays visible;
  - floating layers rendered by Radix (menus, popovers, selects, tooltips) are masked anyway, and the shadow moves to their `[data-radix-popper-content-wrapper]` as `filter: drop-shadow(...)`, which follows the masked shape.
- **What keeps plain corners everywhere**: `rounded-full`; shapes rounded on some sides only (`rounded-t-*`, `rounded-l-*`, …, not in the selector list); and any element whose radius changes with a variant (`md:rounded-…`, `hover:rounded-…`), excluded with `:not([class*=":rounded"])`, because the 1.5× radius would fight the variant.
- **Surfaces that set their radius in CSS**: the legacy `.system-*-surface` classes get the same treatment explicitly.
- **App tiles and machine icons** set their radius inline (`size × 0.3`). `AppTile` (`components/icons/homeio-icon.tsx`) and the machine OS logo (`modules/machines/components/machines-app.tsx`) add a `homeio-app-tile` class and a `--tile-r` variable, so on `corner-shape` browsers they get `corner-shape: squircle` and the 1.5× radius. On WebKit they keep plain corners (they carry a shadow).
- **App sign-in page** (`lib/server/modules/integrations/app-gate-page.ts`, the standalone page in front of protected apps): logo, inputs, button and error box get `corner-shape: squircle` in an `@supports` rule.
- **Other browsers** (Firefox has neither `corner-shape` nor `-webkit-mask-box-image`): corners stay circular as today. The only change there is that Radix popper content drops its `box-shadow` and takes the equivalent `drop-shadow` from its wrapper, which looks the same.

**Performance**

On Chromium the shape is drawn natively by the browser, like any border radius. On WebKit each masked element is painted through the mask image, which costs more than a plain radius; the image is one small SVG, loaded once and cached, and elements with shadows, dialogs and focused elements are not masked. I have not profiled it; if it shows on older iPads, the WebKit block can be removed on its own (below) without touching Chromium.

**How to turn it off or verify**

There is no setting. Everything is in the two `@supports` blocks at the end of `app/globals.css` (plus the one rule in `app-gate-page.ts`): deleting the `@supports not (corner-shape: squircle)` block removes only the WebKit mask, deleting both returns to circular corners. In DevTools, an element with e.g. `rounded-card` shows `corner-shape: squircle` and a radius of `calc(var(--r-card) * 1.5)` in Chrome, and `-webkit-mask-box-image: url("/images/squircle-corners.svg") …` in Safari.

How to verify: open the same server in Chrome and in Safari (or an iPhone), and compare Settings, the App Store and a context menu in Files. Corners of cards, the dock, buttons and the menu should be continuous in both; the menu keeps its shadow in Safari.

---

### 3. Appearance: Accent colour in a narrow window

In **Settings › Appearance › Wallpaper and colour**, when the Settings window is narrower than about 560px, the **Accent colour** row was drawn on top of the wallpapers and the two labels overlapped.

The Wallpaper column is `flex-1`, which in Tailwind is `flex: 1 1 0%`: a zero basis, so the row never wrapped and the column just shrank under the Accent colour block. It now has `basis-64` (16rem), so in a narrow window Accent colour wraps below the wallpapers, and in a wide one the layout is unchanged.

One line in `modules/settings/components/sections/appearance-section.tsx`. No API or migration.

## Type of change

- [x] Bug fix
- [x] New feature
- [ ] Refactor
- [ ] Docs / chore

## Checklist

- [x] `npm run test` passes (346 files, 1872 tests)
- [x] `npm run lint` passes (0 errors; the 197 warnings all come from the `complexity` / `max-lines-per-function` rules and unused vars already reported on `main`. This PR adds no new warning; a few functions that were already over the limit get a little longer: `DesktopShellInner`, `SignInScreen`, `InteractiveTerminal`, `Window`, `FileManager`)
- [x] If UI change — screenshot or description of how to verify included below

Also checked on the combined branch: `npx tsc --noEmit` clean, `npm run build` passes.

## Screenshots (if applicable)

### 1. Phones and tablets

iPhone 393×852 (Chromium, simulated safe areas)

| | Before | After |
|---|---|---|
| Desktop | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/before-chromium-iphone-home.png) | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/after-chromium-iphone-home.png) |
| Sign-in | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/before-chromium-iphone-signin.png) | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/after-chromium-iphone-signin.png) |
| Tour | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/before-chromium-iphone-tour.png) | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/after-chromium-iphone-tour.png) |
| Files | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/before-chromium-iphone-files.png) | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/after-chromium-iphone-files.png) |
| Monitor | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/before-chromium-iphone-monitor.png) | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/after-chromium-iphone-monitor.png) |
| App Store | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/before-chromium-iphone-appstore.png) | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/after-chromium-iphone-appstore.png) |
| Notifications | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/before-chromium-iphone-notifications.png) | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/after-chromium-iphone-notifications.png) |
| Dialog, input focused | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/before-chromium-iphone-dialog.png) | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/after-chromium-iphone-dialog.png) |

iPhone held sideways 852×393

| | Before | After |
|---|---|---|
| Sign-in | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/before-chromium-iphone-land-signin.png) | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/after-chromium-iphone-land-signin.png) |
| Files | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/before-chromium-iphone-land-files.png) | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/after-chromium-iphone-land-files.png) |
| Monitor | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/before-chromium-iphone-land-monitor.png) | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/after-chromium-iphone-land-monitor.png) |
| Notifications | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/before-chromium-iphone-land-notifications.png) | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/after-chromium-iphone-land-notifications.png) |

Small phone 320×568, iPad 1180×820, Safari engine

| | Before | After |
|---|---|---|
| 320 Monitor | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/before-chromium-se-monitor.png) | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/after-chromium-se-monitor.png) |
| 320 Sign-in | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/before-chromium-se-signin.png) | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/after-chromium-se-signin.png) |
| iPad landscape Files | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/before-chromium-ipad-land-files.png) | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/after-chromium-ipad-land-files.png) |
| iPad landscape Notifications | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/before-chromium-ipad-land-notifications.png) | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/after-chromium-ipad-land-notifications.png) |
| WebKit iPhone App Store | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/before-webkit-iphone-appstore.png) | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/after-webkit-iphone-appstore.png) |

iPhone held sideways, after the later safe-area change: a filling window stays clear of the notch on both sides and the wallpaper shows beside it (Chromium, simulated insets):

<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/iphone-deitado-files.png" width="600">

The before/after table above was taken before the last four commits (sideways notch, rotation, maximized windows, Files list on touch); the window-placement and Files list changes are not in those prints. To check them: open Files on a phone or a 1024px-wide touch screen (it opens maximized), turn the phone both ways (the desktop and the window stay in place, no sideways scroll, no blank band at the bottom), switch Files to the list view held sideways and scroll it with a finger, and touch and hold a file for its menu.

Desktop 1440×900 — unchanged

| Before | After |
|---|---|
| ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/before-chromium-desktop-home.png) | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/after-chromium-desktop-home.png) |
| ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/before-chromium-desktop-monitor.png) | ![](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/mobile-polish/after-chromium-desktop-monitor.png) |

The full set (Chromium and WebKit × iPhone, iPhone landscape, 320×568, iPad portrait/landscape, desktop × sign-in, tour, desktop, Files, Settings, Monitor, App Store, notifications, dialog) is in `screenshots/v2/mobile-polish/`.

### 2. Continuous corners

Taken in demo mode on a build of my fork that includes this change (the version label reads 2.0.1-beta.6; English UI). Desktop at 1440×900, 2× scale; phone at iPhone width.

Chromium (native `corner-shape`), Settings:
<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/squircle/b6-chromium-desktop-settings.png" width="720">

WebKit (mask fallback), Settings:
<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/squircle/b6-webkit-desktop-settings.png" width="720">

Context menu in Files, Chromium and WebKit (in WebKit the shadow comes from the popper wrapper):
<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/squircle/b6-chromium-desktop-menu.png" width="720">
<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/squircle/b6-webkit-desktop-menu.png" width="720">

App Store, Chromium and WebKit:
<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/squircle/b6-chromium-desktop-store.png" width="720">
<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/squircle/b6-webkit-desktop-store.png" width="720">

Phone width, Chromium and WebKit (Settings, App Store, menu):
<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/squircle/b6-chromium-iphone-settings.png" width="260"> <img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/squircle/b6-webkit-iphone-settings.png" width="260">
<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/squircle/b6-chromium-iphone-store.png" width="260"> <img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/squircle/b6-webkit-iphone-store.png" width="260">
<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/squircle/b6-chromium-iphone-menu.png" width="260"> <img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/squircle/b6-webkit-iphone-menu.png" width="260">

### 3. Appearance

How to verify: open Settings › Appearance and make the Settings window narrow (under about 560px wide, or open it on a phone-width browser). Accent colour sits below the wallpapers, with nothing overlapping. At full width it stays beside them as before.
