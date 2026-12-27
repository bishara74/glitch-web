// @vitest-environment node
// What ggLeap says about a request, and what of a request reaches ggLeap. The rest is in
// src/server/booking/requests.db.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setUpTestDatabase } from "@/server/db/testing/database";
import { fakeIds } from "../../../tools/fake-ggleap/seed";
import {
  createSyncWorld,
  linkEverything,
  MINUTE,
  pc,
  SECOND,
  testBookingsStore,
} from "./testing/sync-world";

const db = setUpTestDatabase();
let logged: ReturnType<typeof vi.spyOn>;
let staff: string;
beforeEach(async () => {
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
  await linkEverything(db);
  staff = (await db.createPerson("staff")).id;
});
afterEach(() => logged.mockRestore());

type World = ReturnType<typeof createSyncWorld>;
const phone = "+970591111111";
/** The seats and times of a request for pc-01, as staff enter it. */
const same = { Machines: [pc(1)] };
/** With its code at the start of the name, that is the request. */
const coded = (code: string) => ({ ...same, Name: `${code} Lina` });
const uuids = async (world: World) => (await world.inGgleap()).map(({ uuid }) => uuid);
/** ggLeap does not answer. */
const silent = () => ({
  getBookings: async () => ({
    ok: false as const,
    error: { kind: "timeout" as const, message: "no answer" },
  }),
  readBookings: async () => ({
    ok: false as const,
    error: { kind: "timeout" as const, message: "no answer" },
  }),
});

const customers = [
  ["with an account", async () => ({ profile: (await db.createPerson()).id, phone })],
  ["of a guest", async () => ({ profile: null, phone })],
] as const;

describe.each(customers)("a request %s", (_who, customer) => {
  it("does not reach ggLeap before staff say yes, and then once", async () => {
    const world = createSyncWorld(db);
    const { id } = await world.request(await customer());
    for (let n = 0; n < 6; n++) await world.nextTick();
    expect(await world.inGgleap()).toEqual([]);
    expect(await world.outbox.sendNow(id)).toEqual({ status: "requested" });
    expect(await world.inGgleap()).toEqual([]);

    expect(await world.decide(staff, id, "confirm")).toBe("approved");
    expect(await world.outbox.sendNow(id)).toEqual({ status: "confirmed" });
    for (let n = 0; n < 3; n++) await world.nextTick();
    expect(await world.inGgleap()).toHaveLength(1);
    expect(await world.row(id)).toMatchObject({ status: "confirmed", confirmed_in_ggleap: false });
  });

  it("is confirmed when staff enter it in ggLeap with its code, and nothing is sent", async () => {
    const world = createSyncWorld(db);
    const { id, code } = await world.request(await customer());
    const uuid = await world.staffBook(coded(code));
    await world.nextTick();
    expect(await world.row(id)).toMatchObject({
      status: "confirmed",
      ggleap_booking_uuid: uuid,
      confirmed_in_ggleap: true,
      decided_by: null,
      source: "web",
    });
    expect(await world.audit(id)).toEqual(["booking_confirmed_in_ggleap nobody"]);
    for (let n = 0; n < 4; n++) await world.nextTick();
    expect(await world.orders()).toEqual([]);
    expect(await uuids(world)).toEqual([uuid]);
    expect(await world.occupied()).toEqual(["pc-01 booking"]);
    expect(await world.decide(staff, id, "confirm")).toBe("confirmed");
    expect(await world.decide(staff, id, "refuse")).toBe("in_ggleap");
  });

  it("is confirmed when staff say that ggLeap's booking is the same, and nothing is sent", async () => {
    const world = createSyncWorld(db);
    const { id } = await world.request(await customer());
    const uuid = await world.staffBook(same);
    await world.nextTick();
    expect(await world.waiting()).toMatchObject([{ id, lookalike: uuid, clash: false }]);
    expect(await world.decide(staff, id, "same", undefined, uuid)).toBe("confirmed");
    expect(await world.row(id)).toMatchObject({
      status: "confirmed",
      ggleap_booking_uuid: uuid,
      confirmed_in_ggleap: true,
      decided_by: staff,
    });
    expect(await world.audit(id)).toEqual(["booking_confirmed_in_ggleap staff"]);
    for (let n = 0; n < 4; n++) await world.nextTick();
    expect(await world.orders()).toEqual([]);
    expect(await uuids(world)).toEqual([uuid]);
    expect((await db.admin("select id from public.bookings")).rows).toEqual([{ id }]);
    expect(await world.occupied()).toEqual(["pc-01 booking"]);
  });

  it("waits with a clash after a No, and the question does not come back", async () => {
    const world = createSyncWorld(db);
    const { id } = await world.request(await customer());
    const uuid = await world.staffBook(same);
    await world.nextTick();
    expect(await world.decide(staff, id, "different", undefined, uuid)).toBe("noted");
    expect(await world.audit(id)).toEqual(["ggleap_booking_is_different staff"]);
    for (let n = 0; n < 4; n++) await world.nextTick();
    expect(await world.waiting()).toMatchObject([{ id, lookalike: null, clash: true }]);
    expect(await world.decide(staff, id, "same", undefined, uuid)).toBe("changed");
    expect(await world.decide(staff, id, "confirm")).toBe("clash");
    expect(await world.decide(staff, id, "refuse")).toBe("refused");
    expect(await world.imported(uuid)).toMatchObject({ status: "confirmed", source: "ggleap" });
    expect(await world.occupied()).toEqual(["pc-01 booking"]);
  });

  it.each(["refused", "expired", "withdrawn"])("%s, it leaves nothing in ggLeap", async (how) => {
    const world = createSyncWorld(db);
    const { id } = await world.request(await customer());
    if (how === "refused") await world.decide(staff, id, "refuse");
    if (how === "withdrawn") await world.cancel(id);
    if (how === "expired") world.clock.time += 30 * MINUTE;
    for (let n = 0; n < 4; n++) await world.nextTick();
    expect(await world.row(id)).toMatchObject({
      status: how === "withdrawn" ? "cancelled" : how,
    });
    expect(await world.orders()).toEqual([]);
    expect(await world.inGgleap({ all: true })).toEqual([]);
    expect(await world.occupied()).toEqual([]);
  });
});

