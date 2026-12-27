// @vitest-environment node
import { afterAll, beforeAll, expect, it } from "vitest";
import { addDays, dayOf } from "@/lib/time";
import { openPglite, readMigration, type Driver } from "@/server/db/testing/drivers";

// Always PGlite, because it needs the database as it was before bookings were requests.
let before: Driver;
beforeAll(async () => {
  before = await openPglite("0008_sync.sql");
}, 60_000);
afterAll(() => before.close());

it("what was booked before waits for staff if it was not sent, and else stays as it is", async () => {
  const day = addDays(dayOf(new Date()), 2);
  await before.query("update public.stations set ggleap_device_uuid = gen_random_uuid()");
  const book = async (station: string) => {
    const { rows } = await before.query<{ answer: { id: string } }>(
      `select public.book_stations(gen_random_uuid(), $1::text[], $2, $3, 'Lina', $4) as answer`,
      [[station], `${day}T16:00:00Z`, `${day}T18:00:00Z`, `+9705990000${station.slice(-2)}`],
    );
    return rows[0]?.answer.id ?? "";
  };
  const [unsent, tried, sent, gone] = [
    await book("pc-01"),
    await book("pc-02"),
    await book("pc-03"),
    await book("pc-04"),
  ];
  await before.query("update public.ggleap_outbox set attempts = 1 where booking_id = $1", [tried]);
  await before.query(
    `update public.bookings set status = 'confirmed', confirmed_at = now(),
       ggleap_booking_uuid = gen_random_uuid() where id = $1`,
    [sent],
  );
  await before.query("update public.ggleap_outbox set status = 'done' where booking_id = $1", [
    sent,
  ]);
  await before.query("select public.cancel_booking($1, 'customer')", [gone]);

  await before.query(await readMigration("0009_request_statuses.sql"));
  await before.query(await readMigration("0010_booking_requests.sql"));
  const { rows } = await before.query<Record<string, unknown>>(
    `select b.id, b.status::text, b.decided_at is not null as decided,
       b.request_expires_at is not null as runs_out,
       exists (select from public.station_occupancy o where o.booking_id = b.id) as has_seat,
       (select count(*)::int from public.ggleap_outbox o
        where o.booking_id = b.id and o.status in ('queued', 'sending')) as orders
     from public.bookings b order by b.station_ids`,
  );
  const line = (id: string, status: string, decided: boolean, orders: number) => ({
    id,
    status,
    decided,
    runs_out: status === "requested",
    has_seat: status !== "cancelled",
    orders,
  });
  expect(rows).toEqual([
    line(unsent, "requested", false, 0),
    line(tried, "pending_sync", true, 1),
    line(sent, "confirmed", true, 0),
    line(gone, "cancelled", true, 0),
  ]);
});
