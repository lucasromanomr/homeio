"use client";

import { useT, t as translateNow } from "@/lib/i18n";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Ipv4Config } from "@/lib/shared/contracts/network";
import { throwIfElevationRequired } from "@/modules/auth/elevation/elevation-error";
import { useElevation } from "@/modules/auth/elevation/elevation-provider";
import { Field, FIELD, Notice, PRIMARY_BUTTON, SECONDARY_BUTTON, errorText } from "@/modules/settings/components/settings-parts";
import { apiJson } from "@/modules/settings/components/sections/settings-api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

export const ADDRESS_KEY = ["network", "address"] as const;

export function useAddress() {
  return useQuery({ queryKey: ADDRESS_KEY, queryFn: () => apiJson<Ipv4Config>("/api/v1/network/address"), retry: false });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const isIp = (host: string) => /^\d+\.\d+\.\d+\.\d+$/.test(host);

/**
 * Board CSet21_fixed. The change goes out under a NetworkManager checkpoint;
 * this page then keeps asking the server to confirm until it answers. If it
 * never does (wrong router, address taken), NetworkManager undoes it alone.
 * `fixed` false is the way back to the router's address.
 */
export function FixedAddressDialog({ saved, fixed, onOpenChange }: { saved: Ipv4Config; fixed: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { runElevated } = useElevation();
  const [address, setAddress] = useState(saved.address ?? "");
  const [gateway, setGateway] = useState(saved.gateway ?? "");
  const [dns, setDns] = useState("");
  const [phase, setPhase] = useState<"form" | "waiting" | "kept" | "undone">("form");
  const [error, setError] = useState<string | null>(null);
  // Opened by IP: a new address would leave this page talking to the old one.
  const pageHost = typeof window === "undefined" ? "" : window.location.hostname;
  const movesAway = fixed && isIp(pageHost) && address.trim() !== pageHost;

  async function apply() {
    setError(null);
    try {
      const { checkpoint, rollbackSeconds } = await runElevated(async () => {
        const response = await fetch("/api/v1/network/address", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fixed: fixed ? { address: address.trim(), prefix: saved.prefix ?? 24, gateway: gateway.trim(), dns: dns.split(/[\s,]+/).filter(Boolean) } : null }),
        });
        const payload = (await throwIfElevationRequired(response)) as { data?: { checkpoint: string; rollbackSeconds: number }; error?: string };
        if (!response.ok || !payload.data) throw new Error(payload.error ?? translateNow("The address could not be changed."));
        return payload.data;
      });
      setPhase("waiting");
      const deadline = Date.now() + (rollbackSeconds - 15) * 1000;
      await sleep(4000);
      while (Date.now() < deadline) {
        try {
          const kept = await apiJson<Ipv4Config>("/api/v1/network/address/confirm", { method: "POST", body: { checkpoint } });
          queryClient.setQueryData(ADDRESS_KEY, kept);
          void queryClient.invalidateQueries({ queryKey: ["network"] });
          setPhase("kept");
          return;
        } catch {
          await sleep(2500);
        }
      }
      setPhase("undone");
    } catch (reason) {
      setPhase("form");
      setError(errorText(reason));
    }
  }

  return (
    <Dialog open onOpenChange={(open) => phase !== "waiting" && onOpenChange(open)}>
      <DialogContent className="sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle>{fixed ? t("Make the address fixed") : t("Let the router choose")}</DialogTitle>
          <DialogDescription>
            {fixed
              ? saved.address
                ? t("Today the router gives {address} its address, and could give it another one tomorrow.", { address: saved.address })
                : t("Today the router gives this server its address, and could give it another one tomorrow.")
              : t("The router gives the address again. It may change, so phones and bookmarks could lose the server.")}
          </DialogDescription>
        </DialogHeader>
        {phase === "form" && fixed ? (
          <>
            <Field label={t("Address")} hint={t("Keep the one it has: phones and bookmarks already know it.")}>
              <input className={`${FIELD} font-mono`} value={address} onChange={(event) => setAddress(event.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("Router")}>
                <input className={`${FIELD} font-mono`} value={gateway} onChange={(event) => setGateway(event.target.value)} />
              </Field>
              <Field label={t("DNS")}>
                <input className={`${FIELD} font-mono`} value={dns} placeholder={t("Same as the router")} onChange={(event) => setDns(event.target.value)} />
              </Field>
            </div>
          </>
        ) : null}
        {phase === "form" ? (
          <Notice>
            <strong className="font-extrabold">{t("The connection drops for a few seconds.")}</strong> {t("If this page cannot reach homeio again within 2 minutes, it goes back to how it was by itself.")}
          </Notice>
        ) : null}
        {movesAway && phase === "form" ? <Notice tone="bad">{t("This page is open by address. Open Homeio by its name (like homeio.local) to give it a new address.")}</Notice> : null}
        {phase === "waiting" ? <Notice tone="info">{t("Changing the address, then checking this page can still reach homeio… Keep this window open.")}</Notice> : null}
        {phase === "kept" ? <Notice tone="info">{t("Done. homeio keeps this address from now on.")}</Notice> : null}
        {phase === "undone" ? <Notice tone="bad">{t("homeio could not be reached with the new setting, so it went back to how it was. Check the router’s address and try again.")}</Notice> : null}
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <DialogFooter className="items-center">
          {phase === "form" ? (
            <>
              <span className="mr-auto text-[13px] font-semibold text-fg-2">{t("Next, you confirm with your password.")}</span>
              <button type="button" className={SECONDARY_BUTTON} onClick={() => onOpenChange(false)}>
                {t("Cancel")}
              </button>
              <button type="button" className={PRIMARY_BUTTON} disabled={movesAway || (fixed && (!address.trim() || !gateway.trim()))} onClick={() => void apply()}>
                {fixed ? t("Make it fixed") : t("Let the router choose")}
              </button>
            </>
          ) : (
            <button type="button" className={SECONDARY_BUTTON} disabled={phase === "waiting"} onClick={() => onOpenChange(false)}>
              {phase === "waiting" ? t("Waiting…") : t("Done")}
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
