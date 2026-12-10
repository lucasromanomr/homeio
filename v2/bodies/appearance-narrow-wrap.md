## What this PR does

In **Settings › Appearance › Wallpaper and colour**, when the Settings window is narrower than about 560px, the **Accent colour** row was drawn on top of the wallpapers and the two labels overlapped.

The Wallpaper column is `flex-1`, which in Tailwind is `flex: 1 1 0%`: a zero basis, so the row never wrapped and the column just shrank under the Accent colour block. It now has `basis-64` (16rem), so in a narrow window Accent colour wraps below the wallpapers, and in a wide one the layout is unchanged.

One line in `modules/settings/components/sections/appearance-section.tsx`. No API or migration.

## Type of change

- [x] Bug fix
- [ ] New feature
- [ ] Refactor
- [ ] Docs / chore

## Checklist

- [x] `npm run test` passes (1796 tests in 329 files)
- [x] `npm run lint` passes (0 errors, 24 existing warnings)
- [x] If UI change — screenshot or description of how to verify included below

Also checked: `npx tsc --noEmit` clean, `npm run build` passes.

## Screenshots (if applicable)

How to verify: open Settings › Appearance and make the Settings window narrow (under about 560px wide, or open it on a phone-width browser). Accent colour sits below the wallpapers, with nothing overlapping. At full width it stays beside them as before.
