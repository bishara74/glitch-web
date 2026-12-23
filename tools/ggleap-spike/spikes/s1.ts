import type { GgLeapBooking } from "../../../src/server/ggleap/schemas";
import { toLocalText } from "../../fake-ggleap/center-time";
import { explain } from "../calls";
import { centerTime, type Kit, type Spike } from "../kit";
import { findFreeStart, pickPc } from "../pick";
import type { NewBooking } from "../tracked";

type Variant = { name: string; hoursLater: number; booking: NewBooking };

/** "+02:00": the center's offset at this time. */
function offsetText(at: number): string {
  const minutes = Math.round((Date.parse(`${toLocalText(at)}Z`) - at) / 60_000);
  const hours = String(Math.floor(Math.abs(minutes) / 60)).padStart(2, "0");
  return `${minutes < 0 ? "-" : "+"}${hours}:${String(Math.abs(minutes) % 60).padStart(2, "0")}`;
}

function describe(booking: GgLeapBooking, wanted: { start: number; uuid: string }): string {
  const shift = (Date.parse(booking.Start) - wanted.start) / 60_000;
  const time = shift === 0 ? "at the right time" : `SHIFTED by ${shift} minutes`;
  const isUuid = booking.Machines.length === 1 && booking.Machines[0] === wanted.uuid;
  const machines = isUuid ? "Machines is a list of UUIDs" : "Machines is NOT our list of UUIDs";
  return `accepted, ${time}, Duration ${booking.Duration}, ${machines}`;
}

async function tryVariant(
  kit: Kit,
  variant: Variant,
  first: Date,
  pc: { uuid: string; name: string },
) {
  const start = new Date(first.getTime() + variant.hoursLater * 3_600_000);
  kit.step(variant.name);
  const devices = [pc.uuid, pc.name];
  const made = await kit.tracked.createBooking(variant.booking, { start, devices });
  if (!made.ok) {
    kit.wasRefused(variant.name, made.error);
    return null;
  }
  const BookingUuid = made.data.id;
  const read = await kit.calls.read("bookings/get-booking", { BookingUuid });
  if (!read.ok) {
    kit.stillOpen(variant.name, `Made, but it could not be read back: ${explain(read.error)}`);
    return null;
  }
  kit.found(variant.name, describe(read.data.Booking, { start: start.getTime(), uuid: pc.uuid }));
  return { id: BookingUuid, start, booking: read.data.Booking };
}

const has = (booking: GgLeapBooking | undefined, code: string) =>
  booking?.Metadata?.glitch_id === code ? "returned" : "NOT returned";

async function run(kit: Kit): Promise<void> {
  const { Uuid: uuid, Name: name } = await pickPc(kit);
  const first = await findFreeStart(kit, uuid);
  await kit.mustConfirm(
    [
      `make 4 test bookings on ${name}, from ${centerTime(first)}`,
      "change the first one from 60 to 90 minutes",
      "delete all of them at the end",
    ],
    { "bookings/create": 4, "bookings/update": 1 },
  );
  const at = (hours: number) => first.getTime() + hours * 3_600_000;
  const base = { Duration: 60, Machines: [uuid] };
  const variants: [Variant, Variant, Variant, Variant] = [
    {
      name: "Start in UTC with Z",
      hoursLater: 0,
      booking: {
        ...base,
        Start: first.toISOString(),
        Metadata: { glitch_id: "spike", spike: "S1" },
      },
    },
    {
      name: "Start with an offset",
      hoursLater: 2,
      booking: { ...base, Start: `${toLocalText(at(2))}${offsetText(at(2))}` },
    },
    {
      name: "StartLocal in center time",
      hoursLater: 4,
      booking: { ...base, StartLocal: toLocalText(at(4)) },
    },
    {
      name: "Machines by name",
      hoursLater: 6,
      booking: { ...base, Start: new Date(at(6)).toISOString(), Machines: [name] },
    },
  ];
  const made = await tryVariant(kit, variants[0], first, { uuid, name });
  for (const variant of variants.slice(1)) await tryVariant(kit, variant, first, { uuid, name });
  if (!made) return;

  kit.step("Metadata and the list");
  const Date_ = toLocalText(first.getTime()).slice(0, 10);
  const list = await kit.calls.read("bookings/get-bookings", { Date: Date_, Days: 1 });
  const listed = kit
    .need(list, "read the bookings")
    .Bookings.find((b) => b.BookingUuid === made.id);
  kit.found(
    "Metadata in get-bookings",
    listed ? has(listed, "spike") : "the booking is not listed",
  );
  kit.found("Metadata in get-booking", has(made.booking, "spike"));

  kit.step("Duration changed to 90");
  const updated = await kit.calls.write("bookings/update", { BookingUuid: made.id, Duration: 90 });
  const after = await kit.calls.read("bookings/get-booking", { BookingUuid: made.id });
  if (updated.ok && after.ok) {
    const same =
      after.data.Booking.Start === made.booking.Start ? "the start stayed" : "THE START MOVED";
    kit.found("Update of only the Duration", `now ${after.data.Booking.Duration}, ${same}`);
  } else if (!updated.ok) kit.wasRefused("Update of only the Duration", updated.error);

  kit.step("without a Date");
  const today = toLocalText(kit.time.now()).slice(0, 10);
  const plain = kit.need(await kit.calls.read("bookings/get-bookings", {}), "read the bookings");
  const dated = await kit.calls.read("bookings/get-bookings", { Date: today });
  const ids = (list: GgLeapBooking[]) =>
    list
      .map((b) => b.BookingUuid)
      .sort()
      .join();
  const sameDay = ids(plain.Bookings) === ids(kit.need(dated, "read the bookings").Bookings);
  const isEmpty = plain.Bookings.length === 0 ? " (both lists are empty)" : "";
  kit.found(
    "get-bookings without Date",
    sameDay ? `same as today${isEmpty}` : "NOT the same as today",
  );

  kit.step("after a delete");
  const input = { BookingUuid: made.id, Reason: "Canceled" as const };
  kit.need(await kit.calls.write("bookings/delete", input), "delete the first booking");
  const gone = await kit.calls.read("bookings/get-bookings", { Date: Date_, Days: 1 });
  const still = kit.need(gone, "read the bookings").Bookings.find((b) => b.BookingUuid === made.id);
  kit.found(
    "A deleted booking in get-bookings",
    still ? `still listed, Deleted is ${still.Deleted}` : "not listed any more",
  );
  const one = await kit.calls.read("bookings/get-booking", { BookingUuid: made.id });
  kit.found(
    "A deleted booking in get-booking",
    one.ok ? `found, Deleted is ${one.data.Booking.Deleted}` : explain(one.error),
  );
}

export const s1: Spike = {
  name: "S1",
  question: "Which formats do bookings want, and does Metadata come back?",
  changes: "4 bookings on the test PC two days from now, one of them changed, deleted at the end",
  minutes: 4,
  run,
};
