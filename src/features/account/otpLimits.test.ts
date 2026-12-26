// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { testEnv } from "../../../tests/e2e/test-env";
import { otpClientAddress } from "./otpLimits";
import { issueChallenge } from "./otpChallenge";
import { requestCode, verifyCode } from "./whatsapp";

const dispatch = vi.hoisted(() => [] as Array<() => Promise<void>>);
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (work: () => Promise<void>) => dispatch.push(work),
}));

async function requestPhone(raw: string, ip: string | undefined) {
  const result = await requestCode(raw, ip, "whatsapp", "challenge-test");
  await Promise.all(dispatch.splice(0).map((send) => send()));
  return result;
}
const verifyPhone = (raw: string, token: string, ip: string | undefined) =>
  verifyCode(
    raw,
    token,
    issueChallenge("whatsapp", raw === otherRoute ? phone : raw),
    ip,
    "whatsapp",
  );

const phone = "+970599123456";
const otherRoute = "+972599123456";
const address = "198.51.100.11";
const otherAddress = "198.51.100.12";

const failure = (code: string) => ({ ok: false, error: { code } });
const refusal = (code: string, status: number) =>
  Response.json(
    { code, message: "Refused" },
    { status, headers: { "x-supabase-api-version": "2024-01-01" } },
  );

type Hit = { p_key: string; p_limit: number; p_window: string };

function mockEndpoints(
  answer: (path: string) => Response | Promise<Response> = () => Response.json({}),
  blocked?: string,
) {
  const balances = new Map<string, number>();
  const hits: Hit[] = [];
  const auth: Array<{ path: string; phone: string }> = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const { pathname } = new URL(input);
    if (pathname === "/turnstile/siteverify")
      return Response.json({ success: true, hostname: "localhost", action: "account-otp" });
    if (pathname === "/rest/v1/rpc/hit_rate_limit") {
      const hit: Hit = JSON.parse(String(init?.body));
      hits.push(hit);
      if (blocked && hit.p_key.includes(`:${blocked}:`)) return Response.json(false);
      expect(hit.p_key).toMatch(/^(account|whatsapp|email)-otp:[a-z-]+:[\da-f]{64}(?::[123])?$/);
      if (hit.p_limit === 0) {
        expect(hit.p_window).toBe("0 seconds");
        balances.delete(hit.p_key);
        return Response.json(false);
      }
      expect(hit.p_window).toBe("10 minutes");
      const used = balances.get(hit.p_key) ?? 0;
      if (used >= hit.p_limit) return Response.json(false);
      balances.set(hit.p_key, used + 1);
      return Response.json(true);
    }
    expect(pathname).toMatch(/^\/auth\/v1\/(otp|verify)$/);
    auth.push({ path: pathname, phone: JSON.parse(String(init?.body)).phone });
    return answer(pathname);
  });
  return { hits, auth };
}