describe("the same booking", () => {
  it("is one with our code, wherever staff put it", async () => {
    const world = createSyncWorld(db);
    const { id, code } = await world.request();
    await world.staffBook({ Machines: [pc(4)], Name: `${code} Lina` });
    await world.nextTick();
    expect(await world.row(id)).toMatchObject({ status: "confirmed", station_ids: ["pc-04"] });
    expect(await world.occupied()).toEqual(["pc-04 booking"]);
  });

  it.each([
    ["another end", { ...same, Duration: 90 }],
    ["another start", { ...same, Start: "2026-12-23T18:30:00Z", Duration: 90 }],
    ["one seat more", { Machines: [pc(1), pc(2)] }],
  ])("is not one with %s: that is a clash", async (_what, change) => {
    const world = createSyncWorld(db);
    const { id } = await world.request();
    await world.staffBook(change);
    await world.nextTick();
    expect(await world.row(id)).toMatchObject({ status: "requested" });
    expect(await world.decide(staff, id, "confirm")).toBe("clash");
    expect(await world.row(id)).toMatchObject({ status: "requested" });
    expect(await world.audit(id)).toEqual([]);
  });
});

describe("a lookalike", () => {
  it("must be answered first: confirm and refuse change nothing", async () => {
    const world = createSyncWorld(db);
    const { id } = await world.request();
    await world.staffBook(same);
    // Only the look that our page takes finds it.
    await world.look(id);
    for (const decision of ["confirm", "refuse"]) {
      expect(await world.decide(staff, id, decision)).toBe("needs_answer");
    }
    expect(await world.row(id)).toMatchObject({ status: "requested" });
    expect(await world.audit(id)).toEqual([]);
  });

  it("is no question when it carries another code of ours", async () => {
    const world = createSyncWorld(db);
    const other = await world.request({ stations: ["pc-05"] });
    const { id } = await world.request();
    await world.staffBook({ ...same, Name: `${other.code} Sami` });
    await world.look(id);
    // It said yes to the other request, wherever it was entered.
    expect(await world.row(other.id)).toMatchObject({ status: "confirmed" });
    expect(await world.decide(staff, id, "confirm")).toBe("clash");
  });

  it("an answer about any other booking is out of date", async () => {
    const world = createSyncWorld(db);
    const { id } = await world.request();
    const uuid = await world.staffBook(same);
    const elsewhere = await world.staffBook({ Machines: [pc(9)] });
    await world.nextTick();
    for (const decision of ["same", "different"]) {
      for (const wrong of [elsewhere, "00000000-0000-4000-8000-000000000001"]) {
        expect(await world.decide(staff, id, decision, undefined, wrong)).toBe("changed");
      }
    }
    // Staff move it in ggLeap while the question is on somebody's screen.
    await world.staffChange(uuid, { minutes: 90 });
    await world.look(id);
    expect(await world.decide(staff, id, "same", undefined, uuid)).toBe("changed");
    expect(await world.waiting()).toMatchObject([{ lookalike: null, clash: true }]);
    expect(await world.audit(id)).toEqual([]);
  });

  it("becomes the request by itself when staff add the code later, also after a No", async () => {
    const world = createSyncWorld(db);
    const { id, code } = await world.request();
    const uuid = await world.staffBook(same);
    await world.nextTick();
    await world.decide(staff, id, "different", undefined, uuid);
    await world.staffChange(uuid, { deleted: true });
    const second = await world.staffBook(coded(code));
    await world.nextTick(MINUTE);
    expect(await world.row(id)).toMatchObject({ status: "confirmed", ggleap_booking_uuid: second });
  });

  it("unanswered, it takes the seats when the time runs out", async () => {
    const world = createSyncWorld(db);
    const { id } = await world.request();
    const uuid = await world.staffBook(same);
    await world.nextTick();
    await world.nextTick(30 * MINUTE);
    expect(await world.row(id)).toMatchObject({ status: "expired" });
    const taker = await world.imported(uuid);
    expect(taker).toMatchObject({ source: "ggleap", status: "confirmed" });
    const { rows } = await db.admin("select booking_id from public.station_occupancy");
    expect(rows).toEqual([{ booking_id: taker?.id }]);
    expect(await world.decide(staff, id, "same", undefined, uuid)).toBe("expired");
  });

  it.each(["same", "different"])("%s without its id is invalid", async (decision) => {
    const world = createSyncWorld(db);
    const { id } = await world.request();
    expect(await world.decide(staff, id, decision)).toBe("invalid");
  });

  it("only staff answer", async () => {
    const world = createSyncWorld(db);
    const lina = await db.createPerson();
    const { id } = await world.request({ profile: lina.id });
    const uuid = await world.staffBook(same);
    await world.nextTick();
    for (const decision of ["same", "different"]) {
      expect(await world.decide(lina.id, id, decision, undefined, uuid)).toBe("forbidden");
      expect(await world.decide(null, id, decision, undefined, uuid)).toBe("forbidden");
    }
    expect(await world.row(id)).toMatchObject({ status: "requested" });
  });
});

