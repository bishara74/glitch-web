import "server-only";
import { addDays, businessDay, isOpen, startOfDay, type Day } from "@/lib/time";
import {
  refusedByUs,
  type GgleapError,
  type GgLeapBooking,
  type GgleapResult,
} from "@/server/ggleap";
import type { createApi } from "@/server/ggleap/api";
import type { GgleapDeps } from "@/server/ggleap/deps";
import type { BookingsContext, BookingsStore } from "./bookings-store";
import { bookingRow } from "./gg-booking";
import type { Job, JobContext } from "./tick";

export type BookingsApi = Pick<ReturnType<typeof createApi>, "getBookings" | "getBooking">;

const SECOND = 1000;
const HOUR = 3600 * SECOND;
/** Minutes before opening and after closing that count as open (section 4.3 of the plan). */
const MARGIN = 30;
const RARELY = 10 * 60 * SECOND;
/** Half a tick early is on time, as in `begin_tick`. */
const EARLY = 15 * SECOND;
/** The job has at least 6 seconds, and needs some of it to write what it heard. */
const CALLS_END = 5 * SECOND;
/** ggLeap gives two days in one call. */
const A_CALL = 2;
/** Bookings asked for by name in one run. The rest has its turn a minute later. */
const CHECKS = 2;

const isOlder = (last: Date | null, at: Date, than: number) => {
  if (last === null) return true;
  const age = at.getTime() - last.getTime();
  // Below zero: a clock that jumped ahead and back.
  return age < 0 || age >= than - EARLY;
};

/** The first days to ask for: today and tomorrow, and every ten minutes the rest of the horizon. */
function daysToRead(at: Date, context: BookingsContext): Day[] {
  const { schedule, horizonDays, nearAt, farAt } = context;
  if (!isOpen(at, schedule, MARGIN) && !isOlder(nearAt, at, RARELY)) return [];
  // At 01:00 this is yesterday, so that the bookings of the running night are there.
  const today = businessDay(at, schedule);
  const count = isOlder(farAt, at, RARELY) ? horizonDays + 1 : A_CALL;
  return Array.from({ length: Math.ceil(count / A_CALL) }, (_, n) => addDays(today, n * A_CALL));
}

/** Takes over what staff do in ggLeap (section 5.7 of the plan, rules 1 to 4). */
export function createBookingSync({
  api,
  store,
  startTimer,
}: {
  api: BookingsApi;
  store: BookingsStore;
  startTimer: GgleapDeps["startTimer"];
}): Job {
  async function run({ at, signal, countCall }: JobContext, calls: AbortSignal) {
    const context = await store.read(at, signal);
    if (!context.syncEnabled) return;
    const days = daysToRead(at, context);
    const [first] = days;
    if (!first) return;

    const options = { priority: "background", signal: calls } as const;
    const problems: string[] = [];
    const count = (answer: GgleapResult<unknown>) => {
      if (answer.ok || !refusedByUs(answer.error)) countCall();
    };
    const note = ({ kind, message }: GgleapError) => problems.push(`${kind}, ${message}`);

    const found: GgLeapBooking[] = [];
    let read = 0;
    let allReadable = true;
    for (const day of days) {
      const answer = await api.getBookings({ Date: day, Days: A_CALL }, options);
      count(answer);
      if (!answer.ok) {
        note(answer.error);
        break;
      }
      if (answer.leftOut) {
        problems.push(`${answer.leftOut} bookings left out, unreadable`);
        allReadable = false;
      }
      found.push(...answer.data.Bookings);
      read++;
    }
    // No answer says nothing, least of all that a booking is gone.
    if (read === 0) throw new Error(problems.join("; "));

    // A booking over midnight can be in two answers.
    const byId = new Map(found.map((booking) => [booking.BookingUuid.toLowerCase(), booking]));
    const rows = [...byId.values()].map(bookingRow);
    const odd = rows.filter((row) => row === null).length;
    if (odd > 0) problems.push(`${odd} bookings make no sense`);
    const uuids = [...byId.keys()].filter((id) =>
      /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id),
    );

    // An hour less on both sides: ggLeap and we may disagree on when summer time starts.
    const { schedule } = context;
    const from = new Date(startOfDay(first, schedule).getTime() + HOUR);
    const to = new Date(startOfDay(addDays(first, read * A_CALL), schedule).getTime() - HOUR);
    const missing = await store.save(
      at,
      {
        rows: rows.filter((row) => row !== null),
        seen: uuids,
        complete: allReadable ? { from, to } : null,
        near: true,
        far: days.length > 1 && read === days.length,
      },
      signal,
    );

    // Missing from the list twice. It may only have moved to a day that this run did not read.
    for (const uuid of missing.slice(0, CHECKS)) {
      const answer = await api.getBooking({ BookingUuid: uuid }, options);
      count(answer);
      if (answer.ok) {
        const row = bookingRow(answer.data.Booking);
        if (row?.uuid === uuid) {
          const one = { rows: [row], seen: [uuid], complete: null, near: false, far: false };
          await store.save(at, one, signal);
        } else problems.push("A missing booking makes no sense");
      } else if (answer.error.kind === "not_found") {
        // GUESS (S1): this is how ggLeap says that it has no such booking.
        await store.endMissing(uuid, at, signal);
      } else {
        note(answer.error);
        break;
      }
    }
    if (problems.length > 0) throw new Error(problems.join("; "));
  }

  return {
    name: "bookings",
    everySeconds: 60,
    async run(context) {
      const deadline = new AbortController();
      const stopTimer = startTimer(CALLS_END, () => deadline.abort());
      const calls = AbortSignal.any([context.signal, deadline.signal]);
      await run(context, calls).finally(stopTimer);
    },
  };
}
