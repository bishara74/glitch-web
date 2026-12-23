// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { GgLeapNewBooking } from "../../src/server/ggleap/schemas";
import { fakeIds } from "./seed";
import { errorOf, startFake } from "./test-client";

const pc = fakeIds.machine;
const ps = fakeIds.console;

function newBooking(changes: Partial<GgLeapNewBooking> = {}): GgLeapNewBooking {
  return {
    Name: "GLITCH AB12",
    Start: "2026-12-23T18:00:00Z",
    Duration: 120,
    Machines: [pc(1)],
    UserUuid: fakeIds.testUser,
    ...changes,
  };
}

const local = (StartLocal: string) => ({ Start: undefined, StartLocal });

type Fake = Awaited<ReturnType<typeof startFake>>;
const create = (fake: Fake, changes?: Partial<GgLeapNewBooking>) =>
  fake.send("bookings/create", { Booking: newBooking(changes) });
const list = async (fake: Fake, Date = "2026-12-23") =>
  (await fake.call("bookings/get-bookings", { Date })).Bookings;

describe("bookings/create", () => {
  it("books, and get-bookings shows it in UTC and in Bethlehem time", async () => {
    const fake = await startFake();
    const { BookingUuid } = await fake.call("bookings/create", { Booking: newBooking() });
    expect(await list(fake)).toEqual([
      expect.objectContaining({
        BookingUuid,
        Name: "GLITCH AB12",
        Start: "2026-12-23T18:00:00Z",
        StartLocal: "2026-12-23T20:00:00",
        EndLocal: "2026-12-23T22:00:00",
        Duration: 120,
        Machines: [pc(1)],
        Consoles: [],
        UserUuid: fakeIds.testUser,
        Deleted: false,
      }),
    ]);
  });

  it("reads StartLocal as Bethlehem time, in winter and in summer", async () => {
    const fake = await startFake();
    const at = async (StartLocal: string) => {
      await create(fake, { Start: undefined, StartLocal });
      return (await list(fake, StartLocal.slice(0, 10)))[0]?.Start;
    };
    expect(await at("2026-12-24T20:00:00")).toBe("2026-12-24T18:00:00Z");
    expect(await at("2027-07-01T20:00:00")).toBe("2027-07-01T17:00:00Z");
  });

  it("refuses a StartLocal in the hour that summer time skips", async () => {
    const fake = await startFake();
    const skipped = await create(fake, local("2027-03-27T02:30:00"));
    expect(skipped.status).toBe(400);
    expect((await errorOf(skipped)).ValidationFailures?.[0]?.PropertyName).toBe("StartLocal");
    expect((await create(fake, local("2027-03-27T01:30:00.5"))).ok).toBe(true);
    expect((await create(fake, { ...local("2027-03-27T03:00"), Machines: [pc(2)] })).ok).toBe(true);
  });

  it.each([
    ["the same time", "2026-12-23T18:00:00Z", 120],
    ["across the start", "2026-12-23T17:00:00Z", 61],
    ["across the end", "2026-12-23T19:59:00Z", 60],
    ["inside", "2026-12-23T18:30:00Z", 15],
    ["around", "2026-12-23T17:00:00Z", 300],
  ])("refuses a PC that is booked: %s", async (_case, Start, Duration) => {
    const fake = await startFake();
    await create(fake);
    const refused = await create(fake, { Start, Duration, Machines: [pc(2), pc(1)] });
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).Message).toContain("PC 01");
    expect(await list(fake)).toHaveLength(1);
  });

  it("accepts bookings back to back, and the same time on another PC", async () => {
    const fake = await startFake();
    await create(fake);
    expect((await create(fake, { Start: "2026-12-23T16:00:00Z" })).status).toBe(200);
    expect((await create(fake, { Start: "2026-12-23T20:00:00Z" })).status).toBe(200);
    expect((await create(fake, { Machines: [pc(2)] })).status).toBe(200);
  });

  // GUESS (S4): the spec has no check for consoles, so the fake lets them overlap.
  it("accepts overlapping bookings on one console", async () => {
    const fake = await startFake();
    const consoleOnly = { Machines: [], ConsoleUuids: [ps(5)] };
    expect((await create(fake, consoleOnly)).status).toBe(200);
    expect((await create(fake, consoleOnly)).status).toBe(200);
    expect((await list(fake)).map((booking) => booking.Consoles)).toEqual([[ps(5)], [ps(5)]]);
  });

  it.each<[string, Partial<GgLeapNewBooking>]>([
    ["no device", { Machines: [] }],
    ["an unknown PC", { Machines: ["nope"] }],
    ["an unknown console", { ConsoleUuids: ["nope"] }],
    ["a console sent as a PC", { Machines: [ps(1)] }],
    ["the same PC twice", { Machines: [pc(1), pc(1)] }],
    ["an unknown customer", { UserUuid: "nope" }],
    ["no start", { Start: undefined }],
    ["two starts", { StartLocal: "2026-12-23T20:00:00" }],
    ["a month that does not exist", local("2026-13-45T99:99")],
    ["an hour that does not exist", local("2026-12-23T25:00:00")],
    ["a day that does not exist", local("2026-02-30T10:00")],
    ["24:00", local("2026-12-23T24:00")],
    ["a local start with a Z", local("2026-12-23T20:00:00Z")],
    ["a start in the past", { Start: "2026-12-23T09:59:00Z" }],
    ["a start more than a year ahead", { Start: "2028-01-01T10:00:00Z" }],
    ["a start without a zone", { Start: "2026-12-23T18:00:00" }],
    ["a length over 3 days", { Duration: 4321 }],
    ["an empty name", { Name: "" }],
  ])("refuses %s with 400", async (_case, changes) => {
    const fake = await startFake();
    expect((await create(fake, changes)).status).toBe(400);
    expect(await list(fake)).toEqual([]);
  });

  it("keeps Metadata out of the answers, as in the spec, until a control call shows it", async () => {
    const fake = await startFake();
    await create(fake, { Metadata: { glitch_id: "AB12" } });
    expect((await list(fake))[0]?.Metadata).toBeUndefined();
    await fake.control("metadata", { returned: true });
    expect((await list(fake))[0]?.Metadata).toEqual({ glitch_id: "AB12" });
  });
});

