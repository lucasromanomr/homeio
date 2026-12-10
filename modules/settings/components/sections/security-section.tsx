"use client";

import { useT, t as translateNow, msg } from "@/lib/i18n";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import type { SystemSecurityPolicy, SystemSecuritySettings } from "@/lib/shared/contracts/system";
import {
  Card,
  CardGrid,
  Chip,
  Field,
  FIELD,
  Gallery,
  GalleryItem,
  Hero,
  Notice,
  PRIMARY_BUTTON,
  Row,
  SECONDARY_BUTTON,
  errorText,
} from "@/modules/settings/components/settings-parts";
import {
  formatDuration,
  isBanDurationValid,
  isMaxRetriesValid,
  type SettingsBackend,
} from "@/modules/settings/components/settings-model";
import type { SignInEvent } from "@/lib/shared/contracts/auth";
import { deviceName, isHomeioApp, networkOf, seenLabel } from "@/modules/settings/components/sections/users-section";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

type Editing = "firewall" | "fail2ban";

function current(security: SettingsBackend["security"]): SystemSecuritySettings {
  return {
    firewallEnabled: security.firewall.enabled,
    firewallIncomingPolicy: security.firewall.incomingPolicy,
    firewallOutgoingPolicy: security.firewall.outgoingPolicy,
    fail2banEnabled: security.fail2ban.enabled,
    fail2banMaxRetries: security.fail2ban.maxRetries,
    fail2banBanDurationSeconds: security.fail2ban.banDuration,
  };
}

function SecurityDialog({ editing, backend, onOpenChange }: { editing: Editing; backend: SettingsBackend; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const security = backend.security;
  const [draft, setDraft] = useState(() => current(security));
  const [retries, setRetries] = useState(String(security.fail2ban.maxRetries));
  const [minutes, setMinutes] = useState(String(Math.round(security.fail2ban.banDuration / 60)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const maxRetries = Number.parseInt(retries, 10);
  const banSeconds = Number.parseInt(minutes, 10) * 60;
  const valid = editing === "firewall" || (isMaxRetriesValid(maxRetries) && isBanDurationValid(banSeconds));
  const policies = security.firewall.policyOptions;

  async function save() {
    if (!valid) return;
    setSaving(true);
    setError(null);
    try {
      await backend.actions.saveSecuritySettings(
        editing === "firewall" ? draft : { ...draft, fail2banMaxRetries: maxRetries, fail2banBanDurationSeconds: banSeconds },
      );
      onOpenChange(false);
    } catch (reason) {
      setError(errorText(reason, t("The settings couldn’t be saved.")));
    } finally {
      setSaving(false);
    }
  }

  const policySelect = (value: SystemSecurityPolicy, onChange: (next: SystemSecurityPolicy) => void, disabled: boolean) => (
    <select className={FIELD} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value as SystemSecurityPolicy)}>
      {policies.map((policy) => (
        <option key={policy} value={policy}>
          {policyLabel(policy)}
        </option>
      ))}
    </select>
  );

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing === "firewall" ? t("Firewall") : t("Intrusion prevention")}</DialogTitle>
          <DialogDescription>
            {editing === "firewall"
              ? t("UFW decides what may reach this server from the internet. Your home network, Tailscale and apps always get in.")
              : t("Fail2ban bans an address that keeps failing to sign in.")}
          </DialogDescription>
        </DialogHeader>
        {editing === "firewall" ? (
          <>
            <label className="flex items-center justify-between gap-3 text-[15px] font-bold">
              {t("Firewall on")}
              <Switch checked={draft.firewallEnabled} onCheckedChange={(firewallEnabled) => setDraft({ ...draft, firewallEnabled })} aria-label={t("Firewall on")} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("Incoming")}>
                {policySelect(draft.firewallIncomingPolicy, (firewallIncomingPolicy) => setDraft({ ...draft, firewallIncomingPolicy }), !draft.firewallEnabled)}
              </Field>
              <Field label={t("Outgoing")}>
                {policySelect(draft.firewallOutgoingPolicy, (firewallOutgoingPolicy) => setDraft({ ...draft, firewallOutgoingPolicy }), !draft.firewallEnabled)}
              </Field>
            </div>
          </>
        ) : (
          <>
            <label className="flex items-center justify-between gap-3 text-[15px] font-bold">
              {t("Intrusion prevention on")}
              <Switch checked={draft.fail2banEnabled} onCheckedChange={(fail2banEnabled) => setDraft({ ...draft, fail2banEnabled })} aria-label={t("Intrusion prevention on")} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("Ban after")} hint={isMaxRetriesValid(maxRetries) ? t("failed sign-ins") : t("Between {min} and {max}.", { min: security.fail2ban.maxRetriesBounds.min, max: security.fail2ban.maxRetriesBounds.max })}>
                <input className={FIELD} type="number" value={retries} disabled={!draft.fail2banEnabled} onChange={(event) => setRetries(event.target.value)} />
              </Field>
              <Field
                label={t("For")}
                hint={
                  isBanDurationValid(banSeconds)
                    ? t("minutes")
                    : t("Between {min} and {max} minutes.", {
                        min: Math.ceil(security.fail2ban.banDurationBounds.min / 60),
                        max: Math.floor(security.fail2ban.banDurationBounds.max / 60),
                      })
                }
              >
                <input className={FIELD} type="number" value={minutes} disabled={!draft.fail2banEnabled} onChange={(event) => setMinutes(event.target.value)} />
              </Field>
            </div>
          </>
        )}
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <DialogFooter>
          <button type="button" className={SECONDARY_BUTTON} onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </button>
          <button type="button" className={PRIMARY_BUTTON} disabled={!valid || saving} onClick={() => void save()}>
            {saving ? t("Saving…") : t("Save")}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SecuritySection({ backend, isDemoMode }: { backend: SettingsBackend; isDemoMode: boolean }) {
  const t = useT();
  const security = backend.security;
  const [editing, setEditing] = useState<Editing | null>(null);
  const firewall = security.firewall.enabled;
  const fail2ban = security.fail2ban.enabled;
  const on = [firewall, fail2ban, true].filter(Boolean).length;
  const locked = isDemoMode || security.unavailable || security.isLoading;

  return (
    <>
      {isDemoMode ? <Notice tone="info">{t("This is the demo: the firewall and intrusion prevention can’t be changed.")}</Notice> : null}
      {security.error ? <Notice>{security.error}</Notice> : null}
      <Hero
        label={t("Security")}
        icon="secret-key"
        title={on === 3 ? t("Well protected") : t("Could be safer")}
        sub={`${on === 1 ? t("1 of 3 protections is on.") : t("{count} of 3 protections are on.", { count: on })}${on < 3 ? ` ${t("Turn the others on below.")}` : ""}`}
        chips={[
          firewall ? { text: t("Firewall on"), tone: "ok" } : { text: t("Firewall off"), tone: "warn" },
          fail2ban ? { text: t("Banning repeat failures"), tone: "ok" } : { text: t("No intrusion prevention"), tone: "warn" },
        ]}
        stats={[
          { label: t("Ban after"), value: t("{count} tries", { count: security.fail2ban.maxRetries }) },
          { label: t("Ban for"), value: formatDuration(security.fail2ban.banDuration) },
          { label: t("Incoming"), value: security.firewall.enabled ? policyLabel(security.firewall.incomingPolicy) : t("Off") },
          { label: t("Outgoing"), value: security.firewall.enabled ? policyLabel(security.firewall.outgoingPolicy) : t("Off") },
        ]}
      />
      <CardGrid>
        <Card title={t("Protections")} wide>
          <Gallery cols={3}>
            <GalleryItem
              icon="firewall"
              title={t("Firewall")}
              sub={
                firewall
                  ? security.firewall.incomingPolicy === "allow"
                    ? t("Incoming allowed unless a rule says otherwise")
                    : t("Incoming blocked unless a rule says otherwise")
                  : t("Everything can reach the server")
              }
              chip={firewall ? t("On") : t("Off")}
              tone={firewall ? "ok" : "off"}
              action={{ label: t("Rules"), onClick: () => setEditing("firewall"), disabled: locked }}
            />
            <GalleryItem
              icon="secret-key"
              title={t("Intrusion prevention")}
              sub={t("Ban after {maxRetries} failed sign-ins, {duration}", { maxRetries: security.fail2ban.maxRetries, duration: formatDuration(security.fail2ban.banDuration) })}
              chip={fail2ban ? t("On") : t("Off")}
              tone={fail2ban ? "ok" : "off"}
              action={{ label: t("Settings"), onClick: () => setEditing("fail2ban"), disabled: locked }}
            />
            <GalleryItem icon="backup-code" title={t("Password before risky actions")} sub={t("Formatting, resets, restores")} chip={t("On")} tone="ok" />
          </Gallery>
        </Card>
        <Card title={t("Recent sign-ins")} wide>
          <RecentSignIns />
        </Card>
      </CardGrid>
      {editing ? <SecurityDialog key={editing} editing={editing} backend={backend} onOpenChange={(open) => !open && setEditing(null)} /> : null}
    </>
  );
}

