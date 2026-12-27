// @vitest-environment node
// 0008_sync.sql and syncBookings.ts: what staff do in ggLeap, against the fake. Rules 1 to 4 of 5.7.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setUpTestDatabase } from "@/server/db/testing/database";
import { fakeIds } from "../../../tools/fake-ggleap/seed";
import { createSyncWorld, linkEverything, MINUTE, pc, SECOND } from "./testing/sync-world";

const db = setUpTestDatabase();
let logged: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
  await linkEverything(db);
  await db.admin(`
    -- What Realtime will send to every open map.
    create table private.sent (line text);
    create function private.note_sent() returns trigger language plpgsql as $$
    begin
      insert into private.sent values (tg_op || ' ' || coalesce(new.station_id, old.station_id));
      return null;
    end $$;
    create trigger note_sent after insert or update or delete on public.station_busy
      for each row execute function private.note_sent();`);
});
afterEach(() => logged.mockRestore());

const at = (text: string) => new Date(text);
type World = ReturnType<typeof createSyncWorld>;

/** A booking of ours that ggLeap has, and that the sync has seen. */
async function confirmed(world: World, changes: Parameters<World["book"]>[0] = {}) {
  const booking = await world.book(changes);
  expect(await world.outbox.sendNow(booking.id)).toEqual({ status: "confirmed" });
  const { ggleap_booking_uuid: uuid } = await world.row(booking.id);
  return { ...booking, uuid: String(uuid) };
}
const runs = async (world: World, count: number) => {
  for (let n = 0; n < count; n++) await world.nextTick(MINUTE);
};
async function sent(): Promise<string[]> {
  const { rows } = await db.admin<{ line: string }>(
    "with s as (delete from private.sent returning line) select line from s",
  );
  return rows.map(({ line }) => line).sort();
}