it("a cancelled booking of ours that ggLeap still has says yes to nobody's request", async () => {
  const world = createSyncWorld(db);
  const old = await world.book();
  await world.outbox.sendNow(old.id);
  await world.cancel(old.id);
  // The deletion has not gone out yet.
  const { id } = await world.request();
  await world.look(id);
  await world.tick(world.sync);
  expect(await world.row(id)).toMatchObject({ status: "requested" });
  // It is on its way out, so it is no clash either.
  expect(await world.decide(staff, id, "confirm")).toBe("approved");
  for (let n = 0; n < 8; n++) await world.nextTick();
  expect(await world.row(id)).toMatchObject({ status: "confirmed", confirmed_in_ggleap: false });
  expect(await world.inGgleap()).toHaveLength(1);
});

describe("a clash", () => {
  it.each(["refused", "expired", "withdrawn"])(
    "gives the booking of ggLeap its seat when the request is %s",
    async (how) => {
      const world = createSyncWorld(db);
      const { id } = await world.request();
      const uuid = await world.staffBook({ ...same, Duration: 60 });
      await world.nextTick();
      expect(await world.occupied()).toEqual(["pc-01 booking"]);
      if (how === "refused") {
        expect(await world.decide(staff, id, "refuse", "seats_not_available")).toBe("refused");
      }
      if (how === "withdrawn") await world.cancel(id);
      if (how === "expired") await world.nextTick(30 * MINUTE);
      const taker = await world.imported(uuid);
      expect(taker).toMatchObject({ status: "confirmed", source: "ggleap" });
      const { rows } = await db.admin("select booking_id from public.station_occupancy");
      expect(rows).toEqual([{ booking_id: taker?.id }]);
      expect(await uuids(world)).toEqual([uuid]);
    },
  );

  it("is over when staff take the other booking away in ggLeap", async () => {
    const world = createSyncWorld(db);
    const { id } = await world.request();
    const uuid = await world.staffBook({ ...same, Duration: 60 });
    await world.nextTick();
    await world.staffChange(uuid, { deleted: true });
    await world.nextTick(MINUTE);
    expect(await world.decide(staff, id, "confirm")).toBe("approved");
  });

  it("becomes a question when staff correct its times in ggLeap", async () => {
    const world = createSyncWorld(db);
    const { id } = await world.request();
    const uuid = await world.staffBook({ ...same, Duration: 60 });
    await world.nextTick();
    await world.staffChange(uuid, { minutes: 120 });
    await world.nextTick(MINUTE);
    expect(await world.waiting()).toMatchObject([{ id, lookalike: uuid, clash: false }]);
  });
});

