// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { testEnv } from "../../../tests/e2e/test-env";
import { promoteListedOwner } from "./owners";
import { currentUser, userClient } from "./server";
import { adminClient } from "./admin";
import { linkGoogle, onRealStack } from "./testing/database";
import { openLocalStack } from "./testing/drivers";
import { parseLocalApiUrl } from "./testing/local-address";

const { jar, listed } = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  listed: `${crypto.randomUUID()}@example.test`,
}));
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

// Real stack only: PGlite has no Auth server. The accounts are deleted afterwards.
describe.skipIf(!onRealStack)("the session clients on a real Supabase stack", () => {
  const password = randomUUID();
  const accounts: { id: string; email: string }[] = [];

  beforeAll(async () => {
    parseLocalApiUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
    // Fills in what the stack does not provide.
    for (const [name, value] of Object.entries(testEnv)) process.env[name] ||= value;
    process.env.OWNER_EMAILS = listed;
    for (const email of [listed, `${randomUUID()}@example.test`]) {
      const { data, error } = await adminClient().auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });
      if (error) throw error;
      accounts.push({ id: data.user.id, email });
    }
  });
  afterAll(async () => {
    for (const { id } of accounts) await adminClient().auth.admin.deleteUser(id);
  });
  beforeEach(() => jar.clear());

  /** Local stacks accept a password. The app itself never uses one. */
  async function signIn(which: 0 | 1) {
    const email = accounts[which]?.email ?? "";
    const { data, error } = await (await userClient()).auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  }

  it("knows a signed-in person, and nobody without a session", async () => {
    expect(await currentUser()).toBeNull();
    const { user } = await signIn(1);
    expect(await currentUser()).toEqual({
      id: user.id,
      role: "customer",
      locale: "ar",
      full_name: null,
    });
  });

  it("does not believe a cookie whose token was changed to another person's id", async () => {
    const { session } = await signIn(1);
    const [header, payload = "", signature] = session.access_token.split(".");
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString()) as object;
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const forged = [header, encode({ ...claims, sub: accounts[0]?.id }), signature].join(".");
    const names = [...jar.keys()];
    const name = names[0]?.replace(/\.\d+$/, "") ?? "";
    jar.clear();
    jar.set(name, `base64-${encode({ ...session, access_token: forged })}`);
    expect(await currentUser()).toBeNull();
  });

  it("acts under the access rules", async () => {
    const { user } = await signIn(1);
    const { data } = await (await userClient()).from("profiles").select("id");
    expect(data).toEqual([{ id: user.id }]);
  });

  it("makes only the listed person an owner, and never takes the role away", async () => {
    const { user: other } = await signIn(1);
    await promoteListedOwner(other);
    expect((await currentUser())?.role).toBe("customer");

    await adminClient().from("profiles").update({ role: "owner" }).eq("id", other.id);
    await promoteListedOwner(other);
    expect(await currentUser()).toBeNull();

    const { user: owner } = await signIn(0);
    await promoteListedOwner(owner);
    const { data } = await adminClient()
      .from("profiles")
      .select("role")
      .eq("id", owner.id)
      .single();
    expect(data?.role).toBe("owner");
    expect(await currentUser()).toBeNull();
  });

  it("gives staff rights to a session of their own Google account only, and keeps them when the token is renewed", async () => {
    const { id, email } = accounts[1] ?? { id: "", email: "" };
    await adminClient().from("profiles").update({ role: "staff" }).eq("id", id);
    /** What the database shows this session, and how Supabase says it began. */
    async function session() {
      const client = await userClient();
      const [settings, own, claims] = [
        await client.from("settings").select("id"),
        await client.from("profiles").select("id").eq("id", id),
        await client.auth.getClaims(),
      ];
      return {
        settings: settings.data?.length,
        own: own.data?.length,
        inTheApp: (await currentUser())?.role,
        methods: claims.data?.claims.amr?.map((e) => (typeof e === "string" ? e : e.method)),
      };
    }

    const { data: link, error } = await adminClient().auth.admin.generateLink({
      type: "magiclink",
      email,
    });
    if (error) throw error;
    const token = link.properties.email_otp;
    const byCode = await (await userClient()).auth.verifyOtp({ email, token, type: "email" });
    expect(byCode.error).toBeNull();
    expect(await session()).toEqual({ settings: 0, own: 1, inTheApp: undefined, methods: ["otp"] });

    jar.clear();
    await signIn(1);
    expect(await session()).toEqual({
      settings: 0,
      own: 1,
      inTheApp: undefined,
      methods: ["password"],
    });

    // Stands in for Google: Supabase's own record of how this session began.
    const { data: current } = await (await userClient()).auth.getClaims();
    const stack = await openLocalStack();
    try {
      const { count } = await stack.query(
        `update auth.mfa_amr_claims set authentication_method = 'oauth'
         where session_id = $1`,
        [current?.claims.session_id],
      );
      expect(count).toBe(1);
      const refused = { settings: 0, own: 1, inTheApp: undefined, methods: ["oauth"] };
      const allowed = { ...refused, settings: 1, inTheApp: "staff" };
      const renew = async () => (await (await userClient()).auth.refreshSession()).error;

      // No Google account is linked yet.
      expect(await renew()).toBeNull();
      expect(await session()).toEqual(refused);
      await linkGoogle(stack.query, id, email);
      for (let renewal = 1; renewal <= 2; renewal++) {
        expect(await renew()).toBeNull();
        expect(await session()).toEqual(allowed);
      }
      // A second one, with another address, ends the rights at once.
      await linkGoogle(stack.query, id, `${randomUUID()}@example.test`);
      expect(await session()).toEqual(refused);
    } finally {
      await stack.close();
    }
    await adminClient().from("profiles").update({ role: "customer" }).eq("id", id);
  });

  it("counts a person whose profile is deleted as nobody", async () => {
    const { user } = await signIn(1);
    const deleted_at = new Date().toISOString();
    await adminClient().from("profiles").update({ deleted_at }).eq("id", user.id);
    expect(await currentUser()).toBeNull();
  });

  it("does not make a deleted profile an owner again", async () => {
    const { user } = await signIn(0);
    const deleted = { role: "customer", deleted_at: new Date().toISOString() } as const;
    await adminClient().from("profiles").update(deleted).eq("id", user.id);
    await promoteListedOwner(user);
    const { data } = await adminClient().from("profiles").select("role").eq("id", user.id).single();
    expect(data).toEqual({ role: "customer" });
  });
});
