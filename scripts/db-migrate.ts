import { existsSync, readFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { parseEnvFileContent } from "@/lib/shared/env-file";

const MIGRATIONS_FOLDER = join(process.cwd(), "drizzle");

function getDatabaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;

  for (const envFile of [".env.local", ".env"]) {
    const envPath = join(process.cwd(), envFile);
    if (!existsSync(envPath)) continue;
    const env = parseEnvFileContent(readFileSync(envPath, "utf8"));
    if (env.DATABASE_URL) return env.DATABASE_URL;
  }

  return "postgresql://postgres:postgres@127.0.0.1:5432/home_server";
}

/**
 * The name this server answers to on the LAN, for migrations that need an
 * address (0042 turns a fork shortcut to a port into http://<name>.local:<port>).
 * Null in Docker, where the host name is the container id.
 */
function lanHostName(name = hostname()) {
  const base = name.trim().toLowerCase().replace(/\.local$/, "");
  if (!/^[a-z0-9][a-z0-9.-]*$/.test(base) || /^[0-9a-f]{12}$/.test(base)) return null;
  return `${base}.local`;
}

async function run() {
  const lanHost = lanHostName();
  const pool = new Pool({
    connectionString: getDatabaseUrl(),
    // Read with current_setting('homeio.lan_host', true); unset is fine.
    ...(lanHost ? { options: `-c homeio.lan_host=${lanHost}` } : {}),
  });
  const db = drizzle(pool);

  // Reset migration tracking so every migration reruns from scratch.
  // All SQL files use IF NOT EXISTS / DO $$ EXCEPTION blocks, so rerunning
  // is always safe — existing tables and data are never touched.
  await pool.query(`CREATE SCHEMA IF NOT EXISTS drizzle`);
  await pool.query(`DROP TABLE IF EXISTS drizzle.__drizzle_migrations`);

  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

  await pool.end();
  console.log("[db] Migrations applied successfully.");
}

run().catch((err) => {
  console.error("[db] Migration failed:", err);
  process.exit(1);
});
