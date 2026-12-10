"use client";

import { useT } from "@/lib/i18n";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { HomeioIcon } from "@/components/icons/homeio-icon";
import type { WakeDevice } from "@/lib/shared/contracts/system";
import { Field, FIELD, Notice, PRIMARY_BUTTON, SECONDARY_BUTTON, errorText } from "@/modules/settings/components/settings-parts";
import { apiJson } from "@/modules/settings/components/sections/settings-api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

const KEY = ["system", "wake-devices"] as const;
const URL = "/api/v1/system/wake-devices";

/** Board CSet21_wake: the computers Homeio can switch on, added by name and MAC address. */
export function WakeDialog({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const devices = useQuery({ queryKey: KEY, queryFn: () => apiJson<WakeDevice[]>(URL) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: KEY });
  const [name, setName] = useState("");
  const [mac, setMac] = useState("");
  const [woke, setWoke] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const add = useMutation({
    mutationFn: () => apiJson<WakeDevice>(URL, { method: "POST", body: { name, mac } }),
    onSuccess: () => (setName(""), setMac(""), setError(null), refresh()),
    onError: (reason) => setError(errorText(reason)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiJson(`${URL}?id=${encodeURIComponent(id)}`, { method: "DELETE" }),
    onSuccess: refresh,
  });
  const wake = useMutation({
    mutationFn: (id: string) => apiJson<WakeDevice>(`${URL}/${encodeURIComponent(id)}/wake`, { method: "POST" }),
    onSuccess: (device) => (setWoke(device.id), setError(null)),
    onError: (reason) => setError(errorText(reason)),
  });

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle>{t("Computers to wake")}</DialogTitle>
          <DialogDescription>{t("Homeio stays on, so it can switch on the others. From here or from the phone’s Wake PC.")}</DialogDescription>
        </DialogHeader>
        {devices.data?.length ? (
          <div className="flex flex-col overflow-hidden rounded-[18px] border border-line">
            {devices.data.map((device) => (
              <div key={device.id} className="flex min-h-[60px] items-center gap-3 border-t border-line px-4 first:border-t-0">
                <HomeioIcon name="settings-general" size={32} />
                <span className="flex min-w-0 flex-grow flex-col">
                  <span className="text-[15px] font-extrabold">{device.name}</span>
                  <span className="font-mono text-[13px] text-fg-2">{woke === device.id ? t("Wake-up sent") : device.mac}</span>
                </span>
                <button type="button" className={PRIMARY_BUTTON} disabled={wake.isPending} onClick={() => wake.mutate(device.id)}>
                  {t("Wake")}
                </button>
                <button type="button" aria-label={t("Remove {name}", { name: device.name })} className={SECONDARY_BUTTON} disabled={remove.isPending} onClick={() => remove.mutate(device.id)}>
                  {t("Remove")}
                </button>
              </div>
            ))}
          </div>
        ) : null}
        <div className="flex flex-col gap-2.5">
          <span className="text-[14px] font-extrabold">{t("Add a computer")}</span>
          <div className="flex flex-wrap items-end gap-2.5">
            <span className="min-w-[160px] flex-1">
              <Field label={t("Name")}>
                <input className={FIELD} value={name} placeholder={t("Living room PC")} onChange={(event) => setName(event.target.value)} />
              </Field>
            </span>
            <span className="min-w-[180px] flex-1">
              <Field label={t("MAC address")}>
                <input className={`${FIELD} font-mono`} value={mac} placeholder="e0:d5:5e:7b:20:13" onChange={(event) => setMac(event.target.value)} />
              </Field>
            </span>
            <button type="button" className={PRIMARY_BUTTON} disabled={add.isPending || !name.trim() || !mac.trim()} onClick={() => add.mutate()}>
              {t("Add")}
            </button>
          </div>
          <span className="text-[13px] font-semibold text-fg-2">
            {t("The MAC address is in the computer’s network settings. Wake on LAN must be on in its BIOS, and it must be plugged in by cable.")}
          </span>
        </div>
        {error ?? (devices.error ? errorText(devices.error) : null) ? <Notice tone="bad">{error ?? errorText(devices.error)}</Notice> : null}
        <DialogFooter>
          <button type="button" className={SECONDARY_BUTTON} onClick={() => onOpenChange(false)}>
            {t("Done")}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