describe("the look before staff decide", () => {
  it("finds what was entered a moment ago: refusing keeps it, confirming sends no second", async () => {
    const world = createSyncWorld(db);
    const [kept, sent] = [await world.request(), await world.request({ stations: ["pc-02"] })];
    await world.staffBook(coded(kept.code));
    await world.staffBook({ Machines: [pc(2)], Name: `${sent.code} Lina` });
    await world.look(kept.id);
    expect(await world.decide(staff, kept.id, "refuse")).toBe("in_ggleap");
    expect(await world.row(kept.id)).toMatchObject({ status: "confirmed" });
    await world.look(sent.id);
    expect(await world.decide(staff, sent.id, "confirm")).toBe("confirmed");
    for (let n = 0; n < 3; n++) await world.nextTick();
    expect(await world.inGgleap()).toHaveLength(2);
  });

  it("finds a booking in the way that began hours before", async () => {
    const world = createSyncWorld(db);
    const { id } = await world.request();
    await world.staffBook({ ...same, Start: "2026-12-23T12:00:00Z", Duration: 420 });
    await world.look(id);
    expect(await world.decide(staff, id, "confirm")).toBe("clash");
  });

  it("when ggLeap can't be read, staff refuse anyway", async () => {
    const world = createSyncWorld(db, silent);
    const { id } = await world.request();
    await world.look(id);
    expect(await world.decide(staff, id, "refuse")).toBe("refused");
    expect(await world.occupied()).toEqual([]);
  });

  it("asks nothing when the sync is off or the request is decided", async () => {
    const world = createSyncWorld(db);
    const { id } = await world.request();
    await world.decide(staff, id, "refuse");
    const before = world.sent.length;
    await world.look(id);
    const other = await world.request();
    await db.admin("update public.settings set sync_enabled = false");
    await world.look(other.id);
    expect(world.sent).toHaveLength(before);
  });
});

describe("running out", () => {
  it("looks in ggLeap once more: found, so it is confirmed", async () => {
    const world = createSyncWorld(db);
    const { id, code } = await world.request();
    world.clock.time += 30 * MINUTE;
    await world.staffBook(coded(code));
    expect(await world.expire()).toBe(0);
    await world.tick();
    expect(await world.row(id)).toMatchObject({ status: "confirmed", confirmed_in_ggleap: true });
    expect(await world.expire()).toBe(0);
  });

  it("while ggLeap can't be read, it waits 10 minutes more and then ends", async () => {
    const world = createSyncWorld(db, silent);
    const { id } = await world.request();
    await world.nextTick(30 * MINUTE);
    expect([await world.expire(), (await world.row(id)).status]).toEqual([0, "requested"]);
    await world.nextTick(10 * MINUTE - SECOND);
    expect(await world.expire()).toBe(0);
    world.clock.time += SECOND;
    expect([await world.expire(), (await world.row(id)).status]).toEqual([1, "expired"]);
    expect(await world.occupied()).toEqual([]);
  });

  it("one for a later day is looked up out of turn, inside the 10 minutes", async () => {
    const world = createSyncWorld(db);
    await world.nextTick();
    const { id } = await world.request({
      startsAt: new Date("2026-12-28T18:00:00Z"),
      endsAt: new Date("2026-12-28T20:00:00Z"),
    });
    await world.nextTick(30 * MINUTE);
    for (let n = 0; n < 8 && (await world.row(id)).status === "requested"; n++) {
      await world.nextTick();
    }
    expect(await world.row(id)).toMatchObject({ status: "expired" });
    expect(await world.expire()).toBe(0);
  });

  it("at night, between two rounds, it is looked up too", async () => {
    const world = createSyncWorld(db);
    // 04:00 in Bethlehem. The center is closed.
    world.clock.time = Date.parse("2026-12-24T02:00:00Z");
    const { id } = await world.request({
      startsAt: new Date("2026-12-24T18:00:00Z"),
      endsAt: new Date("2026-12-24T20:00:00Z"),
    });
    world.clock.time += 29 * MINUTE;
    await world.tick();
    await world.nextTick(MINUTE);
    expect(await world.row(id)).toMatchObject({ status: "expired" });
  });
});