describe("rule 1: staff change a booking of ours in ggLeap", () => {
  it("another seat and time: ours follows within a minute", async () => {
    const world = createSyncWorld(db);
    const { id, uuid } = await confirmed(world);
    await world.nextTick(MINUTE);
    await world.staffChange(uuid, {
      machines: [pc(9), pc(10)],
      start: "2026-12-23T19:00:00Z",
      minutes: 60,
    });
    await world.nextTick(MINUTE);
    expect(await world.row(id)).toMatchObject({
      status: "confirmed",
      station_ids: ["pc-09", "pc-10"],
      starts_at: at("2026-12-23T19:00:00Z"),
      ends_at: at("2026-12-23T20:00:00Z"),
    });
    expect(await world.occupied()).toEqual(["pc-09 booking", "pc-10 booking"]);
    expect(await world.conflicts()).toEqual([]);
  });

  it("nothing changed: nothing is sent to the open maps", async () => {
    const world = createSyncWorld(db);
    await confirmed(world);
    await world.staffBook({ Machines: [pc(3)] });
    await world.nextTick(MINUTE);
    await sent();
    await runs(world, 3);
    expect(await sent()).toEqual([]);
  });

  it("from a PC to a console, which has controllers, and back", async () => {
    const world = createSyncWorld(db);
    const { id, uuid } = await confirmed(world);
    await world.staffChange(uuid, { machines: [], consoles: [fakeIds.console(2)] });
    await world.nextTick(MINUTE);
    expect(await world.row(id)).toMatchObject({ device: "ps5", controllers: 1 });
    expect(await world.occupied()).toEqual(["ps-2 booking"]);
    await world.staffChange(uuid, { machines: [pc(1)], consoles: [] });
    await world.nextTick(MINUTE);
    expect(await world.row(id)).toMatchObject({ device: "pc", controllers: null });
  });

  it("over midnight, and into the running night", async () => {
    const world = createSyncWorld(db);
    const { id, uuid } = await confirmed(world);
    await world.staffChange(uuid, { start: "2026-12-23T21:30:00Z", minutes: 150 });
    await world.nextTick(MINUTE);
    expect(await world.row(id)).toMatchObject({ ends_at: at("2026-12-24T00:00:00Z") });
    // 00:30, and the booking of last evening is still followed.
    world.clock.time = Date.parse("2026-12-23T22:30:00Z");
    await world.staffChange(uuid, { machines: [pc(4)] });
    await world.nextTick(MINUTE);
    expect(await world.occupied()).toEqual(["pc-04 booking"]);
  });

  it("to a day that is not read every minute: it is found, not cancelled", async () => {
    const world = createSyncWorld(db);
    const { id, uuid } = await confirmed(world);
    await world.nextTick(MINUTE);
    await world.staffChange(uuid, { start: "2026-12-28T18:00:00Z" });
    await runs(world, 3);
    expect(await world.row(id)).toMatchObject({
      status: "confirmed",
      starts_at: at("2026-12-28T18:00:00Z"),
    });
    expect(world.count("bookings/get-booking")).toBeLessThanOrEqual(1);
  });

  it("two bookings that change places do", async () => {
    const world = createSyncWorld(db);
    const [one, two] = [
      await confirmed(world, { stations: ["pc-01"] }),
      await confirmed(world, { stations: ["pc-02"] }),
    ];
    await world.staffChange(one.uuid, { machines: [pc(2)] });
    await world.staffChange(two.uuid, { machines: [pc(1)] });
    await world.nextTick(MINUTE);
    expect(await world.row(one.id)).toMatchObject({ station_ids: ["pc-02"] });
    expect(await world.row(two.id)).toMatchObject({ station_ids: ["pc-01"] });
    expect(await world.conflicts()).toEqual([]);
  });

  it("onto a seat of another booking: one conflict, nothing cancelled, and it ends by itself", async () => {
    const world = createSyncWorld(db);
    const one = await confirmed(world, { stations: ["ps-1"], controllers: 1 });
    const two = await confirmed(world, { stations: ["ps-2"], controllers: 1 });
    await world.staffChange(one.uuid, { consoles: [fakeIds.console(2)] });
    await runs(world, 3);
    const conflict = { kind: "moved_onto_taken", station: "ps-2", booking: two.id };
    expect(await world.conflicts()).toEqual([{ ...conflict, open: true }]);
    expect(await world.row(one.id)).toMatchObject({ status: "confirmed", station_ids: ["ps-1"] });
    expect(await world.row(two.id)).toMatchObject({ status: "confirmed", station_ids: ["ps-2"] });
    expect(await world.occupied()).toEqual(["ps-1 booking", "ps-2 booking"]);

    await world.staffChange(two.uuid, { consoles: [fakeIds.console(3)] });
    await world.nextTick(MINUTE);
    expect(await world.conflicts()).toEqual([{ ...conflict, open: false }]);
    expect(await world.occupied()).toEqual(["ps-2 booking", "ps-3 booking"]);
  });

  // Ids are random, and must not decide who keeps the seat.
  it.each(["lower", "higher"])("the mover has the %s id: only the mover clashes", async (which) => {
    const world = createSyncWorld(db);
    const seats = [
      { stations: ["ps-1"], controllers: 1 },
      { stations: ["ps-2"], controllers: 1 },
    ];
    const ours = [await confirmed(world, seats[0]), await confirmed(world, seats[1])];
    await world.nextTick(MINUTE);
    ours.sort((a, b) => (a.id < b.id ? -1 : 1));
    const [mover, sitting] = which === "lower" ? ours : ours.reverse();
    if (!mover || !sitting) throw new Error("Two bookings are needed");
    const [from] = (await world.row(mover.id)).station_ids as string[];
    const onto = from === "ps-1" ? 2 : 1;
    await world.staffChange(mover.uuid, { consoles: [fakeIds.console(onto)] });
    await runs(world, 2);
    expect(await world.conflicts()).toEqual([
      { kind: "moved_onto_taken", station: `ps-${onto}`, booking: sitting.id, open: true },
    ]);
  });

  it("a conflict that a person settled does not come back while it is the same", async () => {
    const world = createSyncWorld(db);
    const one = await confirmed(world, { stations: ["ps-1"], controllers: 1 });
    await confirmed(world, { stations: ["ps-2"], controllers: 1 });
    await world.staffChange(one.uuid, { consoles: [fakeIds.console(2)] });
    await world.nextTick(MINUTE);
    const rana = await world.db.createPerson("staff");
    await world.db.admin("update public.sync_conflicts set resolved_at = now(), resolved_by = $1", [
      rana.id,
    ]);
    await runs(world, 2);
    expect(await world.conflicts()).toMatchObject([{ open: false }]);
  });

  it("to a device without a station: it keeps its seat here and somebody must look", async () => {
    const world = createSyncWorld(db);
    await world.db.admin("update public.stations set ggleap_device_uuid = null where id = 'pc-20'");
    const { id, uuid } = await confirmed(world);
    await world.staffChange(uuid, { machines: [pc(20)] });
    await runs(world, 2);
    expect(await world.row(id)).toMatchObject({ status: "confirmed" });
    expect(await world.occupied()).toEqual(["pc-01 booking"]);
    expect(await world.conflicts()).toEqual([
      { kind: "device_not_linked", station: null, booking: id, open: true },
    ]);
  });

  // GUESS (S1) says that FinishedAt is the moment staff ended it. These say something else.
  it.each([
    ["the planned end", "2026-12-23T20:00:00Z"],
    ["an empty date", "0001-01-01T00:00:00Z"],
    ["no date at all", "soon"],
    ["a time before it began", "2026-12-23T09:00:00Z"],
  ])("FinishedAt with %s frees nothing", async (_name, FinishedAt) => {
    const world = createSyncWorld(db);
    type Body = { Bookings: object[] };
    world.edit("bookings/get-bookings", ({ Bookings }: Body) => ({
      Bookings: Bookings.map((booking) => ({ ...booking, FinishedAt })),
    }));
    await world.control("drop-response", { endpoint: "bookings/create" });
    const { id } = await world.book({ stations: ["ps-1"], controllers: 1 });
    await world.outbox.sendNow(id);
    await runs(world, 3);
    expect(await world.row(id)).toMatchObject({ status: "confirmed" });
    expect(await world.occupied()).toEqual(["ps-1 booking"]);
    expect(await world.inGgleap()).toHaveLength(1);
  });

  it("ended early: the seat is free and the booking is over", async () => {
    const world = createSyncWorld(db);
    const { id, uuid } = await confirmed(world);
    world.clock.time = world.evening.startsAt.getTime() + 20 * MINUTE;
    await world.staffChange(uuid, { finished: true });
    await world.nextTick(MINUTE);
    expect(await world.row(id)).toMatchObject({ status: "completed" });
    expect(await world.occupied()).toEqual([]);
  });
});

