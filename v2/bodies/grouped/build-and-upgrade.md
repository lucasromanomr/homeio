## What this PR does

This PR groups 2 changes to how 2.0 is built and updated:

1. **TypeScript 7.** Type-checking and the server build use the native compiler, and the whole project (tests included) is type-checked again. No runtime change.
2. **A safer update from 1.12.** A 1.x accent colour is kept (it used to fall back to blue), and `scripts/update.sh` backs up the database before migrating and restores it if the update rolls back.

Each change is in its own commits, so they can be reviewed one by one:

- `build: migrate to TypeScript 7 (native compiler)`
- `fix(appearance): carry a 1.x accent colour over to the nearest v2 accent`
- `fix(update): back up the database before migrating and restore it on rollback`
- `docs(system): describe the database backup taken by update.sh`
- `test: type the new container takeover tests for TypeScript 7`

---

### 1. TypeScript 7

**Two TypeScript packages side by side.** typescript-eslint and Next.js still load the JS compiler API that 7.0 no longer ships, so:

- `typescript` → `npm:@typescript/typescript6` (the official TS 6 compatibility build, for ESLint and Next).
- `typescript7` → `npm:typescript@^7.0.2`, used for type-checking and the server build.
- Scripts call `node node_modules/typescript7/lib/tsc.js` directly. The compat package also ships a `tsc` bin, so `node_modules/.bin/tsc` is not reliable across npm versions.
- The alias is deliberately not `@typescript/native`: typescript-estree declares an optional peer with that name, and npm 10 then tries to install a 7.1 dev build for it.

**Build.** `npm run build` is now `next build && npm run typecheck && npm run build:server`. The new `typecheck` script runs tsc 7 over the whole project in a few seconds. Next's own checker is skipped (`typescript.ignoreBuildErrors` in `next.config.mjs`, which replaces the `experimental.useTypeScriptCli: false` added for 16.3), since it would run the TS 6 compat package; the build still fails on any type error, through `typecheck`. The docs (`doc/architecture.md`, `doc/conventions.md`, `doc/contributing.md`) say so, so nobody reads `ignoreBuildErrors` as "type errors are allowed".

**Tests are type-checked again.** 2.0 excluded test files from `tsconfig.json` when Next 16.3 started checking them (114 errors in fixtures). This PR fixes those errors instead and drops the exclude. The fixes are stale fixtures and mocks that drifted from the current contracts: missing fields (`locked`, `canSelfUpdate`, `architecture`, `availability`, `sources`, the store source fields, …), removed ones (`localDigest`/`remoteDigest`), route handlers now taking a `Request`, error-class mocks updated to the `(message, { code, statusCode })` constructor, `vi.stubEnv` instead of assigning `process.env.NODE_ENV`. One of them made a test real: the restore test in `modules/settings/hooks/__tests__/useSettingsBackend.test.tsx` was calling `restoreBackup("backup-1")` and matching an old endpoint; it now sends a `SetupRestoreRequest` to `/api/v1/system/backups/restore-from`. The tests added by change 2 are type-checked too and pass. The last commit does the same for the tests that came with the container takeover feature (written while tests were excluded): a UUID operation id in the adopt route test, a typed `fetch` mock in `useUnmanagedContainers.test.tsx`, and the new `"adopt"` action in `lib/shared/__tests__/contracts.test.ts`.

**tsconfig.json:** `allowJs: false` (the plain-JS `services/dbus-helper` sidecar is excluded from the TS project; its tests still run in Vitest), target `ES2022`, `noImplicitOverride` and `noFallthroughCasesInSwitch`.

**tsconfig.server.json:** `moduleResolution: "node"` was removed in TS 7, so `bundler` (output is still CommonJS and `tsc-alias` still rewrites `@/*`). `allowJs` is dropped there too.

**Small source fixes the new checks needed:**
- `WindowCrashBoundary`: `override` on `state`, `componentDidCatch` and `render`.
- `ProcessError`: the `cause` parameter was `ErrnoException & { code?: number | string }`, which narrows `code` to `string`, so the numeric exit-code branch was unreachable by type. It is now `Omit<ErrnoException, "code"> & { code?: number | string; … }`. Type-only; same runtime.
- `@lydell/node-pty` 1.2.0-beta.18, which exposes its types under `exports` (needed by `bundler` resolution). It still looks in `build/Release` first, where the Dockerfile drops the musl build.

**Install / update paths:**
- `package-lock.json` was written with npm 11 (npm 10 strips the `libc` fields of platform packages when it rewrites the lockfile). `npm ci` with npm 10 (what `scripts/install.sh` and `scripts/update.sh` use on a host) installs it fine; checked from an empty `node_modules`.
- `npm ci --ignore-scripts` (Dockerfile, release workflow) works: the TS 7 binary comes from an optional platform package, no install script. `npm ci --omit=dev` is unaffected (both TypeScript packages are dev dependencies).
- `scripts/update.sh` runs `npm ci` when the lockfile changes and then `npm run build`, so an existing install picks this up on its next update without anything to do by hand.

