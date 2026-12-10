## What this PR does

> Merge this one first: the network and files PR (SMB sharing, main connection and Wi-Fi, network paths, media playback) is stacked on this branch and builds on its i18n layer (their new UI strings go through `t()` and are added to the catalogs from here).

Makes the **Language** setting in **Settings › General** change the interface itself, not only dates. Based on the current `main` (2.0.0, after the `refactor/clean-code` merge). 2.0 already let you pick a language, but every label, button and message stayed in English. With this PR the whole 2.0 UI is available in **Português (Brasil)**, **Português (Portugal)**, **Español**, **Français** and **Deutsch**. English (US/UK) stays the default.

**How it works**
- A small i18n layer in `lib/i18n/` with no new dependency. The English text in the code is the key, so a missing translation falls back to the English you already see today.
- Components call `const t = useT()` and write `t("Save")` or `t("Open {name}", { name })`. Constants defined outside a component are marked with `msg("…")` and translated where they are shown.
- One catalog per language in `lib/i18n/messages/<lang>.ts`, 2,979 strings each. pt-PT is written in European Portuguese (ecrã, ficheiro, transferir, palavra-passe…), not copied from pt-BR.
- The chosen language is kept in the desktop preferences and in a `homeio.lang` cookie. The root layout reads the cookie, so the first paint is already in the right language (no flash of English) and `<html lang>` matches. Switching takes effect immediately, without a reload.
- Shared links (`/s/<token>`) have no account to read a preference from, so they follow the visitor's `Accept-Language`.
- Dates, times, relative times and numbers that 2.0 already formats with `Intl`/`toLocale*` now use the interface language. The calendar (react-day-picker) and date-fns get the matching locale.

**Follows the clean-code layout of 2.0**
- The Settings strings sit in the per-section hooks under `modules/settings/hooks/backend/` (`useBackupSection`, `useUpdatesSection`, `useGeneralSection`, `useNetworkSection`, `useDockerSection`, `useStorageSection`), the desktop shell's in `modules/shell/hooks/` (`usePowerActionCompletionNotice`, `useDesktopLock`, `useTaskbarEntries`), and Photos' in the split components (`photos-model.ts`, `photos-sidebar.tsx`, `photo-grids.tsx`, `photo-viewer.tsx`, `photos-controls.tsx`).
- The container takeover added in 2.0 is translated too: "Manage with Homeio…" and "Remove…" in a container's menu, `adopt-container-dialog.tsx`, `remove-container-dialog.tsx`, the "Taking over…" status and its toasts. Sentences with a code span inside (a folder, a container name, `docker compose up`) stay one key and put the element in with `withNodes`.

**What is not translated, on purpose**
- Names that belong to the user or the system: Wi-Fi SSIDs, host names, USB labels, folder and file names, app names and descriptions from the app stores, container logs.
- Text produced by the server (API error messages, server-side notification text). The UI still shows it as it arrives. Client-side notifications store the English template and its values, so they render in the current language, including after a language change.

**Catalog test**
- `lib/i18n/__tests__/i18n.test.ts` scans `app/`, `components/`, `hooks/`, `lib/` and `modules/` for every `t()` / `msg()` call with a literal string.
- It fails when a string is missing from any catalog (naming the catalog, the key and the file that uses it), when a catalog keeps a string the code no longer uses, and when a translation drops or renames a `{placeholder}`.
- So a PR that adds UI text without translations, or leaves stale ones behind, is caught in CI.

**Docs**
- New `doc/i18n.md`: how it works, how to add a string, the rules (what never goes through `t()`), the catalog test, how to add a language, and the tone for each language.
- `doc/README.md` links it. The PR checklist in `doc/contributing.md` gains one line for user-visible text.

**Fixes found on the way**
- The desktop tour showed its step titles and bodies untranslated (they were marked but never passed through `t()`).
- Settings › General built "16.9 GB memory · 6 disks" and "45.0 GB free" from English string pieces. They now use templates.

**Notes for review**
- The root layout now reads a cookie, so Next renders every page dynamically (`ƒ` in the build output). These pages already depended on the session, so in practice nothing that was cached before is uncached now.
- Not changed: the compact uptime strings in the desktop widgets ("1h 53m") and the byte sizes from `formatFileSize` / `toFixed` keep the `.` decimal separator ("45.0 GB"), as in 2.0.
- There is no database migration and no API change.

## Type of change

- [ ] Bug fix
- [x] New feature
- [ ] Refactor
- [ ] Docs / chore

## Checklist

- [x] `npm run test` passes (341 files, 1859 tests; includes the catalog test)
- [x] `npm run lint` passes (0 errors; the 197 warnings, from the complexity and function-length rules, are the same ones already on `main`, no new ones); `npx tsc --noEmit` and `npm run build` pass
- [x] If UI change — screenshot or description of how to verify included below

**How to verify**
1. Open **Settings › General › Language** and pick **Português (Brasil)**. The whole desktop switches at once.
2. Reload: the first paint is already in Portuguese.
3. Open Files, Monitor and Settings and check the labels, the dates ("qua., 9 de dez.") and the empty states.
4. Pick **Deutsch** or **Français** and check that long labels still fit.
5. Open a shared link in a private window with the browser set to Spanish: the page is in Spanish.

## Screenshots (if applicable)

Settings › General with the Language setting, in pt-BR:

![Settings, General, Language in Portuguese](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/i18n/settings-general-language-pt-br.png)

Desktop:

![Desktop in pt-BR](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/i18n/desktop-pt-br.png)

Files:

![Files in pt-BR](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/i18n/files-pt-br.png)

Monitor:

![Monitor in pt-BR](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/i18n/monitor-pt-br.png)

Settings › Appearance:

![Settings, Appearance in pt-BR](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/i18n/settings-appearance-pt-br.png)
