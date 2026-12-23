import type { GgleapError } from "../../src/server/ggleap/errors";
import { explain, type Calls } from "./calls";
import type { Entry, EntryOf, Journal } from "./journal";
import { undoTopUp } from "./refund";
import { findOurBooking } from "./tracked";

export type UndoTools = {
  calls: Calls;
  journal: Journal;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
};
/** Null when it is undone, else what a person has to do. */
export type Undone = string | null;

/** A create whose answer got lost may still land, so look a second time a bit later. */
const LOOK_AGAIN = 30_000;

/** For a change that ggLeap may have carried out: `isDone` looks whether it did. */
export async function settled(
  answer: { ok: true } | { ok: false; error: GgleapError },
  isDone: () => Promise<boolean>,
  todo: string,
): Promise<Undone> {
  if (answer.ok || (await isDone())) return null;
  return `${todo} (${explain(answer.error)})`;
}

async function undoBooking({ calls, journal, sleep }: UndoTools, entry: EntryOf<"booking">) {
  const todo = `Delete the booking "${entry.code}" in the ggLeap admin, around ${entry.start}.`;
  let { id } = entry;
  for (let look = 0; !id && look < 2; look++) {
    if (look > 0) await sleep(LOOK_AGAIN);
    const found = await findOurBooking(calls, entry);
    if (!found.ok) return `${todo} Or run the clean-up again. (${explain(found.error)})`;
    id = found.data?.BookingUuid ?? null;
  }
  if (!id) return null; // It was never made.
  journal.setId(entry.key, id);
  const BookingUuid = id;
  const answer = await calls.write("bookings/delete", { BookingUuid, Reason: "Canceled" });
  return settled(
    answer,
    async () => {
      const now = await calls.read("bookings/get-booking", { BookingUuid });
      if (!now.ok) return now.error.kind === "not_found";
      return now.data.Booking.Deleted || Boolean(now.data.Booking.FinishedAt);
    },
    todo,
  );
}

async function undoCustomer({ calls, journal, sleep }: UndoTools, entry: EntryOf<"customer">) {
  const { username } = entry;
  const todo = `Delete the customer "${username}" in the ggLeap admin.`;
  let { id } = entry;
  for (let look = 0; !id && look < 2; look++) {
    if (look > 0) await sleep(LOOK_AGAIN);
    const found = await calls.read("users/user-details", { Username: username });
    if (!found.ok && found.error.kind !== "not_found") return `${todo} (${explain(found.error)})`;
    const user = found.ok ? found.data.User : null;
    const isNew =
      !user?.RegisteredAt || Date.parse(user.RegisteredAt) >= Date.parse(entry.at) - 300_000;
    if (user && !user.Deleted && user.Username === username && isNew) id = user.Uuid;
    // Another entry has it: this one was refused.
    if (id && journal.has("customer", id)) return null;
  }
  if (!id) return null;
  journal.setId(entry.key, id);
  const Uuid = id;
  const answer = await calls.write("users/delete", { Uuid });
  return settled(
    answer,
    async () => {
      const now = await calls.read("users/user-details", { Uuid });
      return now.ok ? !now.data.User || now.data.User.Deleted : now.error.kind === "not_found";
    },
    todo,
  );
}

async function undoLogin({ calls }: UndoTools, { device, user }: EntryOf<"console-login">) {
  const todo = "Log the test customer out of the test console in the ggLeap admin.";
  const isOut = async () => {
    const now = await calls.read("consoles/get-all", {});
    const found = now.ok ? now.data.Devices.find(({ Uuid }) => Uuid === device) : undefined;
    return found !== undefined && !found.Users.includes(user);
  };
  const input = { DeviceUuid: device, UserUuid: user, Action: "Logout" as const };
  return settled(await calls.write("consoles/user-action", input), isOut, todo);
}

async function undoGroup({ calls }: UndoTools, { user, before }: EntryOf<"group">) {
  const todo = "Put the test customer back in the old user group in the ggLeap admin.";
  const isBack = async () => {
    const now = await calls.read("users/user-details", { Uuid: user });
    return now.ok && now.data.User?.GroupUuid === before;
  };
  if (await isBack()) return null;
  const input = { UserUuids: [user], UserGroupUuid: before };
  return settled(await calls.write("user-groups/apply-free-group", input), isBack, todo);
}

function undo(tools: UndoTools, entry: Entry): Promise<Undone> {
  switch (entry.kind) {
    case "booking":
      return undoBooking(tools, entry);
    case "customer":
      return undoCustomer(tools, entry);
    case "console-login":
      return undoLogin(tools, entry);
    case "group":
      return undoGroup(tools, entry);
    case "top-up":
      return undoTopUp(tools, entry);
  }
}

/** Undoes everything in the journal, newest first. Returns what a person still has to do. */
export async function cleanUp(tools: UndoTools): Promise<string[]> {
  const left: string[] = [];
  for (const entry of tools.journal.open) {
    let todo: Undone;
    try {
      todo = await undo(tools, entry);
    } catch (error) {
      todo = `Run "pnpm spike cleanup" again: ${entry.kind} (${error instanceof Error ? error.name : "error"}).`;
    }
    if (todo === null) tools.journal.remove(entry.key);
    else left.push(todo);
  }
  return left;
}
