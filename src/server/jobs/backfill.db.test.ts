// @vitest-environment node
import { afterAll, beforeAll, expect, it } from "vitest";
import { addDays, dayOf } from "@/lib/time";
import { openPglite, readMigration, type Driver } from "@/server/db/testing/drivers";

// Always PGlite, because it needs the database as it was before 0008.
let before: Driver;
beforeAll(async () => {
  before = await openPglite("0007_bookings.sql");
}, 60_000);
afterAll(() => before.close());

it("bookings from before the outbox are sent too, and cancelled ones are not", async () => {
  const day = addDays(dayOf(new Date()), 2);
  const book = async (station: string) => {
    const { rows } = await before.query<{ answer: { ok: boolean; id: string } }>(
      `select public.book_stations(gen_random_uuid(), $1::text[], $2, $3, 'Lina', $4) as answer`,
      [[station], `${day}T16:00:00Z`, `${day}T18:00:00Z`, `+9705990000${station.slice(-2)}`],
    );
    expect(rows[0]?.answer).toEqual(expect.objectContaining({ ok: true }));
    return rows[0]?.answer.id ?? "";
  };
  await before.query("update public.stations set ggleap_device_uuid = gen_random_uuid()");
  const waiting = await book("pc-01");
  await before.query("select public.cancel_booking($1, 'customer')", [await book("pc-02")]);

  await before.query(await readMigration("0008_sync.sql"));
  const { rows } = await before.query(
    "select op::text, status::text, booking_id, attempts from public.ggleap_outbox",
  );
  expect(rows).toEqual([
    { op: "create_booking", status: "queued", booking_id: waiting, attempts: 0 },
  ]);
  const claimed = await before.query<{ tasks: { devices: object[] }[] }>(
    "select public.claim_outbox(3) as tasks",
  );
  expect(claimed.rows[0]?.tasks).toHaveLength(1);
});
