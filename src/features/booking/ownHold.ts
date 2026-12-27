/*
 * This browser's own hold, remembered in the tab. The map can show it as somebody's booking for a
 * few seconds after it is let go, so the booking page must not take those seats from the choice.
 */
import { z } from "zod";
import type { MapSnapshot } from "@/features/map/snapshot";
import type { BookingChoice } from "./unanswered";

const schema = z.object({
  stationIds: z.array(z.string()),
  startsAt: z.string(),
  endsAt: z.string(),
  /** When it was let go; null while the details screen holds it. */
  releasedAt: z.number().nullable(),
});
export type OwnHold = z.output<typeof schema>;

/** What the details screen leaves for the booking page it goes back to. */
const backSchema = z.object({
  /** Open the booking sheet again, as it was. */
  sheet: z.boolean(),
  /** Seats somebody else took, to show as taken at once. */
  taken: z.array(z.string()),
  startsAt: z.string(),
  endsAt: z.string(),
});
export type Back = z.output<typeof backSchema>;

/** A map read can be this old, on the server and on the way (sharedForSeconds and a margin). */
export const mapCatchesUpMs = 15_000;

function read<T>(name: string, shape: z.ZodType<T>): T | null {
  try {
    return shape.parse(JSON.parse(window.sessionStorage.getItem(name) ?? "null"));
  } catch {
    return null;
  }
}

function write(name: string, value: unknown): void {
  try {
    if (value === null) window.sessionStorage.removeItem(name);
    else window.sessionStorage.setItem(name, JSON.stringify(value));
  } catch {
    // Storage can be switched off: the map then catches up by itself.
  }
}

export const readHold = () => read("glitch.own-hold", schema);
export const keepHold = (hold: OwnHold | null) => write("glitch.own-hold", hold);
export const holding = ({ stationIds, startsAt, endsAt }: BookingChoice) =>
  keepHold({ stationIds, startsAt, endsAt, releasedAt: null });
export function released(): void {
  const hold = readHold();
  if (hold) keepHold({ ...hold, releasedAt: Date.now() });
}
export const leaveForBack = (back: Back) => write("glitch.back-to-map", back);
export function takeBack(): Back | null {
  const back = read("glitch.back-to-map", backSchema);
  write("glitch.back-to-map", null);
  return back;
}

const same = (a: string, b: string) => Date.parse(a) === Date.parse(b);

/** The map without our own hold, and with the seats that are known to be somebody else's. */
export function seenFromHere(
  snapshot: MapSnapshot,
  hold: OwnHold | null,
  taken: Back | null,
): MapSnapshot {
  if (!hold && !taken?.taken.length) return snapshot;
  const busy = snapshot.busy.filter(
    (range) =>
      !hold ||
      !hold.stationIds.includes(range.stationId) ||
      !same(range.from, hold.startsAt) ||
      !same(range.to, hold.endsAt),
  );
  for (const stationId of taken?.taken ?? []) {
    busy.push({
      id: `taken ${stationId}`,
      stationId: stationId as MapSnapshot["busy"][number]["stationId"],
      from: taken?.startsAt ?? "",
      to: taken?.endsAt ?? "",
    });
  }
  return { ...snapshot, busy };
}
