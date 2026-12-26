// @vitest-environment node
// 0007_bookings.sql: cancelling a booking.
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { setUpTestDatabase } from "@/server/db/testing/database";
import { bookingCalls, cleanSlate, morning, refused, type BookArguments } from "./testing/calls";

const db = setUpTestDatabase();
const { clock, booked, cancel, approve, occupied } = bookingCalls(db);
const phone = "+970591111111";

/** A booking that staff said yes to. Withdrawing a request is in requests.db.test.ts. */
async function approved(changes: Partial<BookArguments> = {}) {
  const request = await booked(changes);
  await approve(request.id);
  return { ...request, status: "pending_sync" as const };
}

beforeEach(async () => {
  clock.now = morning;
  await db.admin(cleanSlate);
});

const row = async (id: string) =>
  (await db.admin("select * from public.bookings where id = $1", [id])).rows[0];
const setStatus = (id: string, status: string) =>
  db.admin("update public.bookings set status = $2::public.booking_status where id = $1", [
    id,
    status,
  ]);

describe("a customer", () => {
  it("cancels, and the seats are free at once", async () => {
    const booking = await approved({ stations: ["pc-01", "pc-02"] });
    const other = await approved({ stations: ["pc-03"] });
    expect(await cancel(booking.id, "customer", null, "  Changed plans ")).toEqual({
      ...booking,
      status: "cancelled",
    });
    expect(await occupied()).toEqual(["pc-03 booking"]);
    expect(await row(booking.id)).toMatchObject({
      cancelled_at: morning,
      cancelled_by: "customer",
      cancelled_by_id: null,
      cancel_reason: "Changed plans",
      station_ids: ["pc-01", "pc-02"],
    });
    expect(await row(other.id)).toMatchObject({ status: "pending_sync" });
    await approved({ stations: ["pc-01", "pc-02"] });
  });

  it("can until 45 minutes before the start, or what the setting says", async () => {
    const { id } = await approved();
    clock.now = new Date("2026-11-19T17:15:00.001Z");
    expect(await cancel(id, "customer")).toEqual(refused("too_late"));
    expect(await occupied()).toEqual(["pc-01 booking"]);
    clock.now = new Date("2026-11-19T17:15:00Z");
    expect(await cancel(id, "customer")).toMatchObject({ status: "cancelled" });

    await db.admin("update public.settings set cancel_cutoff_minutes = 10");
    const second = await approved();
    clock.now = new Date("2026-11-19T17:50:00Z");
    expect(await cancel(second.id, "customer")).toMatchObject({ status: "cancelled" });
  });

  it("who is signed in cancels only their own", async () => {
    const [lina, sami] = [await db.createPerson(), await db.createPerson()];
    const { id } = await approved({ profile: lina.id, phone });
    // Not even with the same phone: the booking has an owner.
    await db.admin(
      "update public.profiles set phone_e164 = $2, phone_verified_at = now() where id = $1",
      [sami.id, phone],
    );
    expect(await cancel(id, "customer", sami.id)).toEqual(refused("not_found"));
    expect(await row(id)).toMatchObject({ status: "pending_sync" });
    expect(await cancel(id, "customer", lina.id)).toMatchObject({ status: "cancelled" });
    expect(await row(id)).toMatchObject({ cancelled_by_id: lina.id });
  });

  it("cancels a booking made before signing in, once the phone is verified", async () => {
    const lina = await db.createPerson();
    const { id } = await approved({ phone });
    await db.admin("update public.profiles set phone_e164 = $2 where id = $1", [lina.id, phone]);
    expect(await cancel(id, "customer", lina.id)).toEqual(refused("not_found"));
    await db.admin("update public.profiles set phone_verified_at = now() where id = $1", [lina.id]);
    expect(await cancel(id, "customer", lina.id)).toMatchObject({ status: "cancelled" });
  });

  it("hears the same about a cancelled booking of somebody else as about none", async () => {
    const sami = await db.createPerson();
    const { id } = await approved();
    await cancel(id, "customer");
    expect(await cancel(id, "customer", sami.id)).toEqual(refused("not_found"));
    expect(await cancel(randomUUID(), "customer", sami.id)).toEqual(refused("not_found"));
  });
});

describe("staff", () => {
  it("cancel until the end of the booking, also when the customer has arrived", async () => {
    const staff = await db.createPerson("staff");
    const { id } = await approved();
    await setStatus(id, "checked_in");
    clock.now = new Date("2026-11-19T19:59:59Z");
    expect(await cancel(id, "customer")).toEqual(refused("not_cancellable"));
    expect(await cancel(id, "staff", staff.id)).toMatchObject({ status: "cancelled" });
    expect(await row(id)).toMatchObject({ cancelled_by: "staff", cancelled_by_id: staff.id });
  });

  it("can't once it has ended", async () => {
    const { id } = await approved();
    clock.now = new Date("2026-11-19T20:00:00Z");
    expect(await cancel(id, "staff")).toEqual(refused("not_cancellable"));
    expect(await occupied()).toEqual(["pc-01 booking"]);
  });

  it("are staff", async () => {
    const { id } = await approved();
    const customer = await db.createPerson("customer");
    const former = await db.createPerson("staff");
    await db.admin("update public.profiles set deleted_at = now() where id = $1", [former.id]);
    for (const actor of [customer.id, former.id, randomUUID()]) {
      expect(await cancel(id, "staff", actor)).toEqual(refused("not_allowed"));
    }
    expect(await occupied()).toEqual(["pc-01 booking"]);
  });
});

describe("cancelling", () => {
  it("again changes nothing", async () => {
    const { id } = await approved();
    const first = await cancel(id, "customer", null, "First");
    const before = await row(id);
    clock.now = new Date("2026-11-20T12:00:00Z");
    expect(await cancel(id, "customer", null, "Second")).toEqual(first);
    expect(await cancel(id, "staff")).toEqual(first);
    expect(await row(id)).toEqual(before);
  });

  it.each(["completed", "no_show", "failed"])("a %s booking is refused", async (status) => {
    const { id } = await approved();
    await setStatus(id, status);
    for (const by of ["customer", "staff"]) {
      expect(await cancel(id, by)).toEqual(refused("not_cancellable"));
    }
  });

  it("keeps 500 characters of the reason, and an empty one as none", async () => {
    const [first, second] = [await approved(), await approved({ stations: ["pc-02"] })];
    await cancel(first.id, "customer", null, "x".repeat(900));
    await cancel(second.id, "customer", null, "  ");
    expect(await row(first.id)).toMatchObject({ cancel_reason: "x".repeat(500) });
    expect(await row(second.id)).toMatchObject({ cancel_reason: null });
  });

  it("by anybody else is a mistake of the caller", async () => {
    const { id } = await approved();
    await expect(cancel(id, "ggleap")).rejects.toMatchObject({ code: "22023" });
  });
});
