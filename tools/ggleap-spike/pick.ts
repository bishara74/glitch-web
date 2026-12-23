import type { GgLeapBooking, GgLeapConsole, GgLeapMachine } from "../../src/server/ggleap/schemas";
import type { Kit } from "./kit";
import { SpikeStop } from "./target";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

async function choose<T extends { Name: string }>(
  kit: Kit,
  items: T[],
  what: string,
  option: "pc" | "console",
): Promise<T> {
  const wanted = kit.options[option];
  if (wanted) {
    const found = items.filter(({ Name }) => Name.toLowerCase() === wanted.toLowerCase());
    if (found.length === 1 && found[0]) return found[0];
    throw new SpikeStop(
      `There is ${found.length === 0 ? "no free" : "more than one"} ${what} called "${wanted}". ` +
        `Free ones: ${items.map(({ Name }) => Name).join(", ") || "none"}.`,
    );
  }
  const [first] = items;
  if (!first) throw new SpikeStop(`There is no free ${what}. Free one and run this again.`);
  if (items.length === 1 || (kit.fake && !kit.canAsk)) return first;
  items.forEach(({ Name }, i) => kit.say(`  ${i + 1}. ${Name}`));
  const answer = await kit.ask(`Which ${what} is for testing? Type its number.`);
  const picked = items[Number(answer) - 1];
  if (!picked) throw new SpikeStop(`Nothing was changed. Run it again, or add --${option}="NAME".`);
  return picked;
}

/** A PC that nobody is using. */
export async function pickPc(kit: Kit): Promise<GgLeapMachine> {
  const { Machines } = kit.need(await kit.calls.read("machines/get-all", {}), "read the PCs");
  const free = Machines.filter(({ UserUuid, HasGuest }) => !UserUuid && !HasGuest);
  const pc = await choose(kit, free, "PC", "pc");
  kit.say(`  Test PC: ${pc.Name}`);
  return pc;
}

/** A console that nobody is using. */
export async function pickConsole(kit: Kit): Promise<GgLeapConsole> {
  const { Devices } = kit.need(await kit.calls.read("consoles/get-all", {}), "read the consoles");
  const free = Devices.filter((d) => !d.Deleted && d.Users.length + d.Guests.length === 0);
  const device = await choose(kit, free, "console", "console");
  kit.say(`  Test console: ${device.Name}`);
  return device;
}

export type TestCustomer = {
  uuid: string;
  username: string;
  balance: number;
  group: string | null;
};

/** `glitch_test`, or the one given with --customer. */
export async function pickCustomer(kit: Kit): Promise<TestCustomer> {
  const Username = kit.options.customer ?? "glitch_test";
  const answer = await kit.calls.read("users/user-details", { Username });
  const user = answer.ok ? answer.data.User : null;
  if (!answer.ok && answer.error.kind !== "not_found") kit.need(answer, "read the test customer");
  if (!user || user.Deleted || user.Username?.toLowerCase() !== Username.toLowerCase()) {
    throw new SpikeStop(
      `There is no customer "${Username}". Make one in the ggLeap admin with that username, ` +
        `used by nobody, and run this again.`,
    );
  }
  kit.setTestCustomer(user.Uuid);
  kit.say(`  Test customer: ${Username}`);
  return {
    uuid: user.Uuid,
    username: Username,
    balance: user.Balance,
    group: user.GroupUuid || null,
  };
}

const overlaps = (booking: GgLeapBooking, from: number, to: number) => {
  const start = Date.parse(booking.Start);
  return start < to && start + booking.Duration * 60_000 > from;
};

/** Whether any live booking touches the device in this time. */
export async function isFree(kit: Kit, device: string, from: number, to: number): Promise<boolean> {
  const day = new Date(from - DAY).toISOString().slice(0, 10);
  const next = new Date(from + DAY).toISOString().slice(0, 10);
  for (const Date_ of [day, next]) {
    const answer = await kit.calls.read("bookings/get-bookings", { Date: Date_, Days: 2 });
    const { Bookings } = kit.need(answer, "read the bookings");
    const taken = Bookings.some(
      (booking) =>
        !booking.Deleted &&
        [...booking.Machines, ...booking.Consoles].includes(device) &&
        overlaps(booking, from, to),
    );
    if (taken) return false;
  }
  return true;
}

/** Two days from now, on the hour, when the device has eight free hours. */
export async function findFreeStart(kit: Kit, device: string): Promise<Date> {
  const first = Math.ceil((kit.time.now() + 2 * DAY) / HOUR) * HOUR;
  for (let tries = 0; tries < 4; tries++) {
    const start = first + tries * 8 * HOUR;
    if (await isFree(kit, device, start, start + 8 * HOUR)) return new Date(start);
  }
  throw new SpikeStop("The test device is booked too much in two days. Pick another one.");
}
