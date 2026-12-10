import { t as translateNow } from "@/lib/i18n";
import type { SetupBackupSources, SetupRestoreRequest } from "@/lib/shared/contracts/onboarding";
import type {
  SystemBackupFoldersResponse,
  SystemBackupListResponse,
  SystemBackupSettings,
  SystemBackupSettingsInput,
  SystemPreferences,
  SystemRestoreAcceptedResponse,
  SystemSecuritySettings,
  SystemUpdateApplyAcceptedResponse,
  SystemUpdateChannel,
  SystemUpdateChannelSettings,
  SystemUpdateStatus,
} from "@/lib/shared/contracts/system";
import { DEFAULT_SCHEDULED_REBOOT_CONFIG } from "@/modules/settings/hooks/backend/constants";
import { throwIfElevationRequired } from "@/modules/auth/elevation/elevation-error";
import type {
  BackupRunAcceptedResponse,
  ScheduledRebootConfig,
} from "@/modules/settings/hooks/backend/types";

type ApiErrorPayload = {
  error?: string;
};

type ApiEnvelope<T> = {
  data?: T;
};

type TimedSettingsRequestOptions<T> = {
  endpoint: string;
  errorMessage: string;
  init?: RequestInit;
  readData?: (payload: ApiEnvelope<T>) => T;
};

async function readErrorMessage(response: Response, fallbackMessage: string) {
  // Throws ElevationRequiredError first when that is what came back; a body can
  // only be read once, so the check has to live where the reading happens.
  const payload = (await throwIfElevationRequired(response)) as ApiErrorPayload;
  return payload.error ?? `${fallbackMessage} (${response.status})`;
}

async function requestSettingsData<T>({
  endpoint,
  errorMessage,
  init,
  readData,
}: TimedSettingsRequestOptions<T>): Promise<T> {
  const response = await fetch(endpoint, init);

  if (!response.ok) {
    throw new Error(await readErrorMessage(response, errorMessage));
  }

  const payload = (await response.json()) as ApiEnvelope<T>;
  return readData ? readData(payload) : (payload.data as T);
}

export function fetchSystemUpdatesRequest(): Promise<SystemUpdateStatus> {
  return requestSettingsData<SystemUpdateStatus>({
    endpoint: "/api/v1/system/updates",
    errorMessage: translateNow("Failed to load Homeio updates"),
    init: {
      cache: "no-store",
    },
  });
}

export function checkSystemUpdatesRequest(): Promise<SystemUpdateStatus> {
  return requestSettingsData<SystemUpdateStatus>({
    endpoint: "/api/v1/system/updates/check",
    errorMessage: translateNow("Failed to check for Homeio updates"),
    init: {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
    },
  });
}

export function applySystemUpdateRequest(version?: string): Promise<SystemUpdateApplyAcceptedResponse> {
  return requestSettingsData<SystemUpdateApplyAcceptedResponse>({
    endpoint: version
      ? `/api/v1/system/updates/apply?version=${encodeURIComponent(version)}`
      : "/api/v1/system/updates/apply",
    errorMessage: translateNow("Failed to schedule Homeio update"),
    init: {
      method: "POST",
    },
  });
}

export function fetchSystemUpdateChannelRequest(): Promise<SystemUpdateChannelSettings> {
  return requestSettingsData<SystemUpdateChannelSettings>({
    endpoint: "/api/v1/system/updates/channel",
    errorMessage: translateNow("Failed to load the update channel"),
    init: { cache: "no-store" },
  });
}

export function saveSystemUpdateChannelRequest(channel: SystemUpdateChannel): Promise<SystemUpdateChannelSettings> {
  return requestSettingsData<SystemUpdateChannelSettings>({
    endpoint: "/api/v1/system/updates/channel",
    errorMessage: translateNow("Failed to save the update channel"),
    init: {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channel }),
    },
  });
}

export function fetchSystemPreferencesRequest(): Promise<SystemPreferences> {
  return requestSettingsData<SystemPreferences>({
    endpoint: "/api/v1/system/preferences",
    errorMessage: translateNow("Failed to load system preferences"),
    init: {
      cache: "no-store",
    },
  });
}

export function saveSystemPreferencesRequest(input: SystemPreferences): Promise<SystemPreferences> {
  return requestSettingsData<SystemPreferences>({
    endpoint: "/api/v1/system/preferences",
    errorMessage: translateNow("Failed to save system preferences"),
    init: {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    },
  });
}

export function fetchSystemSecurityRequest(): Promise<SystemSecuritySettings> {
  return requestSettingsData<SystemSecuritySettings>({
    endpoint: "/api/v1/system/security",
    errorMessage: translateNow("Failed to load security settings"),
    init: {
      cache: "no-store",
    },
  });
}

export function saveSystemSecurityRequest(
  input: SystemSecuritySettings,
): Promise<SystemSecuritySettings> {
  return requestSettingsData<SystemSecuritySettings>({
    endpoint: "/api/v1/system/security",
    errorMessage: translateNow("Failed to save security settings"),
    init: {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    },
  });
}

export function rebootNowRequest(): Promise<unknown> {
  return requestSettingsData<unknown>({
    endpoint: "/api/v1/system/power/reboot",
    errorMessage: translateNow("Failed to schedule reboot"),
    init: {
      method: "POST",
    },
  });
}

