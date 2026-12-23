// @vitest-environment node
import { describe, expect, it } from "vitest";
import { consoleSchema, machineSchema, machineStates } from "@/server/ggleap/schemas";
import { consoleRow, liveStateOf, machineRow, oneRowEach } from "./live-state";

const uuid = "00000000-0000-4000-8001-000000000007";
const person = "00000000-0000-4000-8005-000000000001";
const machine = (more: object) =>
  machineSchema.parse({ Uuid: uuid, Name: "PC 07", State: "ReadyForUser", ...more });
const ps5 = (more: object) =>
  consoleSchema.parse({ Uuid: uuid, Name: "PS5 1", Type: "Ps5", Users: [], Guests: [], ...more });

describe("what a PC's state means for a customer", () => {
  it("is decided for every state ggLeap has", () => {
    const meaning = Object.fromEntries(
      machineStates.map((State) => [State, liveStateOf(machine({ State }))]),
    );
    expect(meaning).toEqual({
      ReadyForUser: "free",
      StartingUp: "free",
      Restarting: "free",
      ShuttingDown: "free",
      IdleShuttingDown: "free",
      Off: "free",
      UserLoggingIn: "playing",
      UserLoggedIn: "playing",
      AdminMode: "offline",
      Unknown: "offline",
    });
  });

  it("is offline for a state we have never heard of", () => {
    expect(liveStateOf(machine({ State: "SomethingNew" }))).toBe("offline");
  });

  it("is offline when staff locked it, unless somebody is on it", () => {
    expect(liveStateOf(machine({ LockedByAdmin: true }))).toBe("offline");
    expect(liveStateOf(machine({ LockedByAdmin: true, State: "UserLoggedIn" }))).toBe("playing");
  });

  it("is playing when a player locked the screen and walked off", () => {
    expect(liveStateOf(machine({ IsLocked: true, LockedByPlayer: true }))).toBe("playing");
  });

  it("does not change because a coming booking locked it", () => {
    expect(liveStateOf(machine({ IsLocked: true }))).toBe("free");
  });
});

describe("what we keep of a device", () => {
  it("is who is signed in to a PC, and only as an id", () => {
    expect(machineRow(machine({ UserUuid: person })).user_uuid).toBe(person);
    // A guest, in the ways .NET may write "nobody", and something that could be a name.
    for (const UserUuid of [null, "", "00000000-0000-0000-0000-000000000000", "Lina K."]) {
      expect(machineRow(machine({ UserUuid })).user_uuid).toBeNull();
    }
  });

  it("holds no field of a PC that we did not choose", () => {
    const row = machineRow(machine({ UserName: "Lina", AdminLockMessage: "Lina owes 20" }));
    expect(JSON.stringify(row)).not.toContain("Lina");
    expect(Object.keys(row.raw).sort()).toEqual([
      "GroupUuid",
      "HasGuest",
      "IsLocked",
      "LastStateUpdate",
      "LastUpdate",
      "LockedByAdmin",
      "LockedByPlayer",
    ]);
  });

  it("counts a console's guests and never keeps their names", () => {
    const row = consoleRow(ps5({ Users: [person], Guests: ["Lina K.", "Sami"] }));
    expect(row).toMatchObject({ in_use: true, users: [person], guests: 2, live: "playing" });
    expect(JSON.stringify(row)).not.toMatch(/Lina|Sami/);
  });

  it("knows that a console is in use although its user is not an id", () => {
    const row = consoleRow(ps5({ Users: ["Lina K."] }));
    expect(row).toMatchObject({ in_use: true, users: [], live: "playing" });
    expect(consoleRow(ps5({}))).toMatchObject({ in_use: false, guests: 0, live: "free" });
  });
});

describe("a device that is listed twice", () => {
  const free = machineRow(machine({ State: "ReadyForUser" }));
  const playing = machineRow(machine({ State: "UserLoggedIn" }));
  const other = machineRow(machine({ Uuid: person }));

  it("is kept once, and as not free when the copies disagree", () => {
    expect(oneRowEach([free, other, free])).toEqual([free, other]);
    expect(oneRowEach([free, playing])).toEqual([playing]);
    expect(oneRowEach([playing, free])).toEqual([playing]);
  });

  it("is the same device in capital letters", () => {
    const Uuid = "abcdef00-0000-4000-8001-000000000007";
    const rows = [machine({ Uuid }), machine({ Uuid: Uuid.toUpperCase() })].map(machineRow);
    expect(oneRowEach(rows)).toHaveLength(1);
  });
});
