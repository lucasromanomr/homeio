"use client";

import { useT, t as translateNow, msg } from "@/lib/i18n";
import { AppTile, HomeioIcon } from "@/components/icons/homeio-icon";
import type { HomeioIconName } from "@/components/icons/icon-assets";
import { Check } from "@/components/icons/platform-icons";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import type { SystemFinishState } from "@/lib/shared/contracts/onboarding";
import type { RemoteAccessApp, RemoteAccessStatus } from "@/lib/shared/contracts/remote-access";
import { cn } from "@/lib/utils";
import { useInstalledApps } from "@/modules/apps/hooks/useInstalledApps";
import { useNetworkShares } from "@/modules/files/hooks/useNetworkShares";
import { joinNames, type FirstRunAnswers } from "@/modules/onboarding/components/first-run/first-run-model";
import { RISE_340, StepError, StepFooter, errorMessage } from "@/modules/onboarding/components/first-run/wizard-parts";
import { useEffect, useState } from "react";

/** Boards CUpg_*: the short flow a 1.x install gets once, after updating to 2.0. */

function Tile({ icon, k, v }: { icon: HomeioIconName; k: string; v: string }) {
  return (
    <span className="flex min-w-0 items-center gap-3 rounded-[18px] bg-[rgba(17,19,24,0.04)] px-3.5 py-3 dark:bg-white/5">
      <HomeioIcon name={icon} size={36} />
      <span className="flex min-w-0 flex-col gap-px">
        <span className="text-[12.5px] font-bold text-fg-2">{k}</span>
        <span className="truncate text-[15px] font-extrabold">{v}</span>
      </span>
    </span>
  );
}

const FINISH_POLL_MS = 3_000;

/** Polls the system part of the update until it is no longer running. */
function useSystemFinish() {
  const [state, setState] = useState<SystemFinishState | null>(null);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = () =>
      fetch("/api/v1/setup/system-finish", { cache: "no-store" })
        .then((response) => (response.ok ? (response.json() as Promise<{ data: { state: SystemFinishState } }>) : null))
        .then((json) => {
          if (cancelled) return;
          const next = json?.data.state ?? "not_needed";
          setState(next);
          if (next === "running") timer = setTimeout(poll, FINISH_POLL_MS);
        })
        .catch(() => !cancelled && setState("not_needed"));
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);
  return state;
}

function FinishRow({ state }: { state: SystemFinishState | null }) {
  const t = useT();
  if (state === null || state === "not_needed") return null;
  const running = state === "running";
  const failed = state === "failed";
  return (
    <div role="status" className={cn("mt-1 flex items-center gap-3 rounded-[18px] px-4 py-3", failed ? "bg-danger-soft" : running ? "bg-info-soft" : "bg-ok-soft")}>
      <span className={cn("flex size-[26px] shrink-0 items-center justify-center rounded-full text-white", failed ? "bg-danger" : running ? "bg-accent-fill" : "bg-ok")}>
        {running ? <span className="animate-homeio-spin size-3.5 rounded-full border-[3px] border-white border-t-transparent" /> : null}
        {state === "done" ? <Check className="size-3.5" strokeWidth={3.4} /> : null}
        {failed ? <span className="text-sm font-extrabold">!</span> : null}
      </span>
      <span className="flex flex-col gap-px">
        <span className="text-[14.5px] font-extrabold">{running ? t("Finishing the update") : failed ? t("The update did not finish") : t("Update finished")}</span>
        <span className="text-[13px] font-semibold text-fg-2">
          {running
            ? t("Web server settings and virtual machine tools. About a minute, your apps keep running.")
            : failed
              ? t("Web server settings and virtual machine tools were not applied. Update again from Settings › Updates; the log is there too.")
              : t("Web server settings and virtual machine tools are in place.")}
        </span>
      </span>
    </div>
  );
}

export function UpgradeWelcomeStep({ next, onNext, onLater }: { next: string; onNext: () => void; onLater: () => Promise<void> }) {
  const t = useT();
  const { data: user } = useCurrentUser();
  const { data: apps } = useInstalledApps();
  const { data: shares } = useNetworkShares();
  const finish = useSystemFinish();
  const [busy, setBusy] = useState(false);
  const running = (apps ?? []).filter((app) => app.status === "running").length;
  const shareCount = shares?.length ?? 0;
  return (
    <>
      <div className={cn("flex flex-col gap-2.5", RISE_340)}>
        <span className="text-sm font-extrabold">{t("Kept from Homeio 1.x")}</span>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Tile icon="app-store" k={t("Apps")} v={apps ? t("{count} installed, {running} running", { count: apps.length, running }) : "…"} />
          <Tile icon="folder-data" k={t("Files and shares")} v={shareCount ? (shareCount === 1 ? t("/DATA · 1 network share") : t("/DATA · {count} network shares", { count: shareCount })) : "/DATA"} />
          <Tile icon="appearance" k={t("Wallpaper and theme")} v={t("As you set them")} />
          <Tile icon="users" k={t("Your account")} v={user ? t("{name} · same password", { name: user.username }) : t("Same password")} />
        </div>
        <FinishRow state={finish} />
      </div>
      <StepFooter
        next={next}
        onNext={onNext}
        busy={busy}
        skipLabel={t("Later, in Settings")}
        onSkip={() => {
          setBusy(true);
          void onLater().finally(() => setBusy(false));
        }}
      />
    </>
  );
}