export function restartHomeioRequest(): Promise<unknown> {
  return requestSettingsData<unknown>({
    endpoint: "/api/v1/system/power/restart-homeio",
    errorMessage: translateNow("Failed to restart Homeio"),
    init: {
      method: "POST",
    },
  });
}

export function shutdownNowRequest(): Promise<unknown> {
  return requestSettingsData<unknown>({
    endpoint: "/api/v1/system/power/shutdown",
    errorMessage: translateNow("Failed to schedule shutdown"),
    init: {
      method: "POST",
    },
  });
}

export function factoryResetRequest(): Promise<unknown> {
  return requestSettingsData<unknown>({
    endpoint: "/api/v1/system/power/factory-reset",
    errorMessage: translateNow("Failed to schedule factory reset"),
    init: {
      method: "POST",
    },
  });
}

export type PowerCapabilities = {
  reboot: boolean;
  restartHomeio: boolean;
  shutdown: boolean;
  factoryReset: boolean;
  scheduledReboot: boolean;
};

const DEFAULT_POWER_CAPABILITIES: PowerCapabilities = {
  reboot: false,
  restartHomeio: false,
  shutdown: false,
  factoryReset: false,
  scheduledReboot: false,
};

export function fetchPowerCapabilitiesRequest(): Promise<PowerCapabilities> {
  return requestSettingsData<PowerCapabilities>({
    endpoint: "/api/v1/system/power/capabilities",
    errorMessage: translateNow("Failed to load power capabilities"),
    init: {
      cache: "no-store",
    },
    readData: (payload) => payload.data ?? DEFAULT_POWER_CAPABILITIES,
  });
}

export function fetchScheduledRebootRequest(): Promise<ScheduledRebootConfig> {
  return requestSettingsData<ScheduledRebootConfig>({
    endpoint: "/api/v1/system/power/schedule",
    errorMessage: translateNow("Failed to load scheduled reboot configuration"),
    init: {
      cache: "no-store",
    },
    readData: (payload) => payload.data ?? DEFAULT_SCHEDULED_REBOOT_CONFIG,
  });
}

export function saveScheduledRebootRequest(
  input: ScheduledRebootConfig,
): Promise<ScheduledRebootConfig> {
  return requestSettingsData<ScheduledRebootConfig>({
    endpoint: "/api/v1/system/power/schedule",
    errorMessage: translateNow("Failed to save scheduled reboot configuration"),
    init: {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    },
    readData: (payload) => payload.data ?? input,
  });
}

export function pruneDockerImagesRequest(): Promise<unknown> {
  return requestSettingsData<unknown>({
    endpoint: "/api/v1/docker/prune/images",
    errorMessage: translateNow("Failed to prune Docker images"),
    init: {
      method: "POST",
    },
  });
}

export function pruneDockerVolumesRequest(): Promise<unknown> {
  return requestSettingsData<unknown>({
    endpoint: "/api/v1/docker/prune/volumes",
    errorMessage: translateNow("Failed to prune Docker volumes"),
    init: {
      method: "POST",
    },
  });
}

export function fetchSystemBackupsRequest(): Promise<SystemBackupListResponse> {
  return requestSettingsData<SystemBackupListResponse>({
    endpoint: "/api/v1/system/backups",
    errorMessage: translateNow("Failed to load backups"),
    init: {
      cache: "no-store",
    },
  });
}

export function saveBackupSettingsRequest(
  input: SystemBackupSettingsInput,
): Promise<SystemBackupSettings> {
  return requestSettingsData<SystemBackupSettings>({
    endpoint: "/api/v1/system/backups/settings",
    errorMessage: translateNow("Failed to save backup settings"),
    init: {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    },
  });
}

export function runBackupNowRequest(): Promise<BackupRunAcceptedResponse> {
  return requestSettingsData<BackupRunAcceptedResponse>({
    endpoint: "/api/v1/system/backups/run",
    errorMessage: translateNow("Failed to run backup"),
    init: {
      method: "POST",
    },
  });
}

/** Asks the running backup to stop; with `runId`, only if it is still that run. */
export function cancelBackupRunRequest(runId?: string | null): Promise<{ cancelRequested: true }> {
  return requestSettingsData<{ cancelRequested: true }>({
    endpoint: `/api/v1/system/backups/run${runId ? `?runId=${encodeURIComponent(runId)}` : ""}`,
    errorMessage: translateNow("The backup couldn’t be stopped"),
    init: { method: "DELETE" },
  });
}

export function backupFoldersRequest(): Promise<SystemBackupFoldersResponse> {
  return requestSettingsData<SystemBackupFoldersResponse>({
    endpoint: "/api/v1/system/backups/folders",
    errorMessage: translateNow("The folders couldn’t be read"),
    init: { cache: "no-store" },
  });
}

export function restoreBackupRequest(request: SetupRestoreRequest): Promise<SystemRestoreAcceptedResponse> {
  return requestSettingsData<SystemRestoreAcceptedResponse>({
    endpoint: "/api/v1/system/backups/restore-from",
    errorMessage: translateNow("The restore didn’t start"),
    init: { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request) },
  });
}

export function backupSourcesRequest(): Promise<SetupBackupSources> {
  return requestSettingsData<SetupBackupSources>({ endpoint: "/api/v1/system/backups/sources", errorMessage: translateNow("Backups couldn’t be read") });
}
