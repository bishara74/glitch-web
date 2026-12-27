// @vitest-environment node
// The app's side of the rule that `private.is_own_google_session()` holds in the database.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testEnv } from "../../../tests/e2e/test-env";
import { currentUser } from "./server";
import { cookieValue, person, sessionCookieName, sessionEnding } from "./testing/fake-session";

const { jar } = vi.hoisted(() => ({ jar: new Map<string, string>() }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void (value ? jar.set(name, value) : jar.delete(name)),
  }),
}));

const email = "lina@example.test";
const google = (address?: unknown) => ({ provider: "google", identity_data: { email: address } });
const own = google(email);
const foreign = google("someone.else@example.test");
const account = { ...person, email, email_confirmed_at: "2026-12-26T00:00:00Z" };

beforeEach(() => {
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  // A session that began with Google. Which Google account it was, the token does not say.
  const session = sessionEnding(3600);
  const [header, payload = "", signature] = session.access_token.split(".");
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString()) as object;
  const amr = [{ method: "oauth", timestamp: 1 }];
  const signed = Buffer.from(JSON.stringify({ ...claims, amr })).toString("base64url");
  const access_token = [header, signed, signature].join(".");
  jar.clear();
  jar.set(sessionCookieName, cookieValue({ ...session, access_token }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** Who the app sees, when Supabase describes the account like this. */
async function signedInAs(role: string, user: object) {
  const profile = { id: person.id, role, locale: "en", full_name: "Lina" };
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) =>
    Response.json(String(input).includes("/auth/v1/") ? user : [profile]),
  );
  return (await currentUser())?.role;
}

describe("a Google session of an account", () => {
  it.each<[string, object]>([
    ["its own Google identity", { identities: [own] }],
    ["its own twice", { identities: [own, own] }],
    ["its own and an email identity", { identities: [own, { provider: "email" }] }],
    ["upper case in the account's address", { email: "Lina@Example.TEST", identities: [own] }],
    ["upper case in Google's address", { identities: [google("LINA@example.test")] }],
  ])("lets staff and owners in with %s", async (_name, change) => {
    for (const role of ["staff", "owner", "customer"]) {
      expect(await signedInAs(role, { ...account, ...change })).toBe(role);
    }
  });

  it.each<[string, object]>([
    ["no identities", {}],
    ["no Google identity", { identities: [{ provider: "email", identity_data: { email } }] }],
    ["its own and a foreign one", { identities: [own, foreign] }],
    ["a foreign one and its own", { identities: [foreign, own] }],
    ["only a foreign one", { identities: [foreign] }],
    ["its own and one without an address", { identities: [own, google()] }],
    ["its own and one with an odd address", { identities: [own, google(1)] }],
    ["its own and one without any data", { identities: [own, { provider: "google" }] }],
    ["an address that is not confirmed", { identities: [own], email_confirmed_at: null }],
    ["no address", { identities: [own], email: "" }],
  ])("keeps staff and owners out with %s, and no customer", async (_name, change) => {
    const user = { ...account, ...change };
    for (const role of ["staff", "owner"]) expect(await signedInAs(role, user)).toBeUndefined();
    expect(await signedInAs("customer", user)).toBe("customer");
  });
});
