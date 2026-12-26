// @vitest-environment node
// What ggLeap says about a request, and what of a request reaches ggLeap. The rest is in
// src/server/booking/requests.db.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setUpTestDatabase } from "@/server/db/testing/database";
import { createSyncWorld, linkEverything, MINUTE, pc, SECOND } from "./testing/sync-world";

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
