# System

## Purpose

The system module exposes metrics, Docker info/stats, server info, updates, backups, power controls, disk management, thermal warnings, weather widgets, and status bar data.

For native installations, **Settings → Updates → Update channel** saves a server-wide preference. **Stable** follows the latest stable GitHub Release. **Beta** also considers published GitHub pre-releases, using SemVer precedence to select the newest available version. Publish a pre-release with a tag such as `v1.12.0-beta.1` and the GitHub pre-release flag. Switching back to Stable waits for a newer stable version. Docker follows its image tag, and an explicit `HOMEIO_REPO_BRANCH` takes precedence over the release channel.

Before it runs the migrations, `scripts/update.sh` saves a `pg_dump` of the database as `database.dump` in the release backup (`/var/backups/home-server/releases/<timestamp>/`). If the update then fails and rolls back, the script restores that dump in a single transaction along with the previous code, so the old version does not start on a newer schema. A dump that cannot be taken (no `pg_dump`, or a client older than the server) only prints a warning. Set `HOMEIO_BACKUP_DATABASE=false` to skip it.

The in-app updater, `scripts/update.sh` and `scripts/install.sh` read releases from `HOMEIO_REPO_URL`, which defaults to this fork (`https://github.com/lucasromanomr/homeio.git`). A beta build (a version with a pre-release suffix) always follows the Beta channel. Beta tags (`v2.0.1-beta.1`) run the `beta` job of `.github/workflows/release.yml`, which publishes the GitHub pre-release and pushes `ghcr.io/<owner>/homeio:beta`.

To run the update channel integration test, set `HOMEIO_INTEGRATION_DATABASE_URL` to a disposable empty PostgreSQL database and run `npm run test:integration:updates`. The test applies the migrations, signs in, saves the channel, and exercises the update routes with fixture releases and a simulated systemd launcher.

### Disk health alerts

