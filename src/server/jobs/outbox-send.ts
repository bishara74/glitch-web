import "server-only";
import { z } from "zod";
import {
  isLive,
  withCode,
  type GgleapError,
  type GgLeapBooking,
  type GgleapResult,
  type GgLeapNewBooking,
  type Priority,
} from "@/server/ggleap";
import type { createApi } from "@/server/ggleap/api";
import { bookingCodesIn, bookingRow } from "./gg-booking";
import type { OutboxTask, TaskResult } from "./outbox-store";

export type OutboxApi = Pick<
  ReturnType<typeof createApi>,
  "readBookings" | "createBooking" | "deleteBooking"
>;
export type CallOptions = { priority: Priority; signal: AbortSignal };
/** Makes one call to ggLeap, as this sender does it. */
export type Ask = <T>(
  call: (options: CallOptions) => Promise<GgleapResult<T>>,
) => Promise<GgleapResult<T>>;

const SECOND = 1000;
const HALF_A_DAY = 12 * 3600 * SECOND;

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

/** Without the copies of staff that are over, which say nothing about a booking of ours. */
function withoutTheirDead(task: OutboxTask, bookings: GgLeapBooking[]): GgLeapBooking[] {
  const known = new Set(task.knownDead.map((uuid) => uuid.toLowerCase()));
  return bookings.filter(
    (booking) => isLive(booking, task.at) || !known.has(booking.BookingUuid.toLowerCase()),
  );
}

/** Our booking in ggLeap's list, as a result. */
function foundAs(booking: GgLeapBooking, now: Date): TaskResult {
  if (!z.guid().safeParse(booking.BookingUuid).success) return unreadable;
  return { kind: isLive(booking, now) ? "landed" : "gone", uuid: booking.BookingUuid };
}

/** The live bookings on our devices at our time. With `row`, staff can be asked about one. */
function clashesWith(task: OutboxTask, bookings: GgLeapBooking[]) {
  const ours = new Set(task.devices.map(({ uuid }) => uuid?.toLowerCase()));
  return bookings.flatMap((booking) => {
    const start = Date.parse(booking.Start);
    const end = start + booking.Duration * 60 * SECOND;
    const devices = [...booking.Machines, ...booking.Consoles].filter((id) =>
      ours.has(id.toLowerCase()),
    );
    const clash =
      isLive(booking, task.at) &&
      devices.length > 0 &&
      start < task.endsAt.getTime() &&
      end > task.startsAt.getTime();
    if (!clash || !z.guid().safeParse(booking.BookingUuid).success) return [];
    const row = bookingRow(booking, task.at);
    return [{ uuid: booking.BookingUuid, codes: bookingCodesIn(booking), devices, row }];
  });
}

/** Exactly where we send it. A copy of it that staff made is somewhere else, and not ours to delete. */
function inOurPlace(task: OutboxTask, booking: GgLeapBooking): boolean {
  const minutes = (task.endsAt.getTime() - task.startsAt.getTime()) / (60 * SECOND);
  const devices = new Set([...booking.Machines, ...booking.Consoles].map((id) => id.toLowerCase()));
  return (
    Date.parse(booking.Start) === task.startsAt.getTime() &&
    booking.Duration === minutes &&
    devices.size === task.devices.length &&
    task.devices.every(({ uuid }) => uuid !== null && devices.has(uuid.toLowerCase()))
  );
}

/** ggLeap lists by the day of the start, and one that is in the way can have begun hours before. */
const lookAround = (task: OutboxTask, api: OutboxApi, ask: Ask) =>
  ask((options) => {
    const from = new Date(task.startsAt.getTime() - HALF_A_DAY);
    return api.readBookings({ from, to: task.endsAt }, options);
  });

/** What is known before anything is sent. `null`: it can be sent. */
async function lookBefore(task: OutboxTask, api: OutboxApi, ask: Ask): Promise<TaskResult | null> {
  // As far as we know, ggLeap takes two bookings for one console, so we must see that it is free.
  const onConsole = task.devices.some(({ kind }) => kind !== "pc");
  if (!task.lookFirst && !task.lookOnly && !onConsole) return null;
  const answer = await lookAround(task, api, ask);
  if (!answer.ok) return retry(answer.error);
  // One that is over is ours only when we may have sent it. Else staff made it before they said yes.
  const mayBeOurs = task.createTried
    ? withoutTheirDead(task, answer.data)
    : answer.data.filter((booking) => isLive(booking, task.at));
  const found = withCode(mayBeOurs, task.code, task.at);
  if (found) return foundAs(found, task.at);
  // It may be the one that could not be read.
  if (answer.leftOut) return unreadable;
  const clashes = clashesWith(task, answer.data);
  if (task.lookOnly) return { kind: "absent", clashes, error: "ggLeap did not get it in time" };
  if (!onConsole) return null;
  if (clashes.length > 0) return { kind: "refused", clashes, error: "A console is taken" };
  // With an odd id or duration, nobody can tell whether it is on our console.
  const isOdd = (other: GgLeapBooking) => !other.Deleted && !bookingRow(other, task.at);
  return answer.data.some(isOdd) ? unreadable : null;
}

async function create(task: OutboxTask, api: OutboxApi, ask: Ask): Promise<TaskResult> {
  const known = await lookBefore(task, api, ask);
  if (known) return { ...known, no_create: true };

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
    // Our own earlier try may be what is in the way, or one that staff must be asked about. If not,
    // this names the stations. Without the list nobody can tell, so it is no refusal yet.
    const list = await lookAround(task, api, ask);
    const mayBeOurs = task.lookFirst || outcome === "unknown";
    // Without the list there is nothing to say yet, but a clear no has made nothing there.
    const nothingThere = outcome !== "unknown" && { no_create: true as const };
    if (!list.ok) return { ...retry(list.error), ...nothingThere };
    const found = withCode(list.data, task.code, task.at);
    if (found && isLive(found, task.at)) return foundAs(found, task.at);
    const clashes = clashesWith(task, list.data);
    if (list.leftOut && (mayBeOurs || clashes.length === 0)) {
      return { ...unreadable, ...nothingThere };
    }
    return { kind: "refused", clashes, error: message };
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
    const ours = withoutTheirDead(task, answer.data).filter((each) => inOurPlace(task, each));
    const found = withCode(ours, task.code, task.at);
    if (!found) return answer.leftOut ? unreadable : { kind: "absent" };
    if (!isLive(found, task.at)) return { kind: "deleted" };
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
export async function send(task: OutboxTask, api: OutboxApi, ask: Ask): Promise<TaskResult> {
  try {
    return await (task.op === "create_booking" ? create : remove)(task, api, ask);
  } catch {
    return { kind: "retry", error: "Sending broke off" };
  }
}
