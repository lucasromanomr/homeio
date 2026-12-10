"use client";

import { useT } from "@/lib/i18n";
import { StatusScreen } from "./status-screen";

export function SessionLoadingScreen() {
  const t = useT();
  return (
    <StatusScreen
      title={t("Opening your desktop")}
      body={t("Restoring your windows and preferences, and reconnecting to Homeio.")}
    />
  );
}
