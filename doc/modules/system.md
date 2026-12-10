# System

## Purpose

The system module exposes metrics, Docker info/stats, server info, updates, backups, power controls, disk management, thermal warnings, weather widgets, and status bar data.

For native installations, **Settings → Updates → Update channel** saves a server-wide preference. **Stable** follows the latest stable GitHub Release. **Beta** also considers published GitHub pre-releases, using SemVer precedence to select the newest available version. Publish a pre-release with a tag such as `v1.12.0-beta.1` and the GitHub pre-release flag. Switching back to Stable waits for a newer stable version. Docker follows its image tag, and an explicit `HOMEIO_REPO_BRANCH` takes precedence over the release channel.

To run the update channel integration test, set `HOMEIO_INTEGRATION_DATABASE_URL` to a disposable empty PostgreSQL database and run `npm run test:integration:updates`. The test applies the migrations, signs in, saves the channel, and exercises the update routes with fixture releases and a simulated systemd launcher.

## Locations

- Server-side: `lib/server/modules/system/`, plus Docker/network modules for some data
- Client-side: `modules/system/`, settings sections under `modules/settings/`
- Routes: `app/api/v1/system/`, `app/api/v1/docker/`, `app/api/v1/logs`

## Key Files

| File | Role |
|---|---|
| `lib/server/modules/system/service.ts` | Metrics snapshot collection |
| `lib/server/modules/system/info-service.ts` | Server info |
| `lib/server/modules/system/update-service.ts` | Update status/apply |
| `lib/server/modules/system/backup-service.ts` | Backup settings/list/run |
| `lib/server/modules/system/power-service.ts` | Shutdown/reboot/factory reset |
| `lib/server/modules/system/disk-service.ts` | Disk and partition operations |
| `modules/system/hooks/useSystemSse.ts` | Metrics SSE client |
| `modules/system/components/monitor.tsx` | System monitor UI |
| `modules/system/components/disk-manager.tsx` | Disk manager UI |
| `modules/settings/components/panel/sections/server-info-section.tsx` | Server info settings view |

## Public API

- `getSystemMetricsSnapshot()`
- `getSystemUpdateStatus()`, `scheduleSystemUpdate()`
- `getSystemBackupsSnapshot()`, `runSystemBackupNow()`, `startSystemBackup()`, `cancelSystemBackup()`, `listSystemBackupFolders()`
- `scheduleSystemReboot()`, `scheduleSystemShutdown()`, `scheduleFactoryReset()`
- `getServerInfo()`
- `listDisks()`, `formatPartition()`, `mountPartition()`, `unmountPartition()`, `createPartition()`, `deletePartition()`, `wipeDisk()`
- Client hooks: `useSystemMetrics()`, `useSystemSse()`, `useDockerInfo()`, `useDockerStats()`, `useDisks()`, `useServerInfo()`

## Contracts

- `lib/shared/contracts/system.ts`
- `lib/shared/contracts/disks.ts`
- `lib/shared/contracts/server-info.ts`
- `lib/shared/contracts/weather.ts`

## Backups

**Settings › Backup** makes one archive of Homeio: the database, the app stacks, the store registry, the server's name and clock, and, depending on **What's backed up**:

| Contents (`scope`) | Data root in the archive |
|---|---|
| Everything (`full`, default) | All of it (apps stopped one at a time and archived, machines copied live), minus **skipped folders** |
| Apps and settings (`apps`) | The stacks, the store registry and the apps' data; no machines |
| Settings only (`settings`) | The stacks and the store registry; no app data |

The user's own files (Documents, Media, Pictures, Downloads, Removable, network shares, trash) are never in a backup. Skipped folders (`excludedPaths`, at most 50) are relative to the data root and may be nested (`AppData/jellyfin/cache`); an app or a machine inside one is not staged either. **Settings › Backup › What's backed up** lists the data root's top-level folders with their sizes (`GET /api/v1/system/backups/folders`, `du`, cached five minutes) and takes nested paths typed by hand.

