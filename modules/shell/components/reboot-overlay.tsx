"use client";

import { useT, msg } from "@/lib/i18n";
import type { HomeioIconName } from "@/components/icons/icon-assets";
import { StatusScreen } from "./status-screen";

type RebootOverlayProps = {
  action: "reboot" | "restart" | "shutdown" | "factory-reset" | "restore" | "update";
  phase: "starting" | "waiting" | "reconnecting";
};

const PHASE_COPY: Record<
  RebootOverlayProps["action"],
  Record<RebootOverlayProps["phase"], { title: string; description: string }>
> = {
  reboot: {
    starting: {
      title: msg("Starting reboot…"),
      description:
        msg("Homeio has accepted the reboot request and is preparing to restart the server."),
    },
    waiting: {
      title: msg("Waiting for server to restart…"),
      description:
        msg("The server is restarting now. This page will reconnect automatically when Homeio is available again."),
    },
    reconnecting: {
      title: msg("Reconnecting to Homeio…"),
      description:
        msg("Homeio is back online. Restoring your session and refreshing live system data."),
    },
  },
  restart: {
    starting: {
      title: msg("Restarting Homeio…"),
      description: msg("Homeio is saving its settings and restarting. Your apps keep running."),
    },
    waiting: {
      title: msg("Restarting Homeio…"),
      description: msg("Back in about 30 seconds. This page reconnects by itself, and your apps keep running."),
    },
    reconnecting: {
      title: msg("Reconnecting to Homeio…"),
      description: msg("Homeio is back. Restoring your session and refreshing live system data."),
    },
  },
  shutdown: {
    starting: {
      title: msg("Starting shutdown…"),
      description:
        msg("Homeio accepted the shutdown request and is preparing to power the machine off."),
    },
    waiting: {
      title: msg("Waiting for server to come back…"),
      description:
        msg("The machine is powered off or still booting. This page will reconnect automatically after the server is started again."),
    },
    reconnecting: {
      title: msg("Reconnecting to Homeio…"),
      description:
        msg("The server is reachable again. Restoring your session and refreshing live system data."),
    },
  },
  "factory-reset": {
    starting: {
      title: msg("Starting factory reset…"),
      description:
        msg("Homeio is stopping containers, clearing Docker state, resetting the database, and wiping /DATA before rebooting."),
    },
    waiting: {
      title: msg("Applying factory reset…"),
      description:
        msg("The server is still running the reset workflow. This page will reconnect automatically when Homeio is available again."),
    },
    reconnecting: {
      title: msg("Reconnecting to Homeio…"),
      description:
        msg("The reset workflow is complete. Checking whether Homeio is ready for login again."),
    },
  },
  restore: {
    starting: {
      title: msg("Starting restore…"),
      description:
        msg("Homeio accepted the restore request and is preparing a full replacement of your data and database."),
    },
    waiting: {
      title: msg("Applying backup restore…"),
      description:
        msg("The restore is running now. This page will reconnect automatically when Homeio becomes available again."),
    },
    reconnecting: {
      title: msg("Reconnecting to Homeio…"),
      description:
        msg("The restored system is back online. Verifying your session and refreshing live state."),
    },
  },
  update: {
    starting: {
      title: msg("Starting Homeio update…"),
      description:
        msg("Homeio accepted the update request and is starting the updater in the background."),
    },
    waiting: {
      title: msg("Applying Homeio update…"),
      description:
        msg("The updater is rebuilding and restarting Homeio now. This page will reconnect automatically when the updated service is available again."),
    },
    reconnecting: {
      title: msg("Reconnecting to Homeio…"),
      description:
        msg("The updated Homeio service is back online. Restoring your session and refreshing live system data."),
    },
  },
};

const ILLUSTRATION: Record<RebootOverlayProps["action"], HomeioIconName> = {
  reboot: "homeio-box",
  restart: "homeio-box",
  shutdown: "homeio-box",
  "factory-reset": "homeio-box",
  restore: "backup",
  update: "update",
};

const ORDER: RebootOverlayProps["phase"][] = ["starting", "waiting", "reconnecting"];

/** Three steps, one per phase, so the screen shows how far along it is. */
const STEP_LABELS: Record<RebootOverlayProps["action"], [string, string, string]> = {
  reboot: [msg("Stopping apps and saving settings"), msg("Restarting the server"), msg("Starting apps")],
  restart: [msg("Saving settings"), msg("Restarting Homeio"), msg("Reconnecting")],
  shutdown: [msg("Stopping apps and saving settings"), msg("Switched off, waiting for it to start"), msg("Starting apps")],
  "factory-reset": [msg("Stopping apps"), msg("Erasing data and settings"), msg("Starting fresh")],
  restore: [msg("Stopping apps"), msg("Restoring your backup"), msg("Starting apps")],
  update: [msg("Downloading the update"), msg("Installing and restarting"), msg("Starting apps")],
};

export function RebootOverlay({ action, phase }: RebootOverlayProps) {
  const t = useT();
  const copy = PHASE_COPY[action][phase];
  const current = ORDER.indexOf(phase);
  const isOff = action === "shutdown" && phase === "waiting";

  return (
    <StatusScreen
      title={isOff ? t("Homeio is off") : t(copy.title)}
      body={
        isOff
          ? t("It is safe to unplug it. Press the power button on the box to start it again; this page reconnects by itself.")
          : t(copy.description)
      }
      illustration={isOff ? "power-off" : ILLUSTRATION[action]}
      dimmed={isOff}
      steps={
        isOff
          ? undefined
          : STEP_LABELS[action].map((label, index) => ({
              label: t(label),
              state: index < current ? "done" : index === current ? "now" : "later",
            }))
      }
    />
  );
}
