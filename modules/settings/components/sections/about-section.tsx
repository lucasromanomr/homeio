"use client";

import { useT, uiLocale } from "@/lib/i18n";
import { TELEMETRY_STATS_PAGE_URL } from "@/lib/shared/contracts/telemetry";
import { queryKeys } from "@/lib/shared/query-keys";
import { Card, CardGrid, Hero, Row, RowButton } from "@/modules/settings/components/settings-parts";
import type { SettingsBackend } from "@/modules/settings/components/settings-model";
import { useQuery } from "@tanstack/react-query";

const REPO_URL = "https://github.com/doctor-io/homeio";
const DISCORD_URL = "https://discord.gg/KFzTbRbex3";
const SPONSOR_URL = "https://github.com/sponsors/doctor-io";
const COFFEE_URL = "https://buymeacoffee.com/doctor.io";
// Fetched by the browser only while this page is open. GitHub allows 60
// unauthenticated calls an hour per IP, so the answer is kept for hours.
const STALE_MS = 6 * 60 * 60 * 1000;

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Failed to fetch ${url}`);
  return (await res.json()) as T;
}

function formatCount(value: number | undefined) {
  return value === undefined ? "—" : value.toLocaleString(uiLocale());
}

const LINK_BUTTON =
  "inline-flex h-11 items-center rounded-full px-5 text-[15px] font-extrabold";

export function AboutSection({ backend }: { backend: SettingsBackend }) {
  const t = useT();
  const stars = useQuery({
    queryKey: queryKeys.githubStars,
    queryFn: () => fetchJson<{ stargazers_count: number }>("https://api.github.com/repos/doctor-io/homeio"),
    staleTime: STALE_MS,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const stats = useQuery({
    queryKey: queryKeys.publicStats,
    queryFn: () => fetchJson<{ activeNow?: number; totalReported: number }>("https://homeio.app/api/stats"),
    staleTime: STALE_MS,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const updates = backend.updates;
  const version = updates.currentVersion || backend.general.appVersion;

  return (
    <>
      <Hero
        label={t("About Homeio")}
        icon="homeio-box"
        iconSize={104}
        title={t("Homeio {version}", { version })}
        sub={t("Free and open source under AGPL-3.0. No paid plans, nothing locked.")}
        chips={[
          updates.updateAvailable
            ? { text: t("{latestVersion} is ready", { latestVersion: updates.latestVersion }), tone: "warn" }
            : { text: t("Up to date"), tone: "ok" },
        ]}
        actions={
          <>
            <a href={`${REPO_URL}/releases/tag/v${version}`} target="_blank" rel="noreferrer" className={`${LINK_BUTTON} bg-accent-fill text-white hover:brightness-110`}>
              {t("Release notes")}
            </a>
            <a href={REPO_URL} target="_blank" rel="noreferrer" className={`${LINK_BUTTON} bg-surface-2 text-fg hover:bg-surface-3`}>
              {t("Source code")}
            </a>
          </>
        }
        stats={[
          { label: t("Stars on GitHub"), value: formatCount(stars.data?.stargazers_count) },
          { label: t("Servers running Homeio"), value: formatCount(stats.data?.activeNow) },
        ]}
      />
      <CardGrid>
        <Card title={t("Community")}>
          <Row icon="category-developer" label={t("GitHub")} hint={t("Code, issues and discussions")}>
            <RowButton href={REPO_URL}>{t("Open")}</RowButton>
          </Row>
          <Row icon="users" label={t("Discord")} hint={t("Ask questions and share your setup")}>
            <RowButton href={DISCORD_URL}>{t("Join")}</RowButton>
          </Row>
          <Row icon="cloud-on-demand" label={t("Servers running Homeio")} hint={t("Counted from anonymous usage data")}>
            <RowButton href={TELEMETRY_STATS_PAGE_URL}>{t("See the numbers")}</RowButton>
          </Row>
        </Card>
        <Card title={t("Support Homeio")}>
          <Row icon="heart" label={t("Sponsor on GitHub")} hint={t("Monthly or one time")}>
            <RowButton tone="primary" href={SPONSOR_URL}>
              {t("Sponsor")}
            </RowButton>
          </Row>
          <Row icon="heart" label={t("Buy me a coffee")} hint={t("A one-off thank you")}>
            <RowButton href={COFFEE_URL}>{t("Open")}</RowButton>
          </Row>
          <Row icon="bug" label={t("Report a problem")} hint={t("Opens an issue on GitHub")}>
            <RowButton href={`${REPO_URL}/issues/new`}>{t("Report")}</RowButton>
          </Row>
        </Card>
      </CardGrid>
    </>
  );
}