const POLICY_LABELS: Record<SystemSecurityPolicy, string> = { allow: msg("Allow"), deny: msg("Deny"), reject: msg("Reject") };

function policyLabel(policy: SystemSecurityPolicy) {
  return translateNow(POLICY_LABELS[policy] ?? policy);
}

const OUTCOME: Record<SignInEvent["outcome"], "ok" | "warn" | "bad"> = { success: "ok", failed: "warn", blocked: "bad" };

function RecentSignIns() {
  const t = useT();
  const signIns = useQuery({
    queryKey: ["settings", "sign-ins"],
    queryFn: async () => {
      const response = await fetch("/api/v1/auth/sign-ins", { cache: "no-store" });
      if (!response.ok) throw new Error(`Request failed (${response.status})`);
      return ((await response.json()) as { data: SignInEvent[] }).data;
    },
  });
  const events = signIns.data ?? [];
  if (signIns.isSuccess && events.length === 0) {
    return <Row icon="machines" label={t("No sign-ins yet")} hint={t("Each one appears here, with the attempts that failed")} />;
  }
  return (
    <>
      {events.map((event) => (
        <Row
          key={`${event.at}-${event.ip}`}
          icon={isHomeioApp(event.userAgent) ? "phone" : "machines"}
          label={event.outcome === "success" ? deviceName(event.userAgent) : `“${event.username}” · ${deviceName(event.userAgent)}`}
          hint={event.ip ? networkOf(event.ip) : t("Unknown address")}
        >
          <Chip tone={OUTCOME[event.outcome]}>
            {event.outcome === "blocked" ? t("Blocked") : event.outcome === "failed" ? t("Wrong password") : seenLabel(event.at, Date.now(), t("Now"))}
          </Chip>
        </Row>
      ))}
    </>
  );
}