beforeEach(() => {
  dispatch.length = 0;
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  vi.stubEnv("VERCEL", "");
  vi.stubEnv("TURNSTILE_SECRET_KEY", "test-only-turnstile-secret");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("uses only the trusted Vercel header for a valid single ingress address", () => {
  const headers = new Headers({
    "x-forwarded-for": "192.0.2.1",
    "x-real-ip": "192.0.2.2",
    "x-vercel-forwarded-for": address,
  });
  expect(otpClientAddress(headers)).toBe("unattributed");
  vi.stubEnv("VERCEL", "1");
  expect(otpClientAddress(headers)).toBe(address);
  headers.set("x-vercel-forwarded-for", "2001:0DB8:0000:0000:0000:0000:0000:0001");
  expect(otpClientAddress(headers)).toBe("2001:db8::1");
  headers.set("x-vercel-forwarded-for", `${address}, 192.0.2.1`);
  expect(otpClientAddress(headers)).toBeUndefined();
  headers.delete("x-vercel-forwarded-for");
  expect(otpClientAddress(headers)).toBeUndefined();
});

it("shares an IPv6 /64 budget without restricting other prefixes", async () => {
  const { auth } = mockEndpoints();
  for (let n = 0; n < 12; n++)
    expect((await requestPhone(`+9705991234${n + 10}`, `2001:db8:0:42::${n + 10}`)).ok).toBe(true);
  expect(await requestPhone(phone, "2001:db8:0:42::ff")).toEqual(failure("code_rate_limited"));
  expect((await requestPhone(phone, "2001:db8:0:43::ff")).ok).toBe(true);
  expect(auth).toHaveLength(13);
});

it("enforces site-wide send and verify caps before calling Auth", async () => {
  const send = mockEndpoints(undefined, "send-site");
  expect(await requestPhone(phone, address)).toEqual(failure("code_rate_limited"));
  expect(send.auth).toEqual([]);
  const verify = mockEndpoints(undefined, "verify-site");
  expect(await verifyPhone(phone, "123456", address)).toEqual(failure("code_verify_limited"));
  expect(verify.auth).toEqual([]);
});

it("caps one address and recipient pair before the higher recipient cap", async () => {
  const { auth } = mockEndpoints(() => refusal("otp_expired", 403));
  for (let n = 0; n < 8; n++)
    expect(await verifyPhone(phone, "123456", `2001:db8::${n + 10}`)).toEqual(
      failure("code_invalid"),
    );
  expect(await verifyPhone(phone, "123456", "2001:db8::42")).toEqual(
    failure("code_verify_limited"),
  );
  expect(await verifyPhone(phone, "123456", "2001:db9::42")).toEqual(failure("code_invalid"));
  expect(auth).toHaveLength(9);
});

it.each([
  ["0599123456", phone],
  ["٠٥٩٩١٢٣٤٥٦", phone],
  ["\u2067\u200e۰۰۹۷۰ (۰۵۹۹) ۱۲۳-۴۵۶\u2069", phone],
  ["970599123456", phone],
  ["+9700599123456", phone],
  ["00972599123456", phone],
  ["9720599123456", phone],
  ["+9720599123456", phone],
  ["+9720561234567", "+970561234567"],
  ["+9720521234567", "+972521234567"],
  ["+9700521234567", "+970521234567"],
  ["0521234567", "+972521234567"],
])("sends %s to the normalized destination %s", async (raw, expected) => {
  const { auth } = mockEndpoints();
  expect(await requestPhone(raw, address)).toEqual({
    ok: true,
    data: { recipient: expected, challenge: expect.any(String) },
  });
  expect(auth).toEqual([{ path: "/auth/v1/otp", phone: expected }]);
});

it("sets a shared three-delivery ceiling for concurrent sends across routes and clients", async () => {
  const { hits, auth } = mockEndpoints();
  const results = await Promise.all([
    requestPhone(phone, address),
    requestPhone(otherRoute, otherAddress),
    requestPhone("0599123456", address),
    requestPhone("00972 599 123 456", otherAddress),
    requestPhone("970599123456", otherAddress),
  ]);
  expect(results.filter((result) => result.ok)).toHaveLength(3);
  expect(results.filter((result) => !result.ok)).toEqual([
    failure("code_rate_limited"),
    failure("code_rate_limited"),
  ]);
  expect(auth).toHaveLength(3);
  expect(auth.every((request) => request.phone === phone)).toBe(true);
  expect(new Set(hits.filter(({ p_limit }) => p_limit === 1).map(({ p_key }) => p_key)).size).toBe(
    3,
  );
  expect(new Set(hits.filter(({ p_limit }) => p_limit === 12).map(({ p_key }) => p_key)).size).toBe(
    2,
  );
});

it("stops one source sending to many different numbers before touching another number's budget", async () => {
  const { auth, hits } = mockEndpoints();
  for (let n = 0; n < 12; n++)
    expect((await requestPhone(`+9705991234${n + 10}`, address)).ok).toBe(true);
  expect(await requestPhone(phone, address)).toEqual(failure("code_rate_limited"));
  expect(await requestCode("customer@example.test", address, "email", "challenge-test")).toEqual(
    failure("code_rate_limited"),
  );
  expect(auth).toHaveLength(12);
  expect(hits.filter(({ p_limit }) => p_limit === 1)).toHaveLength(12);
  expect((await requestPhone(phone, otherAddress)).ok).toBe(true);
});

it.each([
  ["phone_provider_disabled", 400],
  ["sms_send_failed", 422],
  ["over_sms_send_rate_limit", 429],
  ["unexpected_failure", 503],
])("keeps %s outcomes neutral and uses the same delivery limits", async (code, status) => {
  const { auth } = mockEndpoints(() => refusal(code, status));
  for (let n = 0; n < 3; n++) {
    expect(await requestPhone(phone, address)).toEqual({
      ok: true,
      data: { recipient: phone, challenge: expect.any(String) },
    });
  }
  expect(await requestPhone(phone, address)).toEqual(failure("code_rate_limited"));
  expect(auth).toHaveLength(3);
});

it("rejects forged, expired, and mismatched challenges before verification and limits each issuance", async () => {
  const { auth } = mockEndpoints(() => refusal("otp_expired", 403));
  const challenge = issueChallenge("whatsapp", phone);
  vi.spyOn(Date, "now").mockReturnValueOnce(Date.now() - 600_001);
  const expired = issueChallenge("whatsapp", phone);
  for (const bad of [
    expired,
    "invalid",
    challenge.replace(/.$/, () => (challenge.endsWith("0") ? "1" : "0")),
    issueChallenge("email", phone),
    issueChallenge("whatsapp", "+970599123457"),
  ]) {
    expect(await verifyCode(phone, "123456", bad, address, "whatsapp")).toEqual(
      failure("code_invalid"),
    );
  }
  expect(auth).toEqual([]);
  for (let n = 0; n < 5; n++) {
    expect(await verifyCode(phone, "123456", challenge, address, "whatsapp")).toEqual(
      failure("code_invalid"),
    );
  }
  expect(await verifyCode(phone, "123456", challenge, otherAddress, "whatsapp")).toEqual(
    failure("code_verify_limited"),
  );
  const next = issueChallenge("whatsapp", phone);
  expect(await verifyCode(phone, "123456", next, address, "whatsapp")).toEqual(
    failure("code_invalid"),
  );
  expect(auth).toHaveLength(6);
});

it("checks the verification budget per number across routing prefixes and source addresses", async () => {
  const { auth, hits } = mockEndpoints(() => refusal("otp_expired", 403));
  for (let n = 0; n < 20; n++) {
    const result = await verifyPhone(n % 2 ? phone : otherRoute, "123456", `198.51.100.${n + 20}`);
    expect(result).toEqual(failure("code_invalid"));
  }
  expect(await verifyPhone(phone, "123456", address)).toEqual(failure("code_verify_limited"));
  expect(auth).toHaveLength(20);
  expect(hits.at(-1)?.p_limit).toBe(20);
  expect(new Set(hits.filter(({ p_limit }) => p_limit === 20).map(({ p_key }) => p_key)).size).toBe(
    1,
  );
});

it("checks the source verification budget across different numbers and separates provider limits", async () => {
  const { auth, hits } = mockEndpoints(() => refusal("over_request_rate_limit", 429));
  for (let n = 0; n < 30; n++) {
    const result = await verifyPhone(`+9705991234${n + 10}`, "123456", address);
    expect(result).toEqual(failure("code_provider_limited"));
  }
  expect(await verifyPhone(phone, "123456", address)).toEqual(failure("code_verify_limited"));
  expect(auth).toHaveLength(30);
  const email = "customer@example.test";
  expect(
    await verifyCode(email, "123456", issueChallenge("email", email), address, "email"),
  ).toEqual(failure("code_verify_limited"));
  expect(hits.at(-1)?.p_limit).toBe(30);
});

it("fails closed without a trusted address when the deployment requires it", async () => {
  const { auth, hits } = mockEndpoints();
  expect(await requestPhone(phone, undefined)).toEqual(failure("sign_in_unavailable"));
  expect(await verifyPhone(phone, "123456", undefined)).toEqual(failure("sign_in_unavailable"));
  expect(auth).toEqual([]);
  expect(hits).toEqual([]);
});
