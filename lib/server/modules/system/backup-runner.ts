import "server-only";

import {
  BackupAlreadyRunningError,
  BackupCancelledError,
  runSystemBackupNow,
} from "@/lib/server/modules/system/backup-service";

export async function runScheduledBackup() {
  try {
    // Set when the API started this run in a unit of its own; the timer's runs reserve their own.
    await runSystemBackupNow(process.env.HOMEIO_BACKUP_RUN_ID || undefined);
  } catch (error) {
    // A backup started by hand is already doing the work: not a failure.
    if (error instanceof BackupAlreadyRunningError) {
      console.log(`[${new Date().toISOString()}] ${error.message}; skipping this run`);
      return;
    }
    if (error instanceof BackupCancelledError) {
      console.log(`[${new Date().toISOString()}] Backup cancelled by the owner`);
      return;
    }
    throw error;
  }
}

if (require.main === module) {
  // Exit by hand: the database pool keeps node alive, and a oneshot unit that
  // never ends stops the timer from starting the next night's backup.
  runScheduledBackup().then(
    () => process.exit(0),
    (error) => {
      console.error(error);
      process.exit(1);
    },
  );
}
