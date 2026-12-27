// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testEnv } from "../../../tests/e2e/test-env";
import {
  cookieValue,
  person,
  neverAnswers,
  sessionCookieName,
  sessionEnding,
} from "@/server/db/testing/fake-session";
import { issueChallenge } from "./otpChallenge";
import {
  requestEmailCode as beginEmail,
  requestWhatsAppCode as beginWhatsApp,
  signInWithGoogle,
  signOut,
  verifyEmailCode,
  verifyWhatsAppCode,
} from "./actions";

const { jar, requestHeaders, dispatch } = vi.hoisted(() => ({
  jar: new Map<string, { value: string; httpOnly?: boolean }>(),
  requestHeaders: vi.fn(),
  dispatch: [] as Array<() => Promise<void>>,
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
  after: (work: () => Promise<void>) => dispatch.push(work),
}));
vi.mock("next/headers", () => ({
  headers: requestHeaders,
  cookies: async () => ({
    getAll: () => [...jar].map(([name, { value }]) => ({ name, value })),
    set: (name: string, value: string, options: { httpOnly?: boolean }) =>
      void jar.set(name, { value, httpOnly: options.httpOnly }),
  }),
}));

async function requestEmailCode(email: unknown) {
  const result = await beginEmail(email, "challenge-test");
  await Promise.all(dispatch.splice(0).map((send) => send()));
  return result;
}

async function requestWhatsAppCode(phone: unknown) {
  const result = await beginWhatsApp(phone, "challenge-test");
  await Promise.all(dispatch.splice(0).map((send) => send()));
  return result;
}

const fetchMock = vi.fn<typeof fetch>();
const captchaMock = vi.fn<typeof fetch>();

