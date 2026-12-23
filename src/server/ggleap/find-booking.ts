import { ok } from "@/lib/result";
import type { Call } from "./client";
import { refuse, type GgleapResult } from "./errors";
import type { GgLeapBooking } from "./schemas";
import type { Priority } from "./store";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** The booking horizon and a day. More would eat the calls people need. */
const MOST_DAYS = 8;

const centerDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Hebron",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The center's dates that a window touches, as YYYY-MM-DD. */
function datesIn({ from, to }: { from: Date; to: Date }): string[] {
  // An hour more on both sides: ggLeap and we may disagree on when summer time starts.
  const first = Date.parse(centerDate.format(from.getTime() - HOUR));
  const last = Date.parse(centerDate.format(to.getTime() + HOUR));
  const count = Math.max(0, Math.round((last - first) / DAY) + 1);
  return Array.from({ length: Math.min(count, MOST_DAYS + 3) }, (_, day) =>
    new Date(first + day * DAY).toISOString().slice(0, 10),
  );
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Looks for the booking that carries our code: the check before a create is tried again. `window`
 * is any time span that holds the booking's start. `null` means it is not there; an error means we
 * do not know, so do not create it again.
 *
 * It also finds a deleted or finished booking, because that create did land. Check `Deleted`.
 */
export async function findBookingByCode(
  call: Call,
  code: string,
  window: { from: Date; to: Date },
  options: { priority: Priority; signal?: AbortSignal },
): Promise<GgleapResult<GgLeapBooking | null>> {
  const dates = datesIn(window);
  if (code.trim() === "" || dates.length === 0 || dates.length > MOST_DAYS + 2) {
    return refuse("validation", "Not sent: findBookingByCode needs a code and at most 8 days");
  }

  const bookings: GgLeapBooking[] = [];
  for (let day = 0; day < dates.length; day += 2) {
    // Two days are the most ggLeap gives in one call.
    const input = { Date: dates[day], Days: Math.min(2, dates.length - day) };
    const answer = await call("bookings/get-bookings", input, { ...options, kind: "read" });
    if (!answer.ok) return answer;
    bookings.push(...answer.data.Bookings);
  }

  // The whole code: GL-12 is not in "GL-123".
  const inName = new RegExp(`(?<![\\p{L}\\p{N}])${escaped(code)}(?![\\p{L}\\p{N}])`, "u");
  const byName = bookings.filter((booking) => inName.test(booking.Name));
  const matches =
    byName.length > 0 ? byName : bookings.filter((booking) => booking.Metadata?.glitch_id === code);
  return ok(matches.find((booking) => !booking.Deleted) ?? matches[0] ?? null);
}
