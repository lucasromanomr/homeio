"use client";

import { detectMediaCapabilities, activeCues, parseWebVtt, type SubtitleCue } from "@/lib/client/media-capabilities";
import { uiLocale, useT, t as translateNow } from "@/lib/i18n";
import { Download, Film, Loader2, Maximize2, Pause, Play } from "@/components/icons/platform-icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { MediaAudioTrack, MediaPlayResponse, MediaSessionStatus, MediaSubtitleTrack } from "@/lib/shared/contracts/media";
import { cn } from "@/lib/utils";
import { formatFileSize } from "@/modules/files/components/file-manager-presenters";
import { siblingsOfKind, VIDEO_EXTS, type FileViewerProps } from "@/modules/files/components/viewers/file-viewer";
import { formatTime, Scrubber } from "@/modules/files/components/viewers/media-controls";
import { useVideoThumbnailMode, videoThumbnailUrl } from "@/modules/files/hooks/useVideoThumbnails";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type HlsType from "hls.js";

// "Video player" from the canvas: the video edge to edge, controls on a dark
// glass bar over it, and the folder's other videos on the side.
//
// The server decides how a file plays (see lib/server/modules/media): the
// file itself when this browser decodes it, otherwise an HLS stream that
// ffmpeg makes on the fly (same streams in another container, the audio
// converted, or the video converted on the GPU or CPU). A stream starts at
// an offset into the file; seeking outside what is ready starts a new one
// there, so the timeline below always shows the file's own time.

const SPEEDS = [1, 1.25, 1.5, 2, 0.5];
const HEARTBEAT_MS = 15_000;
const SEEK_DEBOUNCE_MS = 250;

type Source = MediaPlayResponse & { generation: number };

// The player remounts for every video (keyed by path), and the folder list
// beside it with it. Its scroll position is kept here, per folder, so picking
// a video further down doesn't throw the list back to the top.
const listScroll = new Map<string, number>();

type Failure = { code: string; message: string } | null;

function SkipIcon({ forward }: { forward: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={forward ? "M13 7l5 5-5 5M6 7l5 5-5 5" : "M11 7L6 12l5 5M18 7l-5 5 5 5"} />
    </svg>
  );
}

function CaptionsIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="M10 10.5a2 2 0 1 0 0 3M16 10.5a2 2 0 1 0 0 3" />
    </svg>
  );
}

function sessionUrl(id: string) {
  return `/api/v1/files/media/sessions/${encodeURIComponent(id)}`;
}

function stopSession(id: string) {
  void fetch(sessionUrl(id), { method: "DELETE", keepalive: true }).catch(() => undefined);
}

function failureText(code: string) {
  switch (code) {
    case "ffmpeg_missing":
      return translateNow("This video needs converting, but ffmpeg isn’t installed on the server.");
    case "busy":
      return translateNow("Another video is being converted right now. Close it and try again.");
    case "no_video":
      return translateNow("This file has no video to show.");
    default:
      return translateNow("This video can’t be played here. Download it to watch it on your computer.");
  }
}

/** "por" → "português", "pt-BR" → "português (Brasil)"; anything else as it is. */
function languageName(code: string | null) {
  if (!code) return null;
  try {
    const name = new Intl.DisplayNames([uiLocale()], { type: "language" }).of(code);
    return name && name !== code && name !== "root" ? name.charAt(0).toUpperCase() + name.slice(1) : code;
  } catch {
    return code;
  }
}

function subtitleLabel(track: MediaSubtitleTrack) {
  const language = languageName(track.language);
  if (track.label === track.language) return language ?? track.label;
  // "pt-BR forced" → "Português (Brasil) · forced"
  if (track.language && track.label.startsWith(track.language)) {
    const rest = track.label.slice(track.language.length).trim();
    return rest ? `${language} · ${rest}` : (language ?? track.label);
  }
  return language && !track.label.toLowerCase().includes(language.toLowerCase()) ? `${track.label} · ${language}` : track.label;
}

