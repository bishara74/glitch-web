import type { z } from "zod";
import type { bookingSchema } from "../../../src/server/ggleap/schemas";
import {
  addBooking,
  bookedMachines,
  checkBooking,
  checkStart,
  endOf,
  startOf,
} from "../booking-rules";
import { localMidnight, toLocalText, toUtcText } from "../center-time";
import { invalid, notFound } from "../errors";
import { fakeIds, type Machine } from "../seed";
import type { Booking, State } from "../state";
import { alsoInSpec, define } from "./define";

const QUARTER = 15 * 60_000;

/** GUESS (S1): a deleted or unknown booking is a 404. */
function findBooking(state: State, uuid: string): Booking {
  const booking = state.bookings.find((item) => item.uuid === uuid && !item.deleted);
  if (!booking) throw notFound("The booking");
  return booking;
}

const describeMachine = (machine: Machine) => ({
  Uuid: machine.uuid,
  Name: machine.name,
  GroupUuid: fakeIds.pcGroup(machine.group),
  GroupName: machine.group,
  RoomUuid: machine.room.uuid,
  RoomName: machine.room.name,
});

type Expand = { ExpandMachines?: boolean; ExpandConsoles?: boolean };

function describeBooking(state: State, booking: Booking, expand: Expand = {}) {
  const answer: z.input<typeof bookingSchema> = {
    BookingUuid: booking.uuid,
    Name: booking.name,
    Start: toUtcText(booking.start),
    StartLocal: toLocalText(booking.start),
    EndLocal: toLocalText(endOf(booking)),
    Duration: booking.minutes,
    Machines: booking.machines,
    Consoles: booking.consoles,
    UserUuid: booking.userUuid,
    GuestName: booking.guestName,
    AdditionalInfo: booking.additionalInfo,
    ShouldLockPc: booking.shouldLockPc,
    CreatedFromClient: booking.createdFrom,
    UpdatedAt: toUtcText(booking.updatedAt),
    FinishedAt: booking.finishedAt === null ? null : toUtcText(booking.finishedAt),
    Deleted: booking.deleted,
  };
  if (booking.deleteReason) answer.DeleteReason = booking.deleteReason;
  if (state.returnMetadata) answer.Metadata = booking.metadata;
  if (expand.ExpandMachines) {
    answer.ExpandedMachines = state.machines
      .filter(({ uuid }) => booking.machines.includes(uuid))
      .map(describeMachine);
  }
  if (expand.ExpandConsoles) {
    answer.ExpandedConsoles = state.consoles
      .filter(({ uuid }) => booking.consoles.includes(uuid))
      .map(({ uuid, name, type }) => ({ DeviceUuid: uuid, Name: name, DeviceType: type }));
  }
  return alsoInSpec(answer, {
    Color: booking.color,
    Otp: booking.otp,
    Paid: false,
  });
}

/** Replaces a booking once the changed one passes every check. */
function change(state: State, booking: Booking, changes: Partial<Booking>): Booking {
  const changed = { ...booking, ...changes };
  checkBooking(state, changed);
  return Object.assign(booking, changed);
}

const inUse = (machine: Machine) => machine.userUuid !== null || machine.hasGuest;

