import { z } from "zod";
import type { Database } from "@/server/db/types.gen";
import type { GgLeapConsole, GgLeapMachine } from "@/server/ggleap";

/** What a visitor sees of a station. */
export type LiveState = Database["public"]["Enums"]["station_live_state"];

/**
 * What each state of a PC means for a customer who wants to sit there. `offline` closes a station
 * for every day of the map, not just for now, so it is only for a PC that staff or ggLeap took out.
 */
const machineMeaning: Record<GgLeapMachine["State"], LiveState> = {
  /** On, and waiting at the login screen. */
  ReadyForUser: "free",
  /** Ready in a minute, and nobody is on it. */
  StartingUp: "free",
  /** A PC may restart after each customer. Another state here would make the map flicker. */
  Restarting: "free",
  /** Nobody is on it, and staff turn it on again. */
  ShuttingDown: "free",
  /** ggLeap turns off a PC that nobody uses. That is what free means. */
  IdleShuttingDown: "free",
  /** Every PC is off before opening, and people book the evening then. A broken one is `active = false`. */
  Off: "free",
  /** Somebody sits there and types a password. */
  UserLoggingIn: "playing",
  /** A customer or a guest is on it. */
  UserLoggedIn: "playing",
  /** Staff work on the PC. Nobody can log in. */
  AdminMode: "offline",
  /** ggLeap does not know, or has a new word for it. Do not promise what we cannot tell. */
  Unknown: "offline",
};

export function liveStateOf(machine: GgLeapMachine): LiveState {
  const state = machineMeaning[machine.State];
  // The player locked the screen and comes back.
  if (state === "playing" || machine.LockedByPlayer) return "playing";
  // Staff closed the PC. `IsLocked` alone may be a booking that starts soon, and those are not
  // this table's business. GUESS (S11): a booking does not set `LockedByAdmin`.
  return machine.LockedByAdmin ? "offline" : state;
}

/** GUESS (S4, S11): these fields hold ids. Anything else could be a name, so it is left out. */
function personId(text: string | null | undefined): string | null {
  const id = z.guid().safeParse(text);
  return id.success && !/^[0-]+$/.test(id.data) ? id.data : null;
}

/** A row for `save_live_sync`. */
export function machineRow(machine: GgLeapMachine) {
  const raw = {
    GroupUuid: machine.GroupUuid ?? null,
    HasGuest: machine.HasGuest,
    IsLocked: machine.IsLocked,
    LockedByAdmin: machine.LockedByAdmin,
    LockedByPlayer: machine.LockedByPlayer,
    LastUpdate: machine.LastUpdate ?? null,
    LastStateUpdate: machine.LastStateUpdate ?? null,
  };
  return {
    uuid: machine.Uuid.toLowerCase(),
    name: machine.Name,
    state: machine.State,
    user_uuid: personId(machine.UserUuid),
    live: liveStateOf(machine),
    raw,
  };
}

/** A row for `save_live_sync`. */
export function consoleRow(device: GgLeapConsole) {
  const in_use = device.Users.length > 0 || device.Guests.length > 0;
  const live: LiveState = in_use ? "playing" : "free";
  return {
    uuid: device.Uuid.toLowerCase(),
    name: device.Name,
    in_use,
    users: device.Users.map(personId).filter((id) => id !== null),
    guests: device.Guests.length,
    live,
    raw: { Type: device.Type, GroupUuid: device.GroupUuid ?? null },
  };
}

/**
 * Each device once, because the database refuses a list that names one twice. When the copies
 * disagree, one that is not free wins: a customer should not come for a seat that may be taken.
 */
export function oneRowEach<Row extends { uuid: string; live: LiveState }>(rows: Row[]): Row[] {
  const kept = new Map<string, Row>();
  for (const row of rows) {
    const other = kept.get(row.uuid);
    if (!other || (other.live === "free" && row.live !== "free")) kept.set(row.uuid, row);
  }
  return [...kept.values()];
}

export type MachineRow = ReturnType<typeof machineRow>;
export type ConsoleRow = ReturnType<typeof consoleRow>;
