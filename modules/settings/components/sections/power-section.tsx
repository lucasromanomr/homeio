"use client";

import { useT, msg, uiLocale } from "@/lib/i18n";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useServerInfo } from "@/modules/system/hooks/useServerInfo";
import { useSystemMetrics } from "@/modules/system/hooks/useSystemMetrics";
import {
  Card,
  CardGrid,
  Field,
  FIELD,
  Hero,
  Notice,
  PRIMARY_BUTTON,
  Row,
  RowButton,
  RowSwitch,
  RowValue,
  SECONDARY_BUTTON,
  Tile,
  Tiles,
  errorText,
} from "@/modules/settings/components/settings-parts";
import {
  DAY_OF_WEEK_OPTIONS,
  SCHEDULE_TIME_OPTIONS,
  dayOfWeekLabel,
  describeSchedule,
  formatUptimeShort,
  type DayOfWeek,
  type SettingsBackend,
} from "@/modules/settings/components/settings-model";
import { cn } from "@/lib/utils";
import { WakeDialog } from "@/modules/settings/components/sections/wake-dialog";
import { useState } from "react";

type Confirm = "restart" | "reboot" | "shutdown" | "reset";

const CONFIRMS: Record<Confirm, { title: string; text: string; action: string }> = {
  restart: {
    title: msg("Restart Homeio?"),
    text: msg("Homeio is back in about 30 seconds. Your apps keep running."),
    action: msg("Restart"),
  },
  reboot: {
    title: msg("Reboot the server?"),
    text: msg("Every app stops and starts again. The server is offline for about 2 minutes."),
    action: msg("Reboot"),
  },
  shutdown: {
    title: msg("Shut down the server?"),
    text: msg("It powers off completely. Someone has to switch it on again before Homeio comes back."),
    action: msg("Shut down"),
  },
  reset: {
    title: msg("Erase Homeio?"),
    text: msg("Every app, image and volume is removed, the database is reset and everything under /DATA is deleted. The server then restarts, ready to set up again."),
    action: msg("Erase"),
  },
};

/** Typing a word makes erasing everything a deliberate act. */
const RESET_WORD = "erase";

