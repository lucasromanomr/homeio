## What this PR does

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

**Encryption and off-site**
- Off-site copies are made from the finished archive, so they leave out skipped folders too.
- Once the archive is renamed it is a backup, and the off-site copy that follows is not cancelled.
- Stale half-written encrypted copies (`*.enc.part`, older than 1 h) are removed.

**API**
- New: `GET /api/v1/system/backups/folders`, `DELETE /api/v1/system/backups/run`.
- `PUT /settings` accepts optional `scope` / `excludedPaths` and answers 400 on an invalid folder.
- `POST /run` now answers 202 (409 for already running or unavailable on the host).

There is no database migration: the schedule stays in `/etc/homeio/backup-schedule.json`. Docs: `doc/modules/system.md` (Backups) and `doc/api-reference.md`.

## Type of change

- [ ] Bug fix
- [x] New feature
- [ ] Refactor
- [ ] Docs / chore

## Checklist

- [x] `npm run test` passes (332 files, 1822 tests; new: folders route, run/cancel route, backup service, progress card, `useBackupRun`, Settings contents dialog)
- [x] `npm run lint` passes (0 errors; the 24 warnings are the ones already on `v2.0`); `npx tsc --noEmit` and `npm run build` pass
- [x] If UI change — screenshot or description of how to verify included below

How to verify:
1. In Settings › Backup and restore › What’s backed up › Change, skip a folder.
2. Back up now, then check with `tar tzf` that the folder is not in the archive.
3. Start another backup, close Settings, and use the card's Cancel. Check that no `.partial`, `.backup-run.json` or `.tmp-*` is left in the backups folder and that the next backup starts normally.

## Screenshots (if applicable)

Progress card on the desktop while a backup runs:
![Progress card](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/backup/desktop-progress-card.png)

Cancel asks first:
![Cancel confirmation](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/backup/progress-card-confirm-cancel.png)

Settings while a backup runs (Stop) and after it was stopped:
![Settings, running](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/backup/settings-backup-running.png)
![Settings, stopped](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/backup/settings-backup-cancelled.png)

Choosing what's backed up, with folder sizes and a nested skipped folder:
![What's backed up](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/backup/settings-backup-contents-dialog.png)
