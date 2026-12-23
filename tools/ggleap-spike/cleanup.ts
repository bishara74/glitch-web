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

/** A change whose answer got lost may still land, so look a second time a bit later. */
export const LOOK_AGAIN = 30_000;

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
    // Another entry has it, so this is not the one we look for.
    if (id && journal.has("customer", id)) id = null;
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

/**
 * For a change that is only a state. It undoes it in any case, which does no harm, and then looks.
 * When the change itself was unclear, it looks once more later: it may have landed after that.
 */
async function undoState(
  { sleep }: UndoTools,
  isClear: boolean,
  todo: string,
  undoIt: () => Promise<{ ok: true } | { ok: false; error: GgleapError }>,
  isUndone: () => Promise<boolean>,
): Promise<Undone> {
  const undoAndLook = async (): Promise<Undone> => {
    const answer = await undoIt();
    if (await isUndone()) return null;
    await sleep(LOOK_AGAIN); // ggLeap may show it a bit later.
    if (await isUndone()) return null;
    return answer.ok ? todo : `${todo} (${explain(answer.error)})`;
  };
  const first = await undoAndLook();
  if (first !== null || isClear) return first;
  await sleep(LOOK_AGAIN);
  return (await isUndone()) ? null : undoAndLook();
}

function undoLogin(tools: UndoTools, { device, user, isClear }: EntryOf<"console-login">) {
  const { calls } = tools;
  const input = { DeviceUuid: device, UserUuid: user, Action: "Logout" as const };
  return undoState(
    tools,
    isClear,
    "In the ggLeap admin, look at the test console. Log the test customer out if it is there.",
    () => calls.write("consoles/user-action", input),
    async () => {
      const now = await calls.read("consoles/get-all", {});
      const found = now.ok ? now.data.Devices.find(({ Uuid }) => Uuid === device) : undefined;
      return found !== undefined && !found.Users.includes(user);
    },
  );
}

async function undoGroup(tools: UndoTools, { user, before, isClear }: EntryOf<"group">) {
  const { calls } = tools;
  // The admin shows names, not ids.
  const groups = await calls.read("user-groups/list_v2", {});
  const old = groups.ok ? groups.data.Groups.find(({ GroupUuid }) => GroupUuid === before) : null;
  const input = { UserUuids: [user], UserGroupUuid: before };
  return undoState(
    tools,
    isClear,
    "In the ggLeap admin, look at the user group of the test customer. " +
      `It must be ${old ? `"${old.Name}"` : "the one from before this test"}.`,
    () => calls.write("user-groups/apply-free-group", input),
    async () => {
      const now = await calls.read("users/user-details", { Uuid: user });
      return now.ok && now.data.User?.GroupUuid === before;
    },
  );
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

export type Left = { key: string; todo: string };

/** Undoes everything in the journal, newest first. Returns what a person still has to do. */
export async function cleanUp(tools: UndoTools): Promise<Left[]> {
  const left: Left[] = [];
  for (const entry of tools.journal.open) {
    let todo: Undone;
    try {
      todo = await undo(tools, entry);
    } catch (error) {
      const name = error instanceof Error ? error.name : "error";
      todo = `Run "pnpm spike cleanup" again: ${entry.kind} (${name}).`;
    }
    if (todo === null) tools.journal.remove(entry.key);
    else left.push({ key: entry.key, todo });
  }
  return left;
}
