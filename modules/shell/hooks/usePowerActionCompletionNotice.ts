"use client";

import { t as translateNow } from "@/lib/i18n";
import { useEffect } from "react";
import { toast } from "sonner";
import { dispatchDesktopNotificationEvent } from "@/lib/desktop/notification-events";
import {
  clearPersistedPowerActionCompletion,
  readPersistedPowerActionCompletion,
} from "@/lib/desktop/reboot-state";

/** Once the desktop is back from a reboot, update or restore, says how it went. */
export function usePowerActionCompletionNotice(recovery: { isHydrated: boolean; isActive: boolean }) {
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!recovery.isHydrated || recovery.isActive) return;

    const completion = readPersistedPowerActionCompletion(window.localStorage);
    if (!completion) return;

    clearPersistedPowerActionCompletion(window.localStorage);

    if (completion.action === "update") {
      toast.success(translateNow("Homeio update completed."));
      return;
    }

    if (completion.tone === "error" || completion.tone === "warning") {
      const title = completion.tone === "error" ? translateNow("Restore Failed") : translateNow("Restore Outcome Unknown");
      const message = completion.message ?? translateNow("The system action did not complete.");
      // Kept on screen until dismissed, and in the notification centre after:
      // this is the one place the person learns their machine is not in the
      // state they asked for.
      (completion.tone === "error" ? toast.error : toast.warning)(title, {
        description: message,
        duration: Infinity,
      });
      dispatchDesktopNotificationEvent({
        id: `power-action-${completion.action}-${completion.completedAt}`,
        title,
        message,
        kind: "backup-report",
      });
      return;
    }

    toast.success(completion.message ?? translateNow("System action completed."));
  }, [recovery.isActive, recovery.isHydrated]);
}
