import "server-only";
import { connection } from "next/server";
import { mapSnapshot, type MapSnapshot } from "@/features/map/snapshot";
import { adminClient } from "@/server/db/admin";
import { withDeadline } from "@/server/db/deadline";
import { hourlyIls } from "./prices";

/**
 * One read of the database serves everybody who asks this server within this time of its start. It
 * is also all the time the read gets, so no answer is ever older.
 */
export const sharedForSeconds = 3;

let latest: { snapshot: Promise<MapSnapshot>; startedAt: number } | undefined;

async function askDatabase(): Promise<MapSnapshot> {
  // Everything it reads is public. The secret key is only what lets our server call the function.
  const { data } = await withDeadline(sharedForSeconds * 1000, async (signal) =>
    adminClient(signal).rpc("map_snapshot").abortSignal(signal).throwOnError(),
  );
  return mapSnapshot.parse({ ...(data as object), hourlyIls });
}

function startReading() {
  const read = { snapshot: askDatabase(), startedAt: performance.now() };
  // One line for each try, however many people were waiting for it.
  read.snapshot.catch((error: unknown) => {
    console.error("The map could not be read.", error);
    // A failure is not shared: the next one who asks starts again.
    if (latest === read) latest = undefined;
  });
  return read;
}

/** The map as it was at most `sharedForSeconds` ago. Throws when the database can't be asked. */
export async function readMapSnapshot(): Promise<MapSnapshot> {
  // A page being prerendered stops here: this is never part of the build.
  await connection();
  const isFresh = latest && performance.now() - latest.startedAt < sharedForSeconds * 1000;
  if (!latest || !isFresh) latest = startReading();
  return latest.snapshot;
}
