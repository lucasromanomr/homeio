import type * as ChildProcess from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { execFileMock, spawnMock } = vi.hoisted(() => ({
  execFileMock: vi.fn(),
  spawnMock: vi.fn(),
}));

const { serverEnvMock } = vi.hoisted(() => ({
  serverEnvMock: {
    DATABASE_URL: "postgres://postgres:postgres@localhost:5432/homeio",
    STORE_APP_DATA_ROOT: "",
    FILES_ROOT: "",
    NODE_ENV: "test",
  },
}));

vi.mock("node:child_process", () => ({
  execFile: execFileMock,
  spawn: spawnMock,
}));

const tempRoots = {
  dataRoot: "",
  stacksRoot: "",
};

vi.mock("@/lib/server/storage/data-root", () => ({
  resolveDataRootDirectory: () => tempRoots.dataRoot,
  resolveStoreStacksRoot: () => tempRoots.stacksRoot,
  resolveStoreAppDataRoot: () => serverEnvMock.STORE_APP_DATA_ROOT,
}));

const { storedSettings } = vi.hoisted(() => ({
  storedSettings: { value: null as string | null },
}));

// The schedule lives in /etc; tests hand the service their own copy.
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    readFile: (async (target: Parameters<typeof actual.readFile>[0], ...rest: unknown[]) => {
      if (target === "/etc/homeio/backup-schedule.json") {
        if (storedSettings.value === null) {
          throw Object.assign(new Error("missing"), { code: "ENOENT" });
        }
        return storedSettings.value;
      }
      return (actual.readFile as (...args: unknown[]) => unknown)(target, ...rest);
    }) as typeof actual.readFile,
  };
});

vi.mock("@/lib/server/env", () => ({
  serverEnv: serverEnvMock,
}));

import {
    BackupAlreadyRunningError,
    BackupCancelledError,
    BackupNotRunningError,
    buildPruneSteps,
    buildRestoreShellCommand,
    cancelSystemBackup,
    getSystemBackupRunStatus,
    getSystemBackupsSnapshot,
    normalizeExcludedPaths,
    resolveManagedBackupRoot,
    runSystemBackupNow,
    scheduleSystemBackupRestore,
    startSystemBackup,
} from "@/lib/server/modules/system/backup-service";
import type { SystemBackupSummary } from "@/lib/shared/contracts/system";

function resolveExecFileCallback(args: unknown[]) {
  const maybeCallback = args.at(-1);
  if (typeof maybeCallback !== "function") {
    throw new Error("Expected execFile callback");
  }

  return maybeCallback as (
    error: Error | null,
    stdout?: string,
    stderr?: string,
  ) => void;
}

function mockExecFileForBackup() {
  execFileMock.mockImplementation(
    (command: string, args: string[], ...rest: unknown[]) => {
      const callback = resolveExecFileCallback(rest);

      if (command === "systemctl") {
        callback(new Error("disabled"));
        return;
      }

      if (command === "pg_dump") {
        const dumpIndex = args.indexOf("--file");
        void writeFile(args[dumpIndex + 1]!, "db-dump").then(() => {
          callback(null, "", "");
        });
        return;
      }

      if (command === "tar") {
        void writeFile(args[1]!, "archive").then(() => {
          callback(null, "", "");
        });
        return;
      }

      callback(null, "", "");
    },
  );
}

