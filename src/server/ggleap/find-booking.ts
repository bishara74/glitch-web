import { ok } from "@/lib/result";
import { addDays, dayOf } from "@/lib/time";
import type { Call } from "./client";
import { refuse, type GgleapResult } from "./errors";
import type { GgLeapBooking } from "./schemas";
import type { Priority } from "./store";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** The booking horizon and a day. More would eat the calls people need. */
const MOST_DAYS = 8;

/** The center's dates that a window touches, as YYYY-MM-DD. */
function datesIn({ from, to }: { from: Date; to: Date }): string[] {
  // An hour more on both sides: ggLeap and we may disagree on when summer time starts.
  const first = dayOf(new Date(from.getTime() - HOUR));
  const last = dayOf(new Date(to.getTime() + HOUR));
  const count = Math.max(0, Math.round((Date.parse(last) - Date.parse(first)) / DAY) + 1);
  return Array.from({ length: Math.min(count, MOST_DAYS + 3) }, (_, day) => addDays(first, day));
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

type Options = { priority: Priority; signal?: AbortSignal };

/**
 * Every booking ggLeap has on the center's dates that `window` touches, also deleted and finished
 * ones. `leftOut` says that some could not be read.
 */
export async function readBookings(
  call: Call,
  window: { from: Date; to: Date },
  options: Options,
): Promise<GgleapResult<GgLeapBooking[]>> {
  const dates = datesIn(window);
  if (dates.length === 0 || dates.length > MOST_DAYS + 2) {
    return refuse("validation", "Not sent: bookings are read for 1 to 8 days");
  }

  const bookings: GgLeapBooking[] = [];
  let leftOut = 0;
  for (let day = 0; day < dates.length; day += 2) {
    // Two days are the most ggLeap gives in one call.
    const input = { Date: dates[day], Days: Math.min(2, dates.length - day) };
    const answer = await call("bookings/get-bookings", input, { ...options, kind: "read" });
    if (!answer.ok) return answer;
    bookings.push(...answer.data.Bookings);
    leftOut += answer.leftOut ?? 0;
  }
  return leftOut > 0 ? { ...ok(bookings), leftOut } : ok(bookings);
}

/** The booking that carries our code: a live one before a deleted or finished one. */
export function withCode(
  bookings: readonly GgLeapBooking[],
  code: string,
  now: Date,
): GgLeapBooking | null {
  // Only at the start, where we write it: after it comes the customer's name, which can be anything.
  // And the whole code: GL-12 is not in "GL-123".
  const inName = new RegExp(`^${escaped(code)}(?![\\p{L}\\p{N}])`, "u");
  const byName = bookings.filter((booking) => inName.test(booking.Name));
  const matches =
    byName.length > 0 ? byName : bookings.filter((booking) => booking.Metadata?.glitch_id === code);
  return matches.find((booking) => isLive(booking, now)) ?? matches[0] ?? null;
}

/**
 * GUESS (S1): FinishedAt is when staff ended the booking. ggLeap may mean something else, such as the
 * planned end or an empty date. So a moment in the future or before the start does not count, or one
 * wrong guess would free every seat.
 */
export function isFinished({ Start, FinishedAt }: GgLeapBooking, now: Date): boolean {
  const finished = Date.parse(FinishedAt ?? "");
  return finished >= Date.parse(Start) && finished <= now.getTime();
}

/** Whether it still holds its devices. */
export const isLive = (booking: GgLeapBooking, now: Date) =>
  !booking.Deleted && !isFinished(booking, now);

/**
 * Looks for the booking that carries our code: the check before a create is tried again. `window`
 * is any time span that holds the booking's start. `null` means it is not there; an error means we
 * do not know, so do not create it again.
 *
 * It also finds a deleted or finished booking, because that create did land. Check `isLive`.
 */
export async function findBookingByCode(
  call: Call,
  code: string,
  window: { from: Date; to: Date },
  options: Options,
): Promise<GgleapResult<GgLeapBooking | null>> {
  if (code.trim() === "") return refuse("validation", "Not sent: findBookingByCode needs a code");
  const answer = await readBookings(call, window, options);
  if (!answer.ok) return answer;
  const found = withCode(answer.data, code, new Date());
  // It may be the one that could not be read.
  if (!found && answer.leftOut) return refuse("server", "Some bookings could not be read");
  return ok(found);
}
