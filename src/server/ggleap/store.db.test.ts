// @vitest-environment node
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { onRealStack } from "@/server/db/testing/database";
import { openLocalStack, type Driver } from "@/server/db/testing/drivers";
import { parseLocalApiUrl } from "@/server/db/testing/local-address";
import { createFakeServer } from "../../../tools/fake-ggleap/node-server";
import { getMachines } from "./index";
import { databaseStore, type GgleapStore } from "./store";

// Real stack only: PGlite has no Data API and only one connection, so nothing can race there.
// These calls commit, so the tables are emptied before each test and after the last.
describe.skipIf(!onRealStack)("the store over the Data API", () => {
  let admin: Driver;
  let store: GgleapStore;
  const ggleap = createFakeServer();

  const empty = () =>
    admin.query(`
      delete from private.gg_calls;
      update private.gg_limiter set calls_today = 0, paused_until = null, pause_reason = null;
      update private.gg_auth set jwt = null, fetched_at = null, failure = null,
        lease_id = null, lease_started = null, lease_until = null;`);

  beforeAll(async () => {
    parseLocalApiUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
    // The store does not use these, but the environment is checked as a whole.
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
    await new Promise<void>((resolve) => ggleap.listen(0, "127.0.0.1", resolve));
    const { port } = ggleap.address() as AddressInfo;
    vi.stubEnv("GGLEAP_BASE_URL", `http://127.0.0.1:${port}`);
    vi.stubEnv("GGLEAP_AUTH_TOKEN", "not-used");
    vi.stubEnv("JOB_SECRET", "not-used".repeat(4));
    admin = await openLocalStack();
    store = databaseStore();
  });
  beforeEach(async () => void (await empty()));
  afterAll(async () => {
    if (!admin) return;
    await empty();
    await admin.close();
    ggleap.closeAllConnections();
    ggleap.close();
    vi.unstubAllEnvs();
  });

  it("gives exactly 20 of 30 calls at the same moment a place", async () => {
    const answers = await Promise.all(
      Array.from({ length: 30 }, () => store.takeCall("machines/get-all", "interactive")),
    );
    expect(answers.filter(({ verdict }) => verdict === "ok")).toHaveLength(20);
    const refused = answers.find(({ verdict }) => verdict === "rate_limited");
    expect(refused).toMatchObject({ retry_at: expect.any(Date) as Date });
  });

  it("gives exactly one of 10 callers at the same moment the renewal", async () => {
    const leases = Array.from({ length: 10 }, () => randomUUID());
    const answers = await Promise.all(leases.map((lease) => store.acquireToken(lease)));
    const winner = answers.findIndex(({ verdict }) => verdict === "renew");
    expect(answers.filter(({ verdict }) => verdict === "wait")).toHaveLength(9);
    await store.saveToken(leases[winner] ?? "", "a-token");
    expect(await store.acquireToken(randomUUID())).toEqual({ verdict: "use", jwt: "a-token" });
  });

  it("the live client signs in once over real HTTP, for callers at the same moment", async () => {
    const answers = await Promise.all(
      [getMachines, getMachines].map((get) => get({ priority: "interactive" })),
    );
    expect(answers.map(({ ok }) => ok)).toEqual([true, true]);
    const { rows } = await admin.query("select calls_today::int as calls from private.gg_limiter");
    // One sign-in and two calls.
    expect(rows).toEqual([{ calls: 3 }]);
  });

  it("passes on a failed sign-in, a rejected token and a pause", async () => {
    const lease = randomUUID();
    await store.acquireToken(lease);
    await store.saveToken(lease, "old");
    expect(await store.acquireToken(lease, "old")).toEqual({ verdict: "renew", jwt: null });
    await store.releaseToken(lease, "auth");
    const failed = { verdict: "failed", failure: "auth", retry_at: expect.any(Date) as Date };
    expect(await store.acquireToken(randomUUID())).toEqual(failed);
    await admin.query("update private.gg_auth set lease_until = null");
    await store.acquireToken(lease);
    await store.releaseToken(lease, null);
    expect((await store.acquireToken(randomUUID())).verdict).toBe("renew");
    const until = await store.pause("rate_limited");
    expect(until.getTime()).toBeGreaterThan(Date.now() + 50_000);
    expect(await store.takeCall("machines/get-all", "background")).toEqual({
      verdict: "rate_limited",
      retry_at: until,
    });
  });
});
