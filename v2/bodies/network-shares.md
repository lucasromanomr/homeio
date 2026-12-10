## What this PR does

Fixes folder sharing over the network (Files › **Share on the network**). On a real server, shared folders went offline after a reboot, opened empty or with "access denied", sometimes were never published at all, kept being served after the folder went to the Trash, and the copied address (`smb://host/DATA/Shared/name`) did not open in any client. It also stops Samba from filling `/var/log/samba`, keeps SMB passwords off the command line, and takes over shares left by CasaOS.

The branch has 7 commits, each a separate fix, in the order they were found on a test server.

**Shares come back after a reboot**
- The installer disables `smbd` and `wsdd2` at boot so Homeio can manage them, but nothing started them again. After the first reboot every share was offline, and sharing a new folder failed: `net usershare add` cannot resolve `Everyone` to a SID while `smbd` is down.
- Sharing a folder now enables and starts `smbd`, and `wsdd2` or `wsdd` when one is installed (Windows discovery).
- At startup the bind mount under `Shared/` and the usershare are re-created for every saved share.
- A stopped Samba service is reported as such instead of a generic failure.

**Shares are really published**
- `net usershare info <name>` exits 0 with no output for a share that does not exist, so every share looked already published: the API answered success, the folder was bind-mounted, and Samba never had the share. The output is now read; the share is re-added when it is missing or points at another path, and the request fails if Samba still does not list it.

**Shares open without errors**
- Guests reached shared folders as `nobody`, so folders with mode 700 and files owned by Docker apps' users came back as "access denied" or an empty listing. Whether a share could be created at all also depended on the server's own `smb.conf` (usershares need `usershare max shares` above 0 and `usershare allow guests`).
- Homeio now ships two Samba files, written by the app at startup and before a folder is shared:
  - `packages/os/overlay-common/etc/samba/homeio.conf` → `/etc/samba/homeio.conf`: global settings only (`map to guest = bad user`, usershares on with guests allowed, `multicast dns register` for Finder and the iOS Files app, `max log size`, `log level = 1`). It is included from inside `[global]`, before any other include: `net usershare` reads globals only up to the first share, and CasaOS's `smb.casa.conf`, included from `[global]`, opens one. Included at the end of the file, `usershare allow guests` was never seen even though `testparm` said Yes.
  - `homeio-shares.conf` → `/etc/samba/homeio-shares.conf`, included on the last line: the template share every usershare copies (`guest ok`, writable, `force user = root`, `wide links = no`, `.DS_Store` vetoed).
- In `smb.conf` itself only the two include lines are placed (moved if they are elsewhere). The original file is copied once to `smb.conf.homeio-bak`.
- The app applies this, not `update.sh`, because the in-app updater runs the `update.sh` of the version being replaced, so a server coming from an older version would never get it.
- When the settings change and `smbd` is running, `smbd` is restarted. A reload is not used: `smbcontrol reload-config` crashed smbd 4.17 (PANIC in `load_usershare_service`) right after the template share appeared.

**Samba log size**
- A server had 121 MB in `/var/log/samba`: every `rpcd_*` helper logged `Unknown parameter "guest user"` (the parameter is `guest account`), and nothing rotated those files. The invalid line is commented out in `smb.conf`, and `homeio.conf` sets `max log size = 1000` and `log level = 1`.

**Trash and deleted folders**
- A shared folder moved to the Trash kept being served from there (the bind mount follows the folder). Moving a folder to the Trash now stops sharing it and every share inside it first (`trash-service.ts` → `stopSharingUnder`).
- A share whose bind mount no longer matches its folder is re-bound.
- At startup, a share whose folder no longer exists (outside `Removable/`) is removed. It is not removed when the data disk is simply not mounted yet: if the folder's parent is missing, or `FILES_ROOT` contains nothing but `Shared/` and `Removable/`, the share is kept and only counted as failed.

**CasaOS shares** (`lib/server/modules/files/legacy-samba-shares.ts`)
- Servers migrated from CasaOS still include `/etc/samba/smb.casa.conf`, whose shares Homeio did not know about. At startup each section there becomes a Homeio shared folder with the same name when its folder exists inside `FILES_ROOT` (clients keep their address), follows `FILES_ROOT/<name>` when its own folder is gone but one with that name exists, is dropped when its folder is gone, and is left alone when it points outside `FILES_ROOT`. The file is backed up to `.homeio-bak` first, and a share that cannot be moved is put back.

