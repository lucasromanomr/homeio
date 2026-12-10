"use client";

import { useT } from "@/lib/i18n";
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
import { Card, CardGrid, Hero, Notice, Row, RowValue, Tile, Tiles, errorText } from "@/modules/settings/components/settings-parts";
import type { SettingsBackend } from "@/modules/settings/components/settings-model";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

type Prune = "images" | "volumes" | "cache";

async function clearBuildCache() {
  const response = await fetch("/api/v1/docker/prune/build-cache", { method: "POST" });
  if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error ?? "Docker couldn’t clear the build cache.");
}

export function DockerSection({ backend }: { backend: SettingsBackend }) {
  const t = useT();
  const docker = backend.docker;
  const [confirm, setConfirm] = useState<Prune | null>(null);
  const buildCache = useMutation({ mutationFn: clearBuildCache });
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const answering = !docker.unavailable && docker.engineVersion !== "--";

  async function prune(kind: Prune) {
    setError(null);
    setDone(null);
    try {
      if (kind === "images") await backend.actions.pruneDockerImages();
      else if (kind === "volumes") await backend.actions.pruneDockerVolumes();
      else await buildCache.mutateAsync();
      setDone(kind === "images" ? t("Unused images removed.") : kind === "volumes" ? t("Unused volumes removed.") : t("Build cache cleared."));
    } catch (reason) {
      setError(errorText(reason, t("Docker couldn’t clean up.")));
    }
  }

  return (
    <>
      {docker.warning ? <Notice>{docker.warning}</Notice> : null}
      <Hero
        label={t("Docker")}
        icon="apps"
        title={answering ? (docker.running === 1 ? t("1 container running") : t("{count} containers running", { count: docker.running })) : t("Docker isn’t answering")}
        sub={answering ? t("Docker {engineVersion} · Compose {composeVersion} · {storageDriver}", { engineVersion: docker.engineVersion, composeVersion: docker.composeVersion, storageDriver: docker.storageDriver }) : t("Apps can’t start or stop until it’s back")}
        chips={[answering ? { text: t("Engine healthy"), tone: "ok" } : { text: t("Engine down"), tone: "bad" }]}
        stats={[
          { label: t("Containers"), value: String(docker.total) },
          { label: t("Running"), value: String(docker.running) },
          { label: t("Stopped"), value: String(Math.max(0, docker.total - docker.running)) },
          { label: t("Images"), value: docker.images },
        ]}
      />
      <CardGrid>
        <Card title={t("Clean up")} wide>
          <Tiles>
            <Tile
              icon="apps"
              title={t("Unused images")}
              sub={docker.pruneImages.isPending ? t("Removing…") : t("Images no container uses")}
              disabled={!answering || docker.pruneImages.isPending}
              onClick={() => setConfirm("images")}
            />
            <Tile
              icon="storage"
              title={t("Unused volumes")}
              sub={docker.pruneVolumes.isPending ? t("Removing…") : t("Volumes no container uses")}
              disabled={!answering || docker.pruneVolumes.isPending}
              onClick={() => setConfirm("volumes")}
            />
            <Tile
              icon="containers"
              title={t("Build cache")}
              sub={buildCache.isPending ? t("Clearing…") : t("Layers left from building images")}
              disabled={!answering || buildCache.isPending}
              onClick={() => setConfirm("cache")}
            />
          </Tiles>
          {done ? <p className="pb-2 text-[13px] font-semibold text-ok-ink">{done}</p> : null}
          {error ? <p role="alert" className="pb-2 text-[13px] font-semibold text-danger-ink">{error}</p> : null}
        </Card>
        <Card title={t("Engine")} wide>
          <Row icon="storage" label={t("Storage driver")}>
            <RowValue>{docker.storageDriver}</RowValue>
          </Row>
          <Row icon="advanced" label={t("Cgroup driver")}>
            <RowValue>{docker.cgroupDriver}</RowValue>
          </Row>
          <Row icon="update" label={t("Versions")} hint={t("Docker Engine and Compose")}>
            <RowValue>
              {docker.engineVersion} · {docker.composeVersion}
            </RowValue>
          </Row>
        </Card>
      </CardGrid>
      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === "volumes" ? t("Remove unused volumes?") : confirm === "cache" ? t("Clear the build cache?") : t("Remove unused images?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === "volumes"
                ? t("Unnamed volumes no container uses are deleted with what they hold. Named volumes, where apps keep their data, stay.")
                : confirm === "cache"
                  ? t("Layers Docker kept from building images are deleted. The next build of an app made from a Dockerfile takes longer.")
                  : t("Images no container uses are deleted. Apps download them again when they need them.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className={confirm === "volumes" ? "bg-danger-fill text-white hover:brightness-110" : undefined}
              onClick={() => {
                if (confirm) void prune(confirm);
              }}
            >
              {t("Remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