it("a look one second before the time is up does not end it, the next one does", async () => {
  const world = createSyncWorld(db);
  const { id } = await world.request();
  world.clock.time += 30 * MINUTE - SECOND;
  await world.tick();
  world.clock.time += SECOND;
  expect(await world.row(id)).toMatchObject({ status: "requested" });
  await world.nextTick(MINUTE);
  expect(await world.row(id)).toMatchObject({ status: "expired" });
});

it("staff's own booking with the code of an ended request is theirs, and stays", async () => {
  const world = createSyncWorld(db);
  const { id, code } = await world.request();
  await world.decide(staff, id, "refuse");
  const uuid = await world.staffBook({ ...same, Name: `${code} Lina` });
  for (let n = 0; n < 4; n++) await world.nextTick();
  expect(await uuids(world)).toEqual([uuid]);
  expect(await world.imported(uuid)).toMatchObject({ source: "ggleap", status: "confirmed" });
  expect(await world.row(id)).toMatchObject({ status: "refused" });
});

describe("staff's own copy with the code, deleted before they say yes here", () => {
  const seats = [
    ["a PC", { stations: ["pc-01"] }, { Machines: [pc(1)] }],
    ["a console", { stations: ["ps-1"], controllers: 1 }, { ConsoleUuids: [fakeIds.console(1)] }],
  ] as const;

  /** The answer to the look on the page was lost, or it was not. */
  describe.each([true, false])("seen before: %s", (seen) => {
    it.each(seats)("%s, sent at once", async (_what, ask, there) => {
      const world = createSyncWorld(db);
      const { id, code } = await world.request({ ...ask, stations: [...ask.stations] });
      const old = await world.staffBook({ ...there, Name: `${code} Lina` });
      await world.staffChange(old, { deleted: true });
      if (seen) await world.look(id);
      expect(await world.decide(staff, id, "confirm")).toBe("approved");
      expect(await world.outbox.sendNow(id)).toEqual({ status: "confirmed" });
      for (let n = 0; n < 4; n++) await world.nextTick();
      expect(await world.row(id)).toMatchObject({ status: "confirmed" });
      const live = await uuids(world);
      expect(live).toEqual([(await world.row(id)).ggleap_booking_uuid]);
      expect(live).not.toContain(old);
    });

    it.each(seats)("%s, when the sync comes before the sender", async (_what, ask, there) => {
      const world = createSyncWorld(db);
      const { id, code } = await world.request({ ...ask, stations: [...ask.stations] });
      const old = await world.staffBook({ ...there, Name: `${code} Lina` });
      await world.staffChange(old, { deleted: true });
      if (seen) await world.look(id);
      await world.decide(staff, id, "confirm");
      await world.tick(world.sync);
      expect(await world.row(id)).toMatchObject({ status: "pending_sync" });
      for (let n = 0; n < 4; n++) await world.nextTick();
      expect(await world.row(id)).toMatchObject({ status: "confirmed" });
      expect(await uuids(world)).toHaveLength(1);
    });
  });

  it.each(seats)("%s, when the first try fails", async (_what, ask, there) => {
    const world = createSyncWorld(db);
    const { id, code } = await world.request({ ...ask, stations: [...ask.stations] });
    const old = await world.staffBook({ ...there, Name: `${code} Lina` });
    await world.staffChange(old, { deleted: true });
    await world.look(id);
    await world.decide(staff, id, "confirm");
    await world.control("fail", { status: 503, endpoint: "bookings/create" });
    expect(await world.outbox.sendNow(id)).toEqual({ status: "pending_sync" });
    for (let n = 0; n < 4; n++) await world.nextTick();
    expect(await world.row(id)).toMatchObject({ status: "confirmed" });
    expect(await uuids(world)).toHaveLength(1);
  });

  it("a console whose first try could only not look", async () => {
    let silent = true;
    const world = createSyncWorld(db, (api) => ({
      readBookings: async (...input) =>
        silent
          ? { ok: false, error: { kind: "timeout", message: "no answer" } }
          : api.readBookings(...input),
    }));
    const { id, code } = await world.request({ stations: ["ps-1"], controllers: 1 });
    const old = await world.staffBook({
      ConsoleUuids: [fakeIds.console(1)],
      Name: `${code} Lina`,
    });
    await world.staffChange(old, { deleted: true });
    await world.decide(staff, id, "confirm");
    expect(await world.outbox.sendNow(id)).toEqual({ status: "pending_sync" });
    silent = false;
    for (let n = 0; n < 4; n++) await world.nextTick();
    expect(await world.row(id)).toMatchObject({ status: "confirmed" });
    expect(await uuids(world)).toHaveLength(1);
  });

  it("but our own, whose answer was lost and which staff deleted, stays cancelled", async () => {
    const world = createSyncWorld(db);
    const { id } = await world.request();
    await world.decide(staff, id, "confirm");
    await world.control("drop-response", { endpoint: "bookings/create" });
    expect(await world.outbox.sendNow(id)).toEqual({ status: "pending_sync" });
    const [ours = ""] = await uuids(world);
    await world.staffChange(ours, { deleted: true });
    for (let n = 0; n < 4; n++) await world.nextTick();
    expect(await world.row(id)).toMatchObject({ status: "cancelled", cancelled_by: "ggleap" });
    expect(await uuids(world)).toEqual([]);
  });
});

