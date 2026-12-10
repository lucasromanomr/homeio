import type { SystemBackupRunAcceptedResponse } from "@/lib/shared/contracts/system";

export type ScheduledRebootConfig = {
  enabled: boolean;
  frequency: "daily" | "weekly";
  dayOfWeek:
    | "monday"
    | "tuesday"
    | "wednesday"
    | "thursday"
    | "friday"
    | "saturday"
    | "sunday";
  time: string;
};

/** The backup goes on in the background; the backups snapshot's `run` follows it. */
export type BackupRunAcceptedResponse = SystemBackupRunAcceptedResponse;
