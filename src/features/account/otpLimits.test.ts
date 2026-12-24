// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { testEnv } from "../../../tests/e2e/test-env";
import { OTP_DEADLINE_MS, otpClientAddress, otpLimits } from "./otpLimits";
import { requestCode, verifyCode } from "./whatsapp";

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
) {
  const balances = new Map<string, number>();
  const hits: Hit[] = [];
  const auth: Array<{ path: string; phone: string }> = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const { pathname } = new URL(input);
    if (pathname === "/rest/v1/rpc/hit_rate_limit") {
      const hit: Hit = JSON.parse(String(init?.body));
      hits.push(hit);
      expect(hit.p_key).toMatch(/^whatsapp-otp:[a-z-]+:[\da-f]{64}(?::[123])?$/);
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
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  vi.stubEnv("VERCEL", "");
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
  expect(await requestCode(raw, address)).toEqual({ ok: true, data: { phone: expected } });
  expect(auth).toEqual([{ path: "/auth/v1/otp", phone: expected }]);
});

it("sets a shared three-delivery ceiling for concurrent sends across routes and clients", async () => {
  const { hits, auth } = mockEndpoints();
  const results = await Promise.all([
    requestCode(phone, address),
    requestCode(otherRoute, otherAddress),
    requestCode("0599123456", address),
    requestCode("00972 599 123 456", otherAddress),
    requestCode("970599123456", otherAddress),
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
    expect((await requestCode(`+9705991234${n + 10}`, address)).ok).toBe(true);
  expect(await requestCode(phone, address)).toEqual(failure("code_rate_limited"));
  expect(auth).toHaveLength(12);
  expect(hits.filter(({ p_limit }) => p_limit === 1)).toHaveLength(12);
  expect((await requestCode(phone, otherAddress)).ok).toBe(true);
});

it.each([
  ["phone_provider_disabled", 400, "sign_in_unavailable"],
  ["over_sms_send_rate_limit", 429, "code_provider_limited"],
])(
  "releases only the number's slot after a definitive %s send rejection",
  async (code, status, result) => {
    const { auth, hits } = mockEndpoints(() => refusal(code, status));
    for (let n = 0; n < 4; n++) expect(await requestCode(phone, address)).toEqual(failure(result));
    expect(auth).toHaveLength(4);
    const reservations = hits.filter(({ p_limit }) => p_limit === 1);
    const removals = hits.filter(({ p_limit }) => p_limit === 0);
    expect(removals.map(({ p_key }) => p_key)).toEqual(reservations.map(({ p_key }) => p_key));
    expect(new Set(removals.map(({ p_key }) => p_key)).size).toBe(1);
  },
);

it.each([
  ["sms_send_failed", 422],
  ["unexpected_failure", 503],
])("keeps ambiguous %s delivery reservations without retrying", async (code, status) => {
  const { auth, hits } = mockEndpoints(() => refusal(code, status));
  for (let n = 0; n < 3; n++)
    expect(await requestCode(phone, address)).toEqual(failure("sign_in_unavailable"));
  expect(await requestCode(phone, address)).toEqual(failure("code_rate_limited"));
  expect(auth).toHaveLength(3);
  expect(hits.some(({ p_limit }) => p_limit === 0)).toBe(false);
});

it("keeps the reservation when Auth times out, even if a late refusal arrives", async () => {
  vi.useFakeTimers();
  const received = Promise.withResolvers<void>();
  const answer = Promise.withResolvers<Response>();
  const { auth, hits } = mockEndpoints(() => {
    received.resolve();
    return answer.promise;
  });
  const result = expect(requestCode(phone, address)).rejects.toThrow("Supabase did not answer");
  await received.promise;
  await vi.advanceTimersByTimeAsync(OTP_DEADLINE_MS);
  await result;
  answer.resolve(refusal("phone_provider_disabled", 400));
  await vi.advanceTimersByTimeAsync(0);
  expect(auth).toHaveLength(1);
  expect(hits.map(({ p_limit }) => p_limit)).toEqual([12, 1]);
});

it("refunds just the rejected slot when other sends complete concurrently", async () => {
  const received = Promise.withResolvers<void>();
  const answer = Promise.withResolvers<Response>();
  let sending = 0;
  const { auth } = mockEndpoints(() => {
    if (++sending === 1) {
      received.resolve();
      return answer.promise;
    }
    return Response.json({});
  });
  const rejected = requestCode(phone, address);
  await received.promise;
  const delivered = await Promise.all([
    requestCode(phone, address),
    requestCode(phone, otherAddress),
  ]);
  expect(delivered.every((result) => result.ok)).toBe(true);
  expect(await requestCode(phone, address)).toEqual(failure("code_rate_limited"));
  answer.resolve(refusal("over_sms_send_rate_limit", 429));
  expect(await rejected).toEqual(failure("code_provider_limited"));
  expect((await requestCode(phone, address)).ok).toBe(true);
  expect(await requestCode(phone, address)).toEqual(failure("code_rate_limited"));
  expect(auth).toHaveLength(4);
});

it("never releases a replacement slot or sends a release after the action window", async () => {
  const { hits } = mockEndpoints();
  const clock = vi.spyOn(performance, "now").mockReturnValue(0);
  const limits = otpLimits(new AbortController().signal);
  const first = await limits.reserveDelivery(phone);
  if (!first) throw new Error("No first reservation in the test stand-in");
  await first();

  const replacement = await limits.reserveDelivery(phone);
  if (!replacement) throw new Error("No replacement reservation in the test stand-in");
  await first();
  clock.mockReturnValue(OTP_DEADLINE_MS);
  await replacement();

  expect(hits.map(({ p_limit }) => p_limit)).toEqual([1, 0, 1]);
});

it("checks the verification budget per number across routing prefixes and source addresses", async () => {
  const { auth, hits } = mockEndpoints(() => refusal("otp_expired", 403));
  for (let n = 0; n < 8; n++) {
    const result = await verifyCode(
      n % 2 ? phone : otherRoute,
      "123456",
      n % 2 ? address : otherAddress,
    );
    expect(result).toEqual(failure("code_invalid"));
  }
  expect(await verifyCode(phone, "123456", address)).toEqual(failure("code_verify_limited"));
  expect(auth).toHaveLength(8);
  expect(hits.at(-1)?.p_limit).toBe(8);
  expect(new Set(hits.filter(({ p_limit }) => p_limit === 8).map(({ p_key }) => p_key)).size).toBe(
    1,
  );
});

it("checks the source verification budget across different numbers and separates provider limits", async () => {
  const { auth, hits } = mockEndpoints(() => refusal("over_request_rate_limit", 429));
  for (let n = 0; n < 30; n++) {
    const result = await verifyCode(`+9705991234${n + 10}`, "123456", address);
    expect(result).toEqual(failure("code_provider_limited"));
  }
  expect(await verifyCode(phone, "123456", address)).toEqual(failure("code_verify_limited"));
  expect(auth).toHaveLength(30);
  expect(hits.at(-1)?.p_limit).toBe(30);
});

it("fails closed without a trusted address when the deployment requires it", async () => {
  const { auth, hits } = mockEndpoints();
  expect(await requestCode(phone, undefined)).toEqual(failure("sign_in_unavailable"));
  expect(await verifyCode(phone, "123456", undefined)).toEqual(failure("sign_in_unavailable"));
  expect(auth).toEqual([]);
  expect(hits).toEqual([]);
});