function ScheduleDialog({ backend, onOpenChange }: { backend: SettingsBackend; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const saved = backend.power.scheduledReboot;
  const [frequency, setFrequency] = useState(saved.frequency);
  const [dayOfWeek, setDayOfWeek] = useState<DayOfWeek>(saved.dayOfWeek);
  const [time, setTime] = useState(saved.time);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await backend.actions.saveScheduledReboot({ enabled: true, frequency, dayOfWeek, time });
      onOpenChange(false);
    } catch (reason) {
      setError(errorText(reason, t("The schedule couldn’t be saved.")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Reboot on a schedule")}</DialogTitle>
          <DialogDescription>{t("On the server’s clock. Apps come back by themselves.")}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("How often")}>
            <select className={FIELD} value={frequency} onChange={(event) => setFrequency(event.target.value as "daily" | "weekly")}>
              <option value="daily">{t("Every night")}</option>
              <option value="weekly">{t("Once a week")}</option>
            </select>
          </Field>
          <Field label={t("At")}>
            <select className={FIELD} value={time} onChange={(event) => setTime(event.target.value)}>
              {SCHEDULE_TIME_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </Field>
          {frequency === "weekly" ? (
            <Field label={t("On")}>
              <select className={FIELD} value={dayOfWeek} onChange={(event) => setDayOfWeek(event.target.value as DayOfWeek)}>
                {DAY_OF_WEEK_OPTIONS.map((day) => (
                  <option key={day} value={day}>
                    {dayOfWeekLabel(day)}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
        </div>
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <DialogFooter>
          <button type="button" className={SECONDARY_BUTTON} onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </button>
          <button type="button" className={PRIMARY_BUTTON} disabled={saving} onClick={() => void save()}>
            {saving ? t("Saving…") : t("Turn on")}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PowerSection({ backend, isDemoMode }: { backend: SettingsBackend; isDemoMode: boolean }) {
  const t = useT();
  const power = backend.power;
  const { data: metrics } = useSystemMetrics();
  const { data: info } = useServerInfo();
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [typed, setTyped] = useState("");
  const [scheduling, setScheduling] = useState(false);
  const [waking, setWaking] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const uptime = formatUptimeShort(metrics?.uptimeSeconds);
  const bootedAt = metrics ? new Date(Date.now() - metrics.uptimeSeconds * 1000) : null;
  const schedule = power.scheduledReboot;
  const pending = power.restart.isPending || power.reboot.isPending || power.shutdown.isPending || power.factoryReset.isPending;
  const error = power.restart.error ?? power.reboot.error ?? power.shutdown.error ?? power.factoryReset.error;

  async function turnScheduleOff() {
    setScheduleError(null);
    try {
      await backend.actions.saveScheduledReboot({ enabled: false, frequency: schedule.frequency, dayOfWeek: schedule.dayOfWeek, time: schedule.time });
    } catch (reason) {
      setScheduleError(errorText(reason, t("The schedule couldn’t be changed.")));
    }
  }

  function run(kind: Confirm) {
    const action =
      kind === "restart"
        ? backend.actions.restartHomeio
        : kind === "reboot"
          ? backend.actions.rebootNow
          : kind === "shutdown"
            ? backend.actions.shutdownNow
            : backend.actions.factoryReset;
    void action().catch(() => undefined);
  }

  return (
    <>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <Hero
        label={t("Power")}
        icon="homeio-box"
        iconSize={104}
        title={uptime ? t("Running for {uptime}", { uptime }) : t("Running")}
        sub={[
          bootedAt
            ? t("Started {weekday} at {time}", {
                weekday: bootedAt.toLocaleDateString(uiLocale(), { weekday: "long" }),
                time: bootedAt.toLocaleTimeString(uiLocale(), { hour: "2-digit", minute: "2-digit", hour12: false }),
              })
            : null,
          info ? (info.battery.hasBattery ? t("has a battery") : t("on mains power")) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        chips={[schedule.enabled ? {
                text:
                  schedule.frequency === "daily"
                    ? t("Reboots every night at {time}", { time: schedule.time })
                    : t("Reboots every {day} at {time}", { day: dayOfWeekLabel(schedule.dayOfWeek), time: schedule.time }),
                tone: "info",
              } : { text: t("No reboot scheduled"), tone: "off" }]}
      />
      {!isDemoMode && !power.reboot.available && !power.shutdown.available ? (
        <Notice tone="info">{t("Homeio can’t restart or switch off this machine: that needs Homeio installed directly on a Linux server.")}</Notice>
      ) : null}
      <CardGrid>
        <Card title={t("Now")} wide>
          <Tiles>
            <Tile icon="homeio-box" title={t("Restart Homeio")} sub={t("Apps keep running")} disabled={!power.restart.available || pending || isDemoMode} onClick={() => setConfirm("restart")} />
            <Tile icon="auto-heal" title={t("Reboot the server")} sub={t("About 2 minutes offline")} disabled={!power.reboot.available || pending || isDemoMode} onClick={() => setConfirm("reboot")} />
            <Tile icon="power-off" title={t("Shut down")} sub={t("Someone must switch it on")} disabled={!power.shutdown.available || pending || isDemoMode} onClick={() => setConfirm("shutdown")} />
            <Tile icon="phone" title={t("Wake on LAN")} sub={t("From the Homeio app")} disabled={isDemoMode} onClick={() => setWaking(true)} />
          </Tiles>
        </Card>
        <Card title={t("Schedule")}>
          <Row icon="clock" label={t("Reboot on a schedule")} hint={schedule.enabled ? describeSchedule(schedule) : t("Off")} disabled={!schedule.available}>
            <RowSwitch
              label={t("Reboot on a schedule")}
              checked={schedule.enabled}
              disabled={!schedule.available || schedule.isPending || isDemoMode}
              onChange={(on) => (on ? setScheduling(true) : void turnScheduleOff())}
            />
          </Row>
          <Row icon="battery" label={t("Power supply")} hint={t("What the server runs on")}>
            <RowValue>{info ? (info.battery.hasBattery ? t("Battery") : t("Mains")) : "—"}</RowValue>
          </Row>
          {scheduleError ?? schedule.error ? <p role="alert" className="pb-2 text-[13px] font-semibold text-danger-ink">{scheduleError ?? schedule.error}</p> : null}
        </Card>
        <Card title={t("Start over")}>
          <Row icon="power-off" label={t("Erase Homeio")} hint={t("Apps, users, settings and everything in /DATA.")}>
            <RowButton tone="danger" disabled={!power.factoryReset.available || pending || isDemoMode} onClick={() => setConfirm("reset")}>
              {t("Reset")}
            </RowButton>
          </Row>
        </Card>
      </CardGrid>
      {waking ? <WakeDialog onOpenChange={setWaking} /> : null}
      {scheduling ? <ScheduleDialog backend={backend} onOpenChange={setScheduling} /> : null}
      <AlertDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) {
            setConfirm(null);
            setTyped("");
          }
        }}
      >
        {confirm ? (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t(CONFIRMS[confirm].title)}</AlertDialogTitle>
              <AlertDialogDescription>{t(CONFIRMS[confirm].text)}</AlertDialogDescription>
            </AlertDialogHeader>
            {confirm === "reset" ? (
              <Field label={t("Type “{RESET_WORD}” to confirm", { RESET_WORD })}>
                <input autoFocus className={FIELD} value={typed} onChange={(event) => setTyped(event.target.value)} />
              </Field>
            ) : null}
            <AlertDialogFooter>
              <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
              <AlertDialogAction
                className={cn(confirm !== "reboot" && confirm !== "restart" && "bg-danger-fill text-white hover:brightness-110")}
                disabled={confirm === "reset" && typed.trim().toLowerCase() !== RESET_WORD}
                onClick={() => run(confirm)}
              >
                {t(CONFIRMS[confirm].action)}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        ) : null}
      </AlertDialog>
    </>
  );
}
