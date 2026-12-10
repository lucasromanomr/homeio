import "server-only";

import { sql } from "drizzle-orm";
import { db } from "@/lib/server/db/drizzle";
import {
  sanitizeFilesSidebarPlaces,
  type FilesSidebarPlaces,
} from "@/lib/shared/contracts/files";

// One row per person: the Files sidebar is theirs, not the server's, so two
// people sharing a box each keep their own pinned folders.

let ensureTablePromise: Promise<void> | null = null;

async function ensureTable() {
  if (!ensureTablePromise) {
    ensureTablePromise = (async () => {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS files_sidebar_places (
          user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          places jsonb NOT NULL DEFAULT '{}'::jsonb,
          updated_at timestamptz NOT NULL DEFAULT NOW()
        )
      `);
    })().catch((error) => {
      ensureTablePromise = null;
      throw error;
    });
  }
  await ensureTablePromise;
}

export async function getFilesSidebarPlaces(userId: string): Promise<FilesSidebarPlaces> {
  await ensureTable();
  const result = await db.execute<{ places: unknown }>(sql`
    SELECT places FROM files_sidebar_places WHERE user_id = ${userId} LIMIT 1
  `);
  return sanitizeFilesSidebarPlaces(result.rows[0]?.places);
}

export async function saveFilesSidebarPlaces(
  userId: string,
  value: unknown,
): Promise<FilesSidebarPlaces> {
  await ensureTable();
  const places = sanitizeFilesSidebarPlaces(value);
  await db.execute(sql`
    INSERT INTO files_sidebar_places (user_id, places, updated_at)
    VALUES (${userId}, ${JSON.stringify(places)}::jsonb, NOW())
    ON CONFLICT (user_id) DO UPDATE SET places = EXCLUDED.places, updated_at = NOW()
  `);
  return places;
}
