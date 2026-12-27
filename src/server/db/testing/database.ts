import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach } from "vitest";
import { openLocalStack, openPglite, type Driver, type QueryResult } from "./drivers";

/** True under `pnpm test:db`, where the tests run on a real Supabase stack. */
export const onRealStack = process.env.DB_TESTS_ON === "supabase";

export type Role = "customer" | "staff" | "owner";
/** `amr` is how the person signed in, as the token says it. Left out, they came through Google. */
export type Person = { id: string; amr?: unknown };
/** Who runs a statement: a visitor, our server code, or a signed-in person. */
export type Actor = "anonymous" | "server" | Person;

export interface TestDatabase {
  /** Runs as the database's admin, past every access rule. For setting up and checking. */
  admin<Row>(sql: string, params?: unknown[]): Promise<QueryResult<Row>>;
  /** Runs as the Data API would for this person. A refused statement leaves the test usable. */
  as<Row>(actor: Actor, sql: string, params?: unknown[]): Promise<QueryResult<Row>>;
  /** Adds a sign-in account, whose profile the database makes, and gives it a role. */
  createPerson(role?: Role, userMetadata?: Record<string, unknown>): Promise<Person>;
}

/** What Supabase writes into the token of a session that began with Google. */
export const googleAmr = [{ method: "oauth", timestamp: 1_798_000_000 }];

type Run = (sql: string, params: unknown[]) => Promise<unknown>;

/** Links a Google account to a sign-in account. Without an address, Google gave none. */
export async function linkGoogle(run: Run, userId: string, email?: string): Promise<void> {
  const sub = randomUUID();
  await run(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
     values ($1, $2, $3::jsonb, 'google', now(), now())`,
    [sub, userId, JSON.stringify({ sub, email })],
  );
}

/** A sign-in account as Google makes one: a confirmed address, and a Google identity with it. */
export async function insertGoogleAccount(run: Run, id: string, userMetadata: object = {}) {
  const email = `${id}@example.test`;
  await run(
    `insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data)
     values ($1, 'authenticated', 'authenticated', $2, now(), $3::jsonb)`,
    [id, email, JSON.stringify(userMetadata)],
  );
  await linkGoogle(run, id, email);
}

function sessionFor(actor: Actor): { role: string; claims: string } {
  if (actor === "anonymous") return { role: "anon", claims: '{"role":"anon"}' };
  if (actor === "server") return { role: "service_role", claims: '{"role":"service_role"}' };
  // `amr: undefined` is a token without the claim.
  const amr = "amr" in actor ? actor.amr : googleAmr;
  return {
    role: "authenticated",
    claims: JSON.stringify({ sub: actor.id, role: "authenticated", amr }),
  };
}

/** Opens one database for the test file, and undoes each test's changes. */
export function setUpTestDatabase(): TestDatabase {
  let driver: Driver | undefined;

  function open(): Driver {
    if (!driver) throw new Error("The test database is only open inside a test.");
    return driver;
  }

  beforeAll(async () => {
    driver = onRealStack ? await openLocalStack() : await openPglite();
  }, 60_000);
  afterAll(async () => driver?.close());
  beforeEach(async () => void (await open().query("begin")));
  afterEach(async () => void (await open().query("rollback")));

  async function admin<Row>(sql: string, params?: unknown[]) {
    return open().query<Row>(sql, params);
  }

  async function as<Row>(actor: Actor, sql: string, params?: unknown[]) {
    const { role, claims } = sessionFor(actor);
    await admin("savepoint actor");
    try {
      await admin("select set_config('request.jwt.claims', $1, true)", [claims]);
      await admin(`set local role ${role}`);
      const result = await admin<Row>(sql, params);
      await admin("set local role none");
      await admin("select set_config('request.jwt.claims', '', true)");
      await admin("release savepoint actor");
      return result;
    } catch (error) {
      // Also puts back the role and the claims.
      await admin("rollback to savepoint actor");
      throw error;
    }
  }

  async function createPerson(role: Role = "customer", userMetadata: object = {}) {
    const id = randomUUID();
    await insertGoogleAccount(admin, id, userMetadata);
    if (role !== "customer") {
      await admin("update public.profiles set role = $2::public.user_role where id = $1", [
        id,
        role,
      ]);
    }
    return { id };
  }

  return { admin, as, createPerson };
}
