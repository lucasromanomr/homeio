"use client";

import { StatusScreen } from "./status-screen";
import { useT } from "@/lib/i18n";

export function SessionLoadingScreen() {
  const t = useT();
  return (
    <StatusScreen
      title={t("Loading session...")}
      body="Preparing your desktop, restoring preferences, and reconnecting Homeio services now."
    />
  );
}
