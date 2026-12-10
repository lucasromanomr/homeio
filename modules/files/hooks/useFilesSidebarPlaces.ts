"use client";

import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  EMPTY_FILES_SIDEBAR_PLACES,
  sanitizeFilesSidebarPlaces,
  type FilesSidebarPlaces,
} from "@/lib/shared/contracts/files";
import { queryKeys } from "@/lib/shared/query-keys";

async function fetchPlaces(): Promise<FilesSidebarPlaces> {
  const response = await fetch("/api/v1/files/places", { cache: "no-store" });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  const json = (await response.json()) as { data?: unknown };
  return sanitizeFilesSidebarPlaces(json.data);
}

async function savePlaces(places: FilesSidebarPlaces): Promise<FilesSidebarPlaces> {
  const response = await fetch("/api/v1/files/places", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(places),
  });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  const json = (await response.json()) as { data?: unknown };
  return sanitizeFilesSidebarPlaces(json.data);
}

/** "Media/Movies/" and "/Media/Movies" are the same place. */
export function normalizePlacePath(path: string) {
  return path.split("/").filter(Boolean).join("/");
}

/**
 * The person's Files sidebar, saved on the server per user. Changes show at
 * once (optimistic) and roll back if the save fails.
 */
export function useFilesSidebarPlaces() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.filesSidebarPlaces,
    queryFn: fetchPlaces,
    staleTime: 60_000,
  });
  const places = query.data ?? EMPTY_FILES_SIDEBAR_PLACES;

  const mutation = useMutation({
    mutationFn: savePlaces,
    onMutate: async (next) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.filesSidebarPlaces });
      const previous = queryClient.getQueryData<FilesSidebarPlaces>(queryKeys.filesSidebarPlaces);
      queryClient.setQueryData(queryKeys.filesSidebarPlaces, next);
      return { previous };
    },
    onError: (_error, _next, context) => {
      if (context?.previous) queryClient.setQueryData(queryKeys.filesSidebarPlaces, context.previous);
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.filesSidebarPlaces, saved);
    },
  });
  const { mutate } = mutation;

  const current = useCallback(
    () => queryClient.getQueryData<FilesSidebarPlaces>(queryKeys.filesSidebarPlaces) ?? places,
    [queryClient, places],
  );

  const isPinned = useCallback(
    (path: string) => {
      const target = normalizePlacePath(path);
      return places.custom.some((item) => item.path === target);
    },
    [places],
  );

  const addFolder = useCallback(
    (path: string, name?: string) => {
      const target = normalizePlacePath(path);
      if (!target) return;
      const now = current();
      if (now.custom.some((item) => item.path === target)) return;
      mutate({
        ...now,
        custom: [...now.custom, { path: target, name: name?.trim() || target.split("/").at(-1)! }],
      });
    },
    [current, mutate],
  );

  const removeFolder = useCallback(
    (path: string) => {
      const target = normalizePlacePath(path);
      const now = current();
      mutate({ ...now, custom: now.custom.filter((item) => item.path !== target) });
    },
    [current, mutate],
  );

  const hideBuiltin = useCallback(
    (id: string) => {
      const now = current();
      if (now.hidden.includes(id)) return;
      mutate({ ...now, hidden: [...now.hidden, id] });
    },
    [current, mutate],
  );

  const restoreDefaults = useCallback(() => {
    const now = current();
    mutate({ ...now, hidden: [] });
  }, [current, mutate]);

  return {
    places,
    isLoaded: query.isSuccess,
    isPinned,
    addFolder,
    removeFolder,
    hideBuiltin,
    restoreDefaults,
  };
}

/** Real folders only: not the Trash, Starred, Shared or a Google Drive view. */
export function canPinPath(path: readonly string[]) {
  if (path.length === 0) return false;
  const head = path[0];
  return head !== "Trash" && head !== "Shared" && head !== "Drive" && !head.startsWith("⭐");
}
