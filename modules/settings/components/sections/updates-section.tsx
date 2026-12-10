"use client";

import { useT } from "@/lib/i18n";
import { imageTag } from "@/modules/apps/components/store/store-model";
import { StoreLogo } from "@/modules/apps/components/store/store-app-card";
import { useSharedStoreActions } from "@/modules/apps/hooks/StoreActionsContext";
import { useStoreCatalog } from "@/modules/apps/hooks/useStoreCatalog";
import {
  Card,
  CardGrid,
  Hero,
  Notice,
  PRIMARY_BUTTON,
  Row,
  RowButton,
  RowSwitch,
  RowValue,
  SECONDARY_BUTTON,
  errorText,
} from "@/modules/settings/components/settings-parts";
import { formatWhen, type SettingsBackend } from "@/modules/settings/components/settings-model";
import { UpdateChannelDialog, stableOf, useUpdateChannel } from "@/modules/settings/components/sections/update-channel-dialog";
import type { DesktopPreferencesApi } from "@/modules/settings/components/settings-model";
import type { SystemUpdateChannel } from "@/lib/shared/contracts/system";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

const AUTO_UPDATE_QUERY_KEY = ["settings", "apps-auto-update"] as const;

const RELEASES = "https://github.com/lucasromanomr/homeio/releases";

