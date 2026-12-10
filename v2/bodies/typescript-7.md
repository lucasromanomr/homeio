## What this PR does

Moves type-checking and the server build to **TypeScript 7** (the native compiler), and type-checks the whole project again, tests included. No runtime behavior changes.

### How it works

**Two TypeScript packages side by side.** typescript-eslint and Next.js still load the JS compiler API that 7.0 no longer ships, so:

- `typescript` → `npm:@typescript/typescript6` (the official TS 6 compatibility build, for ESLint and Next).
- `typescript7` → `npm:typescript@^7.0.2`, used for type-checking and the server build.
- Scripts call `node node_modules/typescript7/lib/tsc.js` directly. The compat package also ships a `tsc` bin, so `node_modules/.bin/tsc` is not reliable across npm versions.
- The alias is deliberately not `@typescript/native`: typescript-estree declares an optional peer with that name, and npm 10 then tries to install a 7.1 dev build for it.

**Build.** `npm run build` is now `next build && npm run typecheck && npm run build:server`. The new `typecheck` script runs tsc 7 over the whole project in a few seconds. Next's own checker is skipped (`typescript.ignoreBuildErrors` in `next.config.mjs`, which replaces the `experimental.useTypeScriptCli: false` added for 16.3), since it would run the TS 6 compat package; the build still fails on any type error, through `typecheck`. The docs (`doc/architecture.md`, `doc/conventions.md`, `doc/contributing.md`) say so, so nobody reads `ignoreBuildErrors` as "type errors are allowed".

**Tests are type-checked again.** 2.0 excluded test files from `tsconfig.json` when Next 16.3 started checking them (114 errors in fixtures). This PR fixes those errors instead and drops the exclude. The fixes are stale fixtures and mocks that drifted from the current contracts: missing fields (`locked`, `canSelfUpdate`, `architecture`, `availability`, `sources`, the store source fields, …), removed ones (`localDigest`/`remoteDigest`), route handlers now taking a `Request`, error-class mocks updated to the `(message, { code, statusCode })` constructor, `vi.stubEnv` instead of assigning `process.env.NODE_ENV`. One of them made a test real: the restore test in `useSettingsBackend.test.tsx` was calling `restoreBackup("backup-1")` and matching an old endpoint; it now sends a `SetupRestoreRequest` to `/api/v1/system/backups/restore-from`.

**tsconfig.json:** `allowJs: false` (the plain-JS `services/dbus-helper` sidecar is excluded from the TS project; its tests still run in Vitest), target `ES2022`, `noImplicitOverride` and `noFallthroughCasesInSwitch`.

**tsconfig.server.json:** `moduleResolution: "node"` was removed in TS 7, so `bundler` (output is still CommonJS and `tsc-alias` still rewrites `@/*`). `allowJs` is dropped there too.

**Small source fixes the new checks needed:**
- `WindowCrashBoundary`: `override` on `state`, `componentDidCatch` and `render`.
- `ProcessError`: the `cause` parameter was `ErrnoException & { code?: number | string }`, which narrows `code` to `string`, so the numeric exit-code branch was unreachable by type. It is now `Omit<ErrnoException, "code"> & { code?: number | string; … }`. Type-only; same runtime.
- `@lydell/node-pty` 1.2.0-beta.18, which exposes its types under `exports` (needed by `bundler` resolution). It still looks in `build/Release` first, where the Dockerfile drops the musl build.

### Install / update paths

- `package-lock.json` was written with npm 11 (npm 10 strips the `libc` fields of platform packages when it rewrites the lockfile). `npm ci` with npm 10 (what `scripts/install.sh` and `scripts/update.sh` use on a host) installs it fine; checked from an empty `node_modules`.
- `npm ci --ignore-scripts` (Dockerfile, release workflow) works: the TS 7 binary comes from an optional platform package, no install script. `npm ci --omit=dev` is unaffected (both TypeScript packages are dev dependencies).
- `scripts/update.sh` runs `npm ci` when the lockfile changes and then `npm run build`, so an existing install picks this up on its next update without anything to do by hand.

### Not included

A stricter variant of this change also turned on `noUncheckedIndexedAccess` and `noImplicitReturns` for the server code. On 2.0 that flags ~200 places in production code, which is a review of its own; left for a separate PR if you want it.

## Type of change

- [ ] Bug fix
- [ ] New feature
- [ ] Refactor
- [x] Docs / chore

## Checklist

- [x] `npm run test` passes (329 files, 1796 tests)
- [x] `npm run lint` passes (0 errors; the 24 warnings are the ones already on `v2.0`)
- [x] `npm run typecheck` passes with tsc 7, whole project including tests; `tsconfig.server.json` builds clean
- [x] `npm run build` passes, and the built server starts (`/api/health` answers)
- [x] If UI change — screenshot or description of how to verify included below (no UI change; how to verify: `npm ci && npm run build`)

## Screenshots (if applicable)

Not applicable: build tooling only.