beforeEach(() => {
  jar.clear();
  dispatch.length = 0;
  requestHeaders.mockReset().mockResolvedValue(new Headers({ "user-agent": "Chrome" }));
  fetchMock.mockReset().mockImplementation(async () => {
    throw new Error("unexpected request in a stand-in test");
  });
  captchaMock
    .mockReset()
    .mockImplementation(async () =>
      Response.json({ success: true, hostname: "localhost", action: "account-otp" }),
    );
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    String(input).endsWith("/turnstile/siteverify")
      ? captchaMock(input, init)
      : fetchMock(input, init),
  );
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  vi.stubEnv("VERCEL", "");
  vi.stubEnv("WHATSAPP_OTP_ENABLED", "1");
  vi.stubEnv("TURNSTILE_SECRET_KEY", "test-only-turnstile-secret");
  vi.stubEnv("OWNER_EMAILS", "owner@example.test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The parts of the address that matter, after checking that the action worked. */
async function begin(next?: string) {
  const result = await signInWithGoogle(next);
  if (!result.ok) throw new Error(result.error.code);
  const url = new URL(result.data.url);
  return { url, returnTo: url.searchParams.get("redirect_to") };
}

it("returns Supabase's address for Google, and keeps the other half of the code in a cookie", async () => {
  const { url, returnTo } = await begin("/ar/book?day=1");
  expect(url.origin + url.pathname).toBe("http://localhost:54321/auth/v1/authorize");
  expect(url.searchParams.get("provider")).toBe("google");
  expect(url.searchParams.get("code_challenge_method")).toBe("s256");
  expect(url.searchParams.get("prompt")).toBe("select_account");
  expect(returnTo).toBe("http://localhost:3000/auth/callback?next=%2Far%2Fbook%3Fday%3D1");
  expect([...jar.keys()].some((name) => name.endsWith("-code-verifier"))).toBe(true);
  expect([...jar.values()].every(({ httpOnly }) => httpOnly)).toBe(true);
});

it.each([undefined, "//evil.example", "https://evil.example"])(
  "comes back without a page for %s",
  async (next) => {
    expect((await begin(next)).returnTo).toBe("http://localhost:3000/auth/callback");
  },
);

const phone = "+970599123456";
const phoneChallenge = () => issueChallenge("whatsapp", phone);
const user = { ...person, phone: phone.slice(1), phone_confirmed_at: "2026-12-23T17:00:00Z" };
const success = (value: object | boolean) => Response.json(value);
const refusal = (code: string, status: number) =>
  Response.json({ code, message: "refused" }, { status });
const unavailable = { ok: false, error: { code: "sign_in_unavailable" } };

it("requests WhatsApp delivery with the server key and keeps the page signed out", async () => {
  vi.stubEnv("VERCEL", "1");
  requestHeaders.mockResolvedValue(new Headers({ "x-vercel-forwarded-for": "2001:db8::20" }));
  fetchMock.mockImplementation(async (input) =>
    String(input).endsWith("/rpc/hit_rate_limit") ? success(true) : success({}),
  );
  expect(await requestWhatsAppCode("0599123456")).toEqual({
    ok: true,
    data: { phone, challenge: expect.any(String) },
  });
  expect(fetchMock).toHaveBeenCalledTimes(4);
  const delivery = fetchMock.mock.calls.find(([input]) => String(input).endsWith("/auth/v1/otp"));
  expect(JSON.parse(String(delivery?.[1]?.body))).toMatchObject({
    phone,
    channel: "whatsapp",
    gotrue_meta_security: { captcha_token: "challenge-test" },
  });
  expect(new Headers(delivery?.[1]?.headers).get("apikey")).toBe(testEnv.SUPABASE_SECRET_KEY);
  expect(new Headers(delivery?.[1]?.headers).get("sb-forwarded-for")).toBe("2001:db8::20");
  expect(jar.size).toBe(0);
});

it("refuses both WhatsApp actions while delivery is disabled", async () => {
  vi.stubEnv("WHATSAPP_OTP_ENABLED", "0");
  vi.resetModules();
  const actions = await import("./actions");
  expect(await actions.requestWhatsAppCode(phone, "challenge-test")).toEqual(unavailable);
  expect(await actions.verifyWhatsAppCode(phone, "123456", phoneChallenge())).toEqual(unavailable);
  expect(requestHeaders).not.toHaveBeenCalled();
  expect(captchaMock).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("rejects CAPTCHA before consuming send budgets or dispatching Auth", async () => {
  const invalid = { ok: false, error: { code: "captcha_required" } };
  expect(await beginEmail("customer@example.test", "")).toEqual(invalid);
  expect(captchaMock).not.toHaveBeenCalled();
  captchaMock.mockImplementation(async () =>
    Response.json({ success: true, hostname: "elsewhere.example", action: "account-otp" }),
  );
  expect(await beginEmail("customer@example.test", "bad-captcha")).toEqual(invalid);
  expect(new URLSearchParams(String(captchaMock.mock.calls[0]?.[1]?.body)).get("response")).toBe(
    "bad-captcha",
  );
  expect(fetchMock).not.toHaveBeenCalled();
  expect(dispatch).toEqual([]);
});

it("does not send anything if the shared rate-limit lookup fails", async () => {
  fetchMock.mockResolvedValue(refusal("XX000", 400));
  expect(await requestWhatsAppCode(phone)).toEqual(unavailable);
  expect(fetchMock).toHaveBeenCalledOnce();
});

it.each([null, {}, "", "059abc", "+970123456789", "+12025550123", "0599;123456"])(
  "rejects an invalid phone (%s) before sending or verifying",
  async (invalid) => {
    const invalidPhone = { ok: false, error: { code: "phone_invalid" } };
    expect(await requestWhatsAppCode(invalid)).toEqual(invalidPhone);
    expect(await verifyWhatsAppCode(invalid, "123456", phoneChallenge())).toEqual(invalidPhone);
    expect(fetchMock).not.toHaveBeenCalled();
  },
);

it("rejects malformed codes without touching Auth", async () => {
  expect(await verifyWhatsAppCode(phone, "123x56", phoneChallenge())).toEqual({
    ok: false,
    error: { code: "code_invalid" },
  });
  expect(fetchMock).not.toHaveBeenCalled();
});

function answerVerification(authUser: object = user, profileResponse = success({ id: user.id })) {
  fetchMock.mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/rpc/hit_rate_limit")) return success(true);
    if (url.pathname === "/auth/v1/verify") {
      expect(JSON.parse(String(init?.body))).toMatchObject({ phone, token: "123456", type: "sms" });
      expect(new Headers(init?.headers).get("apikey")).toBe(testEnv.SUPABASE_SECRET_KEY);
      return success({ ...sessionEnding(3600), user: authUser });
    }
    if (url.pathname === "/rest/v1/profiles") {
      expect(jar.size).toBe(0);
      expect(init?.method).toBe("PATCH");
      expect(url.searchParams.get("id")).toBe(`eq.${user.id}`);
      expect(url.searchParams.get("role")).toBe("eq.customer");
      expect(url.searchParams.get("deleted_at")).toBe("is.null");
      expect(JSON.parse(String(init?.body))).toEqual({
        phone_e164: phone,
        phone_verified_at: user.phone_confirmed_at,
      });
      return profileResponse;
    }
    expect(url.pathname).toBe("/auth/v1/user");
    return success(authUser);
  });
}

it("stamps the Auth-confirmed number on its own active profile before setting HttpOnly cookies", async () => {
  vi.stubEnv("VERCEL", "1");
  requestHeaders.mockResolvedValue(new Headers({ "x-vercel-forwarded-for": "2001:db8::15" }));
  answerVerification();
  expect(await verifyWhatsAppCode("+9720599123456", "۱۲۳۴۵۶", phoneChallenge())).toEqual({
    ok: true,
    data: { signedIn: true },
  });
  expect(fetchMock).toHaveBeenCalledTimes(8);
  const verification = fetchMock.mock.calls.find(([input]) => String(input).endsWith("/verify"));
  expect(new Headers(verification?.[1]?.headers).get("sb-forwarded-for")).toBe("2001:db8::15");
  expect(jar.has(sessionCookieName)).toBe(true);
  expect([...jar.values()].every(({ httpOnly }) => httpOnly)).toBe(true);
});

it("refuses owner candidates before writing an OTP session", async () => {
  answerVerification({ ...user, email: "OWNER@example.test" });
  expect(await verifyWhatsAppCode(phone, "123456", phoneChallenge())).toEqual(unavailable);
  expect(fetchMock).toHaveBeenCalledTimes(6);
  expect(jar.size).toBe(0);
});

it("does not establish a browser session if updating the profile fails", async () => {
  answerVerification(user, refusal("PGRST116", 406));
  expect(await verifyWhatsAppCode(phone, "123456", phoneChallenge())).toEqual(unavailable);
  expect(fetchMock).toHaveBeenCalledTimes(7);
  expect(jar.size).toBe(0);
});

it.each(["unverified", "verified", "verified-during-release"] as const)(
  "claims only unverified existing phone assignments (%s)",
  async (conflict) => {
    const other = "1418cd1b-6b59-442f-af0e-2ec5e50a54b4";
    let claims = 0;
    let reads = 0;
    let cleared = false;
    fetchMock.mockImplementation(async (input, init) => {
      const { pathname, searchParams } = new URL(String(input));
      if (pathname.includes("/rpc/")) return success(true);
      if (pathname.endsWith("/verify")) return success({ ...sessionEnding(3600), user });
      if (pathname.endsWith("/user")) return success(user);
      expect(pathname).toBe("/rest/v1/profiles");
      if (init?.method === "GET") {
        const verified =
          conflict === "verified" || (conflict === "verified-during-release" && reads > 0);
        reads += 1;
        expect(searchParams.get("phone_e164")).toBe(`eq.${phone}`);
        return success({ id: other, phone_verified_at: verified ? user.phone_confirmed_at : null });
      }
      if (searchParams.get("id") === `eq.${other}`) {
        expect(searchParams.get("phone_e164")).toBe(`eq.${phone}`);
        expect(searchParams.get("phone_verified_at")).toBe("is.null");
        expect(JSON.parse(String(init?.body))).toEqual({ phone_e164: null });
        cleared = true;
        return new Response(null, { status: 204 });
      }
      claims += 1;
      return claims > 1 && conflict === "unverified"
        ? success({ id: user.id })
        : refusal("23505", 409);
    });
    const result = await verifyWhatsAppCode(phone, "123456", phoneChallenge());
    expect(cleared).toBe(conflict !== "verified");
    expect(result).toEqual(
      conflict === "unverified"
        ? { ok: true, data: { signedIn: true } }
        : { ok: false, error: { code: "phone_already_verified" } },
    );
    expect(jar.has(sessionCookieName)).toBe(conflict === "unverified");
  },
);

it.each([
  { ...user, phone: "970599123457" },
  { ...user, phone: "972599123456" },
  { ...user, phone_confirmed_at: null },
  { ...user, id: "fake" },
])(
  "does not update a profile when Auth did not confirm the requested number and a valid identity",
  async (authUser) => {
    answerVerification(authUser);
    expect(await verifyWhatsAppCode(phone, "123456", phoneChallenge())).toEqual(unavailable);
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(jar.size).toBe(0);
  },
);

it("reports a rejected OTP without changing a profile or session", async () => {
  fetchMock.mockImplementation(async (input) =>
    String(input).endsWith("/rpc/hit_rate_limit") ? success(true) : refusal("otp_expired", 403),
  );
  expect(await verifyWhatsAppCode(phone, "123456", phoneChallenge())).toEqual({
    ok: false,
    error: { code: "code_invalid" },
  });
  expect(fetchMock).toHaveBeenCalledTimes(6);
  expect(jar.size).toBe(0);
});

it.each(["Instagram", "FBAN/FBIOS", "WhatsApp"])(
  "blocks Google but allows in-app OTP requests in %s",
  async (ua) => {
    requestHeaders.mockResolvedValue(new Headers({ "user-agent": ua }));
    fetchMock.mockImplementation(async (input) =>
      String(input).includes("/rpc/") ? success(true) : success({}),
    );
    expect(await signInWithGoogle("/ar")).toEqual({
      ok: false,
      error: { code: "sign_in_embedded" },
    });
    expect(await requestEmailCode("Customer@Example.Test")).toEqual({
      ok: true,
      data: { email: "customer@example.test", challenge: expect.any(String) },
    });
    expect(await requestWhatsAppCode(phone)).toEqual({
      ok: true,
      data: { phone, challenge: expect.any(String) },
    });
  },
);

it("delivers or fails neutrally without provider status and accepts the same email spelling", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  fetchMock.mockImplementation(async (input, init) => {
    if (String(input).includes("/rpc/")) return success(true);
    expect(new URL(String(input)).pathname).toBe("/auth/v1/otp");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      email: "customer@example.test",
      create_user: true,
      gotrue_meta_security: { captcha_token: "challenge-test" },
    });
    return Response.json(
      { code: "customer@example.test", message: "Contains the customer's data" },
      { status: 403, headers: { "x-supabase-api-version": "2024-01-01" } },
    );
  });
  expect(await requestEmailCode(" Customer@Example.Test ")).toEqual({
    ok: true,
    data: { email: "customer@example.test", challenge: expect.any(String) },
  });
  expect(warn).toHaveBeenCalledExactlyOnceWith("OTP provider failure", "unknown");
});

