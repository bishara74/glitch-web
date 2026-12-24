// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { testEnv } from "../../../tests/e2e/test-env";
import { person, sessionCookieName, sessionEnding } from "@/server/db/testing/fake-session";
import { requestWhatsAppCode, signInWithGoogle, verifyWhatsAppCode } from "./actions";

const { jar, requestHeaders } = vi.hoisted(() => ({
  jar: new Map<string, { value: string; httpOnly?: boolean }>(),
  requestHeaders: vi.fn(),
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));
vi.mock("next/headers", () => ({
  headers: requestHeaders,
  cookies: async () => ({
    getAll: () => [...jar].map(([name, { value }]) => ({ name, value })),
    set: (name: string, value: string, options: { httpOnly?: boolean }) =>
      void jar.set(name, { value, httpOnly: options.httpOnly }),
  }),
}));

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  jar.clear();
  requestHeaders.mockReset().mockResolvedValue(new Headers({ "user-agent": "Chrome" }));
  fetchMock.mockReset().mockImplementation(async () => {
    throw new Error("unexpected request in a stand-in test");
  });
  vi.stubGlobal("fetch", fetchMock);
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  vi.stubEnv("OWNER_EMAILS", "owner@example.test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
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
const user = { ...person, phone: phone.slice(1), phone_confirmed_at: "2026-12-23T17:00:00Z" };
const success = (value: object | boolean) => Response.json(value);
const refusal = (code: string, status: number) =>
  Response.json({ code, message: "refused" }, { status });
const unavailable = { ok: false, error: { code: "sign_in_unavailable" } };

it("uses the shared limit for all spellings of the same WhatsApp number", async () => {
  let hits = 0;
  const keys = new Set<string>();
  fetchMock.mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    const body: Record<string, unknown> = JSON.parse(String(init?.body));
    if (url.pathname.endsWith("/rpc/hit_rate_limit")) {
      expect(body).toMatchObject({ p_limit: 3, p_window: "10 minutes" });
      expect(String(body.p_key)).not.toContain(phone);
      keys.add(String(body.p_key));
      return success(++hits <= 3);
    }
    expect(url.pathname).toBe("/auth/v1/otp");
    expect(body).toMatchObject({ phone, channel: "whatsapp" });
    expect(new Headers(init?.headers).get("apikey")).toBe(
      testEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    );
    return success({});
  });
  for (const spelling of ["0599123456", "+970 599 123 456", "٠٥٩٩١٢٣٤٥٦"]) {
    expect(await requestWhatsAppCode(spelling)).toEqual({ ok: true, data: { phone } });
  }
  expect(await requestWhatsAppCode(phone)).toEqual({
    ok: false,
    error: { code: "code_rate_limited" },
  });
  expect(fetchMock).toHaveBeenCalledTimes(7);
  expect(keys.size).toBe(1);
  expect(jar.size).toBe(0);
});

it("does not send anything if the shared rate-limit lookup fails", async () => {
  fetchMock.mockResolvedValue(refusal("XX000", 400));
  expect(await requestWhatsAppCode(phone)).toEqual(unavailable);
  expect(fetchMock).toHaveBeenCalledOnce();
});

it.each([null, {}, "", "059abc", "+970123456789", "0599;123456"])(
  "rejects an invalid phone (%s) before sending or verifying",
  async (invalid) => {
    const invalidPhone = { ok: false, error: { code: "phone_invalid" } };
    expect(await requestWhatsAppCode(invalid)).toEqual(invalidPhone);
    expect(await verifyWhatsAppCode(invalid, "123456")).toEqual(invalidPhone);
    expect(fetchMock).not.toHaveBeenCalled();
  },
);

it("rejects malformed codes without touching Auth", async () => {
  expect(await verifyWhatsAppCode(phone, "123x56")).toEqual({
    ok: false,
    error: { code: "code_invalid" },
  });
  expect(fetchMock).not.toHaveBeenCalled();
});

function answerVerification(authUser: object = user, profileResponse = success({ id: user.id })) {
  fetchMock.mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/verify") {
      expect(JSON.parse(String(init?.body))).toMatchObject({ phone, token: "123456", type: "sms" });
      expect(new Headers(init?.headers).get("apikey")).toBe(
        testEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      );
      return success({ ...sessionEnding(3600), user: authUser });
    }
    if (url.pathname === "/rest/v1/profiles") {
      if (String(init?.body) === '{"role":"owner"}') {
        expect(jar.has(sessionCookieName)).toBe(true);
        expect(url.searchParams.get("id")).toBe(`eq.${user.id}`);
        expect(url.searchParams.get("deleted_at")).toBe("is.null");
        return new Response(null, { status: 204 });
      }
      expect(jar.size).toBe(0);
      expect(init?.method).toBe("PATCH");
      expect(url.searchParams.get("id")).toBe(`eq.${user.id}`);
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
  answerVerification();
  expect(await verifyWhatsAppCode(phone, "۱۲۳۴۵۶")).toEqual({ ok: true, data: { signedIn: true } });
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(jar.has(sessionCookieName)).toBe(true);
  expect([...jar.values()].every(({ httpOnly }) => httpOnly)).toBe(true);
});

it.each([true, false])(
  "checks the owners list after OTP sign-in (email confirmed: %s)",
  async (confirmed) => {
    answerVerification({
      ...user,
      email: "OWNER@example.test",
      email_confirmed_at: confirmed ? "2026-12-23T17:00:00Z" : undefined,
    });
    expect(await verifyWhatsAppCode(phone, "123456")).toEqual({
      ok: true,
      data: { signedIn: true },
    });
    expect(
      fetchMock.mock.calls.filter(([, init]) => init?.body === '{"role":"owner"}'),
    ).toHaveLength(confirmed ? 1 : 0);
  },
);

it.each([23505, 406])(
  "does not establish a browser session if updating the profile fails (%i)",
  async (status) => {
    answerVerification(
      user,
      refusal(status === 23505 ? "23505" : "PGRST116", status === 23505 ? 409 : 406),
    );
    expect(await verifyWhatsAppCode(phone, "123456")).toEqual(unavailable);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(jar.size).toBe(0);
  },
);

it.each([
  { ...user, phone: "970599123457" },
  { ...user, phone_confirmed_at: null },
  { ...user, id: "fake" },
])(
  "does not update a profile when Auth did not confirm the requested number and a valid identity",
  async (authUser) => {
    answerVerification(authUser);
    expect(await verifyWhatsAppCode(phone, "123456")).toEqual(unavailable);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(jar.size).toBe(0);
  },
);

it("reports a rejected OTP without changing a profile or session", async () => {
  fetchMock.mockResolvedValue(refusal("otp_expired", 403));
  expect(await verifyWhatsAppCode(phone, "123456")).toEqual({
    ok: false,
    error: { code: "code_invalid" },
  });
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(jar.size).toBe(0);
});

it.each(["Instagram", "FBAN/FBIOS", "WhatsApp"])(
  "refuses sign-in inside %s before starting Auth",
  async (ua) => {
    requestHeaders.mockResolvedValue(new Headers({ "user-agent": ua }));
    expect(await signInWithGoogle("/ar")).toEqual(unavailable);
    expect(await requestWhatsAppCode(phone)).toEqual(unavailable);
    expect(await verifyWhatsAppCode(phone, "123456")).toEqual(unavailable);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(jar.size).toBe(0);
  },
);
