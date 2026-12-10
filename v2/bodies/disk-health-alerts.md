## What this PR does

Homeio already reads SMART for **Monitor → Disks**, but nobody is told when a disk starts to fail. This adds a background check that turns that same SMART reading into notifications, through 2.0's notification system (so quiet hours, Do Not Disturb, email and webhooks all apply).

### What raises an alert

| Issue | Kind | When |
|---|---|---|
| SMART failing | `error` | The disk's SMART verdict turns failing. Repeated once a day while it lasts. |
| Running hot | `warning` | Over 55 °C for spinning disks, 70 °C for SSD/NVMe, with 5 °C of hysteresis so a disk on the line does not flap. Repeated once a day while over the limit. |
| Bad sectors | `warning` | Reallocated, pending or offline-uncorrectable sectors (ATA), or media errors (NVMe): when they first appear and each time the total grows. A drive keeps answering "PASSED" while it remaps sectors, so this is often the first warning. |
| Back to healthy | `success` | A disk that was reported failing reads healthy again. |

An unreadable sample keeps the previous state (failing → unknown → failing does not alert twice), a disk that disappears keeps its history, and a notification that could not be saved is retried on the next check.

### How it works

- `startDiskHealthAlerts()` is started from `instrumentation.ts`: first check one minute after boot, then every 10 minutes.
- It reads `storage.smart.disks` from `getSystemMetricsSnapshot()`, the same data the Disks tab shows; no second SMART reader.
- The rules are pure (`lib/server/modules/system/disk-health-rules.ts`) and unit tested on their own; `disk-health-alerts.ts` only reads, calls `createNotification()` and remembers what it sent.
- The sector/media-error counters are read from smartctl's JSON, which systeminformation already returns as `diskLayout()[n].smartData` (`smart-counters.ts`). They are added to `SmartDiskInfo` as optional, nullable fields; without smartctl they are null and that rule stays silent.

### Notification system changes

- New category **`hardware`** (`NOTIFICATION_CATEGORIES`). In **Settings → Integrations → Webhooks** it shows as "A disk fails or runs hot" and is ticked by default for new webhooks; existing webhooks opt in.
- New kind **`warning`**, amber in the Notifications window. Quiet hours treat it like `info` (silent at night); a failing disk is `error`, so "ring for errors" still lets it through.
- The desktop hides `hardware` notifications when **Settings → Notifications → "The server runs hot or fills up"** is off, the same way failed sign-ins follow their toggle. The taskbar badge now counts only the notifications the desktop shows, so a hidden alert (or a hidden failed sign-in) no longer lights it.

### Notes

- State is in memory: after a restart, a problem still present (or a non-zero sector count) is reported once more.
- In Docker the Monitor has no SMART data, so no alerts there; nothing changes for those installs.
- No extra event emitter is needed for background notifications: on 2.0 (Turbopack) the emitter module has one id across chunks and the runtime's module cache is shared by `instrumentation.js` and the routes, so a notification created by the background check reaches an open dashboard live.

## Type of change

- [ ] Bug fix
- [x] New feature
- [ ] Refactor
- [ ] Docs / chore

## Checklist

- [x] `npm run test` passes (332 files, 1819 tests; new: rules, checker, counter parser, status-bar filter)
- [x] `npm run lint` passes (0 errors; the 24 warnings are the ones already on `v2.0`)
- [x] `npx tsc --noEmit` (0 errors) and `npm run build` pass
- [x] If UI change — screenshot or description of how to verify included below

## Screenshots (if applicable)

Notification center with a failing disk, a hot disk and a disk with bad sectors (demo data, created by running the real checker on sample SMART readings):

![Disk health alerts in the notification center](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/disk-health-alerts/notification-center-desktop.png)

To try it: run `checkDiskHealth(Date.now(), async () => [/* SmartDiskInfo[] */])` from a script against a dev database, or wait for a real disk to misbehave.