describe("rule 2: a booking that carries our code", () => {
  it("completes one that we never heard back about", async () => {
    const world = createSyncWorld(db);
    await world.control("drop-response", { endpoint: "bookings/create" });
    const { id } = await world.book({ stations: ["ps-1"], controllers: 1 });
    await world.outbox.sendNow(id);
    world.clock.time += MINUTE;
    await world.tick(world.sync);
    const [there] = await world.inGgleap();
    expect(await world.row(id)).toMatchObject({
      status: "confirmed",
      ggleap_booking_uuid: there?.uuid,
    });
    expect(await world.orders()).toEqual(["create_booking done 1"]);
    await runs(world, 2);
    expect(await world.inGgleap()).toHaveLength(1);
  });

  it("in Metadata only, if ggLeap returns that", async () => {
    const world = createSyncWorld(db);
    await world.control("metadata", { returned: true });
    const { id, code } = await world.book();
    await world.staffBook({ Name: "renamed", Machines: [pc(1)], Metadata: { glitch_id: code } });
    await world.tick(world.sync);
    expect(await world.row(id)).toMatchObject({ status: "confirmed" });
  });

  it("twice: the second copy is deleted, and one of ours stays", async () => {
    const world = createSyncWorld(db);
    const { code, uuid } = await confirmed(world, { stations: ["ps-1"], controllers: 1 });
    await world.staffBook({ Name: `${code} Lina`, ConsoleUuids: [fakeIds.console(1)] });
    await runs(world, 2);
    expect((await world.inGgleap()).map((booking) => booking.uuid)).toEqual([uuid]);
    expect(await world.conflicts()).toEqual([]);
  });

  it("a copy that staff made for another seat is theirs, and stays", async () => {
    const world = createSyncWorld(db);
    const { code } = await confirmed(world);
    const copy = await world.staffBook({ Name: `${code} Lina`, Machines: [pc(5)] });
    await runs(world, 2);
    expect(await world.inGgleap()).toHaveLength(2);
    expect(await world.imported(copy)).toMatchObject({ source: "ggleap", station_ids: ["pc-05"] });
  });

  it.each([
    ["at once", 60, pc(5), ["pc-05"]],
    ["on the same PC", 60, pc(1), ["pc-01"]],
  ])("a copy of a finished booking is a booking of its own: %s", async (_n, wait, on, ids) => {
    const world = createSyncWorld(db);
    const { id, code, uuid } = await confirmed(world);
    world.clock.time = world.evening.startsAt.getTime() + 20 * MINUTE;
    await world.staffChange(uuid, { finished: true });
    await world.nextTick(wait * SECOND);
    const copy = await world.staffBook({ Name: `${code} Lina`, Machines: [on] });
    await world.nextTick(MINUTE);
    expect(await world.row(id)).toMatchObject({ status: "completed", ggleap_booking_uuid: uuid });
    expect(await world.imported(copy)).toMatchObject({
      source: "ggleap",
      status: "confirmed",
      station_ids: ids,
    });
    expect(await world.occupied()).toEqual([`${ids[0]} booking`]);
  });

  it("a copy of a cancelled or failed booking on another seat is theirs, and stays", async () => {
    const world = createSyncWorld(db);
    const cancelled = await confirmed(world);
    await world.cancel(cancelled.id);
    await world.staffBook({ Machines: [pc(2)], Duration: 90 });
    const failed = await world.book({ stations: ["pc-02"] });
    expect(await world.outbox.sendNow(failed.id)).toMatchObject({ status: "failed" });
    await world.staffBook({ Name: `${cancelled.code} Lina`, Machines: [pc(5)] });
    await world.staffBook({ Name: `${failed.code} Lina`, Machines: [pc(6)] });
    await runs(world, 4);
    expect(await world.inGgleap()).toHaveLength(3);
    expect(await world.occupied()).toEqual(["pc-02 booking", "pc-05 booking", "pc-06 booking"]);
  });

  it("an answer from before the deletion does not order it again", async () => {
    const world = createSyncWorld(db);
    const { id, uuid } = await confirmed(world);
    await world.nextTick(MINUTE);
    const asked = new Date(world.clock.time).toISOString();
    world.clock.time += 30 * SECOND;
    await world.cancel(id);
    await world.tick(world.outbox.job);
    expect(await world.inGgleap()).toEqual([]);
    const { rows } = await world.db.admin(
      `select jsonb_build_object('uuid', uuid, 'starts_at', starts_at, 'ends_at', ends_at,
         'device_uuids', device_uuids, 'state', 'live', 'metadata', metadata, 'raw', raw,
         'codes', '[]'::jsonb) as line from public.gg_bookings`,
    );
    const lines = rows.map((row) => (row as { line: object }).line);
    expect(lines).toHaveLength(1);
    await world.db.as("server", "select public.save_booking_sync($1, $2::jsonb, $3::uuid[])", [
      asked,
      JSON.stringify(lines),
      [uuid],
    ]);
    expect(await world.orders()).toEqual(["create_booking done 1", "delete_booking done 1"]);
  });

  it("our cancelled booking is not imported while it is still there, and goes in the end", async () => {
    const world = createSyncWorld(db);
    const { id } = await confirmed(world);
    await world.nextTick(MINUTE);
    await world.cancel(id);
    // ggLeap still lists it: the deletion fails for a while.
    await world.control("fail", { status: 500, count: 2, endpoint: "bookings/delete" });
    await world.tick(world.outbox.job);
    world.clock.time += MINUTE;
    await world.tick(world.sync);
    const { rows } = await world.db.admin("select id from public.bookings");
    expect(rows).toEqual([{ id }]);
    expect(await world.occupied()).toEqual([]);
    await runs(world, 3);
    expect(await world.inGgleap()).toEqual([]);
    expect(await world.row(id)).toMatchObject({ status: "cancelled", cancelled_by: "customer" });
  });

  it("one that landed long after we had given up is deleted", async () => {
    const world = createSyncWorld(db);
    await world.control("fail", { status: 400, endpoint: "bookings/create" });
    const { id, code } = await world.book({ stations: ["ps-1"], controllers: 1 });
    await world.outbox.sendNow(id);
    await runs(world, 2);
    await world.staffBook({ Name: `${code} Lina`, ConsoleUuids: [fakeIds.console(1)] });
    await runs(world, 2);
    expect(await world.inGgleap()).toEqual([]);
    expect(await world.row(id)).toMatchObject({ status: "failed" });
    expect(await world.occupied()).toEqual([]);
  });
});

