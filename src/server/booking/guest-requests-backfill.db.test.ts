// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { requestsData } from "@/features/admin/requests";
import { addDays, dayOf } from "@/lib/time";
import { openPglite, readMigration, type Driver } from "@/server/db/testing/drivers";

// Always PGlite, because it needs the database as it was before 0013.
let before: Driver;
beforeAll(async () => {
  before = await openPglite("0011_staff_google_only.sql");
}, 60_000);
afterAll(() => before.close());

it("requests from before it keep their answer, their owner and their place in the count", async () => {
  const day = addDays(dayOf(new Date()), 2);
  const profile = randomUUID();
  await before.query("update public.stations set ggleap_device_uuid = gen_random_uuid()");
  await before.query("insert into auth.users (id) values ($1)", [profile]);
  const book = async (key: string, station: string, who: string | null) => {
    const { rows } = await before.query<{ answer: Record<string, unknown> }>(
      `select public.book_stations($1, $2::text[], $3, $4, 'Lina', '+970599000001', $5) as answer`,
      [key, [station], `${day}T16:00:00Z`, `${day}T18:00:00Z`, who],
    );
    return rows[0]?.answer;
  };
  const key = randomUUID();
  const made = await book(key, "pc-01", profile);
  const guests = await book(randomUUID(), "pc-02", null);
  expect([made, guests]).toMatchObject([{ ok: true }, { ok: true }]);

  await before.query(await readMigration("0013_guest_requests.sql"));
  expect(await book(key, "pc-01", profile)).toEqual(made);
  expect(await book(randomUUID(), "pc-03", profile)).toMatchObject({
    reason: "request_waiting",
    waiting_id: made?.id,
  });
  const own = async (id: unknown, who: string | null) => {
    const sql = "select public.own_booking($1, 'browser', $2::uuid) as answer";
    return (await before.query<{ answer: unknown }>(sql, [who, id])).rows[0]?.answer;
  };
  expect(await own(made?.id, profile)).toMatchObject({ status: "requested", login: null });
  // Nobody knows which browser this one came from.
  expect(await own(guests?.id, profile)).toBeNull();
  const { rows } = await before.query<{ answer: unknown }>(
    "select private.requests_page(now()) as answer",
  );
  const unknown = { customerLocale: "ar", whatsappOptIn: null, pausedUntil: null };
  expect(requestsData.parse(rows[0]?.answer).waiting).toMatchObject([unknown, unknown]);
});
