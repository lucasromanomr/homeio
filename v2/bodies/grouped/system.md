## What this PR does

This PR groups three changes to the System module. Each one is in its own commits, in this order, so they can be reviewed one at a time:

1. **Disk health alerts** — a background check turns the SMART data the Monitor already reads into notifications (failing disk, running hot, bad sectors, back to healthy).
2. **A fuller process list** — Monitor › Apps › System reads processes from `/proc`, shows threads, apps, totals and sortable columns, and no longer shows the host's processes in demo mode.
3. **Backup options** — choose what a backup takes, skip folders, and run backups in the background with a progress card and a real Cancel.

Based on the current `main` (2.0.0, after the clean-code refactor). There is no database migration in any of them. Docs touched: `doc/modules/system.md` (new Processes and Backups sections, disk-health files) and `doc/api-reference.md`.

---

### 1. Disk health alerts

Homeio already reads SMART for **Monitor → Disks**, but nobody is told when a disk starts to fail. This adds a background check that turns that same SMART reading into notifications, through 2.0's notification system (so quiet hours, Do Not Disturb, email and webhooks all apply).

#### What raises an alert

| Issue | Kind | When |
|---|---|---|
| SMART failing | `error` | The disk's SMART verdict turns failing. Repeated once a day while it lasts. |
| Running hot | `warning` | Over 55 °C for spinning disks, 70 °C for SSD/NVMe, with 5 °C of hysteresis so a disk on the line does not flap. Repeated once a day while over the limit. |
| Bad sectors | `warning` | Reallocated, pending or offline-uncorrectable sectors (ATA), or media errors (NVMe): when they first appear and each time the total grows. A drive keeps answering "PASSED" while it remaps sectors, so this is often the first warning. |
| Back to healthy | `success` | A disk that was reported failing reads healthy again. |

An unreadable sample keeps the previous state (failing → unknown → failing does not alert twice), a disk that disappears keeps its history, and a notification that could not be saved is retried on the next check.

#### How it works

- `startDiskHealthAlerts()` is started from `instrumentation.ts`: first check one minute after boot, then every 10 minutes.
- It reads `storage.smart.disks` from `getSystemMetricsSnapshot()`, the same data the Disks tab shows; no second SMART reader.
- The rules are pure (`lib/server/modules/system/disk-health-rules.ts`) and unit tested on their own; `disk-health-alerts.ts` only reads, calls `createNotification()` and remembers what it sent.
- The sector/media-error counters are read from smartctl's JSON, which systeminformation already returns as `diskLayout()[n].smartData` (`smart-counters.ts`). They are added to `SmartDiskInfo` as optional, nullable fields; without smartctl they are null and that rule stays silent.

#### Notification system changes

- New category **`hardware`** (`NOTIFICATION_CATEGORIES`). In **Settings → Integrations → Webhooks** it shows as "A disk fails or runs hot" and is ticked by default for new webhooks; existing webhooks opt in.
- New kind **`warning`**, amber in the Notifications window. Quiet hours treat it like `info` (silent at night); a failing disk is `error`, so "ring for errors" still lets it through.
- The desktop hides `hardware` notifications when **Settings → Notifications → "The server runs hot or fills up"** is off, the same way failed sign-ins follow their toggle. The taskbar badge now counts only the notifications the desktop shows, so a hidden alert (or a hidden failed sign-in) no longer lights it.

#### Notes

- State is in memory: after a restart, a problem still present (or a non-zero sector count) is reported once more.
- In Docker the Monitor has no SMART data, so no alerts there; nothing changes for those installs.
- No extra event emitter is needed for background notifications: on 2.0 (Turbopack) the emitter module has one id across chunks and the runtime's module cache is shared by `instrumentation.js` and the routes, so a notification created by the background check reaches an open dashboard live.

---

### 2. A fuller process list in Monitor › Apps › System

Makes the process list in **Monitor › Apps › System** faster and more useful. It still lives in the same tab; no second process view is added.