/** Installed apps, each opened at <app>.<name>.homeio.me once switched on (board CUpg_expose). */
export function ExposeStep({ onBack, onDone }: { onBack: () => void; onDone: (answers: FirstRunAnswers | null) => Promise<void> }) {
  const t = useT();
  const [apps, setApps] = useState<RemoteAccessApp[] | null>(null);
  const [on, setOn] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/v1/settings/remote-access", { cache: "no-store" })
      .then((response) => (response.ok ? (response.json() as Promise<{ data: RemoteAccessStatus }>) : null))
      .then((json) => {
        if (cancelled) return;
        const list = json?.data.apps ?? [];
        setApps(list);
        setOn(list.filter((app) => app.enabled).map((app) => app.appId));
      })
      .catch(() => !cancelled && setApps([]));
    return () => {
      cancelled = true;
    };
  }, []);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/v1/settings/remote-access", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ apps: on }),
      });
      if (!response.ok) {
        const json = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(json.error ?? translateNow("The apps couldn’t be saved."));
      }
      await onDone({ exposed: (apps ?? []).filter((app) => on.includes(app.appId)).map((app) => app.name) });
    } catch (reason) {
      setError(errorMessage(reason, msg("The apps couldn’t be saved.")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className={cn("flex flex-col gap-2.5", RISE_340)}>
        {apps === null ? (
          <p className="text-sm font-semibold text-fg-2">{t("Reading your apps…")}</p>
        ) : apps.length === 0 ? (
          <p className="text-sm font-semibold text-fg-2">{t("No app with a web page is installed. Turn them on later from each app’s Network tab.")}</p>
        ) : (
          <>
            <span className="text-sm font-bold">
              {t("Installed on this server")} <span className="font-semibold text-fg-2">{t("· always behind your Homeio sign-in")}</span>
            </span>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {apps.map((app) => {
                const checked = on.includes(app.appId);
                return (
                  <div
                    key={app.appId}
                    className={cn("flex min-h-16 items-center gap-3 rounded-[18px] border-2 bg-hover px-3.5", checked ? "border-accent-fill" : "border-transparent")}
                  >
                    <AppTile src={app.iconUrl} size={40} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-[15px] font-extrabold">{app.name}</span>
                      <span className="truncate font-mono text-xs text-fg-2">{app.host}</span>
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      aria-label={t("Open {name} from outside", { name: app.name })}
                      onClick={() => setOn((current) => (checked ? current.filter((id) => id !== app.appId) : [...current, app.appId]))}
                      className={cn("flex h-[26px] w-11 shrink-0 rounded-full p-[3px]", checked ? "justify-end bg-accent-fill" : "justify-start bg-line-strong")}
                    >
                      <span className="size-5 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.25)]" />
                    </button>
                  </div>
                );
              })}
            </div>
            <span className="text-[13.5px] font-semibold text-fg-2">{t("Change it any time from the app’s Network tab or Settings › Network › Remote access.")}</span>
          </>
        )}
        {error ? <StepError>{error}</StepError> : null}
      </div>
      <StepFooter next={t("Continue")} onNext={() => void save()} busy={busy} onBack={onBack} onSkip={() => void onDone(null)} />
    </>
  );
}

export function UpgradeDoneStep({ answers, onOpen }: { answers: FirstRunAnswers; onOpen: () => void }) {
  const t = useT();
  const { data: user } = useCurrentUser();
  const { data: apps } = useInstalledApps();
  const twoFactor = answers.twoFactor ?? user?.twoFactor?.enabled ?? false;
  const rows = [
    { k: t("Remote access"), v: t(answers.remote ?? msg("Home only")) },
    { k: t("Open from outside"), v: answers.exposed?.length ? joinNames(answers.exposed) : t("None") },
    { k: t("Two-factor sign-in"), v: twoFactor ? t("On") : t("Off") },
    { k: t("Backups"), v: answers.backup ? t(answers.backup) : t("As before") },
    { k: t("Apps"), v: apps ? t("{count} installed, as before", { count: apps.length }) : t("As before") },
    { k: t("Version"), v: `Homeio ${process.env.NEXT_PUBLIC_APP_VERSION ?? "2.0"}` },
  ];
  return (
    <>
      <div className={cn("grid grid-cols-1 gap-2 sm:grid-cols-2", RISE_340)}>
        {rows.map((row) => (
          <span key={row.k} className="flex min-w-0 flex-col gap-0.5 rounded-[18px] bg-[rgba(17,19,24,0.04)] px-4 py-3.5 dark:bg-white/5">
            <span className="text-[12.5px] font-bold text-fg-2">{row.k}</span>
            <span className="truncate text-[15px] font-extrabold">{row.v}</span>
          </span>
        ))}
      </div>
      <StepFooter next={t("Open my desktop")} onNext={onOpen} />
    </>
  );
}
