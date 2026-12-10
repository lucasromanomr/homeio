"use client";

import { t as translateNow } from "@/lib/i18n";
import { useQuery } from "@tanstack/react-query";
import type { HostProcessList } from "@/lib/shared/contracts/system";
import { queryKeys } from "@/lib/shared/query-keys";

async function fetchProcesses(): Promise<HostProcessList> {
  const response = await fetch("/api/v1/system/processes", { cache: "no-store" });
  if (!response.ok) throw new Error(translateNow("Couldn’t read the processes."));
  return ((await response.json()) as { data: HostProcessList }).data;
}

/**
 * Polls every 3 s while the System list is on screen and the browser tab is
 * in front; otherwise it reads once, for the count on the System button.
 * Every reading walks /proc on the server, so nothing polls in the background.
 */
export function useHostProcesses(visible: boolean) {
  return useQuery({
    queryKey: queryKeys.hostProcesses,
    queryFn: fetchProcesses,
    refetchInterval: visible ? 3_000 : false,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: visible,
  });
}
