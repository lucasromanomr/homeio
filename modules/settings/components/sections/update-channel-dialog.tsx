"use client";

import { useT, msg } from "@/lib/i18n";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { SystemUpdateChannel, SystemUpdateChannelSettings } from "@/lib/shared/contracts/system";
import { queryKeys } from "@/lib/shared/query-keys";
import { cn } from "@/lib/utils";
import { Chip, Notice, PRIMARY_BUTTON, SECONDARY_BUTTON, errorText } from "@/modules/settings/components/settings-parts";
import { fetchSystemUpdateChannelRequest, saveSystemUpdateChannelRequest } from "@/modules/settings/hooks/backend/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

export const UPDATE_CHANNEL_KEY = ["system", "updates", "channel"] as const;

export function useUpdateChannel() {
  return useQuery({ queryKey: UPDATE_CHANNEL_KEY, queryFn: fetchSystemUpdateChannelRequest });
}

const OPTIONS: { value: SystemUpdateChannel; label: string; hint: string }[] = [
  { value: "stable", label: msg("Stable"), hint: msg("The releases everyone gets") },
  { value: "beta", label: msg("Beta"), hint: msg("Pre-releases too: try what’s coming and tell us what breaks") },
];

/** 2.0.1-beta.3 → 2.0.1: the stable release a beta build is waiting for. */
export function stableOf(version: string) {
  return version.split(/[-+]/)[0] ?? version;
}

/** Board CSet21_channel. */
export function UpdateChannelDialog({
  saved,
  initial = saved,
  betaBuild = false,
  currentVersion,
  onOpenChange,
}: {
  saved: SystemUpdateChannel;
  /** The channel picked when the dialog opens: "Join beta" opens on Beta, "Leave beta" on Stable. */
  initial?: SystemUpdateChannel;
  /** The installed version is a pre-release. */
  betaBuild?: boolean;
  currentVersion?: string;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const [channel, setChannel] = useState(initial);
  const leaving = saved === "beta" && channel === "stable";
  const save = useMutation({
    mutationFn: () => saveSystemUpdateChannelRequest(channel),
    onSuccess: async (data: SystemUpdateChannelSettings) => {
      queryClient.setQueryData(UPDATE_CHANNEL_KEY, data);
      onOpenChange(false);
      // The latest version depends on the channel.
      await queryClient.invalidateQueries({ queryKey: queryKeys.systemUpdates });
    },
  });

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle>{t("Update channel")}</DialogTitle>
          <DialogDescription>{t("Which Homeio versions this server is offered. It still asks before each update.")}</DialogDescription>
        </DialogHeader>
        <fieldset className="flex flex-col overflow-hidden rounded-[18px] border border-line">
          <legend className="sr-only">{t("Channel")}</legend>
          {OPTIONS.map((option) => (
            <label key={option.value} className={cn("flex min-h-[72px] items-center gap-3 border-t border-line px-4 first:border-t-0", channel === option.value && "bg-accent-soft")}>
              <input
                type="radio"
                name="update-channel"
                className="size-[18px] accent-[#1A66E0]"
                checked={channel === option.value}
                onChange={() => setChannel(option.value)}
              />
              <span className="flex flex-col gap-0.5">
                <span className="flex items-center gap-2 text-[15px] font-extrabold">
                  {option.label}
                  {option.value === "stable" ? <Chip tone="ok">{t("Recommended")}</Chip> : null}
                </span>
                <span className="text-[13px] font-semibold text-fg-2">{option.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {leaving && betaBuild && currentVersion ? (
          <div className="flex gap-3 rounded-[18px] bg-accent-soft px-4 py-3.5 text-[13px] font-semibold leading-[1.45]">
            <span aria-hidden className="text-[18px] font-black">i</span>
            <span className="flex flex-col gap-0.5">
              <span className="text-[15px] font-extrabold">{t("You stay on {version} for now", { version: currentVersion })}</span>
              <span>
                {t(
                  "This server runs a beta, which is newer than the latest stable release. Homeio never installs an older version, so no more betas are offered and the next update is the first stable release newer than this one ({stable} or later).",
                  { stable: stableOf(currentVersion) },
                )}
              </span>
            </span>
          </div>
        ) : leaving ? (
          <Notice tone="info">{t("From now on only stable releases are offered.")}</Notice>
        ) : null}
        {channel === "beta" ? (
          <div className="flex gap-3 rounded-[18px] bg-warn-soft px-4 py-3.5 text-[13px] font-semibold leading-[1.45] text-warn-ink">
            <span aria-hidden className="text-[18px] font-black">!</span>
            <span className="flex flex-col gap-0.5">
              <span className="text-[15px] font-extrabold">{t("There is no way back to an older version")}</span>
              <span>{t("Going back to Stable waits for the next stable release, it never reinstalls an older one. Back up first.")}</span>
            </span>
          </div>
        ) : null}
        {save.error ? <Notice tone="bad">{errorText(save.error)}</Notice> : null}
        <DialogFooter className="items-center">
          <span className="mr-auto text-[13px] font-semibold text-fg-2">{t("Docker installs follow their image tag instead.")}</span>
          <button type="button" className={SECONDARY_BUTTON} onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </button>
          <button type="button" className={PRIMARY_BUTTON} disabled={save.isPending || channel === saved} onClick={() => save.mutate()}>
            {save.isPending ? t("Saving…") : t("Save")}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