describe("a request that ended although staff entered its code", () => {
  const audit = ["booking_expired nobody", "booking_confirmed_in_ggleap nobody"];

  it("one that runs out at its start gets its last look", async () => {
    const world = createSyncWorld(db);
    world.clock.time = world.evening.startsAt.getTime() - 10 * MINUTE;
    const { id, code } = await world.request();
    world.clock.time = world.evening.startsAt.getTime() - SECOND;
    await world.staffBook(coded(code));
    world.clock.time += 2 * SECOND;
    expect(await world.expire()).toBe(0);
    await world.tick();
    expect(await world.row(id)).toMatchObject({ status: "confirmed", confirmed_in_ggleap: true });
    expect(await world.occupied()).toEqual(["pc-01 booking"]);
  });

  /** ggLeap could not be read for 10 minutes, and staff entered the code in time. */
  async function ended(ask: Parameters<World["request"]>[0] = {}, there: object = {}) {
    const world = createSyncWorld(db);
    const request = await world.request(ask);
    const uuid = await world.staffBook({ ...coded(request.code), ...there });
    world.clock.time += 40 * MINUTE;
    expect(await world.expire()).toBe(1);
    expect(await world.row(request.id)).toMatchObject({ status: "expired" });
    return { world, uuid, ...request };
  }

  it("comes back as confirmed with its seat, and stays", async () => {
    const { world, id, uuid } = await ended();
    for (let n = 0; n < 4; n++) await world.nextTick();
    expect(await world.row(id)).toMatchObject({
      status: "confirmed",
      ggleap_booking_uuid: uuid,
      confirmed_in_ggleap: true,
      decided_by: null,
    });
    expect(await world.occupied()).toEqual(["pc-01 booking"]);
    expect(await world.audit(id)).toEqual(audit);
    expect(await uuids(world)).toEqual([uuid]);
    // It is ours from now on.
    await world.cancel(id);
    await world.nextTick();
    expect(await uuids(world)).toEqual([]);
  });

  it("comes back where staff put it", async () => {
    const { world, id } = await ended({}, { Machines: [pc(4)] });
    await world.tick();
    expect(await world.row(id)).toMatchObject({ status: "confirmed", station_ids: ["pc-04"] });
    expect(await world.occupied()).toEqual(["pc-04 booking"]);
  });

  it("takes the seat from the copy that the sync made of the same booking", async () => {
    const { world, id, uuid } = await ended();
    await world.db.admin(
      `insert into public.gg_bookings (uuid, starts_at, ends_at, device_uuids, state, raw, synced_at)
       values ($1, $2, $3, array[$4]::uuid[], 'live', '{}', $5)`,
      [uuid, world.evening.startsAt, world.evening.endsAt, pc(1), new Date(world.clock.time)],
    );
    await world.db.admin(
      `with copy as (
         insert into public.bookings (code, device, station_ids, status, starts_at, ends_at, source,
           ggleap_booking_uuid, confirmed_at)
         values (private.new_booking_code(), 'pc', '{pc-01}', 'confirmed', $2, $3, 'ggleap', $1, now())
         returning id)
       insert into public.station_occupancy (station_id, during, kind, booking_id)
       select 'pc-01', tstzrange($2, $3), 'booking', id from copy`,
      [uuid, world.evening.startsAt, world.evening.endsAt],
    );
    await world.nextTick();
    expect(await world.imported(uuid)).toMatchObject({ id, status: "confirmed", source: "web" });
    expect(await world.occupied()).toEqual(["pc-01 booking"]);
  });

  it("stays ended when somebody else has the seat now", async () => {
    const { world, id, uuid } = await ended();
    const other = await world.request();
    for (let n = 0; n < 3; n++) await world.nextTick();
    expect(await world.row(id)).toMatchObject({ status: "expired" });
    expect(await world.row(other.id)).toMatchObject({ status: "requested" });
    expect(await world.imported(uuid)).toMatchObject({ source: "ggleap" });
    expect(await world.audit(id)).toEqual(["booking_expired nobody"]);
  });

  it.each(["refused", "cancelled"])("never comes back when it was %s", async (how) => {
    const world = createSyncWorld(db);
    const { id, code } = await world.request();
    if (how === "refused") await world.decide(staff, id, "refuse");
    else await world.cancel(id);
    await world.staffBook(coded(code));
    for (let n = 0; n < 3; n++) await world.nextTick();
    expect(await world.row(id)).toMatchObject({ status: how });
  });
});

