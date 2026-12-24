import "server-only";
import { z } from "zod";
import {
  isLive,
  refusedByUs,
  withCode,
  type GgleapError,
  type GgLeapBooking,
  type GgleapResult,
  type GgLeapNewBooking,
  type Priority,
} from "@/server/ggleap";
import type { createApi } from "@/server/ggleap/api";
import type { GgleapDeps } from "@/server/ggleap/deps";
import { bookingCodesIn } from "./gg-booking";
import type { OutboxOutcome, OutboxStore, OutboxTask, TaskResult } from "./outbox-store";
import type { Job } from "./tick";

export type OutboxApi = Pick<
  ReturnType<typeof createApi>,
  "readBookings" | "createBooking" | "deleteBooking"
>;
type CallOptions = { priority: Priority; signal: AbortSignal };
/** Makes one call to ggLeap, as this sender does it. */
type Ask = <T>(
  call: (options: CallOptions) => Promise<GgleapResult<T>>,
) => Promise<GgleapResult<T>>;

const SECOND = 1000;
/** The job has at least 6 seconds, and needs some of it to write the results. */
const JOB_CALLS_END = 5.5 * SECOND;
/** While a customer waits. Far below the 45 seconds that a claim lasts. */
const NOW_CALLS_END = 10 * SECOND;
/** Orders in one tick. Each takes 1 to 3 calls, and the background has 10 a minute. */
const A_TICK = 3;

/** As much of a text as fits, without cutting a character in half. */
function fit(text: string, longest: number): string {
  let kept = "";
  for (const character of text) {
    if (kept.length + character.length > longest) break;
    kept += character;
  }
  return kept.trim();
}

/** The booking as ggLeap gets it. `null` when one of its stations has no device any more. */
export function newGgleapBooking(task: OutboxTask): GgLeapNewBooking | null {
  const machines: string[] = [];
  const consoles: string[] = [];
  for (const { kind, uuid } of task.devices) {
    if (uuid === null) return null;
    (kind === "pc" ? machines : consoles).push(uuid);
  }
  const guest = fit(task.customerName, 30);
  return {
    // The code is how we find it again, because Metadata may not come back.
    Name: fit(`${task.code} ${task.customerName}`, 128),
    Start: task.startsAt.toISOString(),
    Duration: Math.round((task.endsAt.getTime() - task.startsAt.getTime()) / (60 * SECOND)),
    Machines: machines,
    ConsoleUuids: consoles,
    // Signing in is optional. GUESS (S1): ggLeap takes a booking of nobody it knows.
    ...(task.userUuid ? { UserUuid: task.userUuid } : guest && { GuestName: guest }),
    BookerPhone: task.customerPhone,
    ShouldLockPc: true,
    Metadata: {
      glitch_id: task.code,
      ...(task.controllers !== null && { controllers: String(task.controllers) }),
      ...(task.wholeRoom && { whole_room: "true" }),
    },
  };
}

/** Nothing certain came out. A call that a limit held back was no try. */
function retry({ kind, message, retryAt }: GgleapError): TaskResult {
  const limited = kind === "rate_limited" || kind === "quota_exhausted";
  return {
    kind: "retry",
    error: `${kind}, ${message}`,
    ...(limited && { not_sent: true, retry_at: retryAt?.toISOString() }),
  };
}

const unreadable: TaskResult = { kind: "retry", error: "Some bookings could not be read" };

/** Our booking in ggLeap's list, as a result. */
function foundAs(booking: GgLeapBooking): TaskResult {
  if (!z.guid().safeParse(booking.BookingUuid).success) return unreadable;
  return { kind: isLive(booking) ? "landed" : "gone", uuid: booking.BookingUuid };
}

/** The live bookings on our devices at our time. */
function clashesWith(task: OutboxTask, bookings: GgLeapBooking[]) {
  const ours = new Set(task.devices.map(({ uuid }) => uuid?.toLowerCase()));
  return bookings.flatMap((booking) => {
    const start = Date.parse(booking.Start);
    const end = start + booking.Duration * 60 * SECOND;
    const devices = [...booking.Machines, ...booking.Consoles].filter((id) =>
      ours.has(id.toLowerCase()),
    );
    const clash =
      isLive(booking) &&
      devices.length > 0 &&
      start < task.endsAt.getTime() &&
      end > task.startsAt.getTime();
    if (!clash || !z.guid().safeParse(booking.BookingUuid).success) return [];
    return [{ uuid: booking.BookingUuid, codes: bookingCodesIn(booking), devices }];
  });
}

async function create(task: OutboxTask, api: OutboxApi, ask: Ask): Promise<TaskResult> {
  const window = { from: task.startsAt, to: task.endsAt };
  const look = () => ask((options) => api.readBookings(window, options));

  if (task.lookFirst || task.lookOnly) {
    const answer = await look();
    if (!answer.ok) return retry(answer.error);
    const found = withCode(answer.data, task.code);
    if (found) return foundAs(found);
    // It may be the one that could not be read.
    if (answer.leftOut) return unreadable;
    if (task.lookOnly) return { kind: "absent", error: "ggLeap did not get it in time" };
  }

  const Booking = newGgleapBooking(task);
  if (!Booking) {
    const stations = task.devices.filter(({ uuid }) => uuid === null).map(({ station }) => station);
    return { kind: "invalid", stations, error: "A station has no ggLeap device" };
  }
  const answer = await ask((options) => api.createBooking({ Booking }, options));
  if (answer.ok) {
    const uuid = z.guid().safeParse(answer.data.BookingUuid);
    if (uuid.success) return { kind: "landed", uuid: uuid.data };
    return { kind: "retry", error: "ggLeap's id for the booking is not a UUID" };
  }

  const { kind, message, outcome, fields } = answer.error;
  if (kind === "conflict") {
    // Our own earlier try may be what is in the way. If not, this names the stations.
    const list = await look();
    const mayBeOurs = task.lookFirst || outcome === "unknown";
    if (!list.ok) return mayBeOurs ? retry(list.error) : { kind: "refused", clashes: [] };
    const found = withCode(list.data, task.code);
    if (found && isLive(found)) return foundAs(found);
    if (mayBeOurs && list.leftOut) return unreadable;
    return { kind: "refused", clashes: clashesWith(task, list.data), error: message };
  }
  if (!outcome && (kind === "validation" || kind === "not_found")) {
    const named = fields?.length ? `: ${fields.join(", ")}` : "";
    return { kind: "invalid", error: `${kind}, ${message}${named}` };
  }
  return retry(answer.error);
}