`startDiskHealthAlerts()` (called from `instrumentation.ts`) reads the SMART data of the metrics snapshot (`storage.smart.disks`, the same reading the Monitor's Disks tab shows) one minute after boot and then every 10 minutes, and turns it into notifications in the `hardware` category:

| Issue | Kind | When |
|---|---|---|
| SMART failing | `error` | The disk's SMART verdict turns failing; repeated once a day while it lasts |
| Running hot | `warning` | Over 55 °C for spinning disks, 70 °C for SSD/NVMe, with 5 °C of hysteresis; repeated once a day while over the limit |
| Bad sectors | `warning` | Reallocated, pending or offline-uncorrectable sectors (ATA), or media errors (NVMe), when they first appear and each time the total grows |
| Back to healthy | `success` | A disk reported failing reads healthy again |

The rules are pure (`disk-health-rules.ts`). An unreadable sample keeps the previous state, and a notification that could not be saved is retried on the next check. State is in memory, so a restart may repeat an alert once. The desktop hides these notifications when **Settings → Notifications → The server runs hot or fills up** is off; quiet hours and Do Not Disturb apply as for any notification. Titles and bodies are stored and sent in English (webhooks, email, the phone); the desktop's notification list translates them on display: titles are `msg()` keys, bodies are matched back to their template in `lib/shared/disk-health-text.ts`. The error counters come from `smartctl --json` through systeminformation (`smart-counters.ts`) and are null without smartctl.

## Locations

- Server-side: `lib/server/modules/system/`, plus Docker/network modules for some data
- Client-side: `modules/system/`, settings sections under `modules/settings/`
- Routes: `app/api/v1/system/`, `app/api/v1/docker/`, `app/api/v1/logs`

## Key Files

| File | Role |
|---|---|
| `lib/server/modules/system/service.ts` | Metrics snapshot collection |
| `lib/server/modules/system/info-service.ts` | Server info |
| `lib/server/modules/system/demo-host.ts` | With `DEMO_MODE=true`, the host name, kernel, serial numbers and network addresses that server info, metrics, preferences and the first-run pages report are replaced by placeholders |
| `lib/server/modules/system/update-service.ts` | Update status/apply |
| `lib/server/modules/system/backup-service.ts` | Backup settings/list/run |
| `lib/server/modules/system/power-service.ts` | Shutdown/reboot/factory reset |
| `lib/server/modules/system/disk-service.ts` | Disk and partition operations |
| `lib/server/modules/system/disk-health-rules.ts` | Pure rules for SMART, temperature and bad-sector alerts (thresholds, de-duplication) |
| `lib/shared/disk-health-text.ts` | The alerts' English body templates; the desktop matches a stored body back to its template to show it in the UI language |
| `lib/server/modules/system/disk-health-alerts.ts` | Background check started from `instrumentation.ts` every 10 minutes |
| `lib/server/modules/system/smart-counters.ts` | Reads the sector and media error counters out of smartctl's JSON |
| `lib/server/modules/system/process-service.ts` | Process list for Monitor › Apps › System (demo list, `/proc`, or `ps` elsewhere) |
| `lib/server/modules/system/process-proc.ts` | Reads processes from `/proc`: CPU between two readings, RSS, threads, owner, container |
| `lib/server/modules/system/process-demo.ts` | Made-up process list for `DEMO_MODE` |
| `modules/system/components/monitor/monitor-processes.tsx` | Monitor › Apps › System: totals, sortable list, details |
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
- `startDiskHealthAlerts()`, `checkDiskHealth()`, `evaluateDiskHealth()`
- `listHostProcesses()`
- `listDisks()`, `formatPartition()`, `mountPartition()`, `unmountPartition()`, `createPartition()`, `deletePartition()`, `wipeDisk()`
- Client hooks: `useSystemMetrics()`, `useSystemSse()`, `useDockerInfo()`, `useDockerStats()`, `useDisks()`, `useServerInfo()`, `useHostProcesses()`

## Contracts

- `lib/shared/contracts/system.ts`
- `lib/shared/contracts/disks.ts`
- `lib/shared/contracts/server-info.ts`
- `lib/shared/contracts/weather.ts`

## Processes

**Monitor › Apps › System** lists the server's processes like `top`: CPU, resident memory (RSS), threads, owner, state and the command line, with totals at the top (processes, running, threads, CPU of all processes, memory) and the busiest process. Column headers sort the list (CPU first); the filter matches name, command line, user, PID and the app a process runs in.

- On Linux the list is read straight from `/proc`, without spawning `ps` (the Docker image's BusyBox `ps` has no CPU column, and `systeminformation` spawned a shell and one `cat` per process for every reading). CPU is each process's share of all the CPU time that passed between two readings, so the shares add up to the server's load; a first reading in a while waits 0.5 s for a second one. Command lines, owners and containers are cached per process (re-read every 30 s, or when the pid is reused). Callers within a second share one reading. Elsewhere (a Mac running the dev server) `systeminformation` is used.
- A process that runs in a Docker container carries the container's id (from `/proc/<pid>/cgroup`); the Monitor matches it with Docker's list and shows the app's name and icon.
- Kernel threads (`PF_KTHREAD`) are sent flagged and hidden unless **Show kernel threads** is on.
- When Homeio itself runs in Docker it sees only its own container's processes, unless the container shares the host's PID namespace (`pid: host`); it tells by whether any kernel thread is visible.
- In demo mode (`DEMO_MODE=true`) the list is made up, so a public demo never shows its host's processes.
- The list is polled every 3 s only while it is on screen and the browser tab is in front; otherwise it is read once, for the count on the **System** button.
- `GET /api/v1/system/processes` returns `HostProcessList` (`lib/shared/contracts/system.ts`). Fields added in this version (`ppid`, `threads`, `containerId`, `containerName`, `kernelThread`, and the totals) extend the old shape; the list is no longer cut at 150 rows, since the Monitor sorts and filters it itself.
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
- `GET /api/v1/system/processes`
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