describe("an older answer of ggLeap, saved after a newer one", () => {
  /** What the sync hears about one booking for pc-01, at a time. */
  const hear = (world: World, at: number, uuid: string, codes: string[], state = "live") => {
    const { startsAt, endsAt } = world.evening;
    const row = {
      uuid,
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      device_uuids: [pc(1)],
      user_uuid: null,
      state: state as "live" | "deleted",
      metadata: {},
      raw: {},
      codes,
    };
    const found = { rows: [row], seen: [uuid], complete: null, near: false, farNext: null };
    return testBookingsStore(db).save(new Date(at), found, AbortSignal.timeout(5000));
  };
  const uuid = "00000000-0000-4000-9000-000000000001";

  it.each([
    ["deleted", "deleted"],
    ["without the code", "live"],
  ])("does not confirm a request: newer is %s", async (_what, state) => {
    const world = createSyncWorld(db);
    const { id, code } = await world.request();
    const now = world.clock.time;
    await hear(world, now + 2 * SECOND, uuid, state === "live" ? [] : [code], state);
    await hear(world, now + SECOND, uuid, [code]);
    expect(await world.row(id)).toMatchObject({ status: "requested" });
    const { rows } = await db.admin("select state, synced_at from public.gg_bookings");
    expect(rows).toEqual([{ state, synced_at: new Date(now + 2 * SECOND) }]);
  });

  it("does not forget what the newer one brought", async () => {
    const world = createSyncWorld(db);
    const now = world.clock.time;
    await hear(world, now + 2 * SECOND, uuid, []);
    const day = 24 * 60 * MINUTE;
    const complete = { from: new Date(now - day), to: new Date(now + day) };
    const nothing = { rows: [], seen: [], complete, near: true, farNext: null };
    await testBookingsStore(db).save(new Date(now), nothing, AbortSignal.timeout(5000));
    expect((await db.admin("select from public.gg_bookings")).rows).toHaveLength(1);
  });

  it("and one of the same moment still counts", async () => {
    const world = createSyncWorld(db);
    const { id, code } = await world.request();
    await hear(world, world.clock.time, uuid, []);
    await hear(world, world.clock.time, uuid, [code]);
    expect(await world.row(id)).toMatchObject({ status: "confirmed" });
  });
});

it("a first try that lands after the refusal does not keep the seat", async () => {
  let mode: "times out" | "held back" | "works" = "times out";
  const world = createSyncWorld(db, (api) => {
    const error = () =>
      mode === "held back"
        ? { kind: "rate_limited" as const, message: "no call left" }
        : { kind: "timeout" as const, message: "no answer", outcome: "unknown" as const };
    return {
      readBookings: async (...input) =>
        mode === "works" ? api.readBookings(...input) : { ok: false, error: error() },
      createBooking: async (...input) =>
        mode === "works" ? api.createBooking(...input) : { ok: false, error: error() },
    };
  });
  const { id, code } = await world.request();
  await world.decide(staff, id, "confirm");
  expect(await world.outbox.sendNow(id)).toEqual({ status: "pending_sync" });
  mode = "held back";
  // The tries are over, and staff entered one like it in the meantime.
  const uuid = await world.staffBook(same);
  await world.tick(world.sync);
  for (let n = 0; n < 32; n++) await world.nextTick(MINUTE);
  expect(await world.orders()).toContain("create_booking failed 1");
  expect(await world.row(id)).toMatchObject({ status: "requested" });
  expect(await world.decide(staff, id, "different", undefined, uuid)).toBe("noted");
  await world.staffChange(uuid, { deleted: true });
  expect(await world.decide(staff, id, "refuse")).toBe("refused");
  mode = "works";
  await world.staffBook(coded(code));
  for (let n = 0; n < 4; n++) await world.nextTick();
  expect(await uuids(world)).toEqual([]);
  expect(await world.occupied()).toEqual([]);
});

