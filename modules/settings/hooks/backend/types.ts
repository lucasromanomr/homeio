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
