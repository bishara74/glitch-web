// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { googleAmr, insertGoogleAccount, onRealStack } from "./testing/database";
import { openLocalStack, type Driver } from "./testing/drivers";
import { parseLocalApiUrl } from "./testing/local-address";

// Real stack only: PGlite has no Auth server, no Data API and only one connection.
// These tests commit what they write, because other connections must see it, and delete it after.
describe.skipIf(!onRealStack)("on a real Supabase stack", () => {
  let admin: Driver;
  let api: string;

  beforeAll(async () => {
    api = parseLocalApiUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
    admin = await openLocalStack();
  });
  afterAll(async () => admin?.close());

  it("an account made by the Auth server gets its profile", async () => {
    const users = (path: string, init: RequestInit) =>
      fetch(`${api}/auth/v1/admin/users${path}`, {
        ...init,
        headers: {
          apikey: process.env.SUPABASE_SECRET_KEY ?? "",
          "Content-Type": "application/json",
        },
      });
    const account = { email: `${randomUUID()}@example.test`, user_metadata: { full_name: "Lina" } };
    const created = await users("", { method: "POST", body: JSON.stringify(account) });
    expect(created.status).toBe(200);
    const { id } = (await created.json()) as { id: string };
    try {
      const sql = "select full_name, role::text from public.profiles where id = $1";
      expect((await admin.query(sql, [id])).rows).toEqual([
        { full_name: "Lina", role: "customer" },
      ]);
    } finally {
      expect((await users(`/${id}`, { method: "DELETE" })).ok).toBe(true);
    }
  });

  it("a visitor reads zones and public settings through the Data API, but no profiles", async () => {
    const visit = (path: string) =>
      fetch(`${api}/rest/v1/${path}`, {
        headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "" },
      });
    const zones = await visit("zones?select=id");
    expect(zones.status).toBe(200);
    const publicZones = await zones.json();
    expect(publicZones).toHaveLength(7);
    expect(publicZones).toContainEqual({ id: "racing" });
    const settings = await visit("settings_public");
    expect(settings.status).toBe(200);
    expect(await settings.json()).toMatchObject([
      { race_min_booking_minutes: 30, race_max_booking_minutes: 180, race_slot_step_minutes: 30 },
    ]);
    for (const table of ["profiles", "settings"]) {
      const answer = await visit(table);
      expect(answer.status).toBe(401);
      expect(await answer.json()).toMatchObject({ code: "42501" });
    }
  });

  it("two owners demoting each other at the same moment leave one owner", async () => {
    const [first, second] = [randomUUID(), randomUUID()];
    const connections: Driver[] = [];

    /** A connection inside a transaction, signed in as this owner. */
    async function signIn(id: string): Promise<Driver> {
      const connection = await openLocalStack();
      connections.push(connection);
      await connection.query("begin");
      const claims = JSON.stringify({ sub: id, role: "authenticated", amr: googleAmr });
      await connection.query("select set_config('request.jwt.claims', $1, true)", [claims]);
      await connection.query("set local role authenticated");
      return connection;
    }

    try {
      for (const id of [first, second]) await insertGoogleAccount(admin.query, id);
      await admin.query("update public.profiles set role = 'owner' where id in ($1, $2)", [
        first,
        second,
      ]);
      const [one, two] = [await signIn(first), await signIn(second)];
      const { rows } = await two.query<{ pid: number }>("select pg_backend_pid() as pid");
      const demote = "select public.set_profile_role($1, 'customer')";

      await one.query(demote, [second]);
      const answer = two.query(demote, [first]).then(
        () => "allowed",
        (error: { code?: string }) => error.code,
      );
      // The second owner must really be waiting for the first before the first one commits.
      const waiting = "select cardinality(pg_blocking_pids($1)) > 0 as blocked";
      await expect
        .poll(async () => (await admin.query(waiting, [rows[0]?.pid])).rows, { timeout: 4000 })
        .toEqual([{ blocked: true }]);
      await one.query("commit");
      expect(await answer).toBe("42501");
      await two.query("rollback");

      const left = "select id from public.profiles where role = 'owner' and id in ($1, $2)";
      expect((await admin.query(left, [first, second])).rows).toEqual([{ id: first }]);
    } finally {
      await Promise.all(connections.map((connection) => connection.close()));
      await admin.query("delete from auth.users where id in ($1, $2)", [first, second]);
    }
  });
});
