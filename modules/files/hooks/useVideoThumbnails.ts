"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { MediaThumbnailMode } from "@/lib/shared/contracts/media";
import type { FileEntry } from "@/modules/files/components/file-manager-presenters";

// Settings › Storage › Video thumbnails, read once per page and shared by
// every grid. Settings writes through setVideoThumbnailMode so open Files
// windows follow at once.

const ENDPOINT = "/api/v1/files/media/thumbnail-settings";
let mode: MediaThumbnailMode | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function load() {
  if (loading || typeof fetch !== "function") return;
  loading = fetch(ENDPOINT, { cache: "no-store" })
    .then((response) => (response.ok ? response.json() : null))
    .then((json: { data?: { mode?: MediaThumbnailMode } } | null) => {
      mode = json?.data?.mode ?? "off";
      emit();
    })
    .catch(() => {
      loading = null;
    });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The current mode, or null until it is known (show icons meanwhile). */
export function useVideoThumbnailMode() {
  const value = useSyncExternalStore(subscribe, () => mode, () => null);
  useEffect(load, []);
  return value;
}

export async function setVideoThumbnailMode(next: MediaThumbnailMode) {
  const response = await fetch(ENDPOINT, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: next }),
  });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  mode = next;
  emit();
}

export function videoThumbnailUrl(entry: Pick<FileEntry, "path" | "mtimeMs">) {
  const params = new URLSearchParams({ path: entry.path, v: String(Math.floor(entry.mtimeMs ?? 0)) });
  return `/api/v1/files/media/thumbnail?${params.toString()}`;
}
