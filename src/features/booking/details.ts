import { deviceOf } from "@/features/map/choices";
import type { StationId } from "@/features/map/geometry";
import type { MapFilter } from "@/features/map/looks";
import type { MapSnapshot } from "@/features/map/snapshot";
import { businessDay, type Day } from "@/lib/time";
import { pricesFor } from "./panel";
import type { BookingWindow } from "./slots";
import { judged, timeChoices } from "./times";

/* What "Your booking" and the phone's booking sheet both show for one selection. Pure. */

export interface DetailsInput {
  snapshot: MapSnapshot;
  now: Date;
  filter: MapFilter;
  picks: readonly StationId[];
  /** The day of the day button. */
  day: Day;
  /** The window the map shows; null when the day has none left. */
  window: BookingWindow | null;
}

export function bookingDetails({ snapshot, now, filter, picks, window, ...input }: DetailsInput) {
  const day = window ? businessDay(window.start, snapshot.schedule) : input.day;
  const device = (picks[0] ? deviceOf(picks[0]) : filter.device) ?? "pc";
  const stations = judged(picks, filter);
  return {
    day,
    device,
    prices: pricesFor(snapshot.prices, picks, filter),
    times: window && timeChoices({ snapshot, now, day, device, stations }, window),
  };
}
