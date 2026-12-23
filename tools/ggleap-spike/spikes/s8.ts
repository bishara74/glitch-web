import { centerTime, type Kit, type Spike } from "../kit";
import { findFreeStart, pickPc } from "../pick";
import { describeRefusal } from "../words";

function refusal(kit: Kit): string {
  const last = kit.recorder.calls.findLast(({ endpoint }) => endpoint === "bookings/create");
  return last ? `refused: ${describeRefusal(last)}` : "refused";
}

async function run(kit: Kit): Promise<void> {
  const pc = await pickPc(kit);
  const start = await findFreeStart(kit, pc.Uuid);
  const local = centerTime(start);
  await kit.mustConfirm(
    [`2 bookings of ${pc.Name} at the same time, ${local}, deleted at the end`],
    { "bookings/create": 2 },
  );
  const booking = { Start: start.toISOString(), Duration: 60, Machines: [pc.Uuid] };
  const where = { start, devices: [pc.Uuid] };

  kit.step("two bookings by the API");
  const first = await kit.tracked.createBooking(booking, where);
  const { id } = kit.need(first, "make the first booking");
  const second = await kit.tracked.createBooking(booking, where);
  const again = "A second booking by the API";
  if (second.ok) kit.found(again, "ACCEPTED, so only our own lock protects a PC");
  else if (second.error.status && !second.error.outcome) kit.found(again, refusal(kit));
  else kit.wasRefused(again, second.error);

  kit.step("a booking by staff over ours");
  // Until we know better: a run that stops from here on may leave it, and we never delete it.
  const reminder = `If you made the booking STAFF TEST on ${pc.Name} (${local}), delete it in the ggLeap admin.`;
  if (!kit.fake) kit.reminders.push(reminder);
  await kit.person(
    `In the ggLeap admin, try to book ${pc.Name} at ${local} (center time) for 1 hour, with the ` +
      `name STAFF TEST. There is a booking of ours at that time.`,
    (fake) =>
      fake.control("booking", {
        booking: { ...booking, Name: "STAFF TEST" },
        allowOverlap: true,
      }),
  );
  const day = (at: number) => new Date(at).toISOString().slice(0, 10);
  const list = await kit.calls.read("bookings/get-bookings", {
    Date: day(start.getTime()),
    Days: 2,
  });
  const { Bookings } = kit.need(list, "read the bookings");
  const theirs = Bookings.filter(
    (b) =>
      b.Name.trim() === "STAFF TEST" &&
      !b.Deleted &&
      b.Machines.includes(pc.Uuid) &&
      Math.abs(Date.parse(b.Start) - start.getTime()) < 3_600_000,
  );
  const ours = Bookings.find((b) => b.BookingUuid === id);
  kit.found(
    "A staff booking over ours",
    theirs.length === 0
      ? "not there, so the admin refused it"
      : `ACCEPTED, and ours is ${ours && !ours.Deleted ? "still there" : "GONE"}`,
  );
  await kit.askChoice("A warning in the admin", "Did the admin show a warning?", [
    "yes, and it refused the booking",
    "yes, but it made the booking",
    "no",
  ]);
  await kit.askForNotes("What the admin said", "What did the warning say?");
  if (theirs.length > 0 && !kit.fake) {
    await kit.person("Delete the booking STAFF TEST in the ggLeap admin.", async () => undefined);
    const now = await kit.calls.read("bookings/get-booking", {
      BookingUuid: theirs[0]?.BookingUuid ?? "",
    });
    const isGone = now.ok ? now.data.Booking.Deleted : now.error.kind === "not_found";
    if (!isGone) return;
  }
  kit.reminders.length = 0;
}

export const s8: Spike = {
  name: "S8",
  question: "Does ggLeap refuse a second booking of a PC at the same time?",
  changes: "2 bookings on the test PC two days from now, deleted at the end. You make a third one",
  minutes: 6,
  run,
};
