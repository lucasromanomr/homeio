## What this PR does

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

## Type of change

- [ ] Bug fix
- [x] New feature
- [ ] Refactor
- [ ] Docs / chore

## Checklist

- [x] `npm run test` passes (331 files, 1819 tests; new: `/proc` reader, process model, Monitor list)
- [x] `npm run lint` passes (0 errors; the 24 warnings are the ones already on `v2.0`); `npx tsc --noEmit` and `npm run build` pass
- [x] If UI change — screenshot or description of how to verify included below

How to verify: open Monitor › Apps, pick **System**, then:
- sort by CPU and by Memory
- type an app name in the filter
- turn on “Show kernel threads”
- open a container process and check its App and Container rows

## Screenshots (if applicable)

Desktop, System list with totals and sortable columns:
![System processes](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/processes/desktop-system.png)

A container process, with its app and container in the details:
![App process details](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/processes/desktop-app-process.png)

Sorted by memory, kernel threads shown:
![Memory and kernel threads](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/processes/desktop-memory-kernel-threads.png)

iPad and phone widths:
![iPad](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/processes/ipad.png)
![Phone](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/processes/phone.png)
