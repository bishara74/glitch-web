// @vitest-environment node
// 0014_customer_cancel.sql: cancelling a booking, and what a customer sees of theirs.
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { setUpTestDatabase } from "@/server/db/testing/database";
import { bookingStatuses } from "./answers";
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
  db.admin(
    `update public.bookings set status = $2::public.booking_status,
       cancelled_at = case $2 when 'cancelled' then now() end,
       cancelled_by = case $2 when 'cancelled' then 'staff'::public.booking_canceller end,
       refusal_reason = case $2 when 'refused' then 'other'::public.request_refusal end
     where id = $1`,
    [id, status],
  );

/** Everybody but the customer: an account, its browser, both, and nobody at all. */
const others = (account: string) => [
  account,
  { browser: "another" },
  { actor: account, browser: "another" },
  {},
];
const shown = async (id: string, who: string | { actor?: string; browser?: string }) => {
  const { actor = null, browser = null }: { actor?: string | null; browser?: string | null } =
    typeof who === "string" ? { actor: who } : who;
  const { rows } = await db.as<{ answer: unknown }>(
    "server",
    "select public.own_booking($1, $2, $3) as answer",
    [actor, browser, id],
  );
  return rows[0]?.answer ?? null;
};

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

  it("who is signed in cancels only the account's", async () => {
    const [lina, sami] = [await db.createPerson(), await db.createPerson()];
    const { id } = await approved({ profile: lina.id, browser: "linas", phone });
    for (const who of others(sami.id)) {
      expect(await cancel(id, "customer", who)).toEqual(refused("not_found"));
    }
    // Signed out, on the browser it was sent from.
    expect(await cancel(id, "customer", { browser: "linas" })).toEqual(refused("not_found"));
    expect(await row(id)).toMatchObject({ status: "pending_sync" });
    expect(await cancel(id, "customer", lina.id)).toMatchObject({ status: "cancelled" });
    expect(await row(id)).toMatchObject({ cancelled_by_id: lina.id });
  });

  it("who has no account cancels only from their browser, also after signing in there", async () => {
    const [lina, sami] = [await db.createPerson(), await db.createPerson()];
    // The phone of a booking says nothing about whose it is.
    await db.admin(
      "update public.profiles set phone_e164 = $2, phone_verified_at = now() where id = $1",
      [sami.id, phone],
    );
    const guest = { phone, browser: "guest", address: "wifi" };
    const first = await approved(guest);
    for (const who of others(sami.id)) {
      expect(await cancel(first.id, "customer", who)).toEqual(refused("not_found"));
      expect(await shown(first.id, who)).toBeNull();
    }
    expect(await occupied()).toEqual(["pc-01 booking"]);
    expect(await cancel(first.id, "customer", { browser: "guest" })).toMatchObject({ ok: true });
    expect(await row(first.id)).toMatchObject({ cancelled_by: "customer", cancelled_by_id: null });

    const second = await approved(guest);
    const both = { actor: lina.id, browser: "guest" };
    expect(await cancel(second.id, "customer", both)).toMatchObject({ status: "cancelled" });
    expect(await row(second.id)).toMatchObject({ cancelled_by_id: lina.id });
  });

  it("of a deleted account, and a booking whose browser nobody knows, cancel nothing", async () => {
    const lina = await db.createPerson();
    const { id } = await approved({ profile: lina.id });
    await db.admin("update public.profiles set deleted_at = now() where id = $1", [lina.id]);
    expect(await cancel(id, "customer", lina.id)).toEqual(refused("not_found"));
    const old = await approved({ browser: null, stations: ["pc-02"] });
    for (const who of [{}, { browser: "guest" }]) {
      expect(await cancel(old.id, "customer", who)).toEqual(refused("not_found"));
    }
  });

  it("hears the same about a cancelled booking of somebody else as about none", async () => {
    const sami = await db.createPerson();
    const { id } = await approved();
    await cancel(id, "customer");
    expect(await cancel(id, "customer", sami.id)).toEqual(refused("not_found"));
    expect(await cancel(randomUUID(), "customer", sami.id)).toEqual(refused("not_found"));
  });
});

/** What our page says about cancelling is what cancelling then does. */
describe("what a customer reads", () => {
  const lastMoment = new Date("2026-11-19T17:15:00Z");
  const cancelOf = async (id: string) => {
    const { rows } = await db.admin<{ state: string; until: Date | null }>(
      `select c ->> 'state' as state, (c ->> 'until')::timestamptz as until
       from public.bookings b, public.settings s,
         private.customer_cancel(b, s.cancel_cutoff_minutes, $2) as c where b.id = $1`,
      [id, clock.now.toISOString()],
    );
    return rows[0];
  };

  it("a request is open at any time, and an approved one until the cutoff", async () => {
    const waiting = await booked({ stations: ["pc-02"] });
    const { id } = await approved();
    clock.now = lastMoment;
    expect(await cancelOf(id)).toEqual({ state: "open", until: lastMoment });
    clock.now = new Date(lastMoment.getTime() + 1);
    expect(await cancelOf(id)).toEqual({ state: "too_late", until: lastMoment });
    expect(await cancelOf(waiting.id)).toEqual({ state: "open", until: null });
    await db.admin("update public.settings set cancel_cutoff_minutes = 10");
    expect(await cancelOf(id)).toEqual({
      state: "open",
      until: new Date("2026-11-19T17:50:00Z"),
    });
    clock.now = new Date("2026-11-19T20:00:00Z");
    expect(await cancelOf(id)).toEqual({ state: "closed", until: null });
    expect(await cancelOf(waiting.id)).toEqual({ state: "closed", until: null });
  });

  it.each(bookingStatuses)("%s: the page and the cancel agree", async (status) => {
    const { id } = await approved();
    await setStatus(id, status);
    const state = (await cancelOf(id))?.state;
    const isOpen = ["requested", "pending_sync", "confirmed"].includes(status);
    expect(state).toBe(isOpen ? "open" : "closed");
    const answer = await cancel(id, "customer");
    // The second cancel answers like the first.
    if (isOpen || status === "cancelled") expect(answer).toMatchObject({ status: "cancelled" });
    else expect(answer).toEqual(refused("not_cancellable"));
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
