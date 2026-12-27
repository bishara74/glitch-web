import "server-only";
import { addDays, businessDay, dayOf, isOpen, startOfDay, type Day } from "@/lib/time";
import { refusedByUs, type GgleapError, type GgleapResult } from "@/server/ggleap";
import type { createApi } from "@/server/ggleap/api";
import type { GgleapDeps } from "@/server/ggleap/deps";
import type { BookingsContext, BookingsStore } from "./bookings-store";
import { bookingRow } from "./gg-booking";
import type { Job, JobContext } from "./tick";

export type BookingsApi = Pick<ReturnType<typeof createApi>, "getBookings" | "getBooking">;

const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** Minutes before opening and after closing that count as open (section 4.3 of the plan). */
const MARGIN = 30;
/** While closed. */
const RARELY = 10 * MINUTE;
/**
 * Three ticks fall into one minute of the limiter, so the live sync takes 6 of the background's 10
 * calls and today's bookings 2. One more call every other minute leaves one free, and the outbox
 * needs two to look and create.
 */
const A_TURN = 2 * MINUTE;
const A_TURN_WHILE_SENDING = 3 * MINUTE;
/** Later days that are this old are worth an error. */
const TOO_OLD = 15 * MINUTE;
/** Half a tick early is on time, as in `begin_tick`. */
const EARLY = 15 * SECOND;
/** The job has at least 6 seconds, and needs some of it to write what it heard. */
const CALLS_END = 5 * SECOND;
/** ggLeap gives two days in one call. */
const A_CALL = 2;

const isOlder = (last: Date | null, at: Date, than: number) => {
  if (last === null) return true;
  const age = at.getTime() - last.getTime();
  // Below zero: a clock that jumped ahead and back.
  return age < 0 || age >= than - EARLY;
};

/** A call for two later days, and the day where the next ordinary turn starts. */
type Turn = { day: Day; farNext: Day };

/**
 * The later days whose turn it is: one call's worth, or a whole round while the center is closed. Days
 * of requests that wait for their last look go first. Three calls reach all of them, so also with a
 * busy outbox each is read before its 10 minutes are over.
 */
function laterDays(at: Date, today: Day, open: boolean, context: BookingsContext): Turn[] {
  const { farAt, farNext, nearAt, horizonDays, outboxWaits, endedRequests, schedule } = context;
  if (open && !isOlder(farAt, at, outboxWaits ? A_TURN_WHILE_SENDING : A_TURN)) return [];
  const first = addDays(today, A_CALL);
  const looks: Turn[] = [];
  let read = first;
  for (const day of endedRequests.map((start) => dayOf(start, schedule)).sort()) {
    if (day < read) continue;
    looks.push({ day, farNext: farNext ?? first });
    read = addDays(day, A_CALL);
  }
  if (open && looks.length > 0) return looks.slice(0, 1);
  // Between two rounds at night, only what the requests need.
  if (!open && !isOlder(nearAt, at, RARELY)) return looks;
  // The night of the last day that can be booked ends on the day after it.
  const last = addDays(today, horizonDays);
  const turns: Turn[] = [];
  let day = farNext !== null && farNext >= first && farNext <= last ? farNext : first;
  for (; day <= last; day = addDays(day, A_CALL))
    turns.push({ day, farNext: addDays(day, A_CALL) });
  return open ? turns.slice(0, 1) : turns;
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
    const { schedule, nearAt, farAt, outboxWaits } = context;
    const open = isOpen(at, schedule, MARGIN);
    if (!open && !isOlder(nearAt, at, RARELY) && context.endedRequests.length === 0) return;
    // At 01:00 this is yesterday, so that the bookings of the running night are there.
    const today = businessDay(at, schedule);

    const options = { priority: "background", signal: calls } as const;
    const problems: string[] = [];
    const note = ({ kind, message }: GgleapError) => problems.push(`${kind}, ${message}`);
    const counted = async <T>(call: Promise<GgleapResult<T>>) => {
      const answer = await call;
      if (answer.ok || !refusedByUs(answer.error)) countCall();
      return answer;
    };

    /** Reads two days and takes them over. An answer is saved at once, so none is asked for twice. */
    async function take(day: Day, farNext: Day | null): Promise<GgleapError | string[]> {
      const answer = await counted(api.getBookings({ Date: day, Days: A_CALL }, options));
      if (!answer.ok) return answer.error;
      const byId = new Map(
        answer.data.Bookings.map((booking) => [booking.BookingUuid.toLowerCase(), booking]),
      );
      const rows = [...byId.values()].map((booking) => bookingRow(booking, at));
      const odd = rows.filter((row) => row === null).length;
      if (odd > 0) problems.push(`${odd} bookings make no sense`);
      if (answer.leftOut) problems.push(`${answer.leftOut} bookings left out, unreadable`);
      const seen = [...byId.keys()].filter((id) =>
        /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id),
      );
      // ggLeap's day may begin an hour off ours when summer time starts. That is no harm: a booking
      // that is missing from its list is asked for by itself before its seat is freed.
      const complete = {
        from: startOfDay(day, schedule),
        to: startOfDay(addDays(day, A_CALL), schedule),
      };
      const found = {
        rows: rows.filter((row) => row !== null),
        seen,
        complete: answer.leftOut || seen.length < byId.size ? null : complete,
        near: farNext === null,
        farNext,
      };
      return store.save(at, found, signal);
    }

    const near = await take(today, null);
    // No answer says nothing, least of all that a booking is gone.
    if (!Array.isArray(near)) throw new Error(`${near.kind}, ${near.message}`);
    let missing = near;

    const later = laterDays(at, today, open, context);
    for (const { day, farNext } of later) {
      const answer = await take(day, farNext);
      if (Array.isArray(answer)) {
        missing = answer;
        continue;
      }
      const held = refusedByUs(answer);
      // Being held back now and then is expected, because sending goes first.
      if (!held || (farAt && isOlder(farAt, at, TOO_OLD))) note(answer);
      if (held || calls.aborted) break;
      // The others have their turn, also when ggLeap can never answer for this one.
      await store.save(at, { rows: [], seen: [], complete: null, near: false, farNext }, signal);
    }

    // Missing from the list twice. It may only have moved to a day that was not read since.
    const [uuid] = missing;
    if (uuid && (open ? later.length === 0 && !outboxWaits : true)) {
      const answer = await counted(api.getBooking({ BookingUuid: uuid }, options));
      if (answer.ok) {
        const row = bookingRow(answer.data.Booking, at);
        if (row?.uuid === uuid) {
          const one = { rows: [row], seen: [uuid], complete: null, near: false, farNext: null };
          await store.save(at, one, signal);
        } else problems.push("A missing booking makes no sense");
      } else if (answer.error.kind === "not_found") {
        // GUESS (S1): this is how ggLeap says that it has no such booking.
        await store.endMissing(uuid, at, signal);
      } else if (!refusedByUs(answer.error)) note(answer.error);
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
