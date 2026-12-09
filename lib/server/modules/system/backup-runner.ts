import "server-only";

import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Backup units written by older releases export only NODE_ENV and
 * DATABASE_URL, and the server env refuses to load without the rest, so every
 * scheduled backup died at startup. Read the install's .env before the env
 * module is first imported; variables the unit already set win.
 */
function loadInstallEnvironment() {
  const envFile = process.env.HOMEIO_ENV_FILE ?? path.join(process.cwd(), ".env");
  if (existsSync(envFile)) {
    process.loadEnvFile(envFile);
  }
}

export async function runScheduledBackup() {
  loadInstallEnvironment();
  const { BackupAlreadyRunningError, BackupCancelledError, runSystemBackupNow } = await import(
    "./backup-service"
  );

  try {
    // Set when the API started this run; scheduled runs reserve their own.
    await runSystemBackupNow(process.env.HOMEIO_BACKUP_RUN_ID || undefined);
  } catch (error) {
    // A manual run is already doing the work; that is not a failure.
    if (error instanceof BackupAlreadyRunningError) {
      console.log(`[${new Date().toISOString()}] ${error.message}; skipping this run`);
      return;
    }
    if (error instanceof BackupCancelledError) {
      console.log(`[${new Date().toISOString()}] Backup cancelled by the user`);
      return;
    }
    throw error;
  }
}

if (require.main === module) {
  void runScheduledBackup().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