describe("backup-service", () => {
  beforeEach(async () => {
    execFileMock.mockReset();
    spawnMock.mockReset();

    const root = await mkdtemp(path.join(os.tmpdir(), "homeio-backup-"));
    tempRoots.dataRoot = path.join(root, "DATA");
    tempRoots.stacksRoot = path.join(tempRoots.dataRoot, "Apps");
    await mkdir(tempRoots.stacksRoot, { recursive: true });
    await writeFile(
      path.join(root, "package.json"),
      JSON.stringify({ version: "0.1.72" }),
    );
    process.chdir(root);
    serverEnvMock.STORE_APP_DATA_ROOT = path.join(
      tempRoots.dataRoot,
      "AppData",
    );
    serverEnvMock.FILES_ROOT = tempRoots.dataRoot;
    serverEnvMock.NODE_ENV = "test";
    storedSettings.value = null;
  });

  it("pins the managed backup root to /DATA in production", () => {
    serverEnvMock.NODE_ENV = "production";

    expect(resolveManagedBackupRoot()).toBe("/DATA/Backups/homeio");
  });

  it("creates an archive manifest and prunes old backups beyond retention", async () => {
    mockExecFileForBackup();

    const backupRoot = resolveManagedBackupRoot();
    await mkdir(backupRoot, { recursive: true });

    for (let index = 0; index < 8; index += 1) {
      const id = `backup-old-${index}`;
      await writeFile(path.join(backupRoot, `${id}.tar.gz`), "old");
      await writeFile(
        path.join(backupRoot, `${id}.manifest.json`),
        JSON.stringify({
          id,
          createdAt: `2026-03-0${index + 1}T09:00:00.000Z`,
          sizeBytes: 3,
          appVersion: "0.1.71",
          hostname: "old-host",
          backupPath: path.join(backupRoot, `${id}.tar.gz`),
          dbDumpIncluded: true,
          dataRootIncluded: true,
          stacksRootIncluded: true,
          storeConfigIncluded: true,
          status: "completed",
        }),
      );
    }

    const backup = await runSystemBackupNow();

    expect(backup.id).toContain("backup-");
    const manifestRaw = await readFile(
      path.join(backupRoot, `${backup.id}.manifest.json`),
      "utf8",
    );
    const manifest = JSON.parse(manifestRaw);
    expect(manifest.backupPath).toBe(
      path.join(backupRoot, `${backup.id}.tar.gz`),
    );
    // stacks root is inside data root — should NOT be marked as separately archived
    expect(manifest.stacksRootIncluded).toBe(false);
    await expect(
      stat(path.join(backupRoot, "backup-old-0.tar.gz")),
    ).rejects.toBeTruthy();
  });

  it("marks stacksRootIncluded true only when stacks root is external and exists", async () => {
    const externalStacksRoot = path.join(tempRoots.dataRoot, "..", "ext-stacks");
    tempRoots.stacksRoot = externalStacksRoot;
    await mkdir(externalStacksRoot, { recursive: true });
    mockExecFileForBackup();

    const backupRoot = resolveManagedBackupRoot();
    await mkdir(backupRoot, { recursive: true });

    const backup = await runSystemBackupNow();

    const manifestRaw = await readFile(
      path.join(backupRoot, `${backup.id}.manifest.json`),
      "utf8",
    );
    expect(JSON.parse(manifestRaw).stacksRootIncluded).toBe(true);
  });

  it("lists settings and backups from the managed backup root", async () => {
    const backupRoot = resolveManagedBackupRoot();
    await mkdir(backupRoot, { recursive: true });
    await writeFile(
      path.join(backupRoot, "backup-1.manifest.json"),
      JSON.stringify({
        id: "backup-1",
        createdAt: "2026-03-08T09:00:00.000Z",
        sizeBytes: 10,
        appVersion: "0.1.72",
        hostname: "home-node",
        backupPath: path.join(backupRoot, "backup-1.tar.gz"),
        dbDumpIncluded: true,
        dataRootIncluded: true,
        stacksRootIncluded: true,
        storeConfigIncluded: true,
        status: "completed",
      }),
    );
    execFileMock.mockImplementation((...rest: unknown[]) => {
      const callback = resolveExecFileCallback(rest);
      callback(new Error("disabled"));
    });

    const snapshot = await getSystemBackupsSnapshot();

    expect(snapshot.backups).toHaveLength(1);
    expect(snapshot.backupRoot).toBe(backupRoot);
  });

  it("builds a restore command and schedules it for valid backups", async () => {
    const backupRoot = resolveManagedBackupRoot();
    await mkdir(backupRoot, { recursive: true });
    await writeFile(path.join(backupRoot, "backup-1.tar.gz"), "archive");
    await writeFile(
      path.join(backupRoot, "backup-1.manifest.json"),
      JSON.stringify({
        id: "backup-1",
        createdAt: "2026-03-08T09:00:00.000Z",
        sizeBytes: 10,
        appVersion: "0.1.72",
        hostname: "home-node",
        backupPath: path.join(backupRoot, "backup-1.tar.gz"),
        dbDumpIncluded: true,
        dataRootIncluded: true,
        stacksRootIncluded: true,
        storeConfigIncluded: true,
        status: "completed",
      }),
    );
    // All execFile calls fail EXCEPT systemd-run (which schedules the restore).
    execFileMock.mockImplementation((...rest: unknown[]) => {
      const cmd = rest[0] as string;
      const callback = resolveExecFileCallback(rest);
      if (cmd === "systemd-run") {
        callback(null);
      } else {
        callback(new Error("disabled"));
      }
    });

    const accepted = await scheduleSystemBackupRestore("backup-1");

    expect(accepted.backupId).toBe("backup-1");
    const command = buildRestoreShellCommand({
      id: "backup-1",
      createdAt: "2026-03-08T09:00:00.000Z",
      sizeBytes: 10,
      appVersion: "0.1.72",
      hostname: "home-node",
      backupPath: path.join(backupRoot, "backup-1.tar.gz"),
      dbDumpIncluded: true,
      dataRootIncluded: true,
      stacksRootIncluded: true,
      storeConfigIncluded: true,
      status: "completed",
      scope: "full",
      dataRootPaths: null,
      excludedPaths: [],
    });
    expect(command).toContain("docker compose -f");
    expect(command).toContain("set -Eeuo pipefail");
    expect(command).toContain("systemctl stop home-server.service || true");
    expect(command).toContain("DROP SCHEMA IF EXISTS public CASCADE");
    expect(command).toContain("psql");
    expect(command).toContain("systemctl reboot");
  });

  it("restores without being able to destroy what it cannot replace", async () => {
    const command = buildRestoreShellCommand({
      id: "backup-guard",
      createdAt: "2026-03-08T09:00:00.000Z",
      sizeBytes: 10,
      appVersion: "0.1.72",
      hostname: "home-node",
      backupPath: "/DATA/Backups/homeio/backup-guard.tar.gz",
      dbDumpIncluded: true,
      dataRootIncluded: true,
      stacksRootIncluded: true,
      storeConfigIncluded: true,
      status: "completed",
      scope: "full",
      dataRootPaths: null,
      excludedPaths: [],
    });

    const restoreRoot = "/var/tmp/homeio-restore-backup-guard";

    // The dump has to be there before anything is deleted; an archive without
    // one used to take the database with it.
    expect(command).toContain(`test -s '${restoreRoot}/db/database.sql'`);
    expect(command.indexOf("test -s")).toBeLessThan(command.indexOf("rm -rf {} +"));

    // drizzle holds the migration journal outside `public`; leaving it behind
    // made the dump's own CREATE SCHEMA fail 25 lines in.
    expect(command).toContain("DROP SCHEMA IF EXISTS drizzle CASCADE");

    // Reset and reload as one transaction, so a failure rolls back rather than
    // leaving an empty database.
    expect(command).toContain("--single-transaction");

    // Backups live under the data root but are excluded from the archive, so
    // wiping it wholesale destroyed every backup, including this one.
    expect(command).toContain("! -name 'Backups'");

    // And the reset has to come before the dump in the same file, or the
    // transaction would load into a schema it is about to drop.
    const combined = command.indexOf("printf '%s");
    expect(combined).toBeGreaterThan(-1);
    expect(combined).toBeLessThan(command.indexOf("--single-transaction"));
  });

  it("uses FILES_ROOT as the managed data snapshot root when it differs from stacks", async () => {
    const root = await mkdtemp(
      path.join(os.tmpdir(), "homeio-backup-files-root-"),
    );
    tempRoots.dataRoot = path.join(root, "fallback-DATA");
    tempRoots.stacksRoot = "/var/lib/home-server/stacks";
    serverEnvMock.STORE_APP_DATA_ROOT = "/DATA/AppData";
    serverEnvMock.FILES_ROOT = "/wrong-files-root";
    const restoreRoot = path.join("/var/tmp", "homeio-restore-backup-2");

    const command = buildRestoreShellCommand({
      id: "backup-2",
      createdAt: "2026-03-08T09:00:00.000Z",
      sizeBytes: 10,
      appVersion: "0.1.72",
      hostname: "home-node",
      backupPath: "/DATA/Backups/homeio/backup-2.tar.gz",
      dbDumpIncluded: true,
      dataRootIncluded: true,
      stacksRootIncluded: true,
      storeConfigIncluded: true,
      status: "completed",
      scope: "full",
      dataRootPaths: null,
      excludedPaths: [],
    });

    // Backups sit outside this data root here, so there is nothing to spare
    // and the wipe stays unguarded.
    expect(command).toContain(
      "find '/DATA' -mindepth 1 -maxdepth 1 -exec rm -rf {} +",
    );
    expect(command).toContain(`cp -a '${restoreRoot}/data-root/.' '/DATA/'`);
    expect(command).toContain(
      `cp -a '${restoreRoot}/stacks-root' '/var/lib/home-server/stacks'`,
    );
  });

  it("derives the restore root from STORE_APP_DATA_ROOT even for legacy /DATA/AppData installs", () => {
    tempRoots.stacksRoot = "/var/lib/home-server/stacks";
    serverEnvMock.STORE_APP_DATA_ROOT = "/DATA/AppData";
    serverEnvMock.FILES_ROOT = "/DATA/data-root";
    const restoreRoot = path.join("/var/tmp", "homeio-restore-backup-legacy");

    const command = buildRestoreShellCommand({
      id: "backup-legacy",
      createdAt: "2026-03-08T09:00:00.000Z",
      sizeBytes: 10,
      appVersion: "0.1.72",
      hostname: "home-node",
      backupPath: "/DATA/Backups/homeio/backup-legacy.tar.gz",
      dbDumpIncluded: true,
      dataRootIncluded: true,
      stacksRootIncluded: true,
      storeConfigIncluded: true,
      status: "completed",
      scope: "full",
      dataRootPaths: null,
      excludedPaths: [],
    });

    expect(command).toContain(
      "find '/DATA' -mindepth 1 -maxdepth 1 -exec rm -rf {} +",
    );
    expect(command).toContain(`cp -a '${restoreRoot}/data-root/.' '/DATA/'`);
  });

  it("archives the store registry when it sits outside the data root", async () => {
    // Mirrors a real install: files under /DATA, store sources under
    // /var/lib/home-server/AppStore. Restoring used to bring the files and the
    // database back while dropping every catalog source the user had added.
    const filesRoot = path.join(tempRoots.dataRoot, "..", "DATA2");
    serverEnvMock.STORE_APP_DATA_ROOT = path.join(filesRoot, "AppData");
    await mkdir(path.join(tempRoots.dataRoot, "AppStore"), { recursive: true });
    mockExecFileForBackup();

    const backupRoot = resolveManagedBackupRoot();
    await mkdir(backupRoot, { recursive: true });

    const backup = await runSystemBackupNow();

    const tarArgs = execFileMock.mock.calls.find(
      ([command]) => command === "tar",
    )?.[1] as string[];
    expect(tarArgs).toContain("store-config");

    const manifestRaw = await readFile(
      path.join(backupRoot, `${backup.id}.manifest.json`),
      "utf8",
    );
    expect(JSON.parse(manifestRaw).storeConfigIncluded).toBe(true);

    const command = buildRestoreShellCommand(backup);
    const restoreRoot = `/var/tmp/homeio-restore-${backup.id}`;
    expect(command).toContain(
      `cp -a '${restoreRoot}/store-config' '${path.join(tempRoots.dataRoot, "AppStore")}'`,
    );
  });

  it("leaves the store registry alone for archives that predate it", async () => {
    const command = buildRestoreShellCommand({
      id: "backup-legacy",
      createdAt: "2026-03-08T09:00:00.000Z",
      sizeBytes: 10,
      appVersion: "0.1.72",
      hostname: "home-node",
      backupPath: "/DATA/Backups/homeio/backup-legacy.tar.gz",
      dbDumpIncluded: true,
      dataRootIncluded: true,
      stacksRootIncluded: true,
      storeConfigIncluded: false,
      status: "completed",
      scope: "full",
      dataRootPaths: null,
      excludedPaths: [],
    });

    // The copy is guarded on the archive actually carrying the member, so an
    // older backup must not wipe the sources that are on disk today.
    expect(command).toContain(
      "if [ -d '/var/tmp/homeio-restore-backup-legacy/store-config' ]; then",
    );
  });

  it("brings the stacks back up before rebooting", async () => {
    const command = buildRestoreShellCommand({
      id: "backup-stacks",
      createdAt: "2026-03-08T09:00:00.000Z",
      sizeBytes: 10,
      appVersion: "0.1.72",
      hostname: "home-node",
      backupPath: "/DATA/Backups/homeio/backup-stacks.tar.gz",
      dbDumpIncluded: true,
      dataRootIncluded: true,
      stacksRootIncluded: true,
      storeConfigIncluded: true,
      status: "completed",
      scope: "full",
      dataRootPaths: null,
      excludedPaths: [],
    });

    // `docker compose down` removes the containers, so without this a
    // successful restore left no container for a restart policy to revive.
    const restartIndex = command.lastIndexOf("restart_existing_stacks");
    const rebootIndex = command.indexOf("systemctl reboot");
    expect(restartIndex).toBeGreaterThan(command.indexOf("docker compose down"));
    expect(restartIndex).toBeLessThan(rebootIndex);
  });

  it("skips copying an external stacks root when it does not exist", async () => {
    tempRoots.stacksRoot = path.join(
      tempRoots.dataRoot,
      "..",
      "missing-stacks",
    );

    mockExecFileForBackup();

    await runSystemBackupNow();

    const tarInvocation = execFileMock.mock.calls.find(
      ([command]) => command === "tar",
    );
    expect(tarInvocation).toBeDefined();

    const tarArgs = tarInvocation?.[1] as string[];
    expect(tarArgs).not.toContain("stacks-root");
  });

  describe("backup contents and runs", () => {
    function storeSettings(patch: Record<string, unknown>) {
      storedSettings.value = JSON.stringify({
        enabled: false,
        frequency: "weekly",
        dayOfWeek: "sunday",
        time: "03:00",
        retentionCount: 7,
        ...patch,
      });
    }

    function tarArgsOfLastRun() {
      return execFileMock.mock.calls.findLast(([command]) => command === "tar")?.[1] as string[];
    }

    function summary(patch: Partial<SystemBackupSummary>): SystemBackupSummary {
      return {
        id: "backup-x",
        createdAt: "2026-03-08T09:00:00.000Z",
        sizeBytes: 10,
        appVersion: "1.12.0",
        hostname: "home-node",
        backupPath: "/DATA/Backups/homeio/backup-x.tar.gz",
        dbDumpIncluded: true,
        dataRootIncluded: true,
        stacksRootIncluded: false,
        storeConfigIncluded: false,
        status: "completed",
        scope: "full",
        dataRootPaths: null,
        excludedPaths: [],
        ...patch,
      };
    }

    it("leaves skipped folders out of a full backup, as literal anchored paths", async () => {
      storeSettings({ scope: "full", excludedPaths: ["Downloads", "Media/cache [old]"] });
      mockExecFileForBackup();

      const backup = await runSystemBackupNow();

      const args = tarArgsOfLastRun();
      expect(args.indexOf("--anchored")).toBeLessThan(args.indexOf("--exclude"));
      expect(args).toContain("--no-wildcards");
      expect(args).toContain("DATA/Downloads");
      expect(args).toContain("DATA/Media/cache [old]");
      expect(backup.excludedPaths).toEqual(["Downloads", "Media/cache [old]"]);
      expect(backup.dataRootPaths).toBeNull();
    });

    it("archives only the database and app configuration for a settings backup", async () => {
      storeSettings({ scope: "settings", excludedPaths: ["Downloads"] });
      await mkdir(serverEnvMock.STORE_APP_DATA_ROOT, { recursive: true });
      mockExecFileForBackup();

      const backup = await runSystemBackupNow();

      const args = tarArgsOfLastRun();
      // Stacks sit under the data root in this layout: only they come along.
      expect(args).toContain("DATA/Apps");
      expect(args).not.toContain("DATA");
      expect(args).not.toContain("DATA/AppData");
      expect(args).not.toContain("DATA/Downloads");
      expect(backup.scope).toBe("settings");
      expect(backup.dataRootPaths).toEqual(["Apps"]);
      // Exclusions only mean something for a full backup.
      expect(backup.excludedPaths).toEqual([]);
      expect(backup.dataRootIncluded).toBe(false);
    });

    it("adds the apps' own data to an apps backup", async () => {
      storeSettings({ scope: "apps" });
      await mkdir(serverEnvMock.STORE_APP_DATA_ROOT, { recursive: true });
      mockExecFileForBackup();

      const backup = await runSystemBackupNow();

      expect(backup.dataRootPaths).toEqual(["AppData", "Apps"]);
      expect(tarArgsOfLastRun()).toEqual(expect.arrayContaining(["DATA/AppData", "DATA/Apps"]));
    });

    it("writes to a partial file and only names the archive once tar is done", async () => {
      mockExecFileForBackup();

      const backup = await runSystemBackupNow();

      expect(tarArgsOfLastRun()[1]).toBe(`${backup.backupPath}.partial`);
      await expect(stat(backup.backupPath)).resolves.toBeTruthy();
      await expect(stat(`${backup.backupPath}.partial`)).rejects.toBeTruthy();
      const run = await getSystemBackupRunStatus();
      expect(run.running).toBe(false);
      expect(run.lastResult).toMatchObject({ status: "completed", backupId: backup.id });
    });

    it("removes the half-written archive and reports the failure when tar fails", async () => {
      execFileMock.mockImplementation((command: string, args: string[], ...rest: unknown[]) => {
        const callback = resolveExecFileCallback(rest);
        if (command === "tar") {
          void writeFile(args[1]!, "half").then(() => {
            callback(Object.assign(new Error("tar: write error"), { code: 2 }));
          });
          return;
        }
        if (command === "pg_dump") {
          const dumpIndex = args.indexOf("--file");
          void writeFile(args[dumpIndex + 1]!, "db").then(() => callback(null, "", ""));
          return;
        }
        callback(new Error("disabled"));
      });

      await expect(runSystemBackupNow()).rejects.toThrow("tar: write error");

      const backupRoot = resolveManagedBackupRoot();
      const entries = await readdir(backupRoot);
      expect(entries.filter((entry) => entry.endsWith(".partial") || entry.startsWith(".tmp-"))).toEqual([]);
      const run = await getSystemBackupRunStatus();
      expect(run.running).toBe(false);
      expect(run.lastResult).toMatchObject({ status: "failed", error: "tar: write error" });
    });

    it("treats tar's 'file changed as we read it' exit as success", async () => {
      execFileMock.mockImplementation((command: string, args: string[], ...rest: unknown[]) => {
        const callback = resolveExecFileCallback(rest);
        if (command === "tar") {
          void writeFile(args[1]!, "archive").then(() => {
            callback(Object.assign(new Error("file changed as we read it"), { code: 1 }));
          });
          return;
        }
        if (command === "pg_dump") {
          const dumpIndex = args.indexOf("--file");
          void writeFile(args[dumpIndex + 1]!, "db").then(() => callback(null, "", ""));
          return;
        }
        callback(new Error("disabled"));
      });

      const backup = await runSystemBackupNow();
      expect(backup.status).toBe("completed");
    });

    it("cleans up what interrupted runs left behind", async () => {
      const backupRoot = resolveManagedBackupRoot();
      await mkdir(path.join(backupRoot, ".tmp-abandoned"), { recursive: true });
      await writeFile(path.join(backupRoot, "backup-old.tar.gz.partial"), "half");
      await writeFile(path.join(backupRoot, "backup-orphan.tar.gz"), "no manifest");
      mockExecFileForBackup();

      await runSystemBackupNow();

      const entries = await readdir(backupRoot);
      expect(entries).not.toContain(".tmp-abandoned");
      expect(entries).not.toContain("backup-old.tar.gz.partial");
      expect(entries).not.toContain("backup-orphan.tar.gz");
    });

    it("refuses to start while another backup process is alive", async () => {
      const backupRoot = resolveManagedBackupRoot();
      await mkdir(backupRoot, { recursive: true });
      // The parent of this test process is alive and is not us.
      await writeFile(
        path.join(backupRoot, ".backup-run.json"),
        JSON.stringify({ startedAt: new Date().toISOString(), pid: process.ppid, scope: "full" }),
      );
      mockExecFileForBackup();

      await expect(runSystemBackupNow()).rejects.toBeInstanceOf(BackupAlreadyRunningError);
      await expect(startSystemBackup()).rejects.toBeInstanceOf(BackupAlreadyRunningError);
      expect((await getSystemBackupRunStatus()).running).toBe(true);
    });

    it("starts a backup without waiting for it and reports it as running", async () => {
      mockExecFileForBackup();

      const accepted = await startSystemBackup();

      expect(accepted.accepted).toBe(true);
      await vi.waitFor(async () => {
        const run = await getSystemBackupRunStatus();
        expect(run.lastResult?.status).toBe("completed");
      });
    });

    it("stops a running tar when cancelled and keeps nothing", async () => {
      let tarCallback: ((error: Error | null) => void) | null = null;
      execFileMock.mockImplementation((command: string, args: string[], ...rest: unknown[]) => {
        const callback = resolveExecFileCallback(rest);
        if (command === "tar") {
          void writeFile(args[1]!, "half").then(() => {
            tarCallback = callback;
          });
          return { kill: () => tarCallback?.(Object.assign(new Error("terminated"), { code: null })) };
        }
        if (command === "pg_dump") {
          const dumpIndex = args.indexOf("--file");
          void writeFile(args[dumpIndex + 1]!, "db").then(() => callback(null, "", ""));
          return;
        }
        callback(new Error("disabled"));
      });

      const running = runSystemBackupNow();
      await vi.waitFor(() => expect(tarCallback).not.toBeNull());
      expect((await getSystemBackupRunStatus()).running).toBe(true);

      await cancelSystemBackup();
      expect((await getSystemBackupRunStatus()).cancelRequested).toBe(true);
      await expect(running).rejects.toBeInstanceOf(BackupCancelledError);

      const backupRoot = resolveManagedBackupRoot();
      const entries = await readdir(backupRoot);
      expect(entries.filter((entry) => entry.startsWith("backup-") || entry.startsWith(".tmp-"))).toEqual([]);
      expect(entries).not.toContain(".backup-cancel");
      const run = await getSystemBackupRunStatus();
      expect(run.running).toBe(false);
      expect(run.lastResult).toMatchObject({ status: "cancelled", error: null });
    }, 10_000);

    it("stops a running pg_dump when cancelled", async () => {
      let dumpKilled = false;
      execFileMock.mockImplementation((command: string, _args: string[], ...rest: unknown[]) => {
        const callback = resolveExecFileCallback(rest);
        if (command === "pg_dump") {
          return {
            kill: () => {
              dumpKilled = true;
              callback(Object.assign(new Error("terminated"), { code: null }));
            },
          };
        }
        callback(new Error("disabled"));
      });

      const running = runSystemBackupNow();
      await vi.waitFor(async () => expect((await getSystemBackupRunStatus()).running).toBe(true));
      await cancelSystemBackup();

      await expect(running).rejects.toBeInstanceOf(BackupCancelledError);
      expect(dumpKilled).toBe(true);
      expect(execFileMock.mock.calls.some(([command]) => command === "tar")).toBe(false);
    }, 10_000);

    it("ignores a cancel request left behind by another run", async () => {
      const backupRoot = resolveManagedBackupRoot();
      await mkdir(backupRoot, { recursive: true });
      await writeFile(path.join(backupRoot, ".backup-cancel"), "some-killed-run\n");
      mockExecFileForBackup();

      const backup = await runSystemBackupNow();

      expect(backup.status).toBe("completed");
      expect(await readdir(backupRoot)).not.toContain(".backup-cancel");
    });

    it("refuses to cancel when no backup is running", async () => {
      await expect(cancelSystemBackup()).rejects.toBeInstanceOf(BackupNotRunningError);
    });

    it("reports run status and free space in the snapshot", async () => {
      mockExecFileForBackup();
      const snapshot = await getSystemBackupsSnapshot();

      expect(snapshot.run.running).toBe(false);
      expect(snapshot.dataRoot).toBe(tempRoots.dataRoot);
      expect(snapshot.settings.scope).toBe("full");
      expect(snapshot.settings.excludedPaths).toEqual([]);
    });

    it("rejects skipped folders that could reach outside the data root", () => {
      expect(normalizeExcludedPaths(["Downloads/", "./Media", "Downloads"])).toEqual(["Downloads", "Media"]);
      expect(() => normalizeExcludedPaths(["../etc"])).toThrow();
      expect(() => normalizeExcludedPaths(["/etc"])).toThrow();
      expect(() => normalizeExcludedPaths(["a/../../b"])).toThrow();
      expect(() => normalizeExcludedPaths([""])).toThrow();
    });

    it("restores a settings backup without touching the user's files", () => {
      const command = buildRestoreShellCommand(
        summary({ scope: "settings", dataRootPaths: ["Apps"], dataRootIncluded: false }),
      );

      expect(command).not.toContain("-exec rm -rf {} +");
      expect(command).not.toContain("data-root/.");
      expect(command).toContain(`rm -rf '${path.join(tempRoots.dataRoot, "Apps")}'`);
      expect(command).toContain("--single-transaction");
    });

    it("keeps folders a full backup skipped when restoring it", () => {
      const command = buildRestoreShellCommand(
        summary({ excludedPaths: ["Downloads", "Media/cache*"] }),
      );

      expect(command).toContain("! -name 'Downloads'");
      expect(command).toContain("! -name 'Media'");
      expect(command).toContain("-exec rm -rf {} +");
    });

    it("rolls back everything except skipped subfolders on restore", async () => {
      const root = path.join(tempRoots.dataRoot, "prune");
      await mkdir(path.join(root, "Media", "cache", "deep"), { recursive: true });
      await mkdir(path.join(root, "Documents"), { recursive: true });
      await writeFile(path.join(root, "Media", "cache", "deep", "keep.bin"), "x");
      await writeFile(path.join(root, "Media", "created-after-backup.txt"), "x");
      await writeFile(path.join(root, "Documents", "doc.txt"), "x");
      await mkdir(path.join(root, "Downloads"), { recursive: true });
      await writeFile(path.join(root, "Downloads", "big.iso"), "x");

      const steps = buildPruneSteps(root, ["Downloads", "Media/cache"]);
      const { execFileSync } = await vi.importActual<typeof ChildProcess>("node:child_process");
      execFileSync("bash", ["-c", steps.join("; ")]);

      expect((await readdir(root)).sort()).toEqual(["Downloads", "Media"]);
      expect(await readdir(path.join(root, "Media"))).toEqual(["cache"]);
      expect(await readdir(path.join(root, "Media", "cache", "deep"))).toEqual(["keep.bin"]);
      expect(await readdir(path.join(root, "Downloads"))).toEqual(["big.iso"]);
    });

    it("refuses to restore through a symlinked folder", async () => {
      const root = path.join(tempRoots.dataRoot, "linked");
      const outside = path.join(tempRoots.dataRoot, "..", "outside-media");
      await mkdir(path.join(outside, "cache", "keep"), { recursive: true });
      await writeFile(path.join(outside, "precious.txt"), "x");
      await mkdir(root, { recursive: true });
      const { symlink } = await import("node:fs/promises");
      await symlink(outside, path.join(root, "Media"));

      const steps = buildPruneSteps(root, ["Media/cache/keep"]);
      const { execFileSync } = await vi.importActual<typeof ChildProcess>("node:child_process");

      expect(() => execFileSync("bash", ["-Eeuo", "pipefail", "-c", steps.join("; ")], { stdio: "pipe" })).toThrow();
      expect(await readdir(outside)).toContain("precious.txt");

      const partial = buildRestoreShellCommand(
        summary({ scope: "apps", dataRootPaths: ["AppData/jellyfin"], dataRootIncluded: false }),
      );
      expect(partial.indexOf(`[ -L '${path.join(tempRoots.dataRoot, "AppData")}' ]`)).toBeGreaterThan(-1);
      expect(partial.indexOf("[ -L")).toBeLessThan(partial.indexOf(`rm -rf '${path.join(tempRoots.dataRoot, "AppData", "jellyfin")}'`));
    });

    it("never stores the database password in a failure", async () => {
      execFileMock.mockImplementation((command: string, args: string[], ...rest: unknown[]) => {
        const callback = resolveExecFileCallback(rest);
        if (command === "pg_dump") {
          callback(new Error(`Command failed: pg_dump --file /tmp/x ${args.at(-1)}`));
          return;
        }
        callback(new Error("disabled"));
      });

      await expect(runSystemBackupNow()).rejects.toThrow();
      const run = await getSystemBackupRunStatus();
      expect(run.lastResult?.error).not.toContain("postgres:postgres");
      expect(run.lastResult?.error).toContain("<database>");
    });

    it("reports a run whose process died as interrupted", async () => {
      const backupRoot = resolveManagedBackupRoot();
      await mkdir(backupRoot, { recursive: true });
      await writeFile(
        path.join(backupRoot, ".backup-last-result.json"),
        JSON.stringify({ status: "completed", finishedAt: "2026-01-01T00:00:00.000Z", backupId: "old", error: null }),
      );
      await writeFile(
        path.join(backupRoot, ".backup-run.json"),
        JSON.stringify({ runId: "dead", startedAt: "2026-02-01T00:00:00.000Z", pid: 2 ** 22 + 12345, scope: "full" }),
      );

      const run = await getSystemBackupRunStatus();
      expect(run.running).toBe(false);
      expect(run.lastResult).toMatchObject({ status: "failed", backupId: null });
    });

    it("lets only one of two simultaneous runs through", async () => {
      mockExecFileForBackup();

      const results = await Promise.allSettled([runSystemBackupNow(), runSystemBackupNow()]);

      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      const rejected = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
      expect(rejected.reason).toBeInstanceOf(BackupAlreadyRunningError);
    });

    it("leaves app data out of a settings backup when stacks share its folder", async () => {
      serverEnvMock.STORE_APP_DATA_ROOT = tempRoots.stacksRoot;
      storeSettings({ scope: "settings" });
      mockExecFileForBackup();

      const backup = await runSystemBackupNow();

      expect(backup.dataRootPaths).not.toContain("Apps");
      expect(backup.stacksRootIncluded).toBe(false);
    });

    it("refuses manifests whose folders could escape the data root", async () => {
      const backupRoot = resolveManagedBackupRoot();
      await mkdir(backupRoot, { recursive: true });
      await writeFile(
        path.join(backupRoot, "backup-evil.manifest.json"),
        JSON.stringify({ ...summary({ id: "backup-evil" }), dataRootPaths: ["../../etc"] }),
      );
      execFileMock.mockImplementation((...rest: unknown[]) => {
        resolveExecFileCallback(rest)(new Error("disabled"));
      });

      const snapshot = await getSystemBackupsSnapshot();
      expect(snapshot.backups.map((backup) => backup.id)).not.toContain("backup-evil");
    });
  });
});
