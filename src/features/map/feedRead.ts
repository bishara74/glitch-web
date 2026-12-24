import { mapSnapshot, snapshotMaxAgeSeconds, type MapSnapshot } from "./snapshot";

export const oldestAnswerMs = snapshotMaxAgeSeconds * 1000;

/** The map from the server. Throws when there is no answer or it is not a map. */
export async function readState(signal: AbortSignal): Promise<MapSnapshot> {
  const response = await fetch("/api/map/state", { cache: "no-store", signal });
  if (!response.ok) throw new Error(`The map could not be read: ${response.status}.`);
  return mapSnapshot.parse(await response.json());
}
