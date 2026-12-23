import { afterEach, describe, expect, it, vi } from "vitest";
import { isSupabaseSecret, refuseSecretKeyInBrowser } from "./supabase-key";

const NAME = "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY";

/** An old-style Supabase key: a JWT whose payload names a role. */
function jwtFor(role: string): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "HS256" })}.${part({ role })}.fake-signature`;
}

const secrets = [
  "sb_secret_fake",
  " sb_secret_fake\n",
  '"sb_secret_fake"',
  "SUPABASE_SECRET_KEY=sb_secret_fake",
  jwtFor("service_role"),
  `"${jwtFor("service_role")}"`,
  `SUPABASE_SERVICE_ROLE_KEY=${jwtFor("service_role")}`,
  `old.${jwtFor("anon")} ${jwtFor("service_role")}`,
];
const harmless = [
  "",
  "sb_publishable_fake",
  '"sb_publishable_fake"',
  jwtFor("anon"),
  `KEY=${jwtFor("anon")}`,
  "not.a.jwt",
  "a.bnVsbA.c",
];

describe("the check for a secret key in the browser's code", () => {
  it.each(secrets)("refuses a secret key (%#) and names the variable, never the key", (key) => {
    expect(isSupabaseSecret(key)).toBe(true);
    expect(() => refuseSecretKeyInBrowser(key)).toThrow(NAME);
    expect(() => refuseSecretKeyInBrowser(key)).not.toThrow(key.trim());
  });

  it.each([undefined, ...harmless])("lets %j through", (key) => {
    expect(() => refuseSecretKeyInBrowser(key)).not.toThrow();
  });
});

describe("next.config.ts", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("stops on a secret key", async () => {
    vi.stubEnv(NAME, "sb_secret_fake");
    await expect(import("../../next.config")).rejects.toThrow(NAME);
  });

  it("loads without a key", async () => {
    vi.stubEnv(NAME, undefined);
    await expect(import("../../next.config")).resolves.toHaveProperty("default");
  });
});
