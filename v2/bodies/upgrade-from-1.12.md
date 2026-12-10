## What this PR does

Two problems found while testing an upgrade from a 1.12.1 database and install to 2.0, and one doc update.

**1. A 1.x accent colour falls back to blue**

2.0 replaced the 1.x accent palette and only migrated the old default orange (`#FF6000`). Any other accent a user had picked in 1.x (Violet, Teal, Green, …) is not a valid 2.0 accent, so after the upgrade it fell back to the default blue. Each 1.x accent now moves to the closest 2.0 accent:

| 1.x accent | 2.0 accent |
|---|---|
| Teal `oklch(0.72 0.14 190)` | Green `#16A34A` |
| Blue `oklch(0.65 0.2 250)` | Blue `#1A66E0` |
| Green `oklch(0.72 0.18 155)` | Green `#16A34A` |
| Amber `oklch(0.78 0.15 80)` | Orange `#E36A0B` |
| Rose `oklch(0.65 0.2 10)` | Red `#D93A3A` |
| Violet `oklch(0.6 0.2 300)` | Violet `#7C4DDB` |

The old default orange still moves to the new default. The mapping lives in `sanitizeAppearanceSettings` (`lib/desktop/appearance.ts`), so it applies when the stored settings are read; nothing is rewritten in the database.

**2. A rollback leaves the database on the new schema**

When an update fails after the migrations ran (for example the build fails), `scripts/update.sh` rolls the code back, but the database stayed migrated. The previous version then starts on a newer schema, which works only as long as every migration happens to be backwards compatible.

`update.sh` now:
- before `npm run db:init`, saves `pg_dump --format=custom` of `DATABASE_URL` to `database.dump` in the release backup (`/var/backups/home-server/releases/<timestamp>/`);
- in `rollback_release`, if the migrations had started, restores it with `psql --single-transaction -v ON_ERROR_STOP=1`: it drops the tables in the `public` and `drizzle` schemas, then replays `pg_restore --no-owner --no-acl`. Tables are dropped first because a newer table may reference an older one. If anything fails, the transaction leaves the database as it was and the script prints where the dump is.

A dump that cannot be taken (no `pg_dump`, or a client older than the server) only prints a warning and the update continues, as before. It needs `HOMEIO_CREATE_BACKUP` (on by default), and `HOMEIO_BACKUP_DATABASE=false` turns it off.

This only protects future updates: the jump from 1.12 to 2.0 is run by the `update.sh` already installed on the 1.12 server, which has no dump step. For that jump, a manual `pg_dump` beforehand is still the safe path.

**Docs**: `doc/modules/system.md` describes the database backup and the variable.

**How it was tested**

In a sandbox (Ubuntu 24.04, Node 22 / npm 10, Postgres 16; `systemctl`, `apt-get`, nginx and the firewall replaced by stubs):
- A database created and filled through the API of a 1.12 build (user, appearance with the Violet accent, update channel, scheduled tasks; apps, shares, trash and notifications seeded by SQL) was copied and migrated with the 2.0 `db:init`, twice in a row. Both runs passed, and every one of the 15 tables of 1.12 kept the same rows and content. Signing in with the old password, settings, apps, tasks and notifications worked on 2.0; only the accent was lost, which item 1 fixes.
- The update itself, as the in-app updater runs it (the installed 1.12 `update.sh` fetching a 2.0 tag), then 2.0's `update.sh --system-only`, completed and passed the health check.
- For item 2: an update from 2.0 to a test release whose migration deletes rows and adds a table with a foreign key, with a deliberately broken build. The rollback restored both the code and the database exactly as before (same content), and the previous 2.0 build came back up healthy.

## Type of change

- [x] Bug fix
- [ ] New feature
- [ ] Refactor
- [x] Docs / chore

## Checklist

- [x] `npm run test` passes (1797 tests in 329 files)
- [x] `npm run lint` passes (0 errors, 24 existing warnings)
- [x] If UI change — screenshot or description of how to verify included below

Also checked: `npx tsc --noEmit` clean, `npm run build` passes.

## Screenshots (if applicable)

No UI change other than the accent that is kept. How to verify:

- Accent: on a 1.12 server, pick a non-default accent (for example Violet) in Settings › Appearance, update to this branch, and check that Appearance shows the nearest 2.0 accent instead of blue. The unit test `lib/desktop/__tests__/appearance.test.ts` covers every 1.x accent.
- Database backup: run `sudo bash scripts/update.sh` and check that it prints "Backing up the database to …/database.dump" and that the file exists in the newest folder under `/var/backups/home-server/releases/`. To see the restore, make the build fail after the migrations (for example a syntax error in the target commit); the log shows "Restoring the database from …" and "Database restored.".
