/* The choice the details screen is for, from the booking page's address. */
import { readMapState } from "@/features/map/address";
import { deviceOf } from "@/features/map/choices";
import type { MapSnapshot } from "@/features/map/snapshot";
import { clockTime } from "@/lib/time";
import { rulesFor } from "./rules";
import type { BookingChoice } from "./unanswered";
import { listedDays, readDay, referenceWindow, unnamedDay } from "./window";

/** PS5 controllers, `c=1` to `c=4`. The design starts at two. */
export function readControllers(value: string | null): number {
  const count = Number(value);
  return Number.isInteger(count) && count >= 1 && count <= 4 ? count : 2;
}

/**
 * Null when the address names no seats, or a start or length that can no longer be booked: the
 * customer chooses again on the map, and is never shown another time than the one they chose.
 */
export function readDetailsChoice(
  query: URLSearchParams,
  snapshot: MapSnapshot,
  now: Date,
): BookingChoice | null {
  const { picked } = readMapState(query, snapshot.rules.maxStations);
  const [first] = picked;
  if (first === undefined) return null;
  const device = deviceOf(first) ?? "pc";
  const context = { now, schedule: snapshot.schedule, rules: rulesFor(snapshot.rules, device) };
  const day = readDay(query.get("day"), listedDays(context), unnamedDay(context));
  const [at, len] = [query.get("at"), query.get("len")];
  const { window } = referenceWindow(day, context, at, len);
  if (!window) return null;
  const minutes = (window.end.getTime() - window.start.getTime()) / 60_000;
  if (at !== null && clockTime(window.start, snapshot.schedule) !== at) return null;
  if (len !== null && String(minutes) !== len) return null;
  return {
    stationIds: [...picked],
    startsAt: window.start.toISOString(),
    endsAt: window.end.toISOString(),
    controllers: device === "ps5" ? readControllers(query.get("c")) : null,
  };
}
