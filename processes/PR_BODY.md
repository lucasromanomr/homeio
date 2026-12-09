## What this PR does

Adds a **Processes** tab to the Monitor that lists every process on the server the way `top` does, and gives phones and tablets the same data in a touch-friendly list.

**What you see**

- **Desktop:** the Monitor's tabs become *Overview* (the previous first tab, unchanged), *Processes*, *Network* and *Disks*. The Processes tab shows totals (process count, running and threads; CPU used by all processes; resident memory and its share of RAM; the top CPU consumer) and a live table: name and command line, PID, user, CPU, memory, threads and state. Every column sorts (click again to reverse, with `aria-sort`), the search box filters by name, command, user, PID or app, kernel threads are hidden behind a checkbox, and processes running in an app's Docker container show the container's name and the app's icon.
- **Phone and tablet (`handheld`):** the Monitor's first screen gets a *Top processes* group (top five, switchable between CPU and Memory) and an *All processes* row that opens a child page with its own title and Back (`useMobileWindowPage`). That page has the totals, a search field, a CPU / Memory / Name segmented control, 56 px rows with a usage bar, and a tap on a row expands its command line, memory, threads, state, user and parent PID.

**How it works**

- `GET /api/v1/system/processes` (session required, `no-store`) returns `ProcessListResponse` (`lib/shared/contracts/processes.ts`).
- `lib/server/modules/system/process-monitor.ts` reads `/proc` directly, without spawning `ps`: `/proc/<pid>/stat` on every reading, and command line, owner (uid from the `/proc/<pid>` entry, names from `/etc/passwd`) and Docker container (from `/proc/<pid>/cgroup`, cgroup v1 and v2) once per process, cached by pid + start time.
- CPU is each process's share of all the CPU time that passed between two readings (ticks from `/proc/stat`), so the shares add up to the server's own load and no `CLK_TCK` is needed. A reused PID is told apart by its start time. The first request takes two readings 0.5 s apart; later ones compare with the previous reading. Concurrent callers share one reading per second.
- Memory is RSS. The page size is derived once from Homeio's own `VmRSS` vs `statm` and snapped to 4/16/64 KiB, so 16 KiB-page ARM boards (Raspberry Pi 5) report correctly.
- The client polls every 3 s only while the list is on screen (desktop Processes tab, or the handheld Monitor while its window is visible).
- Non-Linux hosts get `available: false` with a reason. When Homeio runs in Docker it says it only sees its own container unless it runs with `pid: host`. With `DEMO_MODE` the list is made up, so a public demo never exposes its host's processes.

Docs: `doc/modules/system.md` and `doc/api-reference.md`.

## Type of change

- [ ] Bug fix
- [x] New feature
- [ ] Refactor
- [ ] Docs / chore

## Checklist

- [x] `npm run test` passes (231 files, 1107 tests; new: `/proc` parsing, CPU deltas, PID reuse, page size, demo list, route, sort/filter helpers, desktop table sorting and search, mobile top list and detail rows)
- [x] `npm run lint` passes (0 errors)
- [x] If UI change — screenshots below. To verify: open Monitor → Processes on desktop; on a phone or narrow window open Monitor, scroll to Top processes and tap All processes.

## Screenshots (if applicable)

Desktop, sorted by CPU and by memory (demo mode):

![Processes tab](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/processes/desktop-processes.png)
![Sorted by memory](https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/processes/desktop-processes-memory.png)

iPhone: top processes on the Monitor, and the full list with a row expanded:

<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/processes/iphone-monitor-top.png" width="320"> <img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/processes/iphone-processes-detail.png" width="320">

iPad, full list:

<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/processes/ipad-processes.png" width="480">
