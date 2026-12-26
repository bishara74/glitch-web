import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testEnv, webServerEnv } from "../../tests/e2e/test-env";
import { parseServerEnv, serverEnvNames } from "./env";

const valid = {
  NEXT_PUBLIC_SITE_URL: "https://site.example.test",
  NEXT_PUBLIC_SUPABASE_URL: "https://db.example.test",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fake-publishable",
  SUPABASE_SECRET_KEY: "fake-supabase",
  GGLEAP_BASE_URL: "https://ggleap.example.test/production",
  GGLEAP_AUTH_TOKEN: "fake-ggleap",
  JOB_SECRET: "j".repeat(32),
};
const requiredNames = Object.keys(valid);

/** An old-style Supabase key: a JWT whose payload names a role. */
function jwtFor(role: string): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "HS256" })}.${part({ role })}.fake-signature`;
}

function failure(source: Record<string, string | undefined>): Error {
  try {
    parseServerEnv(source);
  } catch (error) {
    if (error instanceof Error) return error;
  }
  throw new Error("expected parseServerEnv to throw an Error");
}

describe("parseServerEnv", () => {
  it("returns the values, with defaults for the optional ones", () => {
    expect(parseServerEnv(valid)).toEqual({
      ...valid,
      OWNER_EMAILS: [],
      FAKE_GGLEAP: "0",
      WHATSAPP_OTP_ENABLED: "0",
      TURNSTILE_SITE_KEY: "",
      TURNSTILE_SECRET_KEY: "",
      VERCEL_ENV: undefined,
    });
  });

  it("returns only the variables it knows", () => {
    expect(parseServerEnv({ ...valid, PATH: "/bin" })).not.toHaveProperty("PATH");
  });

  it.each(requiredNames)("names %s when it is missing", (name) => {
    expect(failure({ ...valid, [name]: undefined }).message).toContain(`${name} is missing`);
  });

  it.each(["", "   ", "\n"])("counts %j as missing", (blank) => {
    expect(failure({ ...valid, JOB_SECRET: blank }).message).toContain("JOB_SECRET is missing");
  });

  it("uses the defaults when optional variables are empty", () => {
    const env = parseServerEnv({ ...valid, OWNER_EMAILS: "", FAKE_GGLEAP: "", VERCEL_ENV: "" });
    expect(env).toMatchObject({ OWNER_EMAILS: [], FAKE_GGLEAP: "0", WHATSAPP_OTP_ENABLED: "0" });
    expect(env.VERCEL_ENV).toBeUndefined();
  });

  it("trims the spaces and line breaks that come with pasting", () => {
    expect(parseServerEnv({ ...valid, GGLEAP_AUTH_TOKEN: " fake-ggleap\n" })).toMatchObject({
      GGLEAP_AUTH_TOKEN: "fake-ggleap",
    });
  });

  it.each([
    ["NEXT_PUBLIC_SITE_URL", "site.example.test"],
    ["NEXT_PUBLIC_SITE_URL", "javascript:alert(1)"],
    ["NEXT_PUBLIC_SUPABASE_URL", "not a url"],
    ["GGLEAP_BASE_URL", "ftp://ggleap.example.test"],
    ["GGLEAP_BASE_URL", "http://ggleap.example.test"],
    ["GGLEAP_BASE_URL", "http://localhost.example.test"],
    ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_secret_fake"],
    ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", jwtFor("service_role")],
    ["JOB_SECRET", "j".repeat(31)],
    ["OWNER_EMAILS", "owner@example.test,not-an-email"],
    ["FAKE_GGLEAP", "true"],
    ["WHATSAPP_OTP_ENABLED", "true"],
    ["VERCEL_ENV", "Production"],
  ])("rejects a malformed %s (%s)", (name, value) => {
    const { message } = failure({ ...valid, [name]: value });
    expect(message).toContain(`${name} must`);
    expect(message.match(/^- /gm)).toHaveLength(1);
  });

  it.each([jwtFor("anon"), "not.a.jwt", "a.bnVsbA.c"])(
    "accepts a publishable key that does not say service_role (%s)",
    (key) => {
      const source = { ...valid, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key };
      expect(() => parseServerEnv(source)).not.toThrow();
    },
  );

  it("accepts plain http for ggLeap on this computer, where the fake runs", () => {
    const GGLEAP_BASE_URL = "http://localhost:4010/api";
    expect(parseServerEnv({ ...valid, GGLEAP_BASE_URL })).toMatchObject({ GGLEAP_BASE_URL });
  });

  it("reads OWNER_EMAILS as a lower-cased list and ignores stray commas", () => {
    const env = parseServerEnv({ ...valid, OWNER_EMAILS: " A@Example.test, b@example.test,," });
    expect(env.OWNER_EMAILS).toEqual(["a@example.test", "b@example.test"]);
  });

  it("refuses the fake ggLeap in production", () => {
    const { message } = failure({ ...valid, FAKE_GGLEAP: "1", VERCEL_ENV: "production" });
    expect(message).toContain("FAKE_GGLEAP must not be 1 when VERCEL_ENV is production");
  });

  it.each(["preview", "development", undefined])("allows the fake when VERCEL_ENV is %s", (at) => {
    expect(parseServerEnv({ ...valid, FAKE_GGLEAP: "1", VERCEL_ENV: at }).FAKE_GGLEAP).toBe("1");
  });

  it("lists every problem at once, one line each", () => {
    const { message } = failure({
      ...valid,
      SUPABASE_SECRET_KEY: undefined,
      GGLEAP_AUTH_TOKEN: "",
      JOB_SECRET: "short",
      FAKE_GGLEAP: "1",
      VERCEL_ENV: "production",
    });
    expect(message.split("\n").slice(1)).toEqual([
      "- SUPABASE_SECRET_KEY is missing",
      "- GGLEAP_AUTH_TOKEN is missing",
      "- JOB_SECRET must be at least 32 characters",
      "- FAKE_GGLEAP must not be 1 when VERCEL_ENV is production",
    ]);
  });

  it("never puts a value in the error, its stack or its properties", () => {
    const malformed = Object.fromEntries(
      [...requiredNames, "OWNER_EMAILS", "FAKE_GGLEAP", "VERCEL_ENV"].map((name, i) => [
        name,
        `leak${i}`,
      ]),
    );
    const source = { ...malformed, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_secret_leak" };
    const error = failure(source);
    const everything = [error.message, error.stack, JSON.stringify(error), String(error.cause)];
    expect(error.message).toContain("JOB_SECRET");
    expect(everything.join("\n")).not.toMatch(/leak/);
  });

  it("accepts the values the browser tests start the server with", () => {
    expect(() => parseServerEnv(testEnv)).not.toThrow();
  });
});

describe("webServerEnv, the values the browser tests start the server with", () => {
  const shell = {
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "from-the-shell",
    SUPABASE_SECRET_KEY: "from-the-shell",
    GGLEAP_AUTH_TOKEN: "from-the-shell",
  };

  it("covers every variable the app knows, so none comes from a shell or an env file", () => {
    expect(Object.keys(testEnv).sort()).toEqual([...serverEnvNames].sort());
  });

  it.each(["http://localhost:54321", "http://127.0.0.1:54321", "http://[::1]:54321"])(
    "accepts the local Supabase address %s",
    (NEXT_PUBLIC_SUPABASE_URL) => {
      const env = webServerEnv({ ...shell, NEXT_PUBLIC_SUPABASE_URL, SUPABASE_LOCAL: "1" });
      expect(env).toMatchObject({ NEXT_PUBLIC_SUPABASE_URL });
    },
  );

  it.each([
    "https://leak.supabase.co",
    "http://localhost.leak.test",
    "http://localhost@leak.test",
    "leak",
    "",
    undefined,
  ])("refuses the Supabase address %j without printing a value", (address) => {
    const source = {
      NEXT_PUBLIC_SUPABASE_URL: address,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "leak-publishable",
      SUPABASE_SECRET_KEY: "leak-secret",
      SUPABASE_LOCAL: "1",
    };
    let error: unknown;
    try {
      webServerEnv(source);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toContain("NEXT_PUBLIC_SUPABASE_URL must be on this computer");
    expect(`${String(error)} ${JSON.stringify(error)}`).not.toContain("leak");
  });

  it.each([undefined, "", "0", "true"])("ignores the shell when SUPABASE_LOCAL is %j", (flag) => {
    expect(webServerEnv({ ...shell, SUPABASE_LOCAL: flag })).toEqual(testEnv);
  });

  it("keeps only the shell's three Supabase values when SUPABASE_LOCAL is 1", () => {
    expect(webServerEnv({ ...shell, SUPABASE_LOCAL: "1" })).toEqual({
      ...testEnv,
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "from-the-shell",
      SUPABASE_SECRET_KEY: "from-the-shell",
    });
  });

  it("makes the server refuse a missing local value instead of finding it in .env.local", () => {
    const env = webServerEnv({ ...shell, SUPABASE_SECRET_KEY: undefined, SUPABASE_LOCAL: "1" });
    expect(env.SUPABASE_SECRET_KEY).toBe("");
    expect(failure(env).message).toContain("SUPABASE_SECRET_KEY is missing");
  });
});

describe("serverEnv", () => {
  beforeEach(() => {
    vi.resetModules();
    for (const [name, value] of Object.entries(valid)) vi.stubEnv(name, value);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("does not read the environment until it is called, then keeps the first good result", async () => {
    vi.stubEnv("JOB_SECRET", "");
    const fresh = await import("./env");
    expect(() => fresh.serverEnv()).toThrow("JOB_SECRET is missing");

    vi.stubEnv("JOB_SECRET", valid.JOB_SECRET);
    const first = fresh.serverEnv();
    vi.stubEnv("JOB_SECRET", "");
    expect(fresh.serverEnv()).toBe(first);
  });
});