**Reading processes**
- On Linux the list now comes straight from `/proc` (`lib/server/modules/system/process-proc.ts`; `process-service.ts` picks it). Before, `systeminformation` ran `ps`, a shell and one `cat` per process on every poll, and the Docker image's BusyBox `ps` has no CPU column at all.
- CPU is each process's share of the CPU time between two readings, so the rows add up to the server's load. Static details (command line, user, container) are cached per pid.
- `systeminformation` stays as the fallback where `/proc` is not available.

**What each row shows**
- Each process carries its parent PID, thread count, start time and the Docker container it runs in.
- The list shows the app's name and icon for container processes (`modules/system/components/monitor/process-model.ts` matches a process to its app), and the filter also matches the app name (“Filter by name, user, app or PID”).

**The list**
- Totals at the top: processes (running, threads), CPU, memory, and the busiest process.
- Column headers sort, with `aria-label` “Sort by …”.
- Kernel threads are hidden unless “Show kernel threads” is on, and the tab count leaves them out.
- The whole list is shown instead of the busiest 150 (the server cap, `MAX_ROWS` in `process-service.ts`, goes from 150 to 2,000): the first 200 rows, then “Show all N processes”.
- The details pane shows Parent PID / App / Container / Threads / Started. It scrolls on its own, and the layout narrows with container queries for iPad and phone widths.

**Demo and polling**
- `DEMO_MODE` now returns a made-up list with demo apps (`process-demo.ts`, on a 16 GB machine). Before this change, a public demo showed its host's real processes.
- The list polls every 3 s, only while it is on screen.

**API**
- `GET /api/v1/system/processes` adds fields to `HostProcess` (`ppid`, `threads`, `containerId`, `containerName`, `kernelThread`) and to `HostProcessList` (`kernelThreads`, `threads`, `cpu`, `memoryBytes`, `memoryTotalBytes`, `cpuCount`).
- No field was removed. `startedAt` is now an ISO time.

There is no database migration. Docs: `doc/modules/system.md` (Processes) and `doc/api-reference.md`.

---

### 3. Backup options: what is backed up, skipped folders, background runs with cancel

Lets the user choose what a backup takes and skip big folders. Backups now run in the background, with a progress card and a real Cancel.

**What's backed up** (Settings › Backup and restore › What’s backed up › Change)
- **Everything** (default, same as today), **Apps and settings** (no machines, nothing else from the data folder) or **Settings only** (database, settings and app setup, without app data).
- With Everything, folders of the data root can be skipped. Settings lists the top-level folders with their sizes (`du`, cached 5 minutes) and accepts nested paths typed by hand (`AppData/jellyfin/cache`). An app or machine inside a skipped folder is not staged.
- The user's own files (Documents, Media, Pictures, Downloads, …) are still never in a backup. The dialog says so.
- The choice is saved with the schedule as `scope` / `excludedPaths`. A schedule file without them (every 2.0 install) reads as Everything with nothing skipped, and an invalid folder in the file is dropped on its own. A client that saves only the schedule keeps the stored contents.
- Each manifest records `scope`, `dataRootPaths` and `excludedPaths`. Old manifests read as full backups.

**Restore**
- A full restore keeps the skipped folders as they are and prunes around nested ones.
- An apps or settings backup replaces only the folders it carries and keeps the machines.
- The restore script refuses, before deleting anything, to prune through a symlink.

