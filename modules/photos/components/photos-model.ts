import { t as translateNow, uiLocale, type Translate } from "@/lib/i18n";
import type { PhotoItem } from "@/lib/shared/contracts/photos";

export type Section = "timeline" | "favorites" | "videos" | "albums" | "map" | "people";

export type PhotosStatus = {
  photos: number;
  videos: number;
  favorites?: number;
};

// EXIF dates carry no time zone: they are stored as the camera's wall clock in
// UTC, so they are shown in UTC to read what the camera read.
export const dayLabel = (iso: string, now = new Date(), t: Translate = translateNow) => {
  const date = new Date(iso);
  const sameDay = (a: Date, b: Date) => a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth() && a.getUTCDate() === b.getUTCDate();
  if (sameDay(date, now)) return t("Today");
  if (sameDay(date, new Date(now.getTime() - 86_400_000))) return t("Yesterday");
  return date.toLocaleDateString(uiLocale(), { weekday: "long", day: "numeric", month: "long", year: date.getUTCFullYear() === now.getUTCFullYear() ? undefined : "numeric", timeZone: "UTC" });
};
export const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString(uiLocale(), { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" });
export const bytes = (n: number) => (n > 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);
export const photoCount = (n: number) =>
  n === 1 ? translateNow("1 photo") : translateNow("{count} photos", { count: n.toLocaleString(uiLocale()) });

export type DayGroup = { key: string; label: string; items: { photo: PhotoItem; index: number }[] };

/** The timeline's days, newest first as the list comes. Search results keep their order (best first): one group, no days. */
export function groupByDay(photos: PhotoItem[], searching: boolean, now = new Date(), t: Translate = translateNow): DayGroup[] {
  if (searching) return photos.length ? [{ key: "results", label: t("Best matches first"), items: photos.map((photo, index) => ({ photo, index })) }] : [];
  const groups: DayGroup[] = [];
  photos.forEach((photo, index) => {
    const key = photo.takenAt.slice(0, 10);
    if (groups.at(-1)?.key !== key) groups.push({ key, label: dayLabel(photo.takenAt, now, t), items: [] });
    groups.at(-1)!.items.push({ photo, index });
  });
  return groups;
}

/** The small count beside a section in the sidebar; empty when there is nothing to say. */
export function sectionBadge(section: Section, status: PhotosStatus | undefined, albumCount: number | undefined): string | number {
  if (section === "timeline" && status) return (status.photos + status.videos).toLocaleString(uiLocale());
  if (section === "favorites" && status?.favorites) return status.favorites;
  if (section === "videos" && status?.videos) return status.videos;
  if (section === "albums" && albumCount) return albumCount;
  return "";
}

/** The line above the title: how many photos are in view, or what the section is for. */
export function headerCount(view: {
  section: Section;
  searchCount: number | undefined;
  searching: boolean;
  personCount: number | undefined;
  mapPickCount: number | undefined;
  albumCount: number | undefined;
  albumsTotal: number;
  status: PhotosStatus | undefined;
}): string {
  if (view.searching) return view.searchCount === undefined ? translateNow("Searching…") : photoCount(view.searchCount);
  if (view.section === "people") return view.personCount === undefined ? translateNow("Found on this server · nothing leaves it") : photoCount(view.personCount);
  if (view.section === "map") return view.mapPickCount === undefined ? translateNow("Where your photos were taken") : photoCount(view.mapPickCount);
  if (view.section === "albums") {
    if (view.albumCount !== undefined) return photoCount(view.albumCount);
    return view.albumsTotal === 1 ? translateNow("1 album") : translateNow("{count} albums", { count: view.albumsTotal });
  }
  const s = view.status;
  if (!s) return " ";
  const photos = s.photos.toLocaleString(uiLocale());
  return s.videos
    ? translateNow("{photos} photos · {videos} videos", { photos, videos: s.videos.toLocaleString(uiLocale()) })
    : translateNow("{count} photos", { count: photos });
}

/** What an empty grid says, and how to fill it. */
export function emptyState(view: { searching: boolean; inAlbum: boolean; section: Section }): { title: string; hint: string } {
  if (view.searching) return { title: translateNow("Nothing found"), hint: translateNow("Try other words, a place or a person’s name. Searching by what is in a photo needs Faces and search, in People.") };
  if (view.inAlbum) return { title: translateNow("This album is empty"), hint: translateNow("Open a photo and add it here from “In albums”.") };
  if (view.section === "timeline") return { title: translateNow("No photos yet"), hint: translateNow("Turn on Camera backup in the Homeio app, import them from a USB drive, or upload them here.") };
  if (view.section === "favorites") return { title: translateNow("No favorites yet"), hint: translateNow("Tap the heart on a photo to find it here.") };
  return { title: translateNow("No videos yet"), hint: translateNow("Videos from the phone and uploads show here.") };
}