describe("bookings/get-bookings", () => {
  it("covers one local day, or two, and never more", async () => {
    const fake = await startFake();
    // 00:30 on the 24th in Bethlehem, still the 23rd in UTC.
    await create(fake, { Start: "2026-12-23T22:30:00Z" });
    expect(await list(fake, "2026-12-23")).toHaveLength(0);
    expect(await list(fake, "2026-12-24")).toHaveLength(1);
    const two = await fake.call("bookings/get-bookings", { Date: "2026-12-23", Days: 2 });
    expect(two.Bookings).toHaveLength(1);
    expect((await fake.send("bookings/get-bookings", { Date: "2026-12-23", Days: 3 })).status).toBe(
      400,
    );
  });

  it("includes a booking running over from the day before, unless told not to", async () => {
    const fake = await startFake();
    await create(fake, { Start: "2026-12-23T21:00:00Z", Duration: 180 });
    expect(await list(fake, "2026-12-24")).toHaveLength(1);
    const started = await fake.call("bookings/get-bookings", {
      Date: "2026-12-24",
      OnlyStartedSinceDate: true,
    });
    expect(started.Bookings).toEqual([]);
  });

  it("names the devices when asked", async () => {
    const fake = await startFake();
    await create(fake, { ConsoleUuids: [ps(6)] });
    const { Bookings } = await fake.call("bookings/get-bookings", {
      Date: "2026-12-23",
      ExpandMachines: true,
      ExpandConsoles: true,
    });
    expect(Bookings[0]?.ExpandedMachines?.[0]).toMatchObject({ Uuid: pc(1), Name: "PC 01" });
    expect(Bookings[0]?.ExpandedConsoles?.[0]).toMatchObject({ DeviceUuid: ps(6), Name: "PS5 6" });
  });
});

describe("bookings/update", () => {
  it("moves a booking to a chosen PC and time, and does not block itself", async () => {
    const fake = await startFake();
    const { BookingUuid } = await fake.call("bookings/create", { Booking: newBooking() });
    await fake.call("bookings/update", {
      BookingUuid,
      Start: "2026-12-23T19:00:00Z",
      Machines: [pc(1), pc(7)],
    });
    expect((await list(fake))[0]).toMatchObject({
      Start: "2026-12-23T19:00:00Z",
      Duration: 120,
      Machines: [pc(1), pc(7)],
      Name: "GLITCH AB12",
    });
  });

  it("extends a running booking but moves none into the past", async () => {
    const fake = await startFake({ now: "2026-12-23T18:00:00Z" });
    const { BookingUuid } = await fake.call("bookings/create", { Booking: newBooking() });
    await fake.control("clock", { advanceSeconds: 600 });
    await fake.signIn();
    await fake.call("bookings/update", { BookingUuid, Duration: 180 });
    const past = { BookingUuid, Start: "2026-12-23T17:00:00Z" };
    expect((await fake.send("bookings/update", past)).status).toBe(400);
  });

  it("changes nothing when the new place is taken", async () => {
    const fake = await startFake();
    await create(fake, { Machines: [pc(2)] });
    const { BookingUuid } = await fake.call("bookings/create", { Booking: newBooking() });
    const refused = await fake.send("bookings/update", { BookingUuid, Machines: [pc(2)] });
    expect(refused.status).toBe(409);
    const mine = (await list(fake)).find((booking) => booking.BookingUuid === BookingUuid);
    expect(mine?.Machines).toEqual([pc(1)]);
  });
});

