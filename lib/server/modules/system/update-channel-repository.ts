import "server-only";

import { eq } from "drizzle-orm";
import { db } from "@/lib/server/db/drizzle";
import { settings } from "@/lib/server/db/schema";
import type { SystemUpdateChannel } from "@/lib/shared/contracts/system";

/** The saved channel, and whether someone picked it (false = the default). */
export type SavedUpdateChannel = { channel: SystemUpdateChannel; chosen: boolean };

function toSaved(row: { channel: string; chosen: boolean } | undefined): SavedUpdateChannel {
  return { channel: row?.channel === "beta" ? "beta" : "stable", chosen: row?.chosen ?? false };
}

export async function readUpdateChannel(): Promise<SavedUpdateChannel> {
  const [row] = await db
    .select({ channel: settings.updateChannel, chosen: settings.updateChannelChosen })
    .from(settings)
    .where(eq(settings.id, "singleton"))
    .limit(1);

  return toSaved(row);
}

export async function writeUpdateChannel(channel: SystemUpdateChannel) {
  await db
    .insert(settings)
    .values({ id: "singleton", updateChannel: channel, updateChannelChosen: true })
    .onConflictDoUpdate({
      target: settings.id,
      set: { updateChannel: channel, updateChannelChosen: true, updatedAt: new Date() },
    });
}

export function withLockedUpdateChannel<T>(action: (saved: SavedUpdateChannel) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    // Settings can be absent on a fresh install. Ensure there is a row to lock.
    await tx.insert(settings).values({ id: "singleton" }).onConflictDoNothing({ target: settings.id });
    const [row] = await tx
      .select({ channel: settings.updateChannel, chosen: settings.updateChannelChosen })
      .from(settings)
      .where(eq(settings.id, "singleton"))
      .for("update");

    if (!row) throw new Error("Could not lock the Homeio update channel settings.");
    return action(toSaved(row));
  });
}