describe("rule 3: a booking made in ggLeap", () => {
  it("takes its seats here within a minute, without a word about the person", async () => {
    const world = createSyncWorld(db);
    const uuid = await world.staffBook({
      Name: "Unmistakable +12025550199",
      GuestName: "Unmistakable",
      Machines: [pc(2), pc(1)],
      Metadata: { note: "Unmistakable" },
    });
    await world.control("metadata", { returned: true });
    await world.tick();
    expect(await world.imported(uuid)).toMatchObject({
      source: "ggleap",
      status: "confirmed",
      device: "pc",
      station_ids: ["pc-01", "pc-02"],
      customer_name: null,
      customer_phone: null,
    });
    expect(await world.occupied()).toEqual(["pc-01 booking", "pc-02 booking"]);
    expect(await world.tryToBook({ stations: ["pc-02"] })).toMatchObject({
      ok: false,
      reason: "station_taken",
    });
    const { rows } = await world.db.admin(
      "select g::text as cache from public.gg_bookings g union all select b::text from public.bookings b",
    );
    expect(JSON.stringify(rows)).not.toContain("Unmistakable");
    // It is there already, so nothing is sent back.
    expect(await world.orders()).toEqual([]);
  });

  it("follows it when it moves, ends or is deleted", async () => {
    const world = createSyncWorld(db);
    const one = await world.staffBook({ Machines: [pc(1)] });
    const two = await world.staffBook({ ConsoleUuids: [fakeIds.console(8)] });
    await world.tick();
    expect(await world.occupied()).toEqual(["pc-01 booking", "race-1 booking"]);
    await world.staffChange(one, { machines: [pc(3)] });
    await world.staffChange(two, { deleted: true });
    await world.nextTick(MINUTE);
    expect(await world.occupied()).toEqual(["pc-03 booking"]);
    expect(await world.imported(two)).toMatchObject({
      status: "cancelled",
      cancelled_by: "ggleap",
    });
    await world.staffChange(two, { deleted: false });
    await world.nextTick(MINUTE);
    expect(await world.imported(two)).toMatchObject({ status: "confirmed", cancelled_at: null });
    expect(await world.occupied()).toEqual(["pc-03 booking", "race-1 booking"]);
  });

  it("on a seat that is booked here: one conflict, and it gets the seats that are free", async () => {
    const world = createSyncWorld(db);
    const ours = await world.book({ stations: ["pc-01"] });
    const theirs = await world.staffBook({ Machines: [pc(1), pc(2)] });
    for (let n = 0; n < 3; n++) {
      await world.tick(world.sync);
      world.clock.time += MINUTE;
    }
    const conflict = { kind: "made_onto_taken", station: "pc-01", booking: ours.id };
    expect(await world.conflicts()).toEqual([{ ...conflict, open: true }]);
    expect(await world.row(ours.id)).toMatchObject({ status: "pending_sync" });
    expect(await world.occupied()).toEqual(["pc-01 booking", "pc-02 booking"]);

    await world.cancel(ours.id);
    await sent();
    await world.tick(world.sync);
    expect(await world.conflicts()).toEqual([{ ...conflict, open: false }]);
    expect(await sent()).toEqual(["INSERT pc-01"]);
    expect(await world.imported(theirs)).toMatchObject({ station_ids: ["pc-01", "pc-02"] });
  });

  it("two of them on one console: ggLeap allows it, so a person must look", async () => {
    const world = createSyncWorld(db);
    await world.staffBook({ ConsoleUuids: [fakeIds.console(1)] });
    await world.staffBook({ ConsoleUuids: [fakeIds.console(1)] });
    await runs(world, 2);
    expect(await world.occupied()).toEqual(["ps-1 booking"]);
    expect(await world.conflicts()).toMatchObject([{ kind: "made_onto_taken", open: true }]);
  });

  it.each(["lower", "higher"])("the later one has the %s id: the first keeps it", async (which) => {
    const world = createSyncWorld(db);
    const one = await world.staffBook({ ConsoleUuids: [fakeIds.console(1)] });
    const two = await world.staffBook({ ConsoleUuids: [fakeIds.console(2)] });
    await world.tick();
    const ids = new Map<string, string>();
    for (const uuid of [one, two]) ids.set(uuid, String((await world.imported(uuid))?.id));
    const sorted = [one, two].sort((a, b) => ((ids.get(a) ?? "") < (ids.get(b) ?? "") ? -1 : 1));
    const [mover = "", sitting = ""] = which === "lower" ? sorted : sorted.reverse();
    const onto = sitting === one ? 1 : 2;
    await world.staffChange(mover, { consoles: [fakeIds.console(onto)] });
    await runs(world, 2);
    const { rows } = await world.db.admin(
      "select booking_id, station_id from public.station_occupancy",
    );
    expect(rows).toEqual([{ booking_id: ids.get(sitting), station_id: `ps-${onto}` }]);
    expect(await world.conflicts()).toMatchObject([{ booking: ids.get(sitting), open: true }]);
  });

  it("wins over somebody who is still filling in the form", async () => {
    const world = createSyncWorld(db);
    await world.db.admin(`insert into public.station_occupancy
      (station_id, during, kind, hold_key, expires_at)
      select id, '[2026-12-23 18:00+00,2026-12-23 20:00+00)', 'hold', gen_random_uuid(),
        '2026-12-23 10:10+00' from public.stations where id in ('pc-01', 'pc-02')`);
    await world.staffBook({ Machines: [pc(1)] });
    await world.tick();
    expect(await world.occupied()).toEqual(["pc-01 booking", "pc-02 hold"]);
    expect(await world.conflicts()).toEqual([]);
  });

  it("on a device without a station is no error, and is kept for staff", async () => {
    const world = createSyncWorld(db);
    await world.db.admin("update public.stations set ggleap_device_uuid = null where id = 'pc-20'");
    const uuid = await world.staffBook({ Machines: [pc(20)] });
    const mixed = await world.staffBook({ Machines: [pc(21)], ConsoleUuids: [fakeIds.console(4)] });
    await world.tick();
    expect(await world.imported(uuid)).toBeUndefined();
    expect(await world.imported(mixed)).toMatchObject({ station_ids: ["pc-21", "ps-4"] });
    expect(await world.lastError("bookings")).toBeNull();
    expect(await world.conflicts()).toEqual([]);
    const { rows } = await world.db.admin(
      "select uuid from public.gg_bookings where booking_id is null",
    );
    expect(rows).toEqual([{ uuid }]);
  });

  it("with odd seconds blocks every minute that it touches", async () => {
    const world = createSyncWorld(db);
    const uuid = await world.staffBook({ Machines: [pc(1)], Start: "2026-12-23T18:00:30Z" });
    await world.tick();
    expect(await world.imported(uuid)).toMatchObject({
      starts_at: at("2026-12-23T18:00:00Z"),
      ends_at: at("2026-12-23T20:01:00Z"),
    });
  });

  it("later in the week is there within six minutes", async () => {
    const world = createSyncWorld(db);
    await world.tick();
    const uuid = await world.staffBook({ Machines: [pc(1)], Start: "2026-12-29T18:00:00Z" });
    await runs(world, 6);
    expect(await world.imported(uuid)).toMatchObject({ status: "confirmed" });
  });
});

