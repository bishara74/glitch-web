// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addDays, dayOf, openingPeriod } from "@/lib/time";
import { customerRequest } from "@/server/booking/customer-request";
import { cleanSlate, hour, newPhone } from "@/server/booking/testing/calls";
import { adminClient } from "@/server/db/admin";
import { userClient } from "@/server/db/server";
import { onRealStack } from "@/server/db/testing/database";
import { openLocalStack, type Driver } from "@/server/db/testing/drivers";
import { parseLocalApiUrl } from "@/server/db/testing/local-address";
import { testEnv } from "../../../tests/e2e/test-env";
import { createBooking } from "./actions";

const { jar } = vi.hoisted(() => ({ jar: new Map<string, string>() }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void (value ? jar.set(name, value) : jar.delete(name)),
  }),
}));

// Real stack only: PGlite has one connection, no Auth server and no Data API. These tests commit,
// because other connections must see it, and clean up after themselves.
describe.skipIf(!onRealStack)("createBooking on a real Supabase stack", { timeout: 60_000 }, () => {
  const password = randomUUID();
  const accounts: { id: string; email: string }[] = [];
  let admin: Driver;
  let links: { id: string; device: string | null; active: boolean }[] = [];
  // Tomorrow, 6 hours after opening, with the seeded hours.
  const opening = openingPeriod(addDays(dayOf(new Date()), 1), {
    hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      weekday,
      opens: "12:00",
      closes: "02:00",
      closed: false,
    })),
    closures: [],
    utcOffsetMinutes: null,
  });
  const startsAt = new Date((opening?.opens.getTime() ?? 0) + 6 * hour);

  const clean = () =>
    admin.query(`${cleanSlate} delete from private.rate_limits where key like 'booking:%';`);

  beforeAll(async () => {
    parseLocalApiUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
    for (const [name, value] of Object.entries(testEnv)) {
      if (!name.includes("SUPABASE")) vi.stubEnv(name, value);
    }
    vi.stubEnv("VERCEL", "");
    admin = await openLocalStack();
    links = (
      await admin.query<(typeof links)[number]>(
        "select id, ggleap_device_uuid::text as device, active from public.stations",
      )
    ).rows;
    for (let n = 0; n < 2; n++) {
      const email = `${randomUUID()}@example.test`;
      const { data, error } = await adminClient().auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });
      if (error) throw error;
      accounts.push({ id: data.user.id, email });
      await admin.query(
        "update public.profiles set full_name = 'Lina', phone_e164 = $2 where id = $1",
        [data.user.id, newPhone()],
      );
    }
  }, 60_000);

  beforeEach(async () => {
    jar.clear();
    await clean();
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    if (!admin) return;
    await clean();
    for (const { id, device, active } of links) {
      await admin.query(
        "update public.stations set ggleap_device_uuid = $2::uuid, active = $3 where id = $1",
        [id, device, active],
      );
    }
    for (const { id } of accounts) await adminClient().auth.admin.deleteUser(id);
    await admin.close();
  });

  /** Local stacks accept a password. The app itself never uses one. */
  async function signIn(which: 0 | 1) {
    jar.clear();
    const email = accounts[which]?.email ?? "";
    const { error } = await (await userClient()).auth.signInWithPassword({ email, password });
    if (error) throw error;
  }
  const choice = () => ({
    idempotencyKey: randomUUID(),
    stationIds: ["pc-01"],
    startsAt: startsAt.toISOString(),
    endsAt: new Date(startsAt.getTime() + 2 * hour).toISOString(),
    controllers: null,
  });

  it("five calls at once with one key make one request", async () => {
    await signIn(0);
    const input = choice();
    const answers = await Promise.all(Array.from({ length: 5 }, () => createBooking(input)));
    const { rows } = await admin.query<{ id: string }>("select id from public.bookings");
    expect(rows).toHaveLength(1);
    expect(answers).toEqual(Array.from({ length: 5 }, () => ({ ok: true, id: rows[0]?.id })));
  });

  // Supabase sets it, not our migrations. `CAN_LAND` in request-limits.ts is built on it.
  it("the Data API stops a statement of our server after 8 seconds", async () => {
    const { rows } = await admin.query<{ rolname: string; timeout: string | null }>(
      `select rolname::text, (select c from unnest(rolconfig) c where c like 'statement_timeout=%') as timeout
       from pg_roles where rolname in ('authenticator', 'service_role') order by rolname`,
    );
    expect(rows).toEqual([
      { rolname: "authenticator", timeout: "statement_timeout=8s" },
      { rolname: "service_role", timeout: null },
    ]);
  });

  it("the customer reads it; another one learns nothing from its id or its key", async () => {
    await signIn(0);
    const input = choice();
    const answer = await createBooking(input);
    if (!answer.ok) throw new Error(answer.reason);
    expect(await customerRequest(answer.id)).toMatchObject({
      status: "ready",
      request: { id: answer.id, state: "waiting", stations: [{ id: "pc-01", label: "01" }] },
    });

    await signIn(1);
    expect(await customerRequest(answer.id)).toEqual({ status: "not_found" });
    expect(await createBooking(input)).toEqual({ ok: false, reason: "key_reused", stations: [] });
  });
});
