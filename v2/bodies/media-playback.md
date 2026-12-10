> **Depends on** the interface language PR (branch `fix/2.0-interface-language`); until that one is merged this diff also shows its commits. Only the new commit(s) here are this feature: `feat(files): play any video and song in the page, converting with ffmpeg when needed` and `chore(update): install ffmpeg on updates when it is missing`.

## What this PR does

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

- `scripts/install.sh` already installs `ffmpeg` on v2.0.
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
- `/api/v1/files/asset`: Range parsing fixed (suffix ranges, ends past the file, 416 on unsatisfiable), and file bodies are now pull-based streams that close the file when the client aborts (`lib/server/modules/media/file-stream.ts`).

**Other files**

- Server: `lib/server/modules/media/` (`probe.ts`, `playback-plan.ts`, `hardware.ts`, `transcode-sessions.ts`, `converted-cache.ts`, `cache-root.ts`, `file-stream.ts`, `service.ts`, `api-errors.ts`), contracts in `lib/shared/contracts/media.ts`.
- Client: `lib/client/media-capabilities.ts` (what the browser decodes, `canPlayType` / `isTypeSupported`), `modules/files/components/viewers/video-player.tsx`, `music-player.tsx`, `file-viewer.tsx`.
- `lib/server/modules/files/service.ts`: more video (WMV, FLV, M2TS, MPG, 3GP, VOB) and audio (AIFF, WMA, APE, WavPack, MKA, CAF, DSF) extensions open in the players.
- 16 new UI strings, in all five catalogs.
- Tests: `playback-plan.test.ts`, `transcode-sessions.test.ts`, `file-stream.test.ts`, `media-capabilities.test.ts` (27 tests).

There is no database migration. Docs: `doc/modules/files.md` (Video And Music Playback) and `doc/api-reference.md`.

## Type of change

- [x] Bug fix
- [x] New feature
- [ ] Refactor
- [ ] Docs / chore

## Checklist

- [x] `npm run test` passes (1832 tests)
- [x] `npm run lint` passes (0 errors)
- [x] If UI change — screenshot or description of how to verify included below

`npx tsc --noEmit` and `npm run build` also pass.

How to verify (on a server with ffmpeg; `ffmpeg -version` to check):
1. Put a few files in a folder: an MP4 with H.264/AAC, an MKV with H.264 and AC-3 audio (several audio tracks if you have one), an HEVC MKV, an old AVI (Xvid/MP3), a `.srt` next to one of them with the same name, and an ALAC `.m4a` or a `.wma`.
2. Open each one in Files. The MP4 plays with no badge (direct). The AC-3 MKV shows "Audio converted". The HEVC file shows "Converting on …" in Firefox, and plays without converting in Safari. The AVI is converted.
3. Open the subtitles / audio menu, switch audio track and turn the `.srt` on.
4. Seek far ahead in a converted video: it restarts from there and the timeline keeps the file's time.
5. While converting, check `<stacks root>/.media-cache/sessions/` and the CPU in Monitor; close the player and check the session folder is gone and ffmpeg has exited (`pgrep ffmpeg`).
6. `GET /api/v1/files/media/capabilities` shows the encoder chosen on that machine.
7. Play the ALAC/WMA song in the music player.

## Screenshots (if applicable)

MKV with AC-3 audio: the video is copied and only the audio is converted. Audio and subtitles menu with two tracks. The test file has Portuguese track names ("Comentário"); the UI is in English:

<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/media-playback/desktop-audio-legendas.png" width="900">

HEVC MKV in a browser without HEVC: converted on the CPU (x264) at 1080p; note the System widget at 93% CPU:

<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/media-playback/desktop-hevc-convertendo.png" width="900">

iPhone: an old AVI converted to 480p (its own size), with a Windows-1252 `.srt` next to it shown correctly (the subtitle text is Portuguese, "Ação e coração"):

<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/media-playback/iphone-avi-legenda-cp1252.png" width="360">
