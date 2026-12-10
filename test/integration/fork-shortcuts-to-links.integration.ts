import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

/**
 * Fork only: 0042 copies the 1.12.1 betas' desktop shortcuts into 2.0's desktop
 * links. Runs against its own throwaway database, created next to the one in
 * HOMEIO_INTEGRATION_DATABASE_URL, because it needs the betas' table in place
 * before the 2.0 migrations run.
 */

// The betas' 0015_desktop_shortcuts, verbatim.
const FORK_TABLE = `CREATE TABLE IF NOT EXISTS "desktop_shortcuts" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"url" text,
	"port" integer,
	"icon_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
)`;

const DATABASE = `homeio_fork_links_${process.pid}`;
let admin: Pool | undefined;
let pool: Pool | undefined;

/** db:init: forget what ran, then replay every migration. */
async function dbInit() {
  if (!pool) throw new Error("No pool");
  await pool.query("CREATE SCHEMA IF NOT EXISTS drizzle");
  await pool.query("DROP TABLE IF EXISTS drizzle.__drizzle_migrations");
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
}

async function links() {
  const { rows } = await pool!.query<{ id: string; name: string; url: string; icon_url: string | null }>(
    'SELECT "id", "name", "url", "icon_url" FROM "desktop_links" ORDER BY "created_at"',
  );
  return rows;
}

beforeAll(async () => {
  const databaseUrl = process.env.HOMEIO_INTEGRATION_DATABASE_URL;
  if (!databaseUrl) throw new Error("Set HOMEIO_INTEGRATION_DATABASE_URL to a disposable PostgreSQL database.");
  admin = new Pool({ connectionString: databaseUrl });
  await admin.query(`DROP DATABASE IF EXISTS ${DATABASE}`);
  await admin.query(`CREATE DATABASE ${DATABASE}`);
  const url = new URL(databaseUrl);
  url.pathname = `/${DATABASE}`;
  pool = new Pool({ connectionString: url.toString(), options: "-c homeio.lan_host=nas.local" });

  await pool.query(FORK_TABLE);
  await pool.query(`INSERT INTO "desktop_shortcuts" ("id", "name", "url", "port", "icon_url", "created_at") VALUES
    ('a', 'Proxmox', 'https://192.168.1.39:8006', NULL, NULL, now() - interval '3 days'),
    ('b', 'Grafana', NULL, 3000, 'https://example.com/grafana.png', now() - interval '2 days'),
    ('c', 'Router', ' http://192.168.1.1 ', NULL, '', now() - interval '1 day'),
    ('d', '  ', 'https://nameless.example', NULL, NULL, now()),
    ('e', 'Broken', 'ftp://files.example', NULL, NULL, now())`);
});

afterAll(async () => {
  await pool?.end();
  await admin?.query(`DROP DATABASE IF EXISTS ${DATABASE}`);
  await admin?.end();
});

it("copies the shortcuts into desktop links once, and a removed link stays removed", async () => {
  await dbInit();

  expect(await links()).toEqual([
    { id: "a", name: "Proxmox", url: "https://192.168.1.39:8006", icon_url: null },
    { id: "b", name: "Grafana", url: "http://nas.local:3000", icon_url: "https://example.com/grafana.png" },
    { id: "c", name: "Router", url: "http://192.168.1.1", icon_url: null },
  ]);
  const { rows } = await pool!.query<{ old: string | null; backup: string | null }>(
    "SELECT to_regclass('public.desktop_shortcuts') AS old, to_regclass('public.desktop_shortcuts_fork_backup') AS backup",
  );
  expect(rows[0]).toEqual({ old: null, backup: "desktop_shortcuts_fork_backup" });

  await pool!.query(`DELETE FROM "desktop_links" WHERE "id" = 'a'`);
  await dbInit();
  expect((await links()).map((link) => link.id)).toEqual(["b", "c"]);
});

it("takes shortcuts made after a downgrade, without copying a link twice", async () => {
  // A downgrade to a beta recreates the empty table; a shortcut added there,
  // and one the user had already added again by hand in 2.0.
  await pool!.query(FORK_TABLE);
  await pool!.query(`INSERT INTO "desktop_links" ("id", "name", "url") VALUES ('manual', 'Jellyfin', 'http://nas.local:8096')`);
  await pool!.query(`INSERT INTO "desktop_shortcuts" ("id", "name", "port") VALUES ('f', 'Jellyfin', 8096), ('g', 'Home Assistant', 8123)`);

  await dbInit();
  await dbInit();

  expect((await links()).map((link) => `${link.id} ${link.url}`)).toEqual([
    "b http://nas.local:3000",
    "c http://192.168.1.1",
    "manual http://nas.local:8096",
    "g http://nas.local:8123",
  ]);
  const { rows } = await pool!.query<{ count: string }>('SELECT count(*) FROM "desktop_shortcuts_fork_backup"');
  expect(rows[0]?.count).toBe("7");
});