it.each([true, false])(
  "email OTP never stamps phone metadata and permits only customers (%s)",
  async (customer) => {
    const email = "customer@example.test";
    const authUser = { ...user, email, email_confirmed_at: user.phone_confirmed_at };
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname.includes("/rpc/")) return success(true);
      if (url.pathname === "/auth/v1/verify") {
        expect(JSON.parse(String(init?.body))).toMatchObject({
          email,
          token: "123456",
          type: "email",
        });
        return success({ ...sessionEnding(3600), user: authUser });
      }
      if (url.pathname === "/rest/v1/profiles") {
        expect(init?.method).toBe("GET");
        expect(url.searchParams.get("role")).toBe("eq.customer");
        expect(init?.body).toBeUndefined();
        return customer ? success({ id: user.id }) : refusal("PGRST116", 406);
      }
      expect(url.pathname).toBe("/auth/v1/user");
      return success(authUser);
    });
    const result = await verifyEmailCode(email, "123456", issueChallenge("email", email));
    expect(result).toEqual(customer ? { ok: true, data: { signedIn: true } } : unavailable);
    expect(jar.has(sessionCookieName)).toBe(customer);
  },
);

it("does not await or call the provider before the neutral response", async () => {
  fetchMock.mockImplementation(async (input) => {
    expect(String(input)).toContain("/rpc/");
    return success(true);
  });
  const result = await beginEmail("customer@example.test", "challenge-test");
  expect(result).toMatchObject({ ok: true });
  expect(dispatch).toHaveLength(1);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

describe("signing out", () => {
  const secret = { value: "A".repeat(43) };
  const signedIn = () => {
    jar.set(sessionCookieName, { value: cookieValue(sessionEnding(3600)) });
    jar.set("glitch-browser", secret);
  };

  it("ends this browser's session only, and keeps the browser's booking secret", async () => {
    signedIn();
    fetchMock.mockImplementation(async () => new Response(null, { status: 204 }));
    expect(await signOut()).toEqual({ ok: true, data: { signedOut: true } });
    expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual([
      `${testEnv.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/logout?scope=local`,
    ]);
    expect(jar.get(sessionCookieName)?.value).toBe("");
    expect(jar.get("glitch-browser")).toBe(secret);
  });

  it("is fine without a session, and with one that Supabase no longer knows", async () => {
    expect(await signOut()).toMatchObject({ ok: true });
    signedIn();
    fetchMock.mockImplementation(async () => refusal("session_not_found", 403));
    expect(await signOut()).toMatchObject({ ok: true });
    expect(jar.get(sessionCookieName)?.value).toBe("");
  });

  it("works without an answer from Supabase, because this browser forgets the session", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.useFakeTimers();
    try {
      for (const lost of [neverAnswers, () => Promise.reject(new TypeError("fetch failed"))]) {
        signedIn();
        fetchMock.mockImplementation(lost);
        const answer = signOut();
        await vi.advanceTimersByTimeAsync(5000);
        expect(await answer).toMatchObject({ ok: true });
        expect(jar.get(sessionCookieName)?.value).toBe("");
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("never throws, and says when the session is still there", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // An old session that Supabase is too busy to renew keeps its cookie.
    const old = { value: cookieValue(sessionEnding(-10)) };
    jar.set(sessionCookieName, old);
    fetchMock.mockImplementation(async () => refusal("over_request_rate_limit", 429));
    expect(await signOut()).toEqual(unavailable);
    expect(jar.get(sessionCookieName)).toBe(old);
  });
});
