> **Depends on the interface language PR (branch `fix/2.0-interface-language`); until it is merged this diff also shows its commits.** The 12 commits after `docs: how to add and translate UI strings` are this PR. Based on the current `main` (2.0.0, after the `refactor/clean-code` merge).

## What this PR does

This PR groups 4 changes around the network and Files. They are grouped because they touch the same areas (Samba sharing, the server's network address, the Files menus and `scripts/update.sh`) and the later ones build on the earlier ones:

1. **SMB sharing fixes** (7 commits, `fix(sharing)` / `fix(files)` / `fix(os)`): shared folders survive a reboot, are really published, open without "access denied", leave with the folder when it goes to the Trash, stop flooding `/var/log/samba`, take over CasaOS shares, and the copied address is one a client can open. SMB passwords are kept off the command line. **Read the security note in section 1.**
2. **Main connection and Wi-Fi in Settings › Network** (2 commits): choose whether cable or Wi-Fi carries the traffic, turn Wi-Fi on/off, join and forget networks, with an automatic undo if the server becomes unreachable.
3. **Copy network path** (1 commit): "Copy network path" (`smb://…`) and "Copy Windows network path" (`\\…`) in the menu of a shared folder.
4. **Media playback in Files** (2 commits): any video and song plays in the page; ffprobe picks direct play, remux, audio-only conversion or a full ffmpeg conversion (hardware encoder when one works), with subtitles and audio tracks.

Each section below is the description of one change. The commits keep the order above, so each change can be read commit by commit.

---

### 1. SMB sharing fixes

Fixes folder sharing over the network (Files › **Share on the network**). On a real server, shared folders went offline after a reboot, opened empty or with "access denied", sometimes were never published at all, kept being served after the folder went to the Trash, and the copied address (`smb://host/DATA/Shared/name`) did not open in any client. It also stops Samba from filling `/var/log/samba`, keeps SMB passwords off the command line, and takes over shares left by CasaOS.

7 commits, each a separate fix, in the order they were found on a test server.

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

#### Security note (shared folders)

This keeps the access model Homeio already had and makes it work: a shared folder is a Samba usershare with guest access (`guest_ok=y`, `Everyone:F`), so **anyone on the local network can open it without a password, read it, and write to it**. With this PR they also act as `root` inside that folder (`force user = root`), which is what makes folders owned by Docker apps or with mode 700 readable. Access is still limited to the shared folder itself: `wide links = no`, so a symlink cannot lead out of it.

Only share folders you are happy for every device on the LAN to change, and do not expose port 445 to the internet. To limit who can connect, add your own lines to `[global]` in `/etc/samba/smb.conf` (Homeio keeps the user's settings and only manages its two include lines), for example:

```
hosts allow = 192.168.1.0/24 127.0.0.1
hosts deny = 0.0.0.0/0
```

and restart `smbd`, or restrict port 445 in the firewall. Per-user access (password-protected shares) is not part of this PR; it would be a separate feature.

#### Files (sharing)

- `lib/server/modules/files/local-sharing.ts`: start Samba, publish/verify usershares, restore at startup, `stopSharingUnder`, unmounted-disk guard
- `lib/server/modules/files/samba-config.ts` (new): installs `homeio.conf` / `homeio-shares.conf` and places the includes
- `lib/server/modules/files/legacy-samba-shares.ts` (new): CasaOS share migration
- `packages/os/overlay-common/etc/samba/homeio.conf`, `homeio-shares.conf` (new)
- `lib/server/modules/files/network-storage.ts`: authentication file, folder-only discovery
- `lib/server/modules/files/trash-service.ts`, `instrumentation.ts`, `scripts/update.sh`
- `modules/files/components/manager/file-manager-entry-actions.ts`: share address in Copy path and the notice
- Tests: `local-sharing.test.ts`, `samba-config.test.ts`, `legacy-samba-shares.test.ts` (new), plus updates to `network-storage.test.ts`, `trash-service.test.ts`, `file-manager-sharing-actions.test.tsx`

**How to verify** (no screenshots: the visible change is only the copied address and the notice text), on a Linux server with Samba installed:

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

---

### 2. Main connection and Wi-Fi in Settings › Network

Adds two cards to **Settings › Network**: **Connections**, to choose which link (cable or Wi-Fi) carries the server's traffic, and **Wi-Fi**, to turn the radio on or off, join a nearby network and forget saved ones. Before this, a server with both cable and Wi-Fi always used whatever NetworkManager picked, and Wi-Fi could only be managed from a shell.

**Connections**
- Lists the wired and Wi-Fi links NetworkManager manages. Docker bridges, veths and Tailscale are left out.
- Shows which one is the main connection (the one that holds the default route), with its address.
- "Make main" makes another connected link the main one. "Automatic" goes back to NetworkManager's own order (cable first, then Wi-Fi).
- A link without a gateway cannot be made the main one (409).

**Wi-Fi**
- Toggle for the Wi-Fi radio, the list of networks nearby, "Join" with a password (8 to 63 characters, or none for a saved/open network), and "Forget" for saved networks.

**Fixed address**
- The existing fixed-address dialog now edits the connection that carries the traffic (NetworkManager's primary connection). Before, it picked the Wi-Fi whenever a radio was associated, even when the server was on cable.

**Safety: nothing here can leave the server unreachable**
- Every change that could cut the server off (make main, Wi-Fi off, join) returns a token. The browser has to reach the server again and confirm it with `POST /api/v1/network/confirm` within 60 seconds (`DBUS_HELPER_CHANGE_ROLLBACK_SECONDS`).
- If no confirm arrives, the helper undoes the change. Make main and join also run under a NetworkManager checkpoint (`CheckpointCreate`, 75 s), so NetworkManager rolls back by itself even if the helper process dies. For join, the checkpoint also deletes the new profile, and the server returns to the network it was on.
- A wrong Wi-Fi password is detected while joining (the device falls back to disconnected/failed) and rolled back right away, with a 401 "Could not join … Check the password."
- Turning Wi-Fi off, or forgetting the network the server is online through, is refused (409) when no other connection with a gateway remains.
- The UI says so before you confirm ("Safe to try. If this page cannot reach homeio again within a minute, the change is undone by itself."). All change routes require the password again (elevated session).

**How it works**
- The choice is a route metric, not a profile edit. The helper gives the chosen link a metric below all the others (50, or lower if needed; NetworkManager's defaults are 100 for wired and 600 for Wi-Fi) and applies it with `Device.Reapply`. The other links stay up as backup and take over if the main one drops.
- The choice is saved in `/var/lib/home-server/network-policy.json` (`{ primary, forgottenSsids }`, mode 0600, written atomically; path overridable with `HOMEIO_NETWORK_POLICY_PATH`). The helper applies it again 5 s after start and a few seconds after each connection change. This is needed on systems where netplan regenerates the NetworkManager profiles in `/run` at every boot (Raspberry Pi OS: `netplan-eth0`, `netplan-wlan0-*`): edits to those profiles would be lost, so they are left alone. Forgetting a netplan Wi-Fi is remembered in the same file and enforced the same way.
- Demo mode (`DEMO_MODE`) serves a made-up cable + Wi-Fi server and a few nearby networks, with the same confirm/undo flow in memory. No real interface is touched.

**Files**
- Helper (root, D-Bus): `services/dbus-helper/network-service.mjs` (devices, set primary, Wi-Fi on/off, guarded join, forget, confirm/undo, policy enforcement), `services/dbus-helper/network-policy.mjs` (policy file, metric plan, "is there another way out" check), `index.mjs` (new RPC methods, policy re-apply), `protocol.mjs` (allowed methods and parameter validation, one validator per method in `PARAM_VALIDATORS`: interface names, SSID, UUID tokens), `config.mjs` (`CHANGE_ROLLBACK_SECONDS`).
- Server: `lib/server/modules/network/connections.ts` (input checks, demo state, calls to the helper), `connections-http.ts` (error mapping), `helper-client.ts` (new helper calls), `service.ts` (demo Wi-Fi scan), `lib/shared/contracts/network.ts` (`NetworkDevicesState`, `PendingNetworkChange`).
- UI: `modules/settings/components/sections/network-connections.tsx` (new), `network-section.tsx` (mounts it).
- Strings: the new UI text is in all five catalogs in `lib/i18n/messages/`.
- Tests: `services/dbus-helper/__tests__/network-routing.test.ts` (metric plan, way-out check, policy file), `services/dbus-helper/__tests__/protocol.test.ts` (new methods), `lib/server/modules/network/__tests__/connections.test.ts` (input checks and the demo flow).

**API** (all under `/api/v1/network`, `Cache-Control: no-store`)
- `GET /connections`: devices, main connection, choice, Wi-Fi radio state, saved networks.
- `PUT /primary` `{ iface: "eth0" | null }`: elevated session. Returns `{ token, rollbackSeconds }`.
- `PUT /wifi` `{ enabled }`: elevated session. Off returns a token; on needs no confirm.
- `POST /wifi/join` `{ ssid, password? }`: elevated session. Waits until the server is on the new network (up to about 50 s), then returns a token.
- `POST /wifi/forget` `{ ssid }`: elevated session.
- `POST /confirm` `{ token }`: keeps the change. Returns 410 if it was already undone or kept.

There is no database migration. The only new state is the policy file above.

**How to verify:**
- With `DEMO_MODE=true`: open Settings › Network. The Connections card shows Cable (eth0) as Main and Wi-Fi (wlan0) with "Make main". Make Wi-Fi the main one, confirm with the password, and check that it stays after the page confirms. Then turn Wi-Fi off, join a nearby network and forget one.
- On a real server with cable and Wi-Fi: make Wi-Fi the main one and run `ip route` (the default route via wlan0 now has the lower metric). Reboot and check that it is still the main one. Choose "Automatic" to go back.
- Undo: make a change, then close the tab before it confirms (or unplug the link you are using). After about a minute the previous setup is back by itself.
- Refusal: on a Wi-Fi-only server, turning Wi-Fi off or forgetting the current network is refused.

---

### 3. Copy the network path of a shared folder

Adds two entries to the menu of a folder that is shared on the network, so you can open it from another computer without typing its address:

- **Copy network path**: `smb://<address>/<share>`, for Finder, the iOS/iPadOS Files app and Linux file managers.
- **Copy Windows network path**: `\\<address>\<share>`, for Windows Explorer.

They appear wherever the shared folder is shown in Files (its own place on disk, not only under `Shared/`), on right click or touch and hold. A folder that is not shared does not get them.

**How it works**
- The address is the server's IP address, or its hostname when it has no IP yet. The share is the **share name**, not the folder's path on disk, so a folder `Media/Movies` shared as `Filmes` is copied as `smb://192.168.1.12/Filmes`.
- If the server has neither an IP nor a hostname yet, an error toast says "This server has no network address yet" and nothing is copied.
- `modules/files/components/manager/file-manager-entry-actions.ts`: new `handleCopyNetworkPath(shareName, style)`. The clipboard code (with the `execCommand` fallback for plain HTTP) moved into a small `copyText()` helper. "Copy path" uses the same helper and works as before.
- `modules/files/components/menus/file-manager-overlays.tsx`: the two menu items, shown for a single folder whose share is active.
- `modules/files/components/manager/file-manager-view.tsx` and `file-manager-dialog-layer.tsx`: pass the context folder's share name to the menu.
- Four new strings in all five catalogs (`lib/i18n/messages/*.ts`): "Copy network path", "Copy Windows network path", "Network path copied", "This server has no network address yet".

No API change, no database migration, no docs change.

This builds on section 1: the share response's `shareName` and the `smb://<address>/<share>` address. The "Shared over network" notice from section 1 goes through `t()` with two strings (`Shared over network: smb://{address}/{shareName}` and `Shared over network as "{shareName}"`), which replace the old `Shared over network: /{sharedPath}` in all five catalogs.

Tests: `modules/files/components/__tests__/file-manager-sharing-actions.test.tsx` has two new cases. A folder `Media/Movies` shared as `Filmes` copies `smb://192.168.1.12/Filmes` and `\\192.168.1.12\Filmes`; a folder that is not shared has no "Copy network path" item.

**How to verify:**
1. In Files, right click a folder (or touch and hold it) and pick **Share on the network**.
2. Right click it again: the menu now has **Copy network path** and **Copy Windows network path**.
3. Pick each one and paste. You get `smb://<server IP>/<share name>` and `\\<server IP>\<share name>`.
4. On a Mac, paste the first one in Finder › Go › Connect to Server; on Windows, paste the second one in the Explorer address bar. The shared folder opens.
5. Right click a folder that is not shared: neither item is there.
6. Switch the language in Settings › General: the two items and the "Network path copied" toast are translated.

---

### 4. Play any video and song in Files

Files can now play any video and any song in the page, not only the ones the browser happens to decode.

Before, the video player handed the file to `<video>` as it was. MKV and AVI files, HEVC in most browsers, 10-bit H.264 (anime encodes) and files with AC-3/DTS audio failed or played without sound. The Range handler in `/api/v1/files/asset` also broke on suffix ranges (`bytes=-500`) and on ends past the file size, which some players send.

Now the browser says what it can decode, the server reads the file with `ffprobe`, and the cheapest way to play it is picked. Only when nothing else works is the video converted with `ffmpeg`.

**How it decides (remux vs transcode)**

`lib/server/modules/media/playback-plan.ts` (pure, no I/O, unit tested) picks one of four ways:

| Decision | When | Cost |
|---|---|---|
| `direct` | The browser plays the container, the video codec and the audio codec of the default track (for example MP4 with H.264 + AAC). | None. The file is served as is, with byte ranges. |
| `remux` | The video is H.264 (8-bit 4:2:0), or HEVC where the browser decodes HEVC (Safari, and Chrome/Edge with hardware HEVC), and the audio is AAC, but the container is MKV/AVI/TS/etc. | Almost none. The same streams are copied into fMP4 HLS segments (`-c copy`). |
| `audio` | Same as remux, but the audio is AC-3, E-AC-3, DTS, TrueHD, FLAC, Opus, PCM… | Small. The video is copied, only the audio becomes stereo AAC 160k. |
| `transcode` | The video codec is something the browser can't decode: HEVC in Firefox, 10-bit H.264, 4:2:2/4:4:4, MPEG-2, MPEG-4 Part 2/Xvid (old AVI), WMV, VC-1… | High. The video is converted to H.264. |

Choosing an audio track that is not the file's default also goes through a stream, because a browser only plays a file's default track.

If the browser still fails (it said it could decode something it can't), the player asks again without direct play, then without copying, so the last step is always a full conversion.

**HLS and hls.js**

Anything that is not `direct` is played as fMP4 HLS (`index.m3u8`, `init.mp4`, `seg_00000.m4s`…, 4-second segments, keyframes forced on segment boundaries when converting). Safari plays HLS natively. Other browsers use [hls.js](https://github.com/video-dev/hls.js) over Media Source Extensions (`ManagedMediaSource` on iOS 17.1+). hls.js is a new dependency (`hls.js ^1.7.5`, Apache-2.0) and is loaded with a dynamic `import()` only when a stream is played, so it is not in the Files bundle otherwise. If the browser has neither native HLS nor MSE, only `direct` files play and the others show "This video can't be played here. Download it to watch it on your computer."

**Encoder / GPU detection**

`lib/server/modules/media/hardware.ts` runs once per server process, on the first video that needs converting:
1. `ffmpeg -version` and `ffmpeg -encoders`. If ffmpeg is missing, nothing is converted (see below).
2. Hardware H.264 encoders ffmpeg was built with are tried in this order: NVIDIA NVENC (`h264_nvenc`), Intel Quick Sync (`h264_qsv`), VAAPI on each `/dev/dri/renderD*` (Intel/AMD), V4L2 M2M (`h264_v4l2m2m`). Each one is tried with a real one-second test encode (`testsrc2`, 1280x720), because being listed is not enough: a Raspberry Pi 5 lists `h264_v4l2m2m` but has no H.264 encoder block (the Pi 4 has one, the Pi 5 removed it), and VAAPI needs a render node the service user may not be allowed to open. Failed probes are not logged as errors (new `quiet` option on `run()`).
3. If none works, `libx264` on the CPU (`-preset veryfast -crf 23`, capped bitrate).
4. A hardware encoder that fails on a particular file before the first segment is retried on the CPU for that file.

`GET /api/v1/files/media/capabilities` returns what was found (ffmpeg version, encoder, what was tried, CPU cores, board model, transcode limit), and the player shows the encoder in a badge while converting ("Converting on CPU (x264) · 1080p", "Audio converted", "Adapted for this browser").

Overrides in `.env.example`: `MEDIA_ENCODER=auto|software|<ffmpeg encoder name>`, `MEDIA_MAX_TRANSCODES` (default 1 on CPU, 2 with a hardware encoder or 8+ cores, max 8), `MEDIA_CACHE_DIR`.

**CPU and disk cost**

- Direct play and remux cost practically nothing; audio-only conversion is light even on a Pi.
- A CPU conversion is expensive: on the test machine one 1080p HEVC conversion took the CPU to about 90% (second screenshot). To keep small boards usable, CPU conversion on ARM (Raspberry Pi) is limited to 720p, other machines to 1080p, and the output never goes above the source height. Bitrate is capped at 6 Mbit/s above 720p, 3 Mbit/s otherwise.
- ffmpeg runs at nice 10 (`lib/server/platform/media.ts`), so the web server and apps keep priority.
- At most `MEDIA_MAX_TRANSCODES` conversions run at once, across all users. If the limit is reached, the same person's older player gives way; if the conversions belong to someone else, the request gets 503 "Another video is being converted right now. Close it and try again." Remux/audio streams are capped at 6 sessions in total.
- ffmpeg is paused (`SIGSTOP`) when it is 2 minutes ahead of the playhead and resumed (`SIGCONT`) under 1 minute, so a paused video does not keep the CPU busy or fill the disk.
- Disk: with the 2-minute pause ahead and segments more than 5 minutes behind the playhead deleted, an open player keeps about 7 minutes of video on disk: roughly 300 MB at the 6 Mbit/s cap for a conversion, and the source bitrate for a remux. It is all deleted when the player closes.

**Temporary files and cleanup**

- Everything goes under `<stacks root>/.media-cache` (next to the photo thumbnails, on the data disk) or `MEDIA_CACHE_DIR`. Never `/tmp`, which is a RAM disk on recent Debian and Raspberry Pi OS.
- Stream segments: `.media-cache/sessions/<uuid>/`. The folder is deleted when the player closes (`DELETE` on the session), when the page goes away (`pagehide` → `navigator.sendBeacon`, a `POST` to the same URL), or after 60 s without a heartbeat (the player sends one every 15 s). The whole `sessions/` folder is wiped once when the server starts, so a crash leaves nothing behind; ffmpeg children are killed on process exit.
- Seeking outside what is ready kills the current ffmpeg and starts a new one at that time (`replaces`), deleting the old folder. Copied video starts on the keyframe before the requested time; the timeline always shows the file's own time.
- Converted songs and subtitles are cached under `.media-cache/audio` and `.media-cache/subtitles`, keyed by path, size and mtime, so a changed file is converted again. Songs are limited to 2 GB, oldest removed first; subtitles are a few KB each.

**Songs and subtitles**

- Songs the browser can't decode (ALAC, WMA, APE, WavPack, AIFF, DSF…) are converted once to AAC and cached; the music player asks `GET /api/v1/files/media/audio?path=…&accept=…` with the codecs the browser reported and gets the file itself when it plays it.
- Audio track menu with language, title, codec and channels.
- Subtitles: text tracks inside the file (SRT, ASS/SSA, mov_text, WebVTT) and `.srt` / `.vtt` / `.ass` files with the video's name in the same folder (also `name.pt.srt` etc.). They are converted to WebVTT (Windows-1252 files detected and decoded, common for old Portuguese/Spanish subtitles) and drawn by the player itself, so they also show over HLS and in fullscreen. Image subtitles (PGS, VobSub) are not supported.

**ffmpeg requirement and install**

- `scripts/install.sh` already installs `ffmpeg` on 2.0.
- `scripts/update.sh` gets `ensure_media_tools`: if `ffmpeg` or `ffprobe` is missing (a machine installed before ffmpeg was in install.sh), it is installed with apt during the update. If apt fails, the update continues with a warning.
- `Dockerfile`: `ffmpeg` added to the `apk add` line.
- `ffmpeg` and `ffprobe` are added to `ALLOWED_BINARIES` in `lib/server/platform/process.ts`. Long-running streams use `spawnFfmpeg()` in `lib/server/platform/media.ts`, fixed to the `ffmpeg` binary, with arguments built in code from the probed file, never from the request.
- Without ffmpeg, files the browser plays directly still play; anything else shows "This video needs converting, but ffmpeg isn't installed on the server."

**API routes** (all require a session; paths go through the same Files read checks as `/files/asset`, `resolveReadableFileAbsolutePath`)

- `POST /api/v1/files/media/play` – body: `path`, browser `capabilities`, optional `start`, `audioStream`, `avoid` (`direct`|`copy`), `replaces`. Returns the decision, the URL (the file or the playlist), duration, audio tracks, subtitle tracks and the encoder.
- `GET /api/v1/files/media/sessions/[id]` – stream status, also the heartbeat. `DELETE` (and `POST`, for beacons) stops it. Sessions are per user.
- `GET /api/v1/files/media/sessions/[id]/[file]` – `index.m3u8`, `init.mp4`, `seg_NNNNN.m4s` only (pattern-checked).
- `GET /api/v1/files/media/audio` – a song, as is or converted to AAC, with byte ranges.
- `GET /api/v1/files/media/subtitles` – one subtitle track as WebVTT.
- `GET /api/v1/files/media/capabilities` – ffmpeg and the encoder in use.
- `/api/v1/files/asset`: Range parsing fixed (suffix ranges, ends past the file, 416 on unsatisfiable), and file bodies are now pull-based streams that close the file when the client aborts (`lib/server/modules/media/file-stream.ts`). The route keeps 2.0's `handleApiAction` wrapper; only the streaming inside it changed.

**Other files**

- Server: `lib/server/modules/media/` (`probe.ts`, `playback-plan.ts`, `hardware.ts`, `transcode-sessions.ts`, `converted-cache.ts`, `cache-root.ts`, `file-stream.ts`, `service.ts`, `api-errors.ts`), contracts in `lib/shared/contracts/media.ts`.
- Client: `lib/client/media-capabilities.ts` (what the browser decodes, `canPlayType` / `isTypeSupported`), `modules/files/components/viewers/video-player.tsx`, `music-player.tsx`, `file-viewer.tsx`.
- `lib/server/modules/files/service.ts`: more video (WMV, FLV, M2TS, MPG, 3GP, VOB) and audio (AIFF, WMA, APE, WavPack, MKA, CAF, DSF) extensions open in the players.
- 16 new UI strings, in all five catalogs.
- Tests: `playback-plan.test.ts`, `transcode-sessions.test.ts`, `file-stream.test.ts`, `media-capabilities.test.ts` (27 tests).

There is no database migration. Docs: `doc/modules/files.md` (Video And Music Playback) and `doc/api-reference.md`.

**How to verify** (on a server with ffmpeg; `ffmpeg -version` to check):
1. Put a few files in a folder: an MP4 with H.264/AAC, an MKV with H.264 and AC-3 audio (several audio tracks if you have one), an HEVC MKV, an old AVI (Xvid/MP3), a `.srt` next to one of them with the same name, and an ALAC `.m4a` or a `.wma`.
2. Open each one in Files. The MP4 plays with no badge (direct). The AC-3 MKV shows "Audio converted". The HEVC file shows "Converting on …" in Firefox, and plays without converting in Safari. The AVI is converted.
3. Open the subtitles / audio menu, switch audio track and turn the `.srt` on.
4. Seek far ahead in a converted video: it restarts from there and the timeline keeps the file's time.
5. While converting, check `<stacks root>/.media-cache/sessions/` and the CPU in Monitor; close the player and check the session folder is gone and ffmpeg has exited (`pgrep ffmpeg`).
6. `GET /api/v1/files/media/capabilities` shows the encoder chosen on that machine.
7. Play the ALAC/WMA song in the music player.

---

### Migrations and update script (all four changes)

None of the four changes has a database migration. New state on disk: `/var/lib/home-server/network-policy.json` (section 2), the Samba files under `/etc/samba` (section 1) and `<stacks root>/.media-cache` (section 4). `scripts/update.sh` gets two best-effort steps (install `wsdd`/`wsdd2` and `ffmpeg`/`ffprobe` when missing); a failure there only prints a warning.

## Type of change

- [x] Bug fix
- [x] New feature
- [ ] Refactor
- [ ] Docs / chore

## Checklist

- [x] `npm run test` passes (1931 tests in 349 files)
- [x] `npm run lint` passes (0 errors; 200 warnings: the 197 already on `main`, plus complexity/length on `VideoPlayer` and on the new `WifiCard`)
- [x] If UI change — screenshot or description of how to verify included below

Also run on this branch: `npx tsc --noEmit` clean, `npm run build` passes. The i18n test (`lib/i18n/__tests__/i18n.test.ts`) passes: every new string is in all five catalogs and none is stale.

## Screenshots (if applicable)

**1. SMB sharing** and **3. Copy network path**: no screenshots; see "How to verify" in those sections.

**2. Main connection and Wi-Fi.** All prints are from demo mode, in English.

Desktop, the Connections and Wi-Fi cards:
<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/network-primary/desktop-connections.png" width="800">

Making Wi-Fi the main connection, with the undo notice:
<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/network-primary/desktop-make-main.png" width="800">

Wi-Fi card with networks nearby:
<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/network-primary/desktop-wifi.png" width="800">

Joining a network:
<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/network-primary/desktop-join.png" width="800">

Phone width:
<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/network-primary/iphone-connections.png" width="300"> <img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/network-primary/iphone-make-main.png" width="300">

**4. Media playback.** MKV with AC-3 audio: the video is copied and only the audio is converted. Audio and subtitles menu with two tracks. The test file has Portuguese track names ("Comentário"); the UI is in English:

<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/media-playback/desktop-audio-legendas.png" width="900">

HEVC MKV in a browser without HEVC: converted on the CPU (x264) at 1080p; note the System widget at 93% CPU:

<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/media-playback/desktop-hevc-convertendo.png" width="900">

iPhone: an old AVI converted to 480p (its own size), with a Windows-1252 `.srt` next to it shown correctly (the subtitle text is Portuguese, "Ação e coração"):

<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/media-playback/iphone-avi-legenda-cp1252.png" width="360">