export function UpdatesSection({ backend, preferences }: { backend: SettingsBackend; preferences: DesktopPreferencesApi }) {
  const t = useT();
  const updates = backend.updates;
  const catalog = useStoreCatalog({ installedOnly: true });
  const { updateApp, operationsByApp } = useSharedStoreActions();
  const [appError, setAppError] = useState<string | null>(null);
  const channel = useUpdateChannel().data;
  const [channelTarget, setChannelTarget] = useState<SystemUpdateChannel | null>(null);
  const queryClient = useQueryClient();
  const autoUpdate = useQuery({
    queryKey: AUTO_UPDATE_QUERY_KEY,
    queryFn: async () => {
      const response = await fetch("/api/v1/apps/auto-update", { cache: "no-store" });
      if (!response.ok) throw new Error(`Request failed (${response.status})`);
      return ((await response.json()) as { enabled: boolean }).enabled;
    },
  });
  const setAutoUpdate = useMutation({
    mutationFn: async (enabled: boolean) => {
      const response = await fetch("/api/v1/apps/auto-update", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      if (!response.ok) throw new Error(`Request failed (${response.status})`);
      return ((await response.json()) as { enabled: boolean }).enabled;
    },
    onSuccess: (enabled) => queryClient.setQueryData(AUTO_UPDATE_QUERY_KEY, enabled),
  });

  // Opening Updates checks once, when the server is allowed to check by itself.
  const checked = useRef(false);
  const autoCheck = preferences.preferences.autoCheckUpdates;
  const { checkForUpdates } = backend.actions;
  useEffect(() => {
    if (checked.current || !preferences.isHydrated || !autoCheck) return;
    checked.current = true;
    void checkForUpdates({ quiet: true }).catch(() => undefined);
  }, [autoCheck, checkForUpdates, preferences.isHydrated]);

  const apps = (catalog.data?.apps ?? []).filter((app) => app.status === "installed" && app.updateAvailable);
  const busy = (appId: string) => {
    const operation = operationsByApp[appId];
    return Boolean(operation && operation.status !== "success" && operation.status !== "error");
  };

  async function update(appIds: string[]) {
    setAppError(null);
    for (const appId of appIds) {
      try {
        await updateApp({ appId });
      } catch (reason) {
        setAppError(errorText(reason, t("The update couldn’t start.")));
        return;
      }
    }
  }

  const ready = updates.updateAvailable && Boolean(updates.latestVersion);
  const lastChecked = formatWhen(updates.checkedAt);
  const applying = updates.isApplying || updates.isRecoveryActive;

  return (
    <>
      {updates.warning ? <Notice>{updates.warning}</Notice> : null}
      {updates.checkError ? <Notice tone="bad">{updates.checkError}</Notice> : null}
      {updates.applyError ? <Notice tone="bad">{updates.applyError}</Notice> : null}
      {updates.isRecoveryActive ? (
        <Notice tone="info">{t("Homeio is restarting to finish the update. This page reconnects by itself.")}</Notice>
      ) : null}
      <Hero
        label={t("Updates")}
        icon="homeio-box"
        iconSize={104}
        title={ready ? t("Homeio {latestVersion} is ready", { latestVersion: updates.latestVersion }) : t("Homeio {currentVersion} is up to date", { currentVersion: updates.currentVersion })}
        sub={
          ready
            ? t("You have {currentVersion} · your apps keep running", { currentVersion: updates.currentVersion })
            : lastChecked
              ? t("Checked {lastChecked}", { lastChecked })
              : t("Not checked yet")
        }
        chips={
          ready
            ? [{ text: t("New version"), tone: "info" }]
            : []
        }
        actions={
          ready ? (
            updates.canSelfUpdate ? (
              <button type="button" className={PRIMARY_BUTTON} disabled={applying} onClick={() => void backend.actions.applySystemUpdate()}>
                {applying ? t("Updating…") : t("Update now")}
              </button>
            ) : (
              <span className="text-sm font-semibold text-fg-2">{t("This server runs in Docker: pull the new image to update.")}</span>
            )
          ) : (
            <button type="button" className={SECONDARY_BUTTON} disabled={updates.isChecking} onClick={() => void checkForUpdates().catch(() => undefined)}>
              {updates.isChecking ? t("Checking…") : t("Check now")}
            </button>
          )
        }
      />
      <CardGrid>
        <Card title={ready ? t("What’s new in {latestVersion}", { latestVersion: updates.latestVersion }) : t("What’s new")}>
          <Row icon="update" label={t("Release notes")} hint={t("Every change, on GitHub")}>
            <a href={RELEASES} target="_blank" rel="noreferrer" className="h-[34px] shrink-0 content-center rounded-full bg-surface-2 px-3.5 text-[13px] font-extrabold hover:bg-surface-3">
              {t("Read")}
            </a>
          </Row>
        </Card>
        <Card
          title={apps.length === 0 ? t("Apps") : apps.length === 1 ? t("Apps · 1 update") : t("Apps · {count} updates", { count: apps.length })}
          cta={apps.length > 1 ? { label: t("Update all"), onClick: () => void update(apps.map((app) => app.id)) } : undefined}
        >
          {apps.length === 0 ? (
            <Row icon="apps" label={t("Every app is up to date")} hint={catalog.isLoading ? t("Checking…") : t("Compared with each app’s store")} />
          ) : (
            apps.map((app) => {
              const from = imageTag(app.installedImage);
              const to = imageTag(app.image);
              return (
                <Row key={app.id} logo={<StoreLogo app={app} size={36} />} label={app.name} hint={from && to && from !== to ? `${from} → ${to}` : t("New image available")}>
                  <RowButton onClick={() => void update([app.id])} disabled={busy(app.id)}>
                    {busy(app.id) ? t("Updating…") : t("Update")}
                  </RowButton>
                </Row>
              );
            })
          )}
          {appError ? <p role="alert" className="pb-2 text-[13px] font-semibold text-danger-ink">{appError}</p> : null}
        </Card>
        <Card title={t("How updates happen")} wide>
          <Row icon="containers" label={t("Install app updates by themselves")} hint={t("At night, after the backup, one app at a time")}>
            <RowSwitch
              label={t("Install app updates by themselves")}
              checked={autoUpdate.data ?? false}
              disabled={!autoUpdate.isSuccess || setAutoUpdate.isPending}
              onChange={(on) => setAutoUpdate.mutate(on)}
            />
          </Row>
          <Row icon="homeio-box" label={t("Homeio updates")} hint={t("You choose when Homeio itself updates")}>
            <RowValue>{t("Ask me first")}</RowValue>
          </Row>
          <Row
            icon="category-developer"
            label={t("Beta channel")}
            hint={
              channel?.disabledReason ??
              (channel?.channel === "beta"
                ? t("You get pre-releases before everyone else")
                : channel?.betaBuild
                  ? t("Left. Staying on {version} until stable {stable} or later", {
                      version: updates.currentVersion,
                      stable: stableOf(updates.currentVersion),
                    })
                  : t("Off: stable releases only"))
            }
          >
            <RowValue>{channel?.channel === "beta" ? t("Joined") : t("Not joined")}</RowValue>
            {channel && !channel.disabledReason ? (
              <RowButton onClick={() => setChannelTarget(channel.channel === "beta" ? "stable" : "beta")}>
                {channel.channel === "beta" ? t("Leave beta") : t("Join beta")}
              </RowButton>
            ) : null}
          </Row>
        </Card>
      </CardGrid>
      {channelTarget && channel ? (
        <UpdateChannelDialog
          saved={channel.channel}
          initial={channelTarget}
          betaBuild={channel.betaBuild}
          currentVersion={updates.currentVersion}
          onOpenChange={(open) => !open && setChannelTarget(null)}
        />
      ) : null}
    </>
  );
}