async function remove(task: OutboxTask, api: OutboxApi, ask: Ask): Promise<TaskResult> {
  let uuid = task.ggleapUuid;
  if (uuid === null) {
    // We never heard whether it was made.
    const window = { from: task.startsAt, to: task.endsAt };
    const answer = await ask((options) => api.readBookings(window, options));
    if (!answer.ok) return retry(answer.error);
    const found = withCode(answer.data, task.code);
    if (!found) return answer.leftOut ? unreadable : { kind: "absent" };
    if (!isLive(found)) return { kind: "deleted" };
    uuid = found.BookingUuid;
  }
  const input = { BookingUuid: uuid, Reason: task.reason };
  const answer = await ask((options) => api.deleteBooking(input, options));
  // GUESS (S1): a booking that is deleted already is "not found".
  if (answer.ok || answer.error.kind === "not_found") return { kind: "deleted" };
  const { kind, message, outcome } = answer.error;
  if (kind === "validation" && !outcome) return { kind: "invalid", error: `${kind}, ${message}` };
  return retry(answer.error);
}

/** Sends one order. Whatever breaks here, the order stays, and the next try looks first. */
async function send(task: OutboxTask, api: OutboxApi, ask: Ask): Promise<TaskResult> {
  try {
    return await (task.op === "create_booking" ? create : remove)(task, api, ask);
  } catch {
    return { kind: "retry", error: "Sending broke off" };
  }
}

export type SendOutcome =
  | { status: "confirmed" | "pending_sync" }
  /** `stations`: those that ggLeap did not give. Empty when it is about something else. */
  | { status: "failed"; stations: string[] };

function forCustomer({ status, stations }: OutboxOutcome): SendOutcome {
  if (status === "pending_sync") return { status };
  if (status === "failed" || status === "cancelled" || status === "no_show") {
    return { status: "failed", stations };
  }
  return { status: "confirmed" };
}

/** Writes our bookings and cancellations to ggLeap, in the tick and while a customer waits. */
export function createOutbox({
  api,
  store,
  startTimer,
}: {
  api: OutboxApi;
  store: OutboxStore;
  startTimer: GgleapDeps["startTimer"];
}) {
  const job: Job = {
    name: "outbox",
    everySeconds: 30,
    async run({ signal, countCall }) {
      const tasks = await store.claim(A_TICK, null, signal);
      if (tasks.length === 0) return;

      const deadline = new AbortController();
      const stopTimer = startTimer(JOB_CALLS_END, () => deadline.abort());
      const either = AbortSignal.any([signal, deadline.signal]);
      const once = async <T>(
        call: (options: CallOptions) => Promise<GgleapResult<T>>,
        priority: Priority,
      ) => {
        const answer = await call({ priority, signal: either });
        if (answer.ok || !refusedByUs(answer.error)) countCall();
        return answer;
      };
      const ask: Ask = async (call) => {
        const answer = await once(call, "background");
        // When the day's calls run low the background gets none, but a customer waits for this one.
        const dayIsLow =
          !answer.ok && refusedByUs(answer.error) && answer.error.kind === "quota_exhausted";
        return dayIsLow ? once(call, "interactive") : answer;
      };

      const problems: string[] = [];
      const settled = await Promise.allSettled(
        tasks.map(async (task) => {
          const result = await send(task, api, ask);
          if (result.kind === "retry" || result.kind === "invalid") {
            problems.push(`${task.op}: ${result.error ?? result.kind}`);
          }
          await store.settle(task, result, signal);
        }),
      ).finally(stopTimer);
      for (const each of settled) if (each.status === "rejected") problems.push("not recorded");
      if (problems.length > 0) throw new Error(problems.join("; "));
    },
  };

  /** Tries a new booking at once. Never throws: what does not work out now is left to the job. */
  async function sendNow(bookingId: string): Promise<SendOutcome> {
    const deadline = new AbortController();
    const stopTimer = startTimer(NOW_CALLS_END, () => deadline.abort());
    const database = () => AbortSignal.timeout(5 * SECOND);
    try {
      const [task] = await store.claim(1, bookingId, database());
      // The job has it, it is not due, or it is over already.
      if (!task) return forCustomer(await store.outcome(bookingId, database()));
      const options = { priority: "interactive", signal: deadline.signal } as const;
      const result = await send(task, api, (call) => call(options));
      return forCustomer(await store.settle(task, result, database()));
    } catch (error) {
      console.error(JSON.stringify({ event: "send_now_failed", bookingId, error: String(error) }));
      return { status: "pending_sync" };
    } finally {
      stopTimer();
    }
  }

  return { job, sendNow };
}
