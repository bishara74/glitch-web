import type { GgleapError } from "../../src/server/ggleap/errors";
import { explain, type Calls } from "./calls";
import { LATEST_LANDING, type Entry, type EntryOf, type Journal } from "./journal";
import { stepsFor, stillThere } from "./look";
import { undoTopUp } from "./refund";
import type { Sale } from "./sales";
import { findOurBooking } from "./tracked";

export type UndoTools = {
  calls: Calls;
  journal: Journal;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
};
export type Left = {
  entry: Entry;
  /** Why it is too early for a person to say that it is fine. */
  early?: string;
  /** What a person has to do, in this order. */
  steps: string[];
  /** What went wrong. */
  why?: string;
};
/** Null when it is undone. */
export type Undone = Left | null;

/** A change whose answer got lost may still land, so look a second time a bit later. */
export const LOOK_AGAIN = 30_000;

export const TOO_EARLY =
  "ggLeap did not answer. Nothing is there now, but it may still arrive. " +
  "Run `pnpm spike cleanup` in 10 minutes.";

/** ggLeap never confirmed it, and it is not old enough to be sure that it will not land. */
export const mayStillLand = ({ now }: UndoTools, { isClear, at }: Entry): boolean =>
  !isClear && now() - Date.parse(at) < LATEST_LANDING;

export async function forAPerson(
  { calls }: UndoTools,
  entry: Entry,
  { error, sales }: { error?: GgleapError; sales?: Sale[] } = {},
): Promise<Left> {
  const steps = await stepsFor(calls, entry, sales);
  return { entry, steps, ...(error && { why: explain(error) }) };
}

const notThere = (tools: UndoTools, entry: Entry): Undone =>
  mayStillLand(tools, entry) ? { entry, early: TOO_EARLY, steps: [] } : null;

/** After a delete: gone when ggLeap said so, or does not show it any more. */
async function deleted(
  tools: UndoTools,
  entry: Entry,
  answer: { ok: true } | { ok: false; error: GgleapError },
): Promise<Undone> {
  if (answer.ok || (await stillThere(tools.calls, tools.journal, entry)) === null) return null;
  return forAPerson(tools, entry, answer);
}

async function undoBooking(tools: UndoTools, entry: EntryOf<"booking">): Promise<Undone> {
  const { calls, journal, sleep } = tools;
  for (let look = 0; !entry.id && look < 2; look++) {
    if (look > 0) await sleep(LOOK_AGAIN);
    const found = await findOurBooking(calls, entry);
    if (!found.ok) return forAPerson(tools, entry, found);
    if (found.data) journal.setId(entry.key, found.data.BookingUuid);
  }
  if (!entry.id) return notThere(tools, entry);
  const input = { BookingUuid: entry.id, Reason: "Canceled" as const };
  return deleted(tools, entry, await calls.write("bookings/delete", input));
}

async function undoCustomer(tools: UndoTools, entry: EntryOf<"customer">): Promise<Undone> {
  const { calls, journal, sleep } = tools;
  for (let look = 0; !entry.id && look < 2; look++) {
    if (look > 0) await sleep(LOOK_AGAIN);
    const found = await calls.read("users/user-details", { Username: entry.username });
    if (!found.ok && found.error.kind !== "not_found") return forAPerson(tools, entry, found);
    const user = found.ok ? found.data.User : null;
    if (!user || user.Deleted || user.Username !== entry.username) continue;
    const isNew =
      !user.RegisteredAt || Date.parse(user.RegisteredAt) >= Date.parse(entry.at) - 300_000;
    // When another entry has it, this is not the one we look for.
    if (isNew && !journal.has("customer", user.Uuid)) journal.setId(entry.key, user.Uuid);
  }
  if (!entry.id) return notThere(tools, entry);
  return deleted(tools, entry, await calls.write("users/delete", { Uuid: entry.id }));
}

/** For a change that is only a state. Undoing it once too often does no harm. */
async function undoState(
  tools: UndoTools,
  entry: EntryOf<"console-login"> | EntryOf<"group">,
  undoIt: () => Promise<{ ok: true } | { ok: false; error: GgleapError }>,
): Promise<Undone> {
  const { calls, journal, sleep } = tools;
  const look = () => stillThere(calls, journal, entry);
  if (!entry.isClear) {
    let now = await look();
    if (now === null) {
      await sleep(LOOK_AGAIN);
      now = await look();
    }
    if (now === null) return notThere(tools, entry);
    // It has landed, so nothing more is on its way.
    if (now) journal.setClear(entry.key);
  }
  const answer = await undoIt();
  if ((await look()) === null) return notThere(tools, entry);
  await sleep(LOOK_AGAIN); // ggLeap may show it a bit later.
  if ((await look()) === null) return notThere(tools, entry);
  return forAPerson(tools, entry, answer.ok ? {} : answer);
}

function undo(tools: UndoTools, entry: Entry): Promise<Undone> {
  const { calls } = tools;
  switch (entry.kind) {
    case "booking":
      return undoBooking(tools, entry);
    case "customer":
      return undoCustomer(tools, entry);
    case "console-login": {
      const { device: DeviceUuid, user: UserUuid } = entry;
      const input = { DeviceUuid, UserUuid, Action: "Logout" as const };
      return undoState(tools, entry, () => calls.write("consoles/user-action", input));
    }
    case "group": {
      const input = { UserUuids: [entry.user], UserGroupUuid: entry.before };
      return undoState(tools, entry, () => calls.write("user-groups/apply-free-group", input));
    }
    case "top-up":
      return undoTopUp(tools, entry);
  }
}

/** Undoes everything in the journal, newest first. Returns what a person still has to do. */
export async function cleanUp(tools: UndoTools): Promise<Left[]> {
  const left: Left[] = [];
  for (const entry of tools.journal.open) {
    let undone: Undone;
    try {
      undone = await undo(tools, entry);
    } catch (error) {
      const why = `The clean-up itself failed: ${error instanceof Error ? error.name : "error"}`;
      undone = { ...(await forAPerson(tools, entry)), why };
    }
    if (undone) left.push(undone);
    else tools.journal.remove(entry.key);
  }
  return left;
}
