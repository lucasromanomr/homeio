import "server-only";

import path from "node:path";
import { resolveStoreStacksRoot } from "@/lib/server/storage/data-root";

/**
 * Where converted songs, subtitles and live stream segments go: on the data
 * disk next to the photo thumbnails, never in /tmp (a RAM disk on recent
 * Debian and Raspberry Pi OS). MEDIA_CACHE_DIR moves it.
 */
export function mediaCacheRoot() {
  const configured = process.env.MEDIA_CACHE_DIR?.trim();
  if (configured) return path.resolve(configured);
  return path.join(resolveStoreStacksRoot(), ".media-cache");
}
