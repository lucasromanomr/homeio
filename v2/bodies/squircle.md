## What this PR does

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

## Type of change

- [ ] Bug fix
- [x] New feature
- [ ] Refactor
- [ ] Docs / chore

## Checklist

- [x] `npm run test` passes (1796 tests in 329 files)
- [x] `npm run lint` passes (0 errors, 24 existing warnings)
- [x] If UI change — screenshot or description of how to verify included below

Also checked: `npx tsc --noEmit` clean, `npm run build` passes.

How to verify: open the same server in Chrome and in Safari (or an iPhone), and compare Settings, the App Store and a context menu in Files. Corners of cards, the dock, buttons and the menu should be continuous in both; the menu keeps its shadow in Safari.

## Screenshots (if applicable)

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