describe("a request that ggLeap had refused once", () => {
  const seats = [
    ["a PC", { stations: ["pc-01"] }, { Machines: [pc(1)] }],
    ["a console", { stations: ["ps-1"], controllers: 1 }, { ConsoleUuids: [fakeIds.console(1)] }],
  ] as const;
  /** The jobs hear nothing from ggLeap while `silent` is on. */
  function patchyWorld() {
    const ggleap = { silent: false };
    const none = { ok: false as const, error: { kind: "timeout" as const, message: "no answer" } };
    const world = createSyncWorld(db, (api) => ({
      getBookings: async (...input) => (ggleap.silent ? none : api.getBookings(...input)),
      readBookings: async (...input) => (ggleap.silent ? none : api.readBookings(...input)),
    }));
    return { world, ggleap };
  }

  it.each(seats)("%s: what staff enter with its code stays", async (_what, ask, there) => {
    const { world, ggleap } = patchyWorld();
    const { id, code } = await world.request({ ...ask, stations: [...ask.stations] });
    await world.decide(staff, id, "confirm");
    const lookalike = await world.staffBook(there);
    expect(await world.outbox.sendNow(id)).toEqual({ status: "requested" });

    ggleap.silent = true;
    await world.staffChange(lookalike, { deleted: true });
    const entered = await world.staffBook({ ...there, Name: `${code} Lina` });
    for (let n = 0; n < 40; n++) await world.nextTick(MINUTE);
    expect(await world.expire()).toBe(1);

    ggleap.silent = false;
    for (let n = 0; n < 6; n++) await world.nextTick();
    expect(await uuids(world)).toEqual([entered]);
    expect(await world.row(id)).toMatchObject({
      status: "confirmed",
      ggleap_booking_uuid: entered,
    });
  });

  it("so does a PC's when the list could not be read as ggLeap refused it", async () => {
    const { world, ggleap } = patchyWorld();
    const { id, code } = await world.request();
    await world.decide(staff, id, "confirm");
    const lookalike = await world.staffBook(same);
    ggleap.silent = true;
    expect(await world.outbox.sendNow(id)).toEqual({ status: "pending_sync" });
    ggleap.silent = false;
    await world.nextTick();
    expect(await world.row(id)).toMatchObject({ status: "requested" });

    ggleap.silent = true;
    await world.staffChange(lookalike, { deleted: true });
    const entered = await world.staffBook(coded(code));
    for (let n = 0; n < 40; n++) await world.nextTick(MINUTE);
    expect(await world.expire()).toBe(1);
    ggleap.silent = false;
    for (let n = 0; n < 6; n++) await world.nextTick();
    expect(await uuids(world)).toEqual([entered]);
    expect(await world.row(id)).toMatchObject({ status: "confirmed" });
  });

  it("a create without an answer is still looked for after a second yes", async () => {
    const { world } = patchyWorld();
    const { id, code } = await world.request();
    await world.decide(staff, id, "confirm");
    await db.admin(
      "update public.ggleap_outbox set status = 'failed', attempts = 1, create_tried = true",
    );
    await db.admin(
      `update public.bookings set status = 'requested', decided_at = null, decided_by = null
       where id = $1`,
      [id],
    );
    expect(await world.decide(staff, id, "confirm")).toBe("approved");
    const lookalike = await world.staffBook(same);
    await world.nextTick();
    expect(await world.row(id)).toMatchObject({ status: "requested" });
    await world.decide(staff, id, "different", undefined, lookalike);
    expect(await world.decide(staff, id, "refuse")).toBe("refused");
    // The one that got no answer lands now.
    await world.staffBook(coded(code), true);
    for (let n = 0; n < 4; n++) await world.nextTick();
    expect(await uuids(world)).toEqual([lookalike]);
  });
});