describe("rule 4: our confirmed booking is missing", () => {
  it("twice in a row, and ggLeap does not know it: cancelled, and the seats are free", async () => {
    const world = createSyncWorld(db);
    const { id, uuid } = await confirmed(world);
    await world.nextTick(MINUTE);
    await world.staffChange(uuid, { dropped: true });
    await world.nextTick(MINUTE);
    expect(await world.row(id)).toMatchObject({ status: "confirmed" });
    expect(await world.occupied()).toEqual(["pc-01 booking"]);
    // A turn of the later days can come first.
    await runs(world, 2);
    expect(await world.row(id)).toMatchObject({ status: "cancelled", cancelled_by: "ggleap" });
    expect(await world.occupied()).toEqual([]);
    // There is nothing left to delete.
    expect(await world.orders()).toEqual(["create_booking done 1"]);
  });

  it("deleted, and ggLeap says so: at once", async () => {
    const world = createSyncWorld(db);
    const { id, uuid } = await confirmed(world);
    await world.staffChange(uuid, { deleted: true });
    await world.nextTick(MINUTE);
    expect(await world.row(id)).toMatchObject({ status: "cancelled", cancelled_by: "ggleap" });
  });

  it("once only does not count, and starts from the beginning after it was seen", async () => {
    const world = createSyncWorld(db);
    const { id } = await confirmed(world);
    let hidden = true;
    world.edit("bookings/get-bookings", (body: { Bookings: object[] }) =>
      hidden ? { Bookings: [] } : body,
    );
    for (const next of [false, true, false]) {
      await world.nextTick(MINUTE);
      hidden = next;
    }
    await world.nextTick(MINUTE);
    expect(await world.row(id)).toMatchObject({ status: "confirmed", ggleap_missing_since: null });
    expect(world.count("bookings/get-booking")).toBe(0);
  });

  it("the last step leaves a booking alone that was seen in the meantime", async () => {
    const world = createSyncWorld(db);
    const { id, uuid } = await confirmed(world);
    await world.nextTick(MINUTE);
    const end = () =>
      world.db.as("server", "select public.end_missing_booking($1, $2)", [
        uuid,
        new Date(world.clock.time).toISOString(),
      ]);
    await end();
    expect(await world.row(id)).toMatchObject({ status: "confirmed" });
    await world.db.admin("update public.bookings set ggleap_misses = 2");
    await end();
    expect(await world.row(id)).toMatchObject({ status: "cancelled" });
  });

  it("a list that forgets it although ggLeap has it never cancels", async () => {
    const world = createSyncWorld(db);
    const { id } = await confirmed(world);
    world.edit("bookings/get-bookings", () => ({ Bookings: [] }));
    await runs(world, 6);
    expect(await world.row(id)).toMatchObject({ status: "confirmed" });
    expect(await world.occupied()).toEqual(["pc-01 booking"]);
  });

  it.each([
    ["a 500", (world: World) => world.control("fail", { status: 500, count: 1000 })],
    [
      "a web page",
      async (world: World) => world.edit("bookings/get-bookings", () => "<html>down</html>"),
    ],
    [
      "bookings we can't read",
      async (world: World) =>
        world.edit("bookings/get-bookings", ({ Bookings }: { Bookings: object[] }) => ({
          Bookings: [...Bookings.map(() => ({ odd: true })), { also: "odd" }],
        })),
    ],
    ["silence", (world: World) => world.control("latency", { ms: 9000, lost: true })],
    ["our own limit", (world: World) => world.setCallsToday(10_000)],
  ])("never because of %s", async (_name, trouble) => {
    const world = createSyncWorld(db);
    const { id } = await confirmed(world);
    await trouble(world);
    await runs(world, 4);
    expect(await world.row(id)).toMatchObject({ status: "confirmed", ggleap_missing_since: null });
    expect(await world.occupied()).toEqual(["pc-01 booking"]);
    expect(await world.lastError("bookings")).not.toBeNull();
  });

  it("nor because one other booking in the list can't be read; the rest is used", async () => {
    const world = createSyncWorld(db);
    const { id, uuid } = await confirmed(world);
    const theirs = await world.staffBook({ Machines: [pc(6)] });
    world.edit(
      "bookings/get-bookings",
      ({ Bookings }: { Bookings: { BookingUuid: string }[] }) => ({
        Bookings: Bookings.map((booking) => (booking.BookingUuid === uuid ? { odd: 1 } : booking)),
      }),
    );
    await runs(world, 3);
    expect(await world.row(id)).toMatchObject({ status: "confirmed", ggleap_missing_since: null });
    expect(await world.imported(theirs)).toMatchObject({ status: "confirmed" });
    expect(await world.lastError("bookings")).toContain("1 bookings left out");
  });

  it("nor when it was confirmed after ggLeap was asked", async () => {
    let meanwhile = async () => {};
    const world = createSyncWorld(db, (api) => ({
      getBookings: async (input, options) => {
        const answer = await api.getBookings(input, options);
        world.clock.time += SECOND;
        await meanwhile();
        return answer;
      },
    }));
    const { id } = await world.book();
    meanwhile = async () => {
      meanwhile = async () => {};
      await world.outbox.sendNow(id);
    };
    await world.tick(world.sync);
    expect(await world.row(id)).toMatchObject({ status: "confirmed", ggleap_missing_since: null });
  });
});