**Background runs and cancel**
- `POST /run` answers **202** at once.
  - The run goes to a transient systemd unit (with the install's `.env`) where there is one, so it survives a Homeio restart.
  - In Docker and development it runs in the server process.
- One backup at a time: an O_EXCL run marker is shared by Back up now, the timer, scheduled tasks and the AI tool. A second start gets 409.
- `DELETE /run?runId=…` stops the run.
  - It kills `pg_dump`/`tar`, restarts any app the run had stopped, and records `cancelled`.
  - The archive is written as `.partial` and renamed only when whole, so a cancelled, failed or killed run leaves nothing that looks like a backup. The next run removes any leftovers.
- A run also stops before the disk fills.
- `GET /api/v1/system/backups` returns `run`: running, since when, contents, bytes written, cancel requested, and how the last run ended (a dead process reads as interrupted).
- The desktop shows a progress card above the taskbar (`modules/system/components/backup-run-indicator.tsx`, fed by `useBackupRun`) with Hide (per run) and Cancel (with a confirmation on its own row), and posts a desktop notification when the run ends (finished, cancelled or failed). The app menu's Back up now only starts the run and leaves the rest to the card. Settings shows the running backup with Stop and why the last one failed or was stopped.
- On the client, the Settings side lives in `useBackupSection` (`modules/settings/hooks/backend/useBackupSection.ts`, behind `useSettingsBackend`): it no longer posts a "Backup Completed" notification when the request returns, exposes `run`, and saves `SystemBackupSettingsInput`. The Settings UI is `backup-section.tsx` (running/last-run notices and the contents card as their own components) and `backup-contents.tsx` (scope options and folder list split out of the dialog).

**Encryption and off-site**
- Off-site copies are made from the finished archive, so they leave out skipped folders too.
- Once the archive is renamed it is a backup, and the off-site copy that follows is not cancelled.
- Stale half-written encrypted copies (`*.enc.part`, older than 1 h) are removed.

**API**
- New: `GET /api/v1/system/backups/folders`, `DELETE /api/v1/system/backups/run`.
- `PUT /settings` accepts optional `scope` / `excludedPaths` and answers 400 on an invalid folder.
- The new folders route goes through `handleApiAction`; `POST`/`DELETE /run` keep the route's existing shell.
- `POST /run` now answers 202 (409 for already running or unavailable on the host).

There is no database migration: the schedule stays in `/etc/homeio/backup-schedule.json`. Docs: `doc/modules/system.md` (Backups) and `doc/api-reference.md`.

## Type of change

- [ ] Bug fix
- [x] New feature
- [ ] Refactor
- [ ] Docs / chore

## Checklist

- [x] `npm run test` passes (348 files, 1920 tests; new: disk-health rules, checker and counter parser, status-bar filter, `/proc` reader, process model, Monitor list, backup folders and run/cancel routes, backup service, progress card, `useBackupRun`, Settings contents dialog)
- [x] `npm run lint` passes (0 errors; the 197 warnings are the ones already on `main`: no new complexity or function-length warnings); `npx tsc --noEmit` (0 errors) and `npm run build` pass
- [x] If UI change — screenshot or description of how to verify included below

How to verify:

**Disk health alerts:** run `checkDiskHealth(Date.now(), async () => [/* SmartDiskInfo[] */])` from a script against a dev database, or wait for a real disk to misbehave, then open the Notifications window.

**Process list:** open Monitor › Apps, pick **System**, then:
- sort by CPU and by Memory
- type an app name in the filter
- turn on “Show kernel threads”
- open a container process and check its App and Container rows

**Backups:**
1. In Settings › Backup and restore › What’s backed up › Change, skip a folder.
2. Back up now, then check with `tar tzf` that the folder is not in the archive.
3. Start another backup, close Settings, and use the card's Cancel. Check that no `.partial`, `.backup-run.json` or `.tmp-*` is left in the backups folder and that the next backup starts normally.

## Screenshots (if applicable)

#### Disk health alerts

Notification center with a failing disk, a hot disk and a disk with bad sectors (demo data, created by running the real checker on sample SMART readings):

![Disk health alerts in the notification center](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/disk-health-alerts/notification-center-desktop.png)

#### Process list

Desktop, System list with totals and sortable columns:
![System processes](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/processes/desktop-system.png)

A container process, with its app and container in the details:
![App process details](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/processes/desktop-app-process.png)

Sorted by memory, kernel threads shown:
![Memory and kernel threads](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/processes/desktop-memory-kernel-threads.png)

iPad and phone widths:
![iPad](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/processes/ipad.png)
![Phone](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/processes/phone.png)

#### Backups

Progress card on the desktop while a backup runs:
![Progress card](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/backup/desktop-progress-card.png)

Cancel asks first:
![Cancel confirmation](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/backup/progress-card-confirm-cancel.png)

Settings while a backup runs (Stop) and after it was stopped:
![Settings, running](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/backup/settings-backup-running.png)
![Settings, stopped](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/backup/settings-backup-cancelled.png)

Choosing what's backed up, with folder sizes and a nested skipped folder:
![What's backed up](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/backup/settings-backup-contents-dialog.png)