export const bookingEndpoints = {
  // GUESS (S1): the order (by start), and that finished and deleted bookings stay listed.
  ...define("bookings/get-bookings", (input, { state, now }) => {
    const date = input.Date ?? toLocalText(now).slice(0, 10);
    const from = localMidnight(date);
    const to = localMidnight(date, input.Days ?? 1);
    const found = state.bookings.filter(
      (booking) =>
        booking.start < to &&
        (input.OnlyStartedSinceDate ? booking.start >= from : endOf(booking) >= from),
    );
    found.sort((a, b) => a.start - b.start);
    return {
      Bookings: found.map((booking) =>
        alsoInSpec(describeBooking(state, booking, input), { WithCoupons: false }),
      ),
    };
  }),

  // GUESS (S1): unlike the other calls, it also finds a deleted booking.
  ...define("bookings/get-booking", (input, { state }) => {
    const booking = state.bookings.find(({ uuid }) => uuid === input.BookingUuid);
    if (!booking) throw notFound("The booking");
    return { Booking: describeBooking(state, booking, input) };
  }),

  ...define("bookings/create", ({ Booking }, { state, now }) => {
    checkStart(startOf(Booking) ?? now, now);
    return { BookingUuid: addBooking(state, now, Booking, "PublicApi") };
  }),

  ...define("bookings/update", (input, { state, now }) => {
    const booking = findBooking(state, input.BookingUuid);
    if (booking.finishedAt !== null) throw invalid("BookingUuid", "The booking is finished");
    const start = startOf(input) ?? booking.start;
    if (start !== booking.start) checkStart(start, now);
    change(state, booking, {
      name: input.Name ?? booking.name,
      start,
      minutes: input.Duration ?? booking.minutes,
      machines: input.Machines ?? booking.machines,
      consoles: input.ConsoleUuids ?? booking.consoles,
      userUuid: input.UserUuid ?? booking.userUuid,
      guestName: input.GuestName ?? booking.guestName,
      color: input.Color ?? booking.color,
      additionalInfo: input.AdditionalInfo ?? booking.additionalInfo,
      otp: input.Otp ?? booking.otp,
      shouldLockPc: input.ShouldLockPc ?? booking.shouldLockPc,
      metadata: input.Metadata ?? booking.metadata,
      updatedAt: now,
    });
    return undefined;
  }),

  // The spec: "End time should be set to the next 15 minute interval."
  ...define("bookings/finish", (input, { state, now }) => {
    const booking = findBooking(state, input.BookingUuid);
    if (booking.finishedAt !== null) throw invalid("BookingUuid", "The booking is finished");
    if (booking.start > now) throw invalid("BookingUuid", "The booking has not started");
    const end = Math.min(endOf(booking), Math.floor(now / QUARTER + 1) * QUARTER);
    booking.minutes = Math.round((end - booking.start) / 60_000);
    booking.finishedAt = now;
    booking.updatedAt = now;
    return undefined;
  }),

  ...define("bookings/delete", (input, { state, now }) => {
    const booking = findBooking(state, input.BookingUuid);
    booking.deleted = true;
    booking.deleteReason = input.Reason ?? "Other";
    booking.updatedAt = now;
    return undefined;
  }),

  ...define("bookings/get-available-machines", (input, { state }) => {
    const start = startOf(input);
    if (start === undefined) throw invalid("Start", "Set Start or StartLocal");
    if (start % QUARTER !== 0) throw invalid("Start", "Start must be rounded to 15 minutes");
    if (input.Quantity && !input.PcGroupUuid) {
      throw invalid("PcGroupUuid", "PcGroupUuid is required with Quantity");
    }
    const window = { start, minutes: input.Duration };
    const booked = bookedMachines(state, window, input.BookingUuid ?? undefined);
    const free = state.machines.filter(
      (machine) =>
        !booked.has(machine.uuid) &&
        !(inUse(machine) && (input.ExcludeOccupiedMachines ?? true)) &&
        (!input.PcGroupUuid || fakeIds.pcGroup(machine.group) === input.PcGroupUuid) &&
        (!input.RoomUuid || machine.room.uuid === input.RoomUuid),
    );
    const selected = input.SelectedMachines ?? [];
    const wanted = free.filter(({ uuid }) => selected.includes(uuid));
    const others = free.filter(({ uuid }) => !selected.includes(uuid));
    const machines = input.Quantity
      ? [...wanted, ...others].slice(0, input.Quantity)
      : selected.length > 0
        ? wanted
        : free;
    return { Machines: machines.map(describeMachine) };
  }),

  // GUESS (S8): ggLeap picks the first free PC of the same group.
  ...define("bookings/reassign-booked-machine", (input, { state, now }) => {
    const from = state.machines.find(({ uuid }) => uuid === input.MachineUuid);
    if (!from) throw invalid("MachineUuid", "The PC was not found");
    const bookings = input.BookingUuids.map((uuid) => findBooking(state, uuid));
    if (!bookings.every((booking) => booking.machines.includes(from.uuid))) {
      throw invalid("BookingUuids", "A booking does not use this PC");
    }
    const failed: Record<string, { PropertyName: string; Message: string }> = {};
    for (const booking of bookings) {
      const taken = bookedMachines(state, booking, booking.uuid);
      const next = state.machines.find(
        ({ uuid, group }) =>
          group === from.group &&
          !taken.has(uuid) &&
          !booking.machines.includes(uuid) &&
          !input.ExcludeMachineUuids?.includes(uuid),
      );
      if (next) {
        const machines = booking.machines.map((uuid) => (uuid === from.uuid ? next.uuid : uuid));
        change(state, booking, { machines, updatedAt: now });
      } else {
        failed[booking.uuid] = { PropertyName: "MachineUuid", Message: "No free PC" };
      }
    }
    return {
      Bookings: bookings.map((booking) => describeBooking(state, booking)),
      NotReassignedBookings: failed,
    };
  }),
};
