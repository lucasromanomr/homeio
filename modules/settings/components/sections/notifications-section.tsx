"use client";

import { useT, msg } from "@/lib/i18n";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Card,
  CardGrid,
  Field,
  FIELD,
  Hero,
  Notice,
  PRIMARY_BUTTON,
  Row,
  RowBar,
  RowButton,
  RowSwitch,
  SECONDARY_BUTTON,
} from "@/modules/settings/components/settings-parts";
import { isThresholdValid } from "@/modules/settings/components/settings-model";
import type { DesktopPreferencesApi } from "@/modules/settings/components/settings-model";
import { useState } from "react";
import { EmailDialog, useEmail, useSaveEmail } from "@/modules/settings/components/sections/email-dialog";
import { QuietHoursDialog, describeQuiet, useQuietHours } from "@/modules/settings/components/sections/quiet-hours-dialog";


type Thresholds = { cpu: string; memory: string; disk: string; temperature: string };

function ThresholdsDialog({ preferences, onOpenChange }: { preferences: DesktopPreferencesApi; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const prefs = preferences.notificationPreferences;
  const [draft, setDraft] = useState<Thresholds>({
    cpu: String(prefs.cpuAlertThresholdPercent),
    memory: String(prefs.memoryAlertThresholdPercent),
    disk: String(prefs.diskAlertThresholdPercent),
    temperature: String(prefs.temperatureAlertThresholdCelsius),
  });
  const parsed = {
    cpu: Number.parseInt(draft.cpu, 10),
    memory: Number.parseInt(draft.memory, 10),
    disk: Number.parseInt(draft.disk, 10),
    temperature: Number.parseInt(draft.temperature, 10),
  };
  const valid = isThresholdValid(parsed.cpu) && isThresholdValid(parsed.memory) && isThresholdValid(parsed.disk) && isThresholdValid(parsed.temperature, 150);
  const field = (key: keyof Thresholds, label: string, unit: string) => (
    <Field label={`${t(label)} (${unit})`}>
      <input className={FIELD} type="number" min={1} max={key === "temperature" ? 150 : 100} value={draft[key]} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} />
    </Field>
  );

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Warn me above")}</DialogTitle>
          <DialogDescription>{t("An alert fires when the server stays over one of these.")}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          {field("cpu", msg("CPU"), "%")}
          {field("memory", msg("Memory"), "%")}
          {field("disk", msg("Disk"), "%")}
          {field("temperature", msg("Temperature"), "°C")}
        </div>
        {!valid ? <Notice>{t("Percentages go from 1 to 100, the temperature from 1 to 150 °C.")}</Notice> : null}
        <DialogFooter>
          <button type="button" className={SECONDARY_BUTTON} onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </button>
          <button
            type="button"
            className={PRIMARY_BUTTON}
            disabled={!valid}
            onClick={() => {
              preferences.setNotificationPreferences((current) => ({
                ...current,
                cpuAlertThresholdPercent: parsed.cpu,
                memoryAlertThresholdPercent: parsed.memory,
                diskAlertThresholdPercent: parsed.disk,
                temperatureAlertThresholdCelsius: parsed.temperature,
              }));
              onOpenChange(false);
            }}
          >
            {t("Save")}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function NotificationsSection({ preferences, isDemoMode }: { preferences: DesktopPreferencesApi; isDemoMode: boolean }) {
  const t = useT();
  const [dialog, setDialog] = useState<"thresholds" | "quiet" | "email" | null>(null);
  const email = useEmail().data ?? null;
  const saveEmail = useSaveEmail();
  const emailOn = Boolean(email?.host && email.alerts);
  const address = email?.host ? email.from.replace(/^.*<|>$/g, "") : null;
  const quiet = useQuietHours().data ?? null;
  const prefs = preferences.notificationPreferences;

  const toggles = [
    { key: "systemAlertsEnabled", label: t("The server runs hot or fills up"), icon: "metric-temperature" },
    { key: "updateNotificationsEnabled", label: t("An update is ready"), icon: "update" },
    { key: "backupReportsEnabled", label: t("A backup finishes or fails"), icon: "backup" },
    { key: "securityEventsEnabled", label: t("Someone fails to sign in"), icon: "secret-key" },
  ] as const;

  return (
    <>
      <Hero
        label={t("Notifications")}
        icon="do-not-disturb"
        title={emailOn ? t("Alerts reach your inbox") : t("Alerts stay on this screen")}
        sub={emailOn ? t("Sent by email to {address}, and listed here.", { address }) : t("Turn on email to get them anywhere.")}
        chips={[
          emailOn ? { text: t("Email on"), tone: "ok" } : { text: t("Email off"), tone: "off" },
          ...(quiet?.enabled ? [{ text: t("Quiet {from} to {to}", { from: quiet.from, to: quiet.to }), tone: "info" as const }] : []),
        ]}
      />
      <CardGrid>
        <Card title={t("Where alerts go")} wide>
          <Row icon="mail" label={t("Email")} hint={address ?? t("Set up an email account first")}>
            {email?.host ? (
              <RowButton disabled={isDemoMode || saveEmail.isPending} onClick={() => saveEmail.mutate({ ...email, alerts: !email.alerts })}>
                {email.alerts ? t("Turn off") : t("Turn on")}
              </RowButton>
            ) : (
              <RowButton disabled={isDemoMode || !email} onClick={() => setDialog("email")}>
                {t("Set up")}
              </RowButton>
            )}
          </Row>
        </Card>
        <Card title={t("Tell me when")}>
          {toggles.map((toggle) => (
            <Row key={toggle.key} icon={toggle.icon} label={toggle.label}>
              <RowSwitch
                label={toggle.label}
                checked={prefs[toggle.key]}
                onChange={(value) => preferences.setNotificationPreferences((current) => ({ ...current, [toggle.key]: value }))}
              />
            </Row>
          ))}
          {/* Not on the board, which only shows the hero chip: the way in to quiet hours. */}
          <Row icon="clock" label={t("Quiet hours")} hint={quiet?.enabled ? describeQuiet(quiet) : t("Off")}>
            <RowButton disabled={!quiet || isDemoMode} onClick={() => setDialog("quiet")}>
              {quiet?.enabled ? t("Change") : t("Set up")}
            </RowButton>
          </Row>
        </Card>
        <Card title={t("Warn me above")} cta={{ label: t("Change"), onClick: () => setDialog("thresholds") }}>
          <Row label={t("CPU")}>
            <RowBar value={`${prefs.cpuAlertThresholdPercent}%`} percent={prefs.cpuAlertThresholdPercent} color="#1A66E0" />
          </Row>
          <Row label={t("Memory")}>
            <RowBar value={`${prefs.memoryAlertThresholdPercent}%`} percent={prefs.memoryAlertThresholdPercent} color="#8B5CF6" />
          </Row>
          <Row label={t("Disk")}>
            <RowBar value={`${prefs.diskAlertThresholdPercent}%`} percent={prefs.diskAlertThresholdPercent} color="#EA7A0B" />
          </Row>
          <Row label={t("Temperature")}>
            <RowBar value={`${prefs.temperatureAlertThresholdCelsius} °C`} percent={prefs.temperatureAlertThresholdCelsius} color="#E5484D" />
          </Row>
        </Card>
      </CardGrid>
      {dialog === "email" && email ? <EmailDialog saved={email} onOpenChange={(open) => !open && setDialog(null)} /> : null}
      {dialog === "quiet" && quiet ? <QuietHoursDialog saved={quiet} onOpenChange={(open) => !open && setDialog(null)} /> : null}
      {dialog === "thresholds" ? <ThresholdsDialog preferences={preferences} onOpenChange={(open) => !open && setDialog(null)} /> : null}
    </>
  );
}