describe("bookings/delete and finish", () => {
  it("frees the PC, keeps the deleted booking listed, and answers 404 the second time", async () => {
    const fake = await startFake();
    const { BookingUuid } = await fake.call("bookings/create", { Booking: newBooking() });
    await fake.call("bookings/delete", { BookingUuid, Reason: "NoShow" });
    expect((await list(fake))[0]).toMatchObject({ Deleted: true, DeleteReason: "NoShow" });
    expect((await create(fake)).status).toBe(200);
    expect((await fake.send("bookings/delete", { BookingUuid })).status).toBe(404);
    expect((await fake.send("bookings/update", { BookingUuid, Duration: 60 })).status).toBe(404);
  });

  it("ends a running booking at the next quarter hour and frees the PC at once", async () => {
    const fake = await startFake({ now: "2026-12-23T18:00:00Z" });
    const { BookingUuid } = await fake.call("bookings/create", { Booking: newBooking() });
    await fake.control("clock", { advanceSeconds: 20 * 60 });
    await fake.signIn();
    await fake.call("bookings/finish", { BookingUuid });
    const [booking] = await list(fake);
    expect(booking).toMatchObject({ Duration: 30, Deleted: false });
    expect(booking?.FinishedAt).toBeTruthy();
    expect((await create(fake, { Start: "2026-12-23T18:20:00Z" })).status).toBe(200);
  });

  it("refuses to finish a booking that has not started", async () => {
    const fake = await startFake();
    const { BookingUuid } = await fake.call("bookings/create", { Booking: newBooking() });
    expect((await fake.send("bookings/finish", { BookingUuid })).status).toBe(400);
  });
});

describe("bookings/get-available-machines", () => {
  const window = { Start: "2026-12-23T18:00:00Z", Duration: 60 };

  it("leaves out booked PCs and, unless told not to, PCs in use now", async () => {
    const fake = await startFake();
    await create(fake);
    await fake.control("machine", { name: "PC 02", state: "UserLoggedIn", hasGuest: true });
    const free = await fake.call("bookings/get-available-machines", window);
    expect(free.Machines).toHaveLength(32);
    const withBusy = await fake.call("bookings/get-available-machines", {
      ...window,
      ExcludeOccupiedMachines: false,
    });
    expect(withBusy.Machines).toHaveLength(33);
  });

  it("does not let a booking block itself", async () => {
    const fake = await startFake();
    const { BookingUuid } = await fake.call("bookings/create", { Booking: newBooking() });
    const free = await fake.call("bookings/get-available-machines", { ...window, BookingUuid });
    expect(free.Machines).toHaveLength(34);
  });

  it("filters by the PCs asked for, and by group and number", async () => {
    const fake = await startFake();
    await create(fake);
    const names = async (more: object) =>
      (await fake.call("bookings/get-available-machines", { ...window, ...more })).Machines.map(
        (machine) => machine.Name,
      );
    expect(await names({ SelectedMachines: [pc(1), pc(2)] })).toEqual(["PC 02"]);
    expect(
      await names({
        PcGroupUuid: fakeIds.pcGroup("VIP"),
        Quantity: 3,
        SelectedMachines: [pc(20)],
      }),
    ).toEqual(["PC 20", "PC 15", "PC 16"]);
  });

  it("wants quarter hours, and a group when a number is given", async () => {
    const { send } = await startFake();
    const name = "bookings/get-available-machines";
    expect((await send(name, { ...window, Start: "2026-12-23T18:10:00Z" })).status).toBe(400);
    expect((await send(name, { ...window, Duration: 50 })).status).toBe(400);
    expect((await send(name, { ...window, Quantity: 2 })).status).toBe(400);
  });
});

describe("bookings/reassign-booked-machine", () => {
  it("moves the booking to a free PC that ggLeap picks in the same group", async () => {
    const fake = await startFake();
    const { BookingUuid } = await fake.call("bookings/create", {
      Booking: newBooking({ Machines: [pc(1), pc(2)] }),
    });
    const moved = await fake.call("bookings/reassign-booked-machine", {
      MachineUuid: pc(1),
      BookingUuids: [BookingUuid],
      ExcludeMachineUuids: [pc(3)],
    });
    expect(moved.Bookings[0]?.Machines).toEqual([pc(4), pc(2)]);
    expect(moved.NotReassignedBookings).toEqual({});
  });

  it("reports a booking it cannot move and leaves it alone", async () => {
    const fake = await startFake();
    const { BookingUuid } = await fake.call("bookings/create", { Booking: newBooking() });
    const others = Array.from({ length: 13 }, (_, i) => pc(i + 2));
    const moved = await fake.call("bookings/reassign-booked-machine", {
      MachineUuid: pc(1),
      BookingUuids: [BookingUuid],
      ExcludeMachineUuids: others,
    });
    expect(moved.Bookings[0]?.Machines).toEqual([pc(1)]);
    expect(Object.keys(moved.NotReassignedBookings)).toEqual([BookingUuid]);
  });
});
