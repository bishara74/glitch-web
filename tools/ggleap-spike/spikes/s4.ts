import { explain } from "../calls";
import { centerTime, type Kit, type Spike } from "../kit";
import { findFreeStart, pickConsole, pickCustomer } from "../pick";

async function stateOf(kit: Kit, uuid: string, user: string): Promise<string> {
  const answer = await kit.calls.read("consoles/get-all", {});
  const device = kit.need(answer, "read the consoles").Devices.find(({ Uuid }) => Uuid === uuid);
  if (!device) return "the console is not in the list";
  const who = device.Users.includes(user) ? ", with the UUID of the test customer" : "";
  return `Users ${device.Users.length}${who}, Guests ${device.Guests.length}, Type ${device.Type}`;
}

async function run(kit: Kit): Promise<void> {
  const customer = await pickCustomer(kit);
  const device = await pickConsole(kit);
  const start = await findFreeStart(kit, device.Uuid);
  await kit.mustConfirm(
    [
      `log ${customer.username} in to ${device.Name} for a minute, then out again`,
      `2 bookings of ${device.Name} at the same time, ${centerTime(start)}, both deleted at the end`,
    ],
    { "consoles/user-action": 1, "bookings/create": 2 },
  );

  kit.step("console without a customer");
  kit.found("Idle", await stateOf(kit, device.Uuid, customer.uuid));

  kit.step("console with a customer");
  const login = await kit.tracked.logInToConsole(device.Uuid, customer.uuid);
  if (login.ok) {
    await kit.wait(1, "ggLeap may need a moment");
    kit.found("In use", await stateOf(kit, device.Uuid, customer.uuid));
    const since = new Date(kit.time.now() - 3_600_000).toISOString();
    const input = { UserUuid: customer.uuid, Start: since };
    const sessions = await kit.calls.read("sessions/get-user-sessions", input);
    const here = sessions.ok
      ? sessions.data.Sessions.filter((session) => session.DeviceUuid === device.Uuid)
          .toSorted((a, b) => Date.parse(a.StartDateTime) - Date.parse(b.StartDateTime))
          .at(-1)
      : undefined;
    kit.found("The session on the console", here ? `listed, Ended is ${here.Ended}` : "NOT listed");
    const out = { DeviceUuid: device.Uuid, UserUuid: customer.uuid, Action: "Logout" as const };
    kit.need(await kit.calls.write("consoles/user-action", out), "log out of the console");
    kit.found("After the logout", await stateOf(kit, device.Uuid, customer.uuid));
  } else kit.found("Login by the API", `refused: ${explain(login.error)}`);

  kit.step("two bookings of one console");
  const booking = {
    Start: start.toISOString(),
    Duration: 60,
    Machines: [],
    ConsoleUuids: [device.Uuid],
  };
  const where = { start, devices: [device.Uuid] };
  const first = await kit.tracked.createBooking(booking, where);
  if (!first.ok) return kit.found("A console booking", `refused: ${explain(first.error)}`);
  kit.found("A console booking", "accepted");
  const second = await kit.tracked.createBooking(booking, where);
  kit.found(
    "A second booking at the same time",
    second.ok
      ? "ACCEPTED, so ggLeap does not protect consoles"
      : `refused: ${explain(second.error)}`,
  );
}

export const s4: Spike = {
  name: "S4",
  question: "How does a console look when it is in use, and can it be booked twice?",
  changes: "a login on the test console for a minute, and 2 bookings of it, deleted at the end",
  minutes: 5,
  run,
};