describe("how often", () => {
  it("every minute while open, and two later days every other minute", async () => {
    const world = createSyncWorld(db);
    await world.tick(world.sync);
    for (let n = 0; n < 12; n++) {
      world.clock.time += 30 * SECOND;
      await world.tick(world.sync);
    }
    const asked = world.sent.filter(({ endpoint }) => endpoint === "bookings/get-bookings");
    // The last one's night ends on the day after the seventh.
    expect(asked.map(({ url }) => url.searchParams.get("Date")?.slice(-2)).join(" ")).toBe(
      "23 25 23 23 27 23 23 29 23 23 25",
    );
  });

  it("every ten minutes while closed, and not at all while the sync is off", async () => {
    const world = createSyncWorld(db);
    // 04:00
    world.clock.time = Date.parse("2026-12-24T02:00:00Z");
    await world.tick(world.sync);
    const first = world.count("bookings/get-bookings");
    for (let n = 0; n < 9; n++) {
      world.clock.time += MINUTE;
      await world.tick(world.sync);
    }
    expect(world.count("bookings/get-bookings")).toBe(first);
    world.clock.time += MINUTE;
    await world.tick(world.sync);
    expect(world.count("bookings/get-bookings")).toBe(first * 2);

    await world.db.admin("update public.settings set sync_enabled = false");
    world.clock.time += 20 * MINUTE;
    await world.tick(world.sync);
    expect(world.count("bookings/get-bookings")).toBe(first * 2);
  });
});