function audioTrackLabel(track: MediaAudioTrack, position: number) {
  const parts = [track.title, languageName(track.language)].filter(Boolean);
  const name = parts.length ? parts.join(" · ") : translateNow("Track {number}", { number: position + 1 });
  const channels = track.channels ? (track.channels > 2 ? `${track.channels - 1}.1` : track.channels === 1 ? translateNow("Mono") : translateNow("Stereo")) : null;
  return [name, track.codec.toUpperCase(), channels].filter(Boolean).join(" · ");
}

/** The video's thumbnail in the folder list, or the film icon until there is one. */
function ListThumbnail({ entry, show }: { entry: FileViewerProps["entry"]; show: boolean }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <span className="relative flex h-[58px] w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-surface-2 text-fg-2">
      {!loaded ? <Film className="size-6" /> : null}
      {show && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- a frame made by this server.
        <img
          src={videoThumbnailUrl(entry)}
          alt=""
          loading="lazy"
          draggable={false}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={cn("absolute inset-0 size-full object-cover", !loaded && "opacity-0")}
        />
      ) : null}
    </span>
  );
}

export function VideoPlayer({ entry, siblings, folderLabel, onOpen, onDownload }: FileViewerProps) {
  const t = useT();
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [preparing, setPreparing] = useState(true);
  const [waiting, setWaiting] = useState(false);
  const [failure, setFailure] = useState<Failure>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [mediaDuration, setMediaDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [audioStream, setAudioStream] = useState<number | undefined>(undefined);
  const [subtitleId, setSubtitleId] = useState<string>("off");
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const videos = siblingsOfKind(siblings, VIDEO_EXTS);
  const listRef = useRef<HTMLElement>(null);
  const thumbnailMode = useVideoThumbnailMode();
  const showThumbnails = thumbnailMode !== null && thumbnailMode !== "off";

  // Before paint: put the list back where it was, and only scroll it when the
  // playing video is out of view (the next one, after the last ended).
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    list.scrollTop = listScroll.get(folderLabel) ?? 0;
    const active = list.querySelector<HTMLElement>("[aria-current='true']");
    if (active) {
      // offsetTop, not getBoundingClientRect: the viewer opens with a scale animation.
      const top = active.offsetTop;
      const bottom = top + active.offsetHeight;
      if (top < list.scrollTop) list.scrollTop = top;
      else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
    }
    listScroll.set(folderLabel, list.scrollTop);
  }, [folderLabel]);

  const generationRef = useRef(0);
  const sessionRef = useRef<string | null>(null);
  const avoidRef = useRef<"direct" | "copy" | undefined>(undefined);
  const startAtRef = useRef(0);
  const timeRef = useRef(0);
  const seekTimerRef = useRef<number | null>(null);
  const failedGenerationRef = useRef(-1);

  const info = source?.info;
  const audioTracks = info?.audioTracks ?? [];
  const defaultAudio = audioTracks.find((track) => track.default)?.index;
  const offset = source?.kind === "hls" ? source.offset : 0;
  const duration = source?.info.durationSeconds ?? (mediaDuration > 0 ? offset + mediaDuration : 0);

  const requestSource = useCallback(
    async (start: number, audio: number | undefined) => {
      const generation = ++generationRef.current;
      setPreparing(true);
      setFailure(null);
      const previous = sessionRef.current;
      sessionRef.current = null;
      try {
        const response = await fetch("/api/v1/files/media/play", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            path: entry.path,
            capabilities: detectMediaCapabilities(),
            start: start > 0 ? start : undefined,
            audioStream: audio,
            avoid: avoidRef.current,
            replaces: previous ?? undefined,
          }),
        });
        const json = (await response.json().catch(() => null)) as { data?: MediaPlayResponse; code?: string } | null;
        if (generation !== generationRef.current) {
          if (json?.data?.kind === "hls") stopSession(json.data.sessionId);
          return;
        }
        if (!response.ok || !json?.data) {
          const code = json?.code ?? "internal_error";
          setFailure({ code, message: failureText(code) });
          setPreparing(false);
          return;
        }
        const data = json.data;
        sessionRef.current = data.kind === "hls" ? data.sessionId : null;
        startAtRef.current = data.kind === "direct" ? start : 0;
        setSource({ ...data, generation });
      } catch {
        if (generation !== generationRef.current) return;
        setFailure({ code: "network", message: failureText("network") });
        setPreparing(false);
      }
    },
    [entry.path],
  );

  // Remounted for each video (keyed by path), so state starts fresh.
  useEffect(() => {
    stageRef.current?.focus({ preventScroll: true });
    void requestSource(0, undefined);
    const onPageHide = () => {
      if (sessionRef.current) navigator.sendBeacon?.(sessionUrl(sessionRef.current));
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      generationRef.current += 1;
      if (sessionRef.current) stopSession(sessionRef.current);
      sessionRef.current = null;
      if (seekTimerRef.current) window.clearTimeout(seekTimerRef.current);
    };
  }, [requestSource]);

  // The browser said it could play the file but couldn't, or the copied
  // stream won't decode: step down to the next way of playing it.
  const fallBack = useCallback(() => {
    if (!source || failedGenerationRef.current === source.generation) return;
    failedGenerationRef.current = source.generation;
    if (source.kind === "direct" && avoidRef.current === undefined) {
      avoidRef.current = "direct";
      void requestSource(timeRef.current, audioStream);
      return;
    }
    if (source.kind === "hls" && source.info.decision !== "transcode" && avoidRef.current !== "copy") {
      avoidRef.current = "copy";
      void requestSource(timeRef.current, audioStream);
      return;
    }
    setFailure({ code: "decode", message: failureText("decode") });
    setPreparing(false);
  }, [audioStream, requestSource, source]);

  // Attach the source: a plain src, Safari's own HLS, or hls.js elsewhere.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !source) return;
    let hls: HlsType | null = null;
    let cancelled = false;
    setMediaDuration(0);
    setBuffered(0);
    if (source.kind === "direct" || detectMediaCapabilities().hls === "native") {
      video.src = source.url;
    } else {
      void import("hls.js").then(({ default: Hls }) => {
        if (cancelled) return;
        if (!Hls.isSupported()) {
          video.src = source.url;
          return;
        }
        let recoveries = 0;
        const instance = new Hls({ startPosition: 0, maxBufferLength: 30, backBufferLength: 60, enableWorker: true });
        hls = instance;
        instance.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return;
          if (recoveries < 2 && data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            recoveries += 1;
            instance.startLoad();
          } else if (recoveries < 2 && data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            recoveries += 1;
            instance.recoverMediaError();
          } else {
            fallBack();
          }
        });
        instance.loadSource(source.url);
        instance.attachMedia(video);
      });
    }
    return () => {
      cancelled = true;
      hls?.destroy();
      video.removeAttribute("src");
      video.load();
    };
    // fallBack changes with source; attaching again for it would restart playback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  // Heartbeat: keeps the stream alive while paused; restarts it if the server lost it.
  useEffect(() => {
    if (source?.kind !== "hls") return;
    const id = source.sessionId;
    const timer = window.setInterval(() => {
      void fetch(sessionUrl(id), { cache: "no-store" }).then((response) => {
        if (response.status === 404 && sessionRef.current === id) {
          sessionRef.current = null;
          void requestSource(timeRef.current, audioStream);
        }
      }).catch(() => undefined);
    }, HEARTBEAT_MS);
    return () => window.clearInterval(timer);
  }, [audioStream, requestSource, source]);

  // Subtitles are drawn by the player, on the file's own timeline.
  useEffect(() => {
    if (subtitleId === "off") {
      setCues([]);
      return;
    }
    let cancelled = false;
    const params = new URLSearchParams({ path: entry.path, track: subtitleId });
    void fetch(`/api/v1/files/media/subtitles?${params.toString()}`)
      .then((response) => (response.ok ? response.text() : ""))
      .then((text) => {
        if (!cancelled) setCues(parseWebVtt(text));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [entry.path, subtitleId]);

  function toggle() {
    const video = videoRef.current;
    if (!video || !source) return;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
  }

  async function seekStream(target: number) {
    const video = videoRef.current;
    if (!video || source?.kind !== "hls") return;
    const relative = target - source.offset;
    let status: MediaSessionStatus | null = null;
    try {
      const response = await fetch(sessionUrl(source.sessionId), { cache: "no-store" });
      if (response.ok) status = ((await response.json()) as { data: MediaSessionStatus }).data;
    } catch {
      status = null;
    }
    // The player only knows the playlist as of its last reload; past that
    // the browser would clamp the seek, so it counts as not ready either.
    const seekable = video.seekable;
    const known = seekable.length > 0 ? seekable.end(seekable.length - 1) : 0;
    const ready = status ? Math.min(status.producedUntil, known) : 0;
    if (status && relative >= status.availableFrom && relative <= ready - 1) {
      video.currentTime = Math.max(0, relative);
    } else {
      void requestSource(target, audioStream);
    }
  }

  function seekTo(target: number) {
    const video = videoRef.current;
    const clamped = Math.max(0, duration > 0 ? Math.min(target, duration - 0.5) : target);
    timeRef.current = clamped;
    setTime(clamped);
    if (!video || !source) return;
    if (source.kind === "direct") {
      video.currentTime = clamped;
      return;
    }
    // Dragging the bar would otherwise start a conversion per pixel.
    if (seekTimerRef.current) window.clearTimeout(seekTimerRef.current);
    seekTimerRef.current = window.setTimeout(() => {
      seekTimerRef.current = null;
      void seekStream(clamped);
    }, SEEK_DEBOUNCE_MS);
  }

  function chooseAudio(value: string) {
    const index = Number.parseInt(value, 10);
    if (!Number.isFinite(index) || index === (audioStream ?? defaultAudio)) return;
    setAudioStream(index);
    void requestSource(timeRef.current, index);
  }

  function enterFullscreen() {
    const stage = stageRef.current;
    const video = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (stage?.requestFullscreen) {
      void stage.requestFullscreen().catch(() => video?.webkitEnterFullscreen?.());
    } else {
      // iPhone Safari only lets the video element itself go full screen.
      video?.webkitEnterFullscreen?.();
    }
  }

  const subtitles = info?.subtitles ?? [];
  const shownCues = activeCues(cues, time);
  const busy = preparing || waiting;

  let modeLabel: string | null = null;
  if (info?.decision === "remux") modeLabel = t("Adapted for this browser");
  else if (info?.decision === "audio") modeLabel = t("Audio converted");
  else if (info?.decision === "transcode") {
    modeLabel = t("Converting on {encoder}", { encoder: info.encoder?.label ?? "CPU" });
    if (info.outputHeight) modeLabel += ` · ${info.outputHeight}p`;
  }

  return (
    <div className="flex min-h-0 flex-1 gap-3.5">
      <div
        ref={stageRef}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === " " || event.key === "k") {
            event.preventDefault();
            toggle();
          } else if (event.key === "ArrowLeft") seekTo(time - 10);
          else if (event.key === "ArrowRight") seekTo(time + 10);
        }}
        className="relative flex min-w-0 flex-1 items-center justify-center overflow-hidden rounded-[22px] bg-black outline-none"
      >
        <video
          ref={videoRef}
          autoPlay
          playsInline
          preload="auto"
          onClick={toggle}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onWaiting={() => setWaiting(true)}
          onPlaying={() => {
            setWaiting(false);
            setPreparing(false);
          }}
          onCanPlay={() => {
            setPreparing(false);
            setWaiting(false);
          }}
          onTimeUpdate={(event) => {
            const absolute = offset + event.currentTarget.currentTime;
            if (seekTimerRef.current) return;
            timeRef.current = absolute;
            setTime(absolute);
          }}
          onLoadedMetadata={(event) => {
            const element = event.currentTarget;
            setMediaDuration(Number.isFinite(element.duration) ? element.duration : 0);
            element.playbackRate = speed;
            if (startAtRef.current > 0) {
              element.currentTime = startAtRef.current;
              startAtRef.current = 0;
            }
          }}
          onProgress={(event) => {
            const ranges = event.currentTarget.buffered;
            if (ranges.length > 0) setBuffered(offset + ranges.end(ranges.length - 1));
          }}
          onError={() => {
            if (source) fallBack();
          }}
          onEnded={() => {
            const index = videos.findIndex((video) => video.path === entry.path);
            const next = videos[index + 1];
            if (next) onOpen(next);
          }}
          className="size-full object-contain"
        />

        {shownCues.length > 0 ? (
          <div className="pointer-events-none absolute inset-x-6 bottom-[132px] flex flex-col items-center gap-1 text-center">
            {shownCues.map((cue) => (
              <span
                key={`${cue.start}-${cue.text}`}
                className="rounded-lg bg-black/65 px-2.5 py-1 text-[clamp(15px,2.4vw,24px)] leading-snug font-semibold whitespace-pre-line text-white"
              >
                {cue.text}
              </span>
            ))}
          </div>
        ) : null}

        <div className="pointer-events-none absolute top-5 left-6 max-w-[70%] text-white max-sm:max-w-[calc(100%-48px)] [text-shadow:0_1px_8px_rgba(0,0,0,0.6)]">
          <span className="block truncate text-xl font-extrabold">{entry.name}</span>
          <span className="text-[13px] font-semibold">{folderLabel}</span>
          {modeLabel ? (
            <span className="mt-1.5 block w-fit max-w-full truncate rounded-full bg-[rgba(12,13,17,0.62)] px-2.5 py-1 text-[11px] font-bold [text-shadow:none] backdrop-blur-[20px] sm:hidden">
              {modeLabel}
            </span>
          ) : null}
        </div>

        {modeLabel ? (
          <span
            title={modeLabel}
            className="absolute top-5 right-5 max-w-[45%] truncate rounded-full max-sm:hidden bg-[rgba(12,13,17,0.62)] px-3 py-1.5 text-xs font-bold text-white backdrop-blur-[20px]"
          >
            {modeLabel}
          </span>
        ) : null}

        {busy && !failure ? (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 text-white">
            <Loader2 className="size-9 animate-spin opacity-90" />
            {preparing ? (
              <span className="rounded-full bg-black/50 px-3 py-1 text-[13px] font-bold">
                {info?.decision === "transcode" ? t("Converting video…") : t("Preparing video…")}
              </span>
            ) : null}
          </div>
        ) : null}

        {failure ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/75 p-8 text-center text-white">
            <span className="max-w-md text-[15px] font-bold">{failure.message}</span>
            <button
              type="button"
              onClick={() => onDownload(entry)}
              className="flex h-11 items-center gap-2 rounded-full bg-white px-5 text-[15px] font-extrabold text-[#111318] transition-transform active:scale-95"
            >
              <Download className="size-4" />
              {t("Download")}
            </button>
          </div>
        ) : null}

        <div className="absolute inset-x-5 bottom-[18px] flex flex-col gap-2.5 rounded-[22px] bg-[rgba(12,13,17,0.62)] px-[18px] py-3.5 text-white backdrop-blur-[20px] max-sm:inset-x-2.5 max-sm:bottom-2.5 max-sm:px-3">
          <div className="flex items-center gap-3 text-[13px] font-bold tabular-nums">
            <span>{formatTime(time)}</span>
            <Scrubber
              label={t("Video position")}
              value={time}
              max={duration}
              buffered={buffered}
              tone="light"
              onSeek={seekTo}
            />
            <span>{formatTime(duration)}</span>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" aria-label={t("Back 10 seconds")} onClick={() => seekTo(time - 10)} className="flex size-[42px] items-center justify-center rounded-full bg-white/12 transition-colors hover:bg-white/20">
              <SkipIcon forward={false} />
            </button>
            <button
              type="button"
              aria-label={playing ? t("Pause") : t("Play")}
              onClick={toggle}
              className="flex size-[52px] items-center justify-center rounded-full bg-white text-[#111318] transition-transform active:scale-95"
            >
              {playing ? <Pause className="size-5 fill-current" /> : <Play className="ml-0.5 size-5 fill-current" />}
            </button>
            <button type="button" aria-label={t("Forward 10 seconds")} onClick={() => seekTo(time + 10)} className="flex size-[42px] items-center justify-center rounded-full bg-white/12 transition-colors hover:bg-white/20">
              <SkipIcon forward />
            </button>
            <span className="flex-1" />
            {audioTracks.length > 1 || subtitles.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={t("Audio and subtitles")}
                    title={t("Audio and subtitles")}
                    className={cn(
                      "flex size-[38px] items-center justify-center rounded-full bg-white/12 transition-colors hover:bg-white/20",
                      subtitleId !== "off" && "bg-white text-[#111318] hover:bg-white/90",
                    )}
                  >
                    <CaptionsIcon />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" side="top" className="z-[200] max-h-[60vh] min-w-[240px] overflow-y-auto">
                  {audioTracks.length > 1 ? (
                    <>
                      <DropdownMenuLabel>{t("Audio")}</DropdownMenuLabel>
                      <DropdownMenuRadioGroup value={String(audioStream ?? defaultAudio ?? "")} onValueChange={chooseAudio}>
                        {audioTracks.map((track, position) => (
                          <DropdownMenuRadioItem key={track.index} value={String(track.index)}>
                            {audioTrackLabel(track, position)}
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </>
                  ) : null}
                  {audioTracks.length > 1 && subtitles.length > 0 ? <DropdownMenuSeparator /> : null}
                  {subtitles.length > 0 ? (
                    <>
                      <DropdownMenuLabel>{t("Subtitles")}</DropdownMenuLabel>
                      <DropdownMenuRadioGroup value={subtitleId} onValueChange={setSubtitleId}>
                        <DropdownMenuRadioItem value="off">{t("Off")}</DropdownMenuRadioItem>
                        {subtitles.map((track) => (
                          <DropdownMenuRadioItem key={track.id} value={track.id}>
                            {subtitleLabel(track)}
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            <button
              type="button"
              aria-label={t("Speed, {speed}×", { speed })}
              onClick={() => {
                const nextSpeed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;
                setSpeed(nextSpeed);
                if (videoRef.current) videoRef.current.playbackRate = nextSpeed;
              }}
              className="flex h-[38px] min-w-[38px] items-center justify-center rounded-full bg-white/12 px-2.5 text-[13px] font-extrabold transition-colors hover:bg-white/20"
            >
              {speed}×
            </button>
            <button
              type="button"
              aria-label={t("Full screen")}
              onClick={enterFullscreen}
              className="flex size-[38px] items-center justify-center rounded-full bg-white/12 transition-colors hover:bg-white/20"
            >
              <Maximize2 className="size-4" />
            </button>
          </div>
        </div>
      </div>

      {videos.length > 1 ? (
        <aside
          ref={listRef}
          onScroll={(event) => listScroll.set(folderLabel, event.currentTarget.scrollTop)}
          className="relative hidden w-[300px] shrink-0 flex-col gap-2.5 overflow-y-auto [overflow-anchor:none] @3xl/files:flex"
        >
          <span className="px-1 pt-1.5 text-[15px] font-extrabold">{t("In this folder")}</span>
          {videos.map((video) => {
            const active = video.path === entry.path;
            return (
              <button
                key={video.path}
                type="button"
                aria-current={active ? "true" : undefined}
                onClick={() => onOpen(video)}
                className={cn(
                  "flex items-center gap-3 rounded-[18px] p-2 text-left transition-colors",
                  active ? "bg-accent-soft" : "hover:bg-hover",
                )}
              >
                <ListThumbnail entry={video} show={showThumbnails} />
                <span className="flex min-w-0 flex-col">
                  <span className={cn("truncate text-sm font-extrabold", active && "text-accent-ink")}>{video.name}</span>
                  <span className="text-xs font-semibold text-fg-2">
                    {active ? (playing ? t("Playing") : t("Paused")) : typeof video.sizeBytes === "number" ? formatFileSize(video.sizeBytes) : ""}
                    {active && duration ? ` · ${formatTime(duration)}` : ""}
                  </span>
                </span>
              </button>
            );
          })}
        </aside>
      ) : null}
    </div>
  );
}