**Not included:** a stricter variant also turned on `noUncheckedIndexedAccess` and `noImplicitReturns` for the server code. On 2.0 that flags ~200 places in production code, which is a review of its own; left for a separate PR if you want it.

---

### 2. A safer update from 1.12

Two problems found while testing an upgrade from a 1.12.1 database and install to 2.0, and one doc update.

**A 1.x accent colour falls back to blue.** 2.0 replaced the 1.x accent palette and only migrated the old default orange (`#FF6000`). Any other accent a user had picked in 1.x (Violet, Teal, Green, …) is not a valid 2.0 accent, so after the upgrade it fell back to the default blue. Each 1.x accent now moves to the closest 2.0 accent:

| 1.x accent | 2.0 accent |
|---|---|
| Teal `oklch(0.72 0.14 190)` | Green `#16A34A` |
| Blue `oklch(0.65 0.2 250)` | Blue `#1A66E0` |
| Green `oklch(0.72 0.18 155)` | Green `#16A34A` |
| Amber `oklch(0.78 0.15 80)` | Orange `#E36A0B` |
| Rose `oklch(0.65 0.2 10)` | Red `#D93A3A` |
| Violet `oklch(0.6 0.2 300)` | Violet `#7C4DDB` |

The old default orange still moves to the new default. The mapping lives in `sanitizeAppearanceSettings` (`lib/desktop/appearance.ts`), so it applies when the stored settings are read; nothing is rewritten in the database. `lib/desktop/__tests__/appearance.test.ts` covers every 1.x accent.

**A rollback leaves the database on the new schema.** When an update fails after the migrations ran (for example the build fails), `scripts/update.sh` rolls the code back, but the database stayed migrated. The previous version then starts on a newer schema, which works only as long as every migration happens to be backwards compatible.

`update.sh` now:
- before `npm run db:init`, saves `pg_dump --format=custom` of `DATABASE_URL` to `database.dump` in the release backup (`/var/backups/home-server/releases/<timestamp>/`);
- in `rollback_release`, if the migrations had started, restores it with `psql --single-transaction -v ON_ERROR_STOP=1`: it drops the tables in the `public` and `drizzle` schemas, then replays `pg_restore --no-owner --no-acl`. Tables are dropped first because a newer table may reference an older one. If anything fails, the transaction leaves the database as it was and the script prints where the dump is.

A dump that cannot be taken (no `pg_dump`, or a client older than the server) only prints a warning and the update continues, as before. It needs `HOMEIO_CREATE_BACKUP` (on by default), and `HOMEIO_BACKUP_DATABASE=false` turns it off.

This only protects future updates: the jump from 1.12 to 2.0 is run by the `update.sh` already installed on the 1.12 server, which has no dump step. For that jump, a manual `pg_dump` beforehand is still the safe path.

**Docs:** `doc/modules/system.md` describes the database backup and the variable.

**How it was tested.** In a sandbox (Ubuntu 24.04, Node 22 / npm 10, Postgres 16; `systemctl`, `apt-get`, nginx and the firewall replaced by stubs):
- A database created and filled through the API of a 1.12 build (user, appearance with the Violet accent, update channel, scheduled tasks; apps, shares, trash and notifications seeded by SQL) was copied and migrated with the 2.0 `db:init`, twice in a row. Both runs passed, and every one of the 15 tables of 1.12 kept the same rows and content. Signing in with the old password, settings, apps, tasks and notifications worked on 2.0; only the accent was lost, which the accent fix above addresses.
- The update itself, as the in-app updater runs it (the installed 1.12 `update.sh` fetching a 2.0 tag), then 2.0's `update.sh --system-only`, completed and passed the health check.
- For the database backup: an update from 2.0 to a test release whose migration deletes rows and adds a table with a foreign key, with a deliberately broken build. The rollback restored both the code and the database exactly as before (same content), and the previous 2.0 build came back up healthy.

## Type of change

- [x] Bug fix
- [ ] New feature
- [ ] Refactor
- [x] Docs / chore

## Checklist

- [x] `npm run test` passes (340 files, 1849 tests)
- [x] `npm run lint` passes (0 errors; the 197 `complexity` / `max-lines-per-function` / unused-var warnings are the ones already on `v2.0`; this PR adds none)
- [x] If UI change — screenshot or description of how to verify included below

Also checked on the combined branch: `npm run typecheck` (tsc 7, whole project including tests) is clean, and `npm run build` passes.

## Screenshots (if applicable)

No UI change other than the accent that is kept. How to verify:

- Build: `npm ci && npm run build` (runs `next build`, then `npm run typecheck`, then the server build).
- Accent: on a 1.12 server, pick a non-default accent (for example Violet) in Settings › Appearance, update to this branch, and check that Appearance shows the nearest 2.0 accent instead of blue.
- Database backup: run `sudo bash scripts/update.sh` and check that it prints "Backing up the database to …/database.dump" and that the file exists in the newest folder under `/var/backups/home-server/releases/`. To see the restore, make the build fail after the migrations (for example a syntax error in the target commit); the log shows "Restoring the database from …" and "Database restored.".