The choice is saved with the schedule in `/etc/homeio/backup-schedule.json` as `scope` and `excludedPaths`. A file without them (2.0) reads as Everything with nothing skipped; the same field names were used by the 1.12.1 betas, so a choice made there carries over. An invalid folder in the file is dropped on its own. A client that saves only the schedule keeps the stored contents. Each manifest records `scope`, `dataRootPaths` (null for the whole data root) and `excludedPaths`; manifests without them read as full backups that skipped nothing.

Restoring a full backup empties the data root except the backups folder, the user's files and the skipped folders (pruned around nested ones), then copies the archive in. A backup of the apps or the settings replaces only the folders it carries and keeps the machines. The script refuses (and recovers) before deleting anything when a folder it would prune through is a symbolic link.

**Runs.** `POST /api/v1/system/backups/run` reserves the run (`.backup-run.json`, created with O_EXCL beside the archives) and starts it in a transient systemd unit (`homeio-backup-*`, with the install's `.env`), so it outlives a restart of Homeio; in Docker and development it runs in the server process. The scheduled timer, the scheduled-tasks backup and the AI tool take the same lock, so two backups never run at once. The archive is written as `*.tar.gz.partial` and renamed when whole; a run that fails, is cancelled or is killed leaves nothing that looks like a backup (leftovers are removed by the next run). `DELETE /api/v1/system/backups/run` writes a cancel request naming the run; the run checks it every 2 s and between steps, stops `pg_dump` or `tar` mid-way, starts again any app it had stopped, and records `cancelled`. It also stops when the disk is about to fill (under 1 GB or 2% free). Once the archive is renamed it is a backup: the off-site copy that follows (of the archive itself, so skipped folders are not in an encrypted or plain copy either) is not cancelled. `GET /api/v1/system/backups` returns `run`: whether one is running, since when, which contents, bytes written so far, a cancel in progress, and how the last one ended (a run whose process died reads as interrupted).

The desktop shows a card above the taskbar while a backup runs (`modules/system/components/backup-run-indicator.tsx`, `useBackupRun()`), with **Hide** (for that run) and **Cancel** (asks first); it polls every 2 s while a backup runs and every 30 s otherwise, to notice scheduled ones, and sends a notification when a run ends.

## Database Tables

- `settings` for appearance and system preferences, including the update channel
- Backup metadata is file-backed through the backup service, not a dedicated table in `schema.ts`.

## API Routes Owned

- `GET /api/v1/system/metrics`
- `GET /api/v1/system/stream`
- `GET /api/v1/system/info`
- `GET/PUT /api/v1/system/preferences`
- `GET/PUT /api/v1/system/security`
- `GET /api/v1/system/updates`
- `GET/PUT /api/v1/system/updates/channel`
- `POST /api/v1/system/updates/check`
- `POST /api/v1/system/updates/apply`
- `GET/POST/PUT /api/v1/system/backups*`
- `GET/POST /api/v1/system/power/*`
- `GET/POST /api/v1/system/disks*`
- `GET /api/v1/logs`

## Known Issues

- `app/api/v1/system/stream/route.ts` authenticates before opening the SSE stream.
- Some metrics cache TTL constants are hardcoded in `lib/server/modules/system/service.ts`.
- Server info reads Linux host files and command output where available; fields can be null on unsupported hosts or containers.
- `modules/system/components/disk-manager.tsx` is over 500 lines.
- Power and disk routes are high-risk because they perform destructive host actions.

## How To Extend

To add a system setting:

1. Add contract fields in `lib/shared/contracts/system.ts`.
2. Add persistence/default logic in `lib/server/modules/system/preferences-service.ts` or the relevant service.
3. Add or update a route under `app/api/v1/system/`.
4. Add request helpers in `modules/settings/hooks/backend/api.ts`.
5. Add controller state in `modules/settings/components/panel/controllers.ts`.
6. Add UI in the relevant settings section.
7. Add tests for service, route, and save-policy helpers.
