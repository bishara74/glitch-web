import type { GgLeapBooking } from "../../../src/server/ggleap/schemas";
import { explain } from "../calls";
import type { Kit, Spike } from "../kit";
import { isFree, pickCustomer, pickPc } from "../pick";
import { SpikeStop } from "../target";

const MINUTE = 60_000;
const AHEAD = 10;
const LENGTH = 45;

const describe = (b: GgLeapBooking) =>
  b.Deleted
    ? `deleted by ggLeap (${b.DeleteReason ?? "no reason"})`
    : b.FinishedAt
      ? "finished by ggLeap"
      : "still open";

/** Looks once a minute until `end`, and says what changed. */
async function watch(kit: Kit, pc: string, BookingUuid: string, start: number, end: number) {
  let before = "";
  while (kit.time.now() < end) {
    const machines = await kit.calls.read("machines/get-all", {});
    const read = await kit.calls.read("bookings/get-booking", { BookingUuid });
    const machine = machines.ok ? machines.data.Machines.find(({ Uuid }) => Uuid === pc) : null;
    const booking = read.ok ? describe(read.data.Booking) : explain(read.error);
    const lock = machine?.IsLocked ? "locked" : "not locked";
    const now = `PC ${machine?.State ?? "?"}, ${lock}; booking ${booking}`;
    const minute = Math.round((kit.time.now() - start) / MINUTE);
    if (now !== before) kit.found(`Minute ${minute} (0 is the start)`, now);
    before = now;
    if (read.ok && (read.data.Booking.Deleted || read.data.Booking.FinishedAt)) return;
    await kit.time.sleep(MINUTE);
    kit.stopIfAsked();
  }
}

async function run(kit: Kit): Promise<void> {
  const customer = await pickCustomer(kit);
  const pc = await pickPc(kit);
  // On a full five minutes, about ten minutes from now.
  const start = Math.ceil((kit.time.now() + AHEAD * MINUTE) / (5 * MINUTE)) * 5 * MINUTE;
  if (!(await isFree(kit, pc.Uuid, kit.time.now(), start + LENGTH * MINUTE))) {
    throw new SpikeStop(`${pc.Name} is booked in the next hour. Pick another one.`);
  }
  const Otp = String(1000 + Math.floor(Math.random() * 9000));
  const time = new Date(start).toLocaleTimeString("en-GB", { timeZone: "Asia/Hebron" });
  await kit.mustConfirm(
    [
      `book ${pc.Name} for ${customer.username} at ${time} (center time) for ${LENGTH} minutes`,
      "the PC may LOCK itself before the start. The booking is deleted at the end",
    ],
    { "bookings/create": 1 },
  );
  kit.step("booking the PC");
  const booking = {
    Start: new Date(start).toISOString(),
    Duration: LENGTH,
    Machines: [pc.Uuid],
    UserUuid: customer.uuid,
    ShouldLockPc: true,
    Otp,
  };
  const where = { start: new Date(start), devices: [pc.Uuid] };
  const { id } = kit.need(await kit.tracked.createBooking(booking, where), "book the PC");
  kit.say(
    `\n  Go to ${pc.Name} and watch the screen. The code (Otp) is ${Otp}. Do not log in yet.`,
  );

  kit.step("before the start");
  await watch(kit, pc.Uuid, id, start, start + MINUTE);
  await kit.askChoice("When the PC locked", "When did the PC lock?", [
    "before the start",
    "at the start",
    "never",
    "I did not see it",
  ]);
  await kit.askForNotes("The screen at the start", "What did the PC show?");
  await kit.askChoice(
    "The code on the PC",
    `Does the PC ask for a code? Type ${Otp} there, but do not log in.`,
    ["it asks, and the code opened it", "it asks, but refused the code", "it does not ask"],
  );

  kit.step("nobody comes");
  const minutes = kit.options.minutes ?? 30;
  kit.say(
    `  Leave the PC alone for ${minutes} minutes. This shows whether ggLeap frees it by itself.`,
  );
  await watch(kit, pc.Uuid, id, start, start + minutes * MINUTE);
  const last = await kit.calls.read("bookings/get-booking", { BookingUuid: id });
  if (last.ok) {
    kit.found(
      `The booking after ${minutes} minutes without a customer`,
      describe(last.data.Booking),
    );
    if (!last.data.Booking.Deleted && !last.data.Booking.FinishedAt) {
      kit.step("we finish it");
      const done = await kit.calls.write("bookings/finish", { BookingUuid: id });
      const after = await kit.calls.read("bookings/get-booking", { BookingUuid: id });
      const now = after.ok ? after.data.Booking : null;
      kit.found(
        "bookings/finish",
        done.ok
          ? `accepted, FinishedAt is ${now?.FinishedAt ? "set" : "NOT set"}, Duration is now ${now?.Duration}`
          : explain(done.error),
      );
    }
  }
  await kit.askChoice("The PC at the end", "Is the PC free again?", ["yes", "no", "I cannot tell"]);
  await kit.askForNotes("The screen at the end", "What does it show now?");
}

export const s11: Spike = {
  name: "S11",
  question: "What does a booking do on the PC, and does ggLeap free it when nobody comes?",
  changes: "one booking on the test PC in ten minutes, which may lock the PC. Deleted at the end",
  minutes: 45,
  run,
};