**SMB client side (Network storage)**
- Share discovery passed `--password` to `smbclient`, readable by any local user in `/proc/<pid>/cmdline`. It now uses a mode-600 authentication file in `/tmp`, removed afterwards, like the mount already did. Usernames or passwords containing a newline are rejected.
- Discovery lists only folders (`Disk` shares), without `print$`, `ADMIN$` and other `$` shares or printers.

**Addresses shown in Files**
- **Copy path** on a shared folder gave `smb://host/DATA/Shared/name`, which no client can open. It now gives `smb://host/name`; on `Shared` itself, `smb://host`.
- The notice after sharing shows that address instead of the disk path.

**update.sh**
- Installs `wsdd` (or `wsdd2`) with `apt-get` when neither is present. Best effort: Debian 12 packages `wsdd` but not `wsdd2`, so a server could end up with neither, and Windows then does not list it under Network. Sharing works without it.

There is no database migration and no API change (the client now reads `shareName`, which the share response already returned). Startup work runs off the startup path in `instrumentation.ts`, only on Linux and not in `DEMO_MODE`; a failure there only affects sharing and is logged.

### Security note

This keeps the access model Homeio already had and makes it work: a shared folder is a Samba usershare with guest access (`guest_ok=y`, `Everyone:F`), so **anyone on the local network can open it without a password, read it, and write to it**. With this PR they also act as `root` inside that folder (`force user = root`), which is what makes folders owned by Docker apps or with mode 700 readable. Access is still limited to the shared folder itself: `wide links = no`, so a symlink cannot lead out of it.

Only share folders you are happy for every device on the LAN to change, and do not expose port 445 to the internet. To limit who can connect, add your own lines to `[global]` in `/etc/samba/smb.conf` (Homeio keeps the user's settings and only manages its two include lines), for example:

```
hosts allow = 192.168.1.0/24 127.0.0.1
hosts deny = 0.0.0.0/0
```

and restart `smbd`, or restrict port 445 in the firewall. Per-user access (password-protected shares) is not part of this PR; it would be a separate feature.

### Files

- `lib/server/modules/files/local-sharing.ts`: start Samba, publish/verify usershares, restore at startup, `stopSharingUnder`, unmounted-disk guard
- `lib/server/modules/files/samba-config.ts` (new): installs `homeio.conf` / `homeio-shares.conf` and places the includes
- `lib/server/modules/files/legacy-samba-shares.ts` (new): CasaOS share migration
- `packages/os/overlay-common/etc/samba/homeio.conf`, `homeio-shares.conf` (new)
- `lib/server/modules/files/network-storage.ts`: authentication file, folder-only discovery
- `lib/server/modules/files/trash-service.ts`, `instrumentation.ts`, `scripts/update.sh`
- `modules/files/components/manager/file-manager-entry-actions.ts`: share address in Copy path and the notice
- Tests: `local-sharing.test.ts`, `samba-config.test.ts`, `legacy-samba-shares.test.ts` (new), plus updates to `network-storage.test.ts`, `trash-service.test.ts`, `file-manager-sharing-actions.test.tsx`

## Type of change

- [x] Bug fix
- [ ] New feature
- [ ] Refactor
- [ ] Docs / chore

## Checklist

- [x] `npm run test` passes (1815 tests in 331 files)
- [x] `npm run lint` passes (0 errors, 24 existing warnings)
- [x] If UI change — screenshot or description of how to verify included below

Also checked: `npx tsc --noEmit` clean, `npm run build` passes.

## Screenshots (if applicable)

No screenshots: the visible change is only the copied address and the notice text. How to verify on a Linux server with Samba installed:

1. In Files, right-click a folder (ideally one owned by a Docker app, or with mode 700) › **Share on the network**. The notice shows `Shared over network: smb://<server>/<name>`. On the server, `net usershare info <name>` lists it and `testparm -s` shows the two `include` lines.
2. **Copy path** on `Shared/<name>` gives `smb://<server>/<name>`.
3. Open it from a client, with no password (guest):
   - Windows: `\\<server-ip>\<name>` in Explorer (the server also appears under Network when `wsdd`/`wsdd2` is installed).
   - macOS: Finder › Go › Connect to Server › `smb://<server>/<name>`, connect as Guest.
   - Linux: `smbclient -N //<server>/<name> -c ls`, or `smb://<server>/<name>` in the file manager.
   The folder lists its content, and you can create and delete a file.
4. Reboot the server. Without opening Files, the share opens again from the client (`systemctl is-active smbd` is `active`).
5. Move the shared folder to the Trash in Files. The share disappears from the client and from `net usershare list`.
6. `ls -la /var/log/samba` stays small; `grep "guest user" /etc/samba/smb.conf` shows only a commented-out line.
