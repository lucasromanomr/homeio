export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // First, so an extension's routes are registered before the server takes
    // its first request. No-op unless HOMEIO_EXTENSIONS_ENTRY is set.
    const { loadExtensions } = await import(
      "@/lib/server/modules/extensions/loader"
    );
    await loadExtensions();

    const { startScheduledTaskRunner } = await import(
      "@/lib/server/modules/scheduled-tasks/runner"
    );
    startScheduledTaskRunner();

    const { startUsbPoller } = await import(
      "@/lib/server/modules/files/usb-storage"
    );
    startUsbPoller();

    // Shared folders lose their bind mount on reboot and smbd is disabled at
    // boot, so put them back, after taking over any shares left by CasaOS. Off the startup path: it waits on the database
    // and systemctl, and a failure only affects sharing.
    if (process.platform === "linux" && process.env.DEMO_MODE !== "true") {
      const { applySambaConfig, restoreLocalFolderShares } = await import(
        "@/lib/server/modules/files/local-sharing"
      );
      const { migrateLegacySambaShares } = await import(
        "@/lib/server/modules/files/legacy-samba-shares"
      );
      // Samba settings first, then CasaOS's shares become Home io shares,
      // then every Home io share is put back.
      void applySambaConfig()
        .then(() => migrateLegacySambaShares())
        .catch((error: unknown) => {
          console.warn("[local-sharing] CasaOS share migration failed", error);
        })
        .then(() => restoreLocalFolderShares())
        .catch((error: unknown) => {
          console.warn("[local-sharing] restore after restart failed", error);
        });
    }

    // No-op unless HOMEIO_AUTOHEAL is true — the service checks the flag and
    // logs which way it went, so a server that is not healing says so.
    const { startAppHealthService } = await import(
      "@/lib/server/modules/apps/health-service"
    );
    startAppHealthService();

    const { startTelemetry } = await import(
      "@/lib/server/modules/telemetry/service"
    );
    startTelemetry();
  }
}
