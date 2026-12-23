import type { z } from "zod";
import type { newBookingSchema } from "../../src/server/ggleap/schemas";
import { fromLocalText, toLocalText } from "./center-time";
import { ApiError, invalid } from "./errors";
import type { Booking, State } from "./state";

const MINUTE = 60_000;
export const endOf = (booking: Pick<Booking, "start" | "minutes">) =>
  booking.start + booking.minutes * MINUTE;

type Window = Pick<Booking, "start" | "minutes">;

/** PCs held by a live booking in the window. Back to back is fine. */
export function bookedMachines(state: State, window: Window, exceptBooking?: string): Set<string> {
  const clashes = state.bookings.filter(
    (booking) =>
      booking.uuid !== exceptBooking &&
      !booking.deleted &&
      booking.finishedAt === null &&
      booking.start < endOf(window) &&
      window.start < endOf(booking),
  );
  return new Set(clashes.flatMap((booking) => booking.machines));
}

/** Start in UTC, from whichever of the two fields was sent. */
export function startOf(input: {
  Start?: string | null;
  StartLocal?: string | null;
}): number | undefined {
  if (input.Start) return Date.parse(input.Start);
  if (!input.StartLocal) return undefined;
  const start = fromLocalText(input.StartLocal);
  // GUESS (S1): the hour skipped when summer time starts does not exist, so ggLeap refuses it.
  const wanted = new Date(`${input.StartLocal}Z`).toISOString().slice(0, 19);
  if (toLocalText(start) !== wanted) {
    throw invalid("StartLocal", "This time is skipped when summer time starts");
  }
  return start;
}

/** GUESS (S1): ggLeap refuses a start in the past, and one more than a year ahead. */
export function checkStart(start: number, now: number): void {
  if (start < now) throw invalid("Start", "Start is in the past");
  if (start > now + 366 * 86_400_000) throw invalid("Start", "Start is more than a year ahead");
}

/** Throws unless the devices and the customer exist and every PC is free. */
export function checkBooking(state: State, booking: Booking, allowOverlap = false): void {
  const { machines, consoles } = booking;
  if (machines.length + consoles.length === 0) {
    throw invalid("Machines", "A booking needs a PC or a console");
  }
  if (new Set(machines).size < machines.length || new Set(consoles).size < consoles.length) {
    throw invalid("Machines", "A device is listed twice");
  }
  if (!machines.every((uuid) => state.machines.some((machine) => machine.uuid === uuid))) {
    throw invalid("Machines", "A PC was not found");
  }
  if (!consoles.every((uuid) => state.consoles.some((d) => d.uuid === uuid && !d.deleted))) {
    throw invalid("ConsoleUuids", "A console was not found");
  }
  if (booking.userUuid && !state.users.some((user) => user.uuid === booking.userUuid)) {
    throw invalid("UserUuid", "The user was not found");
  }
  if (allowOverlap) return;

  // GUESS (S8): ggLeap refuses overlaps on a PC, and this is the shape of the refusal.
  // GUESS (S4): it does not check consoles, the worse case for us, so our own lock must hold.
  const booked = bookedMachines(state, booking, booking.uuid);
  const taken = state.machines.filter(({ uuid }) => machines.includes(uuid) && booked.has(uuid));
  if (taken.length > 0) {
    const names = taken.map((machine) => machine.name).join(", ");
    throw new ApiError(409, "MachinesNotAvailable", `Already booked at this time: ${names}`);
  }
}

/** Books and returns the new id. Shared by the API and by "made in the ggLeap admin". */
export function addBooking(
  state: State,
  now: number,
  input: z.output<typeof newBookingSchema>,
  createdFrom: string,
  allowOverlap = false,
): string {
  const booking: Booking = {
    uuid: crypto.randomUUID(),
    name: input.Name,
    start: startOf(input) ?? now,
    minutes: input.Duration,
    machines: input.Machines,
    consoles: input.ConsoleUuids ?? [],
    userUuid: input.UserUuid ?? null,
    guestName: input.GuestName ?? null,
    color: input.Color ?? "#aabbcc",
    additionalInfo: input.AdditionalInfo ?? null,
    otp: input.Otp ?? null,
    shouldLockPc: input.ShouldLockPc ?? false,
    metadata: input.Metadata ?? null,
    createdFrom,
    updatedAt: now,
    finishedAt: null,
    deleted: false,
    deleteReason: null,
  };
  checkBooking(state, booking, allowOverlap);
  state.bookings.push(booking);
  return booking.uuid;
}
